"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  estimateClockOffsetMs,
  publishMatchSync,
  resolveMatchRoundServer,
} from "@/lib/match-sync-client";
import {
  isMatchScoreState,
  localResolvedThroughIndex,
  scoreStateForRole,
  scoreStateToStorePatch,
  shouldApplyScoreState,
  shouldResumeRoundResult,
  type MatchScoreState,
} from "@/lib/match-score-state";
import { refreshDashboardAfterMatch } from "@/app/(app)/settings/actions";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MATCH_SYNC_VERSION,
  isMatchAnswerRecord,
  type MatchAnswerRecord,
  type MatchSyncState,
} from "@/lib/match-sync";
import { REGULAR_MATCH_QUESTIONS } from "@/lib/match";
import { disarmMatchmakingAutosearch } from "@/lib/matchmaking-intent";
import { FRESH_ROUND_TIMER_STATE } from "@/lib/match-timer";
import { resolveQuestionsByIds } from "@/lib/resolve-match-questions";
import { parseQuestionPlaylist } from "@/lib/session-playlist";
import { determineWinner } from "@/lib/scoring";
import { useGameAudio } from "@/hooks/useGameAudio";
import { useGameStore, type LockedAnswer } from "@/store/useGameStore";
import type { PublicQuestion } from "@/types/database.types";

// Backup only: realtime already triggers an immediate poll on every row change.
const POLL_MS = 1_500;
const WRITE_ATTEMPTS = 3;

type UseServerMatchSyncOptions = {
  sessionId: string;
  supabase: SupabaseClient;
  isLeader: boolean;
  /** This player's side of the session; score documents hold both. */
  localPlayerRole: "a" | "b";
  serverPlaylist: PublicQuestion[];
  enabled: boolean;
  /** Called whenever a round enters the "playing" phase. */
  onEnterPlaying: () => void;
  /** Called right before a new round is applied (clear timers/flags). */
  onNewRound: () => void;
  /** Both locked answers are visible locally (poll/broadcast path). */
  onBothAnswersLocked: () => void;
  /**
   * Refresh landed on an already-scored round (result screen). Start the
   * between-round countdown / host advance without re-scoring.
   */
  onResumedRoundResult: () => void;
};

/**
 * PvP match sync. The database row is the single source of truth.
 *
 * TRANSPORT (v6): polls, answer writes, AND host round-publish all go
 * browser → Supabase. Nothing in the hot loop uses a Next.js server action —
 * one tab's actions run serially, so a report submit or a leftover action
 * queued for minutes and blocked `updateMatchSyncState` between questions.
 * Round timestamps come from the Postgres `get_server_time_ms()` RPC.
 * A realtime postgres_changes subscription triggers an immediate extra poll.
 *
 * CLOCKS: clients estimate offset to the Postgres clock at match start and
 * only compare server timestamps against that estimate.
 *
 * The question index is monotonic: clients never move backwards, and a client
 * already showing the round result for the current index is never yanked back.
 *
 * REFRESH: the first successful poll restores score_state before sync. If the sync
 * cursor still points at a round that score_state already resolved, we resume
 * the result screen instead of replaying the question (v8).
 */
export function useServerMatchSync({
  sessionId,
  supabase,
  isLeader,
  localPlayerRole,
  serverPlaylist,
  enabled,
  onEnterPlaying,
  onNewRound,
  onBothAnswersLocked,
  onResumedRoundResult,
}: UseServerMatchSyncOptions) {
  const { play } = useGameAudio();

  const playRef = useRef(play);
  const onEnterPlayingRef = useRef(onEnterPlaying);
  const onNewRoundRef = useRef(onNewRound);
  const onBothAnswersLockedRef = useRef(onBothAnswersLocked);
  const onResumedRoundResultRef = useRef(onResumedRoundResult);
  const sessionIdRef = useRef(sessionId);
  const isLeaderRef = useRef(isLeader);
  const localPlayerRoleRef = useRef(localPlayerRole);

  // Latest props for timers and poll callbacks. Declared before every other
  // effect here, so those always see the current values.
  useEffect(() => {
    playRef.current = play;
    onEnterPlayingRef.current = onEnterPlaying;
    onNewRoundRef.current = onNewRound;
    onBothAnswersLockedRef.current = onBothAnswersLocked;
    onResumedRoundResultRef.current = onResumedRoundResult;
    sessionIdRef.current = sessionId;
    isLeaderRef.current = isLeader;
    localPlayerRoleRef.current = localPlayerRole;
  });

  const flipTimerRef = useRef<number | null>(null);
  const refreshingPlaylistRef = useRef(false);
  const initializedSessionRef = useRef<string | null>(null);
  /**
   * Set when the session was abandoned before the end (a player left).
   * `result` is this player's forfeit result, null when it does not count.
   */
  const [matchClosed, setMatchClosed] = useState<{
    result: "win" | "loss" | null;
    points: number;
  } | null>(null);
  /** localClock + clockOffset ≈ serverClock. null until estimated. */
  const clockOffsetRef = useRef<number | null>(null);
  /** Guards against firing a second resolve_match_round call before the first returns. */
  const resolvingRoundRef = useRef(false);

  const clearFlipTimer = useCallback(() => {
    if (flipTimerRef.current !== null) {
      window.clearTimeout(flipTimerRef.current);
      flipTimerRef.current = null;
    }
  }, []);

  /**
   * Flip topic reveal → playing for the given round, if still relevant.
   * `localRoundStartedAt` is the round start instant already converted to the
   * local clock (used for the countdown and response times).
   */
  const enterPlaying = useCallback(
    (questionIndex: number, localRoundStartedAt: number) => {
      const live = useGameStore.getState();
      if (live.currentQuestionIndex !== questionIndex) {
        return;
      }
      if (live.roundPhase !== "topic_reveal" && live.roundPhase !== "waiting") {
        return;
      }

      useGameStore.setState({
        roundPhase: "playing",
        // Anchor to "now" so a future-skewed sync stamp cannot show >25s.
        roundStartedAt: Math.min(localRoundStartedAt, Date.now()),
        ...FRESH_ROUND_TIMER_STATE,
      });
      onEnterPlayingRef.current();
    },
    []
  );

  /**
   * Ensure the local playlist covers `questionIndex` before applying sync.
   * Prefer the embedded questionBank from the session row (synchronous for
   * sudden-death); fall back to a direct Supabase read — never a server action.
   */
  const ensurePlaylistCoversIndex = useCallback(
    async (
      questionIndex: number,
      questionIds: string[],
      questionBank: Record<string, PublicQuestion>
    ): Promise<boolean> => {
      const live = useGameStore.getState();
      if (questionIndex < live.playlist.length && live.playlist[questionIndex].id === questionIds[questionIndex]) {
        return true;
      }

      if (questionIds.length <= questionIndex) {
        return false;
      }

      const byId = new Map(live.playlist.map((question) => [question.id, question]));
      for (const [id, question] of Object.entries(questionBank)) {
        byId.set(id, question);
      }

      const missingIds = questionIds.filter((id) => !byId.has(id));
      if (missingIds.length > 0) {
        if (refreshingPlaylistRef.current) {
          return false;
        }
        refreshingPlaylistRef.current = true;
        try {
          const fetched = await resolveQuestionsByIds(supabase, missingIds);
          for (const [id, question] of fetched) {
            byId.set(id, question);
          }
        } finally {
          refreshingPlaylistRef.current = false;
        }
      }

      const nextPlaylist: PublicQuestion[] = [];
      for (const id of questionIds) {
        const question = byId.get(id);
        if (!question) return false;
        nextPlaylist.push(question);
      }
      if (useGameStore.getState().gameSessionId !== live.gameSessionId) return false;

      const tiebreaker = nextPlaylist[questionIndex] ?? null;
      useGameStore.setState({
        playlist: nextPlaylist,
        ...(tiebreaker && questionIndex >= live.playlist.length
          ? {
              tiebreakerQuestion: tiebreaker,
              tiebreakerUsed: true,
            }
          : {}),
      });
      return true;
    },
    [supabase]
  );

  const applySync = useCallback(
    (sync: MatchSyncState, serverNow: number) => {
      const live = useGameStore.getState();

      // Post-match review is sticky: once either client has finished, never
      // yank them back into a round (stale poll / remount race). Players stay
      // on scores + mistakes until they leave on purpose.
      if (
        live.roundPhase === "match_finished" ||
        live.status === "finished" ||
        live.matchWinner !== null
      ) {
        if (live.roundPhase !== "match_finished") {
          clearFlipTimer();
          useGameStore.setState({
            roundPhase: "match_finished",
            status: "finished",
            matchWinner:
              live.matchWinner ??
              determineWinner(
                live.playerAScore,
                live.playerBScore
              ),
          });
        }
        return;
      }

      if (sync.phase === "match_finished") {
        clearFlipTimer();
        disarmMatchmakingAutosearch();
        useGameStore.setState({
          roundPhase: "match_finished",
          status: "finished",
          matchWinner:
            live.matchWinner ??
            determineWinner(
              live.playerAScore,
              live.playerBScore
            ),
        });
        return;
      }

      // Monotonic guard: never move backwards (stale in-flight responses).
      if (sync.questionIndex < live.currentQuestionIndex) {
        return;
      }

      if (live.playlist.length === 0) {
        return;
      }

      // Index beyond our playlist → sudden-death question not applied yet.
      // Poll loop calls ensurePlaylistCoversIndex first; if we're still short,
      // show the shared "Scores tied" screen instead of jumping to finished.
      if (sync.questionIndex >= live.playlist.length) {
        if (live.roundPhase !== "tiebreaker_loading") {
          useGameStore.setState({ roundPhase: "tiebreaker_loading" });
        }
        return;
      }

      // Server-clock vs server-clock comparison. Device clocks are NEVER
      // compared against another device's clock (that froze skewed devices).
      const playingDue = serverNow >= sync.roundStartedAt;
      const msUntilPlaying = Math.max(0, sync.roundStartedAt - serverNow);
      // The same instant expressed on this device's clock, for the local
      // countdown and response-time measurements.
      const localRoundStartedAt =
        Date.now() + (sync.roundStartedAt - serverNow);

      const resolvedThrough = localResolvedThroughIndex(live.roundReviews);

      // Refresh during/after the result screen: score_state already has this
      // round, but sync has not advanced yet. Replaying it as "playing" made
      // the refresher fight the opponent's clock (async / broken match).
      if (shouldResumeRoundResult(sync.questionIndex, resolvedThrough)) {
        if (live.roundPhase !== "round_result") {
          console.log(
            `[match-sync ${MATCH_SYNC_VERSION}] resume result round ${sync.questionIndex}`
          );
          onNewRoundRef.current();
          clearFlipTimer();
          useGameStore.setState({
            currentQuestionIndex: sync.questionIndex,
            roundPhase: "round_result",
            roundStartedAt: null,
            ...FRESH_ROUND_TIMER_STATE,
            // Keep lastRoundPoints* from score_state (already applied).
            lastRoundPointsA: live.lastRoundPointsA,
            lastRoundPointsB: live.lastRoundPointsB,
            ...(sync.questionIndex >= REGULAR_MATCH_QUESTIONS
              ? {
                  tiebreakerUsed: true,
                  tiebreakerQuestion:
                    live.playlist[sync.questionIndex] ?? live.tiebreakerQuestion,
                }
              : {}),
          });
          onResumedRoundResultRef.current();
        }
        return;
      }

      const isNewRound =
        sync.questionIndex > live.currentQuestionIndex ||
        live.roundPhase === "waiting" ||
        live.roundPhase === "tiebreaker_loading";

      if (isNewRound) {
        console.log(
          `[match-sync ${MATCH_SYNC_VERSION}] round ${sync.questionIndex} (${
            playingDue ? "playing" : `topic, flip in ${msUntilPlaying}ms`
          })`
        );
        onNewRoundRef.current();
        clearFlipTimer();

        useGameStore.setState({
          currentQuestionIndex: sync.questionIndex,
          roundPhase: playingDue ? "playing" : "topic_reveal",
          playerAAnswer: null,
          playerBAnswer: null,
          ...FRESH_ROUND_TIMER_STATE,
          roundStartedAt: playingDue
            ? Math.min(localRoundStartedAt, Date.now())
            : null,
          lastRoundPointsA: 0,
          lastRoundPointsB: 0,
          ...(sync.questionIndex >= REGULAR_MATCH_QUESTIONS
            ? {
                tiebreakerUsed: true,
                tiebreakerQuestion:
                  live.playlist[sync.questionIndex] ?? live.tiebreakerQuestion,
              }
            : {}),
        });
        playRef.current("reveal");

        if (playingDue) {
          onEnterPlayingRef.current();
        } else {
          flipTimerRef.current = window.setTimeout(
            () => enterPlaying(sync.questionIndex, localRoundStartedAt),
            msUntilPlaying
          );
        }
        return;
      }

      // Same round. If we've already resolved it locally, leave it alone —
      // the next round arrives via a higher questionIndex.
      if (
        live.roundPhase === "round_result" ||
        live.roundPhase === "tiebreaker_loading"
      ) {
        return;
      }

      if (live.roundPhase === "topic_reveal") {
        if (playingDue) {
          clearFlipTimer();
          enterPlaying(sync.questionIndex, localRoundStartedAt);
        } else if (flipTimerRef.current === null) {
          flipTimerRef.current = window.setTimeout(
            () => enterPlaying(sync.questionIndex, localRoundStartedAt),
            msUntilPlaying
          );
        }
      }
      // Already playing: never touch state (answers may be in flight).
    },
    [clearFlipTimer, enterPlaying]
  );

  /**
   * Reliable answer path: lock any answer the poll returned that belongs to
   * the current round and isn't locked locally yet. The realtime broadcast
   * usually arrives first; this catches every answer a broadcast dropped, so
   * the round resolves within one poll instead of stalling until the 25s
   * timeout.
   */
  const applyScoreState = useCallback((score: MatchScoreState | null) => {
    if (!score) {
      return;
    }

    const live = useGameStore.getState();
    const finished = live.roundPhase === "match_finished" || live.matchWinner !== null;
    if (
      !shouldApplyScoreState(
        score,
        localResolvedThroughIndex(live.roundReviews),
        finished,
        live
      )
    ) {
      return;
    }

    useGameStore.setState({
      ...scoreStateToStorePatch(score),
      // A corrected last round can change who won.
      ...(finished
        ? { matchWinner: score.matchWinner ?? determineWinner(score.playerAScore, score.playerBScore) }
        : {}),
    });
  }, []);

  const applyRemoteAnswers = useCallback(
    (answerA: MatchAnswerRecord | null, answerB: MatchAnswerRecord | null) => {
      const live = useGameStore.getState();

      // Include round_result so a refresh on the reveal screen can restore
      // both players' picks for the review UI.
      if (
        live.roundPhase !== "playing" &&
        live.roundPhase !== "topic_reveal" &&
        live.roundPhase !== "round_result"
      ) {
        return;
      }

      const patch: {
        playerAAnswer?: LockedAnswer;
        playerBAnswer?: LockedAnswer;
      } = {};

      if (
        answerA &&
        answerA.questionIndex === live.currentQuestionIndex &&
        !live.playerAAnswer
      ) {
        patch.playerAAnswer = {
          answer: answerA.answer,
          responseTimeMs: answerA.responseTimeMs,
        };
      }

      if (
        answerB &&
        answerB.questionIndex === live.currentQuestionIndex &&
        !live.playerBAnswer
      ) {
        patch.playerBAnswer = {
          answer: answerB.answer,
          responseTimeMs: answerB.responseTimeMs,
        };
      }

      if (!patch.playerAAnswer && !patch.playerBAnswer) {
        return;
      }

      useGameStore.setState(patch);

      const updated = useGameStore.getState();
      if (
        updated.roundPhase === "playing" &&
        updated.playerAAnswer &&
        updated.playerBAnswer
      ) {
        onBothAnswersLockedRef.current();
      }
    },
    []
  );

  /**
   * Host: publish a round. The write goes out first so the SERVER stamps the
   * shared start instant; the host then applies the exact record the opponent
   * will see via polling. Both devices therefore flip to the question at the
   * same server-clock moment, regardless of their own clock settings.
   */
  // A sudden-death question is appended on the server first
  // (append_tiebreaker_question); publishing only moves the round cursor.
  const leaderStartRound = useCallback(
    async (questionIndex: number) => {
      if (!isLeaderRef.current) {
        return false;
      }

      for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
        const result = await publishMatchSync(supabase, sessionId, { questionIndex, phase: "round" });
        if (sessionId !== useGameStore.getState().gameSessionId) return false;
        if (result.success) {
          applySync(result.sync, result.serverNow);
          return true;
        }
        console.error(
          `[match-sync] round publish failed (attempt ${attempt}): ${result.error}`
        );
      }

      return false;
    },
    [applySync, sessionId, supabase]
  );

  const leaderFinishMatch = useCallback(async () => {
    if (!isLeaderRef.current) {
      return false;
    }

    clearFlipTimer();
    const questionIndex = useGameStore.getState().currentQuestionIndex;

    for (let attempt = 1; attempt <= WRITE_ATTEMPTS; attempt += 1) {
      const result = await publishMatchSync(supabase, sessionId, { questionIndex, phase: "match_finished" });
      if (sessionId !== useGameStore.getState().gameSessionId) return false;
      if (result.success) {
        applySync(result.sync, result.serverNow);
        return true;
      }
      console.error(
        `[match-sync] finish publish failed (attempt ${attempt}): ${result.error}`
      );
    }

    return false;
  }, [applySync, clearFlipTimer, sessionId, supabase]);

  // Estimate the offset between this device's clock and the server clock
  // that stamps roundStartedAt. Min-RTT sample wins; runs once per session.
  useEffect(() => {
    if (!enabled) {
      return;
    }

    let cancelled = false;

    const estimate = async () => {
      const offset = await estimateClockOffsetMs(supabase);
      if (!cancelled) {
        clockOffsetRef.current = offset;
      }
    };

    void estimate();

    return () => {
      cancelled = true;
    };
  }, [enabled, sessionId, supabase]);

  // Both players poll the database — single source of truth. This reads
  // Supabase DIRECTLY (never a server action — see the header comment).
  // A realtime subscription on the row triggers an immediate extra tick so
  // round changes and answers usually land well under the poll interval.
  useEffect(() => {
    if (!enabled || !serverPlaylist.length) {
      return;
    }

    let cancelled = false;
    let loggedFailure = false;
    let inFlight = false;
    let closed = false;

    const tick = async () => {
      if (inFlight || closed || cancelled) {
        return;
      }
      inFlight = true;

      try {
        const { data: session, error } = await supabase
          .from("game_sessions")
          .select("status, player_b_id, question_playlist, answer_a, answer_b, score_state")
          .eq("id", sessionId)
          .maybeSingle();

        if (cancelled) {
          return;
        }

        if (error || !session) {
          if (!loggedFailure) {
            loggedFailure = true;
            console.error(
              `[match-sync] poll failed: ${error?.message ?? "session not found"}`
            );
          }
          return;
        }

        loggedFailure = false;

        const freshScore = isMatchScoreState(session.score_state)
          ? scoreStateForRole(session.score_state, localPlayerRoleRef.current)
          : null;
        // A cancelled read never marks a session ready. Strict Mode and
        // refreshed props can restart polling without wiping a live round.
        if (initializedSessionRef.current !== sessionId) {
          useGameStore.getState().restoreServerMatch(sessionId, serverPlaylist, freshScore);
          initializedSessionRef.current = sessionId;
        }

        // A player left (Exit) or the stale-session sweep closed the match:
        // every write is now refused, so stop polling instead of retrying
        // forever. gameSessionId is cleared when this player is the leaver.
        if (session.status === "abandoned") {
          closed = true;
          const live = useGameStore.getState();
          const finished =
            live.roundPhase === "match_finished" ||
            live.status === "finished" ||
            live.matchWinner !== null;
          if (live.gameSessionId !== sessionIdRef.current || finished) {
            return;
          }

          clearFlipTimer();
          // status "finished" also stops the header's leave warning.
          useGameStore.setState({ roundPhase: "waiting", status: "finished" });
          // The server records a forfeit the moment the match is abandoned.
          const { data: history } = await supabase
            .from("match_history")
            .select("result, user_score")
            .eq("session_id", sessionIdRef.current)
            .eq("user_id", live.localUserId ?? "")
            .maybeSingle();
          setMatchClosed({
            result:
              history?.result === "win" || history?.result === "loss"
                ? history.result
                : null,
            points: history?.user_score ?? 0,
          });
          // The match ended here, not through a server action: clear the
          // cached dashboard so the result shows right away.
          void refreshDashboardAfterMatch();
          return;
        }

        applyScoreState(freshScore);

        // Saved and shown: nothing in the row changes any more, so the result
        // screen stops asking (it stays open as long as the player reads it).
        if (
          session.status === "completed" &&
          useGameStore.getState().roundPhase === "match_finished"
        ) {
          closed = true;
          return;
        }

        const { questionIds, sync, questionBank } = parseQuestionPlaylist(
          session.question_playlist
        );
        // Publish from the same snapshot we just restored. A failed publish
        // retries on the next poll; a lost response already has a sync cursor.
        if (!sync && isLeader && session.status === "active" && session.player_b_id && !freshScore?.matchFinished) {
          await leaderStartRound(0);
          return;
        }
        const clockOffset = clockOffsetRef.current;

        // Both locked answers are visible in the DB for the currently
        // published round and it hasn't been scored yet — ask the server to
        // resolve it. Idempotent/strictly-sequential on the SQL side (see
        // resolve_match_round), so a duplicate call from either client (or
        // this tab's next tick) is a harmless no-op.
        const freshAnswerA = isMatchAnswerRecord(session.answer_a)
          ? session.answer_a
          : null;
        const freshAnswerB = isMatchAnswerRecord(session.answer_b)
          ? session.answer_b
          : null;
        const resolvedThrough = freshScore?.resolvedThroughIndex ?? -1;

        if (
          !resolvingRoundRef.current &&
          sync?.phase === "round" &&
          sync.questionIndex > resolvedThrough &&
          freshAnswerA?.questionIndex === sync.questionIndex &&
          freshAnswerB?.questionIndex === sync.questionIndex
        ) {
          resolvingRoundRef.current = true;
          const roundToResolve = sync.questionIndex;
          void resolveMatchRoundServer(
            supabase,
            sessionIdRef.current,
            roundToResolve
          )
            .then((result) => {
              if (!result.success) {
                console.error(
                  `[match-sync] round resolve failed: ${result.error}`
                );
              }
            })
            .finally(() => {
              resolvingRoundRef.current = false;
            });
        }

        // Until the clock offset is estimated (sub-second at mount) we cannot
        // place server timestamps on the local clock — skip, not guess.
        if (sync && clockOffset !== null) {
          // Extend the playlist (embedded tiebreaker / direct Supabase fetch)
          // before applying the round so both clients flip together.
          if (sync.phase === "round") {
            const covered = await ensurePlaylistCoversIndex(
              sync.questionIndex,
              questionIds,
              questionBank
            );
            if (cancelled) return;
            if (!covered) {
              if (
                useGameStore.getState().roundPhase !== "tiebreaker_loading" &&
                useGameStore.getState().roundPhase !== "match_finished"
              ) {
                useGameStore.setState({ roundPhase: "tiebreaker_loading" });
              }
              return;
            }
          }

          applySync(sync, Date.now() + clockOffset);
        }

        applyRemoteAnswers(
          isMatchAnswerRecord(session.answer_a) ? session.answer_a : null,
          isMatchAnswerRecord(session.answer_b) ? session.answer_b : null
        );

        // A refresh on the result screen skips the reveal, so take the
        // opponent's pick from the scored round instead.
        const live = useGameStore.getState();
        const otherRole = localPlayerRoleRef.current === "a" ? "b" : "a";
        const shownPick =
          otherRole === "a" ? live.playerAAnswer : live.playerBAnswer;
        const scoredPick = isMatchScoreState(session.score_state)
          ? session.score_state.roundReviews.find(
              (round) => round.questionIndex === live.currentQuestionIndex
            )?.byRole?.[otherRole].selectedAnswer
          : null;
        if (live.roundPhase === "round_result" && scoredPick && !shownPick?.answer) {
          const pick = {
            answer: scoredPick,
            responseTimeMs: shownPick?.responseTimeMs ?? null,
          };
          useGameStore.setState(
            otherRole === "a" ? { playerAAnswer: pick } : { playerBAnswer: pick }
          );
        }
      } catch {
        // Transient network error — next poll retries.
      } finally {
        inFlight = false;
      }
    };

    void tick();
    const interval = window.setInterval(() => {
      void tick();
    }, POLL_MS);

    const channel = supabase
      .channel(`match-sync-${sessionId}`)
      .on(
        "postgres_changes",
        {
          event: "UPDATE",
          schema: "public",
          table: "game_sessions",
          filter: `id=eq.${sessionId}`,
        },
        () => {
          void tick();
        }
      )
      .subscribe();

    return () => {
      cancelled = true;
      window.clearInterval(interval);
      supabase.removeChannel(channel);
      clearFlipTimer();
    };
  }, [
    applyRemoteAnswers,
    applyScoreState,
    applySync,
    clearFlipTimer,
    enabled,
    ensurePlaylistCoversIndex,
    isLeader,
    leaderStartRound,
    sessionId,
    serverPlaylist,
    supabase,
  ]);

  return {
    leaderStartRound,
    leaderFinishMatch,
    matchClosed,
  };
}
