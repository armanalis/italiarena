/**
 * Verifies refresh/resume decisions for PvP matches.
 * Run: npx tsx scripts/test-match-resume.ts
 */
import assert from "node:assert/strict";
import { useGameStore } from "../store/useGameStore";
import { getRoundTimeRemainingSec } from "../lib/match-timer";
import {
  buildMatchScoreState,
  isOpponentMissing,
  localResolvedThroughIndex,
  planBotMatchResume,
  scoreStateForRole,
  shouldApplyScoreState,
  shouldCheckSilentOpponent,
  shouldResumeRoundResult,
  type MatchRoundReview,
  type MatchScoreState,
} from "../lib/match-score-state";

function review(questionIndex: number): MatchRoundReview {
  return {
    questionIndex,
    isTiebreaker: false,
    questionId: `q-${questionIndex}`,
    category: "grammar",
    questionText: `Q${questionIndex}`,
    correctAnswer: "A",
    correctOptionText: "A",
    selectedAnswer: "A",
    selectedOptionText: "A",
    wasCorrect: true,
    pointsEarned: 100,
  };
}

let passed = 0;
function check(name: string, fn: () => void) {
  fn();
  passed += 1;
  console.log(`ok - ${name}`);
}

check("fresh match has nothing resolved", () => {
  assert.equal(localResolvedThroughIndex([]), -1);
  assert.equal(shouldResumeRoundResult(0, -1), false);
});

check("refresh during unanswered round resumes playing (not result)", () => {
  // Scores through Q2; sync still on Q3 (current unanswered question).
  assert.equal(shouldResumeRoundResult(3, 2), false);
});

check("refresh during result screen resumes result (does not replay)", () => {
  // Round Q5 was scored; sync cursor has not advanced yet.
  assert.equal(shouldResumeRoundResult(5, 5), true);
});

check("refresh after host already advanced joins the next round", () => {
  // Local scores through Q5; host published Q6 while we were gone.
  assert.equal(shouldResumeRoundResult(6, 5), false);
});

check("buildMatchScoreState tracks highest scored index", () => {
  const score = buildMatchScoreState({
    currentQuestionIndex: 4,
    playerAScore: 200,
    playerBScore: 100,
    playerAResponseTimes: [1000, 1200],
    playerBResponseTimes: [900],
    lastRoundPointsA: 100,
    lastRoundPointsB: 0,
    categoryProgress: {
      grammar: { correct: 2, total: 2 },
      vocabulary: { correct: 0, total: 0 },
      "fill-in-the-blank": { correct: 0, total: 0 },
      idioms: { correct: 0, total: 0 },
    },
    roundReviews: [review(0), review(1), review(3)],
    tiebreakerUsed: false,
    roundPhase: "round_result",
    matchWinner: null,
    roundStartedAt: null,
  });
  assert.equal(score.resolvedThroughIndex, 3);
  assert.equal(shouldResumeRoundResult(3, score.resolvedThroughIndex), true);
  assert.equal(shouldResumeRoundResult(4, score.resolvedThroughIndex), false);
});

check("stale sync behind scores must never reopen an old question", () => {
  // Defensive: if a stale poll briefly showed an older index, stay on result.
  assert.equal(shouldResumeRoundResult(2, 5), true);
});

check("PvP review shows only this player's own pick", () => {
  // Shape written by resolve_match_round: both sides under byRole, the
  // top-level fields are player A's.
  const shared = review(3);
  const score = {
    ...buildMatchScoreState({
      currentQuestionIndex: 3,
      playerAScore: 140,
      playerBScore: 0,
      playerAResponseTimes: [],
      playerBResponseTimes: [],
      lastRoundPointsA: 140,
      lastRoundPointsB: 0,
      categoryProgress: { grammar: { correct: 1, total: 1 } } as never,
      roundReviews: [
        {
          ...shared,
          byRole: {
            a: { selectedAnswer: "A", selectedOptionText: "più", wasCorrect: true, pointsEarned: 140 },
            b: { selectedAnswer: "D", selectedOptionText: "molto", wasCorrect: false, pointsEarned: 0 },
          },
        },
      ],
      tiebreakerUsed: false,
      roundPhase: "round_result",
      matchWinner: null,
      roundStartedAt: null,
    }),
    categoryProgressByRole: {
      a: { grammar: { correct: 1, total: 1 } },
      b: { grammar: { correct: 0, total: 1 } },
    } as never,
  };

  const forB = scoreStateForRole(score, "b");
  assert.equal(forB.roundReviews[0].selectedAnswer, "D");
  assert.equal(forB.roundReviews[0].wasCorrect, false);
  assert.equal(forB.roundReviews[0].pointsEarned, 0);
  assert.equal("byRole" in forB.roundReviews[0], false);
  assert.deepEqual(forB.categoryProgress, { grammar: { correct: 0, total: 1 } });

  const forA = scoreStateForRole(score, "a");
  assert.equal(forA.roundReviews[0].selectedAnswer, "A");
  assert.equal(forA.roundReviews[0].wasCorrect, true);
});


function botDoc(input: {
  index: number;
  reviews: number;
  phase: string;
  startedAgoMs?: number;
  finished?: boolean;
}) {
  // Built exactly like the browser does, then JSON round-tripped like the DB.
  const doc = buildMatchScoreState({
    currentQuestionIndex: input.index,
    playerAScore: 0,
    playerBScore: 0,
    playerAResponseTimes: [],
    playerBResponseTimes: [],
    lastRoundPointsA: 0,
    lastRoundPointsB: 0,
    categoryProgress: {} as never,
    roundReviews: Array.from({ length: input.reviews }, (_, i) => review(i)),
    tiebreakerUsed: false,
    roundPhase: input.finished ? "match_finished" : input.phase,
    matchWinner: input.finished ? "a" : null,
    roundStartedAt:
      input.startedAgoMs === undefined ? null : Date.now() - input.startedAgoMs,
  });
  return JSON.parse(JSON.stringify(doc));
}

check("bot refresh on question 1 keeps its clock (20s left stays ~20s)", () => {
  const plan = planBotMatchResume(
    botDoc({ index: 0, reviews: 0, phase: "playing", startedAgoMs: 5_000 }),
    10
  );
  assert.equal(plan.kind, "resume");
  if (plan.kind !== "resume") return;
  assert.equal(plan.questionIndex, 0);
  assert.ok(plan.clock);
  assert.equal(getRoundTimeRemainingSec(plan.clock!.startedAt), 20);
});

check("bot refresh mid-match keeps that question's clock", () => {
  const plan = planBotMatchResume(
    botDoc({ index: 4, reviews: 4, phase: "playing", startedAgoMs: 10_000 }),
    10
  );
  assert.equal(plan.kind === "resume" && plan.questionIndex, 4);
  assert.equal(
    plan.kind === "resume" && plan.clock
      ? getRoundTimeRemainingSec(plan.clock.startedAt)
      : null,
    15
  );
});

check("bot refresh before question 1 starts begins the match fresh", () => {
  assert.equal(planBotMatchResume(null, 10).kind, "fresh");
  assert.equal(
    planBotMatchResume(botDoc({ index: 0, reviews: 0, phase: "topic_reveal" }), 10).kind,
    "fresh"
  );
});

check("bot refresh after the last round shows the result", () => {
  assert.equal(
    planBotMatchResume(botDoc({ index: 9, reviews: 10, phase: "x", finished: true }), 10).kind,
    "finished"
  );
});

check("a saved last round still needs the normal advance until the server has a final score", () => {
  const score = botDoc({ index: 9, reviews: 10, phase: "round_result" });
  assert.deepEqual(planBotMatchResume(score, 10), { kind: "advance", questionIndex: 9 });
  assert.deepEqual(planBotMatchResume({ ...score, playerAScore: 120 }, 10), { kind: "advance", questionIndex: 9 });
  // The extra question may already have been appended when the reload happened.
  assert.deepEqual(planBotMatchResume(score, 11), { kind: "resume", questionIndex: 10, clock: null });
  const suddenDeath = botDoc({ index: 10, reviews: 11, phase: "round_result" });
  assert.deepEqual(planBotMatchResume(suddenDeath, 11), { kind: "advance", questionIndex: 10 });
});

check("answering the same letter after a reload uses the first locked time for either player", () => {
  for (const role of ["a", "b"] as const) {
    const store = useGameStore.getState();
    store.reset();
    store.initGameplay({ localUserId: "player", localPlayerRole: role, isBotMatch: role === "a" });
    useGameStore.setState({
      playlist: [{ id: "q", question_text: "Q", category: "grammar", option_a: "Yes" } as never],
    });
    store.lockLocalAnswer("A", 12_000);
    store.resolveRound("A", { answer: "A", responseTimeMs: 3_000 }, null);
    const state = useGameStore.getState();
    assert.equal(state.roundReviews[0].pointsEarned, 140);
    assert.deepEqual(role === "a" ? state.playerAResponseTimes : state.playerBResponseTimes, [3_000]);
  }
});

check("host waits only for an opponent who never locked this round", () => {
  const timedOut = { answer: null, responseTimeMs: null };
  assert.equal(isOpponentMissing({ localPlayerRole: "a", playerAAnswer: timedOut, playerBAnswer: null }), true);
  assert.equal(isOpponentMissing({ localPlayerRole: "a", playerAAnswer: null, playerBAnswer: timedOut }), false);
  assert.equal(isOpponentMissing({ localPlayerRole: "b", playerAAnswer: timedOut, playerBAnswer: null }), false);
});

check("silent-opponent check: waiting screens only, after a 7 s stall, every 3 s", () => {
  const base = { roundPhase: "round_result", finished: false, stalledMs: 7_000, sinceLastCheckMs: 3_000 };
  assert.equal(shouldCheckSilentOpponent(base), true);
  assert.equal(shouldCheckSilentOpponent({ ...base, roundPhase: "waiting" }), true);
  assert.equal(shouldCheckSilentOpponent({ ...base, roundPhase: "tiebreaker_loading" }), true);
  assert.equal(shouldCheckSilentOpponent({ ...base, roundPhase: "playing" }), false);
  assert.equal(shouldCheckSilentOpponent({ ...base, roundPhase: "match_finished" }), false);
  assert.equal(shouldCheckSilentOpponent({ ...base, finished: true }), false);
  assert.equal(shouldCheckSilentOpponent({ ...base, stalledMs: 5_500 }), false);
  assert.equal(shouldCheckSilentOpponent({ ...base, sinceLastCheckMs: 2_000 }), false);
});

check("score doc: server totals replace a round this screen scored differently", () => {
  const server = { resolvedThroughIndex: 3, playerAScore: 540, playerBScore: 540, matchFinished: false } as MatchScoreState;
  const same = { playerAScore: 540, playerBScore: 540 };
  // The screenshot bug: the opponent's pick raced its save, so B got 0 here.
  assert.equal(shouldApplyScoreState(server, 3, false, { playerAScore: 540, playerBScore: 400 }), true);
  assert.equal(shouldApplyScoreState(server, 3, false, same), false);
  assert.equal(shouldApplyScoreState(server, 2, false, same), true);
  assert.equal(shouldApplyScoreState(server, 4, false, { playerAScore: 0, playerBScore: 0 }), false);
  assert.equal(shouldApplyScoreState({ ...server, matchFinished: true }, 3, false, same), true);
  assert.equal(shouldApplyScoreState({ ...server, matchFinished: true }, 3, true, same), false);
});

console.log(`\n${passed} checks passed`);
console.log("Match refresh/resume verification OK");
