/**
 * Syncs server-fetched match identity into the store.
 *
 * For REAL (PvP) matches this only sets identity fields (opponent, role flags).
 * All live round state (playlist, phase, index, scores) is owned exclusively by
 * `useServerMatchSync`, which treats the database as the single source of truth.
 * Touching round state here previously caused a race that clobbered the synced
 * "playing" phase and left the second player stuck on the topic screen.
 *
 * For BOT matches there is no live PvP sync loop, so we set up the match
 * locally via `startMatch`, then rehydrate cumulative scores (and the next
 * question index) from `game_sessions.score_state` so a refresh cannot wipe
 * the point process. A refresh mid-question resumes that question's clock
 * from `score_state.activeRound`; the reveal uses the server's original
 * lock even if the player answers again after the refresh.
 */
"use client";

import { useEffect, useRef } from "react";
import { toast } from "sonner";
import { useT } from "@/components/ui-language-provider";
import { botDifficultyFromDisplayName } from "@/lib/bot";
import {
  isMatchScoreState,
  planBotMatchResume,
  scoreStateToStorePatch,
} from "@/lib/match-score-state";
import {
  FRESH_ROUND_TIMER_STATE,
  getRoundTimeRemainingSec,
} from "@/lib/match-timer";
import { determineWinner } from "@/lib/scoring";
import { createClient } from "@/utils/supabase/client";
import { useGameStore, useGameStoreHydrated } from "@/store/useGameStore";
import type { PublicQuestion } from "@/types/database.types";

type MatchHydratorProps = {
  sessionId: string;
  opponent: {
    id: string;
    isGhost: boolean;
    displayName: string;
  } | null;
  playlist: PublicQuestion[];
};

export function MatchHydrator({
  sessionId,
  opponent,
  playlist,
}: MatchHydratorProps) {
  const t = useT();
  const hydrated = useGameStoreHydrated();
  const startMatch = useGameStore((state) => state.startMatch);
  const setupSessionRef = useRef<string | null>(null);

  useEffect(() => {
    if (!hydrated || !opponent || playlist.length === 0) {
      return;
    }

    if (setupSessionRef.current === sessionId) {
      return;
    }

    // PvP match: only set identity. useServerMatchSync owns round state.
    if (!opponent.isGhost) {
      setupSessionRef.current = sessionId;
      useGameStore.setState({
        gameSessionId: sessionId,
        opponent,
        isBotMatch: false,
        botDifficulty: null,
      });
      return;
    }

    // Bot match: load score_state first, then apply one atomic store update so
    // the game loop never briefly starts round 0 before resuming mid-match.
    let cancelled = false;

    const setupBotMatch = async () => {
      const state = useGameStore.getState();
      const alreadyRunningThisSession =
        state.gameSessionId === sessionId &&
        state.playlist.length > 0 &&
        (state.roundPhase === "playing" ||
          state.roundPhase === "topic_reveal" ||
          state.roundPhase === "round_result" ||
          state.roundReviews.length > 0);

      if (alreadyRunningThisSession) {
        setupSessionRef.current = sessionId;
        return;
      }

      const preservedDifficulty =
        state.gameSessionId === sessionId ? state.botDifficulty : null;
      const botDifficulty =
        preservedDifficulty ??
        botDifficultyFromDisplayName(opponent.displayName);

      // A failed read must not look like "no score yet": that would restart a
      // resumed match from question 1. Retry, then tell the player.
      const supabase = createClient();
      let session: { score_state: unknown } | null = null;
      for (let attempt = 0; ; attempt++) {
        const { data, error } = await supabase
          .from("game_sessions")
          .select("score_state")
          .eq("id", sessionId)
          .maybeSingle();
        if (cancelled) {
          return;
        }
        if (!error) {
          session = data;
          break;
        }
        if (attempt === 2) {
          console.error("Bot match score_state read failed", error);
          toast.error(
            t("Your match could not be loaded. Check your connection and reload this page.")
          );
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, 1000 * (attempt + 1)));
        if (cancelled) {
          return;
        }
      }

      setupSessionRef.current = sessionId;

      const score = isMatchScoreState(session?.score_state)
        ? session.score_state
        : null;

      const plan = planBotMatchResume(score, playlist.length);

      if (!score || plan.kind === "fresh") {
        startMatch({
          gameSessionId: sessionId,
          opponent,
          playlist,
          botDifficulty,
        });
        return;
      }

      const patch = scoreStateToStorePatch(score);

      if (plan.kind === "finished") {
        useGameStore.setState({
          gameSessionId: sessionId,
          opponent,
          playlist,
          isBotMatch: true,
          botDifficulty,
          ...patch,
          status: "finished",
          roundPhase: "match_finished",
          matchWinner: determineWinner(
            score.playerAScore,
            score.playerBScore
          ),
          currentQuestionIndex: Math.max(0, score.resolvedThroughIndex),
          playerAAnswer: null,
          playerBAnswer: null,
          roundStartedAt: null,
          ...FRESH_ROUND_TIMER_STATE,
          matchSaved: false,
          tiebreakerQuestion: null,
        });
        return;
      }

      // Refreshed mid-question (question 1 included): keep the original
      // clock running.
      const clock = plan.kind === "resume" ? plan.clock : null;
      const roundState = clock
        ? {
            roundPhase: "playing" as const,
            roundStartedAt: clock.startedAt,
            timeRemaining: getRoundTimeRemainingSec(clock.startedAt),
          }
        : {
            roundPhase: plan.kind === "advance" ? "round_result" as const : "topic_reveal" as const,
            roundStartedAt: null,
            ...FRESH_ROUND_TIMER_STATE,
          };

      useGameStore.setState({
        gameSessionId: sessionId,
        status: "playing",
        opponent,
        playlist,
        isBotMatch: true,
        botDifficulty,
        ...patch,
        currentQuestionIndex: plan.questionIndex,
        ...roundState,
        playerAAnswer: (() => {
          if (plan.kind !== "advance") return null;
          const last = score.roundReviews.at(-1);
          return {
            answer: last?.byRole?.a.selectedAnswer ?? last?.selectedAnswer ?? null,
            responseTimeMs: null,
          };
        })(),
        playerBAnswer: (() => {
          if (plan.kind !== "advance") return null;
          const byRole = score.roundReviews.at(-1)?.byRole;
          return byRole
            ? { answer: byRole.b.selectedAnswer, responseTimeMs: null }
            : null;
        })(),
        matchWinner: null,
        matchSaved: false,
        tiebreakerQuestion: null,
      });
    };

    void setupBotMatch();

    return () => {
      cancelled = true;
    };
  }, [hydrated, opponent, playlist, sessionId, startMatch, t]);

  return null;
}
