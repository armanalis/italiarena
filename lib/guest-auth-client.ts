import { createClient } from "@/utils/supabase/client";

type GuestAuthResult = { ok: true } | { ok: false; error: string };

/**
 * Anonymous sign-in, nothing else: a disposable e-mail sign-up as a fallback
 * can never work while e-mail confirmation is on (it only mailed a fake address).
 */
export async function signInGuestOnClient(): Promise<GuestAuthResult> {
  const { data, error } = await createClient().auth.signInAnonymously();

  if (!error && data.session) {
    return { ok: true };
  }

  console.error(`[guest] anonymous sign-in failed: ${error?.message ?? "no session"}`);
  return {
    ok: false,
    // 429: Supabase's per-IP hourly limit on anonymous sign-ins.
    error:
      error?.status === 429
        ? "Too many guests from this network right now. Try again in a few minutes, or sign up."
        : "Could not start a guest session. Try again.",
  };
}
