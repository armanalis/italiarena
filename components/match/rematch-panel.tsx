"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Loader2, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { offerRematch, type RematchState } from "@/app/(app)/matchmaking/actions";
import { Button } from "@/components/ui/button";
import { armMatchmakingAutosearch } from "@/lib/matchmaking-intent";
import { createClient } from "@/utils/supabase/client";
import { useT } from "@/components/ui-language-provider";

/** KEEP IN SYNC with the 6-second window in the rematch_poll database function. */
const CHECK_IN_MS = 2_000;
/** Failed check-ins in a row before the player is told (keeps trying). */
const FAILS_BEFORE_TOAST = 3;

/**
 * End of a live match, like chess.com: either player offers a rematch and it
 * starts once both have. Nobody has to decline; leaving is enough.
 */
export function RematchPanel({
  sessionId,
  opponentName,
  onLeave,
}: {
  sessionId: string;
  opponentName: string;
  /** Clears the finished match before navigating away. */
  onLeave: () => void;
}) {
  const router = useRouter();
  const t = useT();
  const [supabase] = useState(createClient);
  // Null until the first check-in, or while a rematch is not available.
  const [state, setState] = useState<RematchState | null>(null);
  const [pending, setPending] = useState(false);
  const busy = useRef(false);
  // After a failed start, wait for a click instead of retrying every check-in.
  const failed = useRef(false);

  const offer = useCallback(async () => {
    if (busy.current) {
      return;
    }
    busy.current = true;
    setPending(true);
    const result = await offerRematch(sessionId);
    if (result.success && result.sessionId) {
      // Stays busy: we are on our way into the rematch.
      onLeave();
      router.push(`/match/${result.sessionId}`);
      return;
    }
    busy.current = false;
    setPending(false);
    if (!result.success) {
      failed.current = true;
      toast.error(t(result.error));
    } else {
      setState((current) => current && { ...current, offered: true });
    }
  }, [onLeave, router, sessionId, t]);

  // Checking in keeps our offer alive and shows the other player's.
  useEffect(() => {
    let stopped = false;
    let fails = 0;
    async function checkIn() {
      const { data, error } = await supabase.rpc("rematch_poll", {
        p_session_id: sessionId,
        p_offer: false,
      });
      if (stopped) {
        return;
      }
      if (error) {
        fails += 1;
        if (fails === FAILS_BEFORE_TOAST) {
          toast.error(t("Cannot reach the server. Check your connection; still trying…"), { id: "rematch-poll" });
        }
        return;
      }
      if (fails >= FAILS_BEFORE_TOAST) {
        toast.dismiss("rematch-poll");
      }
      fails = 0;
      if (!data) {
        return;
      }
      const next = data as RematchState;
      setState(next);
      // Both are in, or the other screen already started it: go.
      if ((next.session_id || next.both) && !failed.current) {
        void offer();
      }
    }
    void checkIn();
    const timer = window.setInterval(() => void checkIn(), CHECK_IN_MS);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [offer, sessionId, supabase, t]);

  const note = state?.they_left
    ? t("{name} has left.", { name: opponentName })
    : state?.offered
      ? t("Rematch offered. Waiting for {name}…", { name: opponentName })
      : state?.they_offered
        ? t("{name} wants a rematch!", { name: opponentName })
        : null;

  return (
    <div className="flex w-full max-w-xl flex-col items-center gap-3 border-t border-border/60 pt-6">
      <p role="status" aria-live="polite" className="min-h-5 text-center text-sm font-medium">
        {note}
      </p>
      <div className="flex w-full flex-col gap-3 sm:flex-row sm:justify-center">
        <Button
          type="button"
          className="min-h-11 w-full sm:w-auto"
          disabled={!state || state.offered || state.they_left || pending}
          onClick={() => {
            failed.current = false;
            void offer();
          }}
        >
          {pending || state?.offered ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <RotateCcw className="size-4" />
          )}
          {state?.they_offered && !state.offered ? t("Accept rematch") : t("Rematch")}
        </Button>
        <Button asChild variant="outline" className="min-h-11 w-full sm:w-auto">
          <Link
            href="/matchmaking"
            onClick={() => {
              armMatchmakingAutosearch();
              onLeave();
            }}
          >
            {t("Find someone else")}
          </Link>
        </Button>
        <Button asChild variant="ghost" className="min-h-11 w-full sm:w-auto">
          <Link href="/" onClick={onLeave}>
            {t("Back to the Arena")}
          </Link>
        </Button>
      </div>
    </div>
  );
}
