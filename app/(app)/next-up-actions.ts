"use server";

import { getCurrentUserProfile } from "@/lib/auth";
import { hasArticleGame, hasIndefiniteGame } from "@/lib/articles";
import type { GameStreak } from "@/lib/push";
import { createClient } from "@/utils/supabase/server";

export type NextUpGame = GameStreak["game"];

/** The first game in the Arena's order not played today (besides the one just finished), with its streak. */
export async function getNextUp(current: NextUpGame | null): Promise<{ game: NextUpGame; language: string; streak: number } | null> {
  const profile = await getCurrentUserProfile();
  const language = profile?.target_language;
  if (!language) return null;
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("get_my_streaks");
  if (error) {
    // Next up still works without streaks; it just shows none.
    console.error("get_my_streaks failed", error);
  }
  const rows = new Map(((data as GameStreak[] | null) ?? []).map((row) => [row.game, row]));
  // Every language has prepositions; articles and un·uno·una only some.
  const order: NextUpGame[] = [
    "arena",
    "wordle",
    "passaparola",
    ...(hasArticleGame(language) ? (["articles"] as const) : []),
    ...(hasIndefiniteGame(language) ? (["indefinite"] as const) : []),
    "prepositions",
  ];
  const game = order.find((name) => name !== current && !rows.get(name)?.played_today);
  return game ? { game, language, streak: rows.get(game)?.streak ?? 0 } : null;
}
