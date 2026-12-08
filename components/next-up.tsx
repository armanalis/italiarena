/** "Next up" after a game: the next one not played today, one tap away. Nothing once all are done. */
"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowRight, Flame } from "lucide-react";
import { getNextUp, type NextUpGame } from "@/app/(app)/next-up-actions";
import { useT } from "@/components/ui-language-provider";
import { MatchmakingStartLink } from "@/components/matchmaking/matchmaking-start-link";
import { ARTICLE_GAME_NAME, INDEFINITE_GAME_NAME, type ArticleLanguage } from "@/lib/articles";
import type { TargetLanguage } from "@/lib/constants";
import { PREPOSITION_GAME_NAME } from "@/lib/prepositions";
import { cn } from "@/lib/utils";

// Titles and hints are the Arena tiles' texts, so they are already translated.
const GAMES: Record<NextUpGame, { href: string; hint: string; title: (language: string) => string }> = {
  arena: { href: "/matchmaking", hint: "Live 1v1 at your level.", title: () => "Arena Duel" },
  wordle: { href: "/wordle", hint: "Not played yet", title: () => "Wordle" },
  passaparola: { href: "/word-wheel", hint: "Not played yet · 5 min", title: () => "Word Wheel" },
  articles: {
    href: "/articles",
    hint: "Not played yet · 60 s",
    title: (language) => ARTICLE_GAME_NAME[language as ArticleLanguage],
  },
  indefinite: { href: "/indefinite-articles", hint: "Not played yet · 60 s", title: () => INDEFINITE_GAME_NAME },
  prepositions: {
    href: "/prepositions",
    hint: "Not played yet · 90 s",
    title: (language) => PREPOSITION_GAME_NAME[language as TargetLanguage],
  },
};

/** `current`: null for a game without a streak (Picture Duel). */
export function NextUp({ current, onLeave, className }: { current: NextUpGame | null; onLeave?: () => void; className?: string }) {
  const t = useT();
  const [next, setNext] = useState<Awaited<ReturnType<typeof getNextUp>>>(null);
  useEffect(() => {
    let cancelled = false;
    // Best effort: a failed load just leaves the card out.
    getNextUp(current).then(
      (value) => !cancelled && setNext(value),
      () => {}
    );
    return () => {
      cancelled = true;
    };
  }, [current]);

  if (!next) return null;
  const game = GAMES[next.game];
  const NextLink = next.game === "arena" ? MatchmakingStartLink : Link;
  return (
    <NextLink
      href={game.href}
      onClick={onLeave}
      className={cn(
        "flex w-full max-w-xl items-center gap-3 rounded-2xl border border-primary/30 bg-primary/5 px-4 py-3 text-left transition-colors hover:bg-primary/10",
        className
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-xs font-semibold uppercase tracking-wide text-primary">{t("Next up")}</span>
        <span className="block font-semibold">
          {t(game.title(next.language))}
          {next.streak > 0 && (
            <span className="ml-1.5 inline-flex items-center gap-0.5 text-xs text-orange-500">
              <Flame className="size-3" aria-hidden />
              {t("{n}-day streak", { n: next.streak })}
            </span>
          )}
        </span>
        <span className="block truncate text-xs text-muted-foreground">{t(game.hint)}</span>
      </span>
      <ArrowRight className="size-5 shrink-0 text-primary" aria-hidden />
    </NextLink>
  );
}
