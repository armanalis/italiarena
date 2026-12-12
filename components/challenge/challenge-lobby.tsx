"use client";

import { useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Loader2, Share2, Swords } from "lucide-react";
import { toast } from "sonner";
import { copyText } from "@/lib/utils";
import {
  cancelMatchSearch,
  joinChallenge,
} from "@/app/(app)/matchmaking/actions";
import { Button } from "@/components/ui/button";
import { createClient } from "@/utils/supabase/client";
import { useT } from "@/components/ui-language-provider";

type ChallengeLobbyProps = {
  sessionId: string;
  expiresAt: number;
  link: string;
  /** Six digits a friend can type on their Play page; null if not available. */
  code: string | null;
  state: "host" | "guest" | "not_for_you" | "closed";
  hostName: string | null;
  language: string | null;
  level: string | null;
};

/** How often the host checks whether the friend has joined. */
const JOIN_POLL_MS = 3_000;
/** Failed checks in a row before the host is told (keeps trying). */
const FAILS_BEFORE_TOAST = 3;

export function ChallengeLobby({ sessionId, expiresAt, link, code, state: initialState, hostName, language, level }: ChallengeLobbyProps) {
  const router = useRouter();
  const t = useT();
  const [isPending, startTransition] = useTransition();
  const [copied, setCopied] = useState<"link" | "code" | null>(null);
  const [closed, setClosed] = useState(false);
  const state = closed ? "closed" : initialState;

  useEffect(() => {
    if (state !== "host" && state !== "guest") return;
    const expiry = window.setTimeout(() => {
      setClosed(true);
      // A friend may have joined since the last poll, just before expiry.
      // The page still redirects participants of an active match.
      if (state === "host") router.refresh();
    }, Math.max(0, expiresAt - Date.now()));
    return () => window.clearTimeout(expiry);
  }, [expiresAt, router, state]);

  // Host: go to the match as soon as the friend joins.
  useEffect(() => {
    if (state !== "host") {
      return;
    }

    const supabase = createClient();
    let fails = 0;
    let stopped = false;
    let timer = window.setTimeout(poll, JOIN_POLL_MS);
    async function poll() {
      const { data, error } = await supabase
        .from("game_sessions")
        .select("status")
        .eq("id", sessionId)
        .maybeSingle();
      if (stopped) return;
      if (error) {
        fails += 1;
        if (fails === FAILS_BEFORE_TOAST) {
          toast.error(t("Cannot reach the server. Check your connection; still trying…"), { id: "challenge-poll" });
        }
      } else {
        if (fails >= FAILS_BEFORE_TOAST) {
          toast.dismiss("challenge-poll");
        }
        fails = 0;
        if (data?.status === "active") {
          router.replace(`/match/${sessionId}`);
          return;
        }
        if (data?.status !== "waiting") {
          setClosed(true);
          return;
        }
      }
      timer = window.setTimeout(poll, JOIN_POLL_MS);
    }

    return () => {
      stopped = true;
      window.clearTimeout(timer);
      if (fails >= FAILS_BEFORE_TOAST) toast.dismiss("challenge-poll");
    };
  }, [router, sessionId, state, t]);

  async function copy(what: "link" | "code") {
    // In-app browsers (LinkedIn, Instagram) often block the clipboard.
    if (!(await copyText(what === "code" && code ? code : link))) {
      toast.error(t("Could not copy. Your browser blocked it: copy the text by hand."));
      return;
    }
    setCopied(what);
    window.setTimeout(() => setCopied(null), 2_000);
  }

  async function shareLink() {
    if (!navigator.share) {
      await copy("link");
      return;
    }
    try {
      await navigator.share({
        title: t("Italiarena challenge"),
        text: code
          ? t("Play a {language} quiz match with me! Open the link, or enter code {code} on the Play page:", {
              language: language ? t(language) : "",
              code,
            })
          : t("Play a {language} quiz match with me:", { language: language ? t(language) : "" }),
        url: link,
      });
    } catch {
      // Closing the share sheet is not an error.
    }
  }

  function cancel() {
    startTransition(async () => {
      const result = await cancelMatchSearch(sessionId);
      if (!result.success) {
        toast.error(t(result.error));
        return;
      }
      router.replace(result.status === "active" ? `/match/${sessionId}` : "/");
    });
  }

  function join() {
    startTransition(async () => {
      const result = await joinChallenge(sessionId);
      if (result.success) {
        router.replace(`/match/${result.sessionId}`);
      } else {
        toast.error(t(result.error));
        router.refresh();
      }
    });
  }

  return (
    <main className="flex flex-1 items-center justify-center p-4 sm:p-8">
      <div className="glass-panel w-full max-w-md space-y-6 p-6 text-center sm:p-8">
        <div className="mx-auto flex size-14 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Swords className="size-7" />
        </div>

        {state === "host" && (
          <>
            <div className="space-y-1">
              <h1 className="text-xl font-bold tracking-tight">{t("Challenge a friend")}</h1>
              <p className="text-sm text-muted-foreground">
                {code
                  ? t("Send this link to a friend, or tell them the code to enter on their Play page.")
                  : t("Send this link to a friend.")}{" "}
                {level
                  ? t("The match starts as soon as they join (level {level}). It works for 1 hour.", { level })
                  : t("The match starts as soon as they join. It works for 1 hour.")}
              </p>
            </div>
            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 p-2 text-left">
              <span className="min-w-0 flex-1 truncate px-2 text-sm">{link}</span>
              <Button type="button" size="sm" variant="secondary" onClick={() => copy("link")}>
                {copied === "link" ? <Check className="size-4" /> : <Copy className="size-4" />}
                {copied === "link" ? t("Copied") : t("Copy")}
              </Button>
            </div>
            {code && (
              <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/40 p-2 text-left">
                <span className="flex-1 px-2">
                  <span className="block text-xs text-muted-foreground">{t("Code")}</span>
                  <span className="font-mono text-2xl font-bold tracking-[0.25em]">{code}</span>
                </span>
                <Button type="button" size="sm" variant="secondary" onClick={() => copy("code")}>
                  {copied === "code" ? <Check className="size-4" /> : <Copy className="size-4" />}
                  {copied === "code" ? t("Copied") : t("Copy")}
                </Button>
              </div>
            )}
            <Button type="button" className="min-h-11 w-full" onClick={shareLink}>
              <Share2 className="size-4" />
              {t("Share link")}
            </Button>
            <p className="flex items-center justify-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" />
              {t("Waiting for your friend to join…")}
            </p>
            <Button type="button" variant="ghost" onClick={cancel} disabled={isPending}>
              {t("Cancel challenge")}
            </Button>
          </>
        )}

        {state === "guest" && (
          <>
            <div className="space-y-1">
              <h1 className="text-xl font-bold tracking-tight">
                {t("{name} challenged you", { name: hostName ?? t("A player") })}
              </h1>
              <p className="text-sm text-muted-foreground">
                {language && level
                  ? t("A 10-question {language} match at level {level}. Ready?", { language: t(language), level })
                  : t("A 10-question match. Ready?")}
              </p>
            </div>
            <Button type="button" className="min-h-11 w-full" onClick={join} disabled={isPending}>
              {isPending ? <Loader2 className="size-4 animate-spin" /> : <Swords className="size-4" />}
              {t("Play")}
            </Button>
          </>
        )}

        {(state === "not_for_you" || state === "closed") && (
          <>
            <div className="space-y-1">
              <h1 className="text-xl font-bold tracking-tight">
                {state === "not_for_you" ? t("This challenge is for someone else") : t("Challenge not available")}
              </h1>
              <p className="text-sm text-muted-foreground">
                {state === "not_for_you"
                  ? t("It was sent to another player.")
                  : t("It has already started, was cancelled, or expired.")}
              </p>
            </div>
            <Button asChild variant="outline" className="min-h-11 w-full">
              <Link href="/">{t("Back to the Arena")}</Link>
            </Button>
          </>
        )}
      </div>
    </main>
  );
}
