/** Login and sign-up page. */
import { redirect } from "next/navigation";
import Link from "next/link";
import { AuroraCanvas } from "@/components/aurora-canvas";
import { LoginForm } from "@/components/auth/login-form";
import { LegalFooter } from "@/components/legal/privacy-policy";
import { getPostAuthPath } from "@/lib/auth";
import { isEmailVerifiedUser, isGuestAuthUser } from "@/lib/guest-auth";
import { getProductionSiteUrl } from "@/lib/site-url";
import { createClient } from "@/utils/supabase/server";
import { getT, getUiLanguage } from "@/lib/i18n-server";

const loginErrors: Record<string, string> = {
  auth_callback_failed: `Google sign-in did not complete. In Supabase → Authentication → URL configuration, set Site URL to ${getProductionSiteUrl()}, add ${getProductionSiteUrl()}/auth/callback and ${getProductionSiteUrl()}/auth/confirm to Redirect URLs, and remove any old language-quiz-one.vercel.app entries. Then try again. You can still sign in with email or username.`,
  auth_confirm_failed:
    "Email confirmation did not complete. The link may be invalid or already used. Sign up again to receive a new verification email, or try signing in if your account is already confirmed.",
  auth_confirm_expired:
    "That confirmation link has expired or was already used. Use “Resend verification email” on the sign-in form to get a fresh link.",
  auth_session_expired:
    "That sign-in link was already used or expired. Close any extra tabs and try again.",
  reset_link_expired:
    "Your reset link has expired or was already used. On this page, tap “Forgot password?”, enter your email, and open the newest email link (use it only once).",
  email_not_verified:
    "Please verify your email before signing in. Check your inbox or use \"Resend verification email\" below.",
};

const loginSuccess: Record<string, string> = {
  password_reset:
    "Your password was updated. Sign in with your new password to confirm the change.",
};

type LoginPageProps = {
  searchParams: Promise<{
    error?: string;
    mode?: string;
    success?: string;
  }>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const supabase = await createClient();
  let guestSignup = false;

  // After password reset, always stay on sign-in (never auto-route to dashboard).
  if (params.success === "password_reset") {
    await supabase.auth.signOut({ scope: "global" });
  } else {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    guestSignup = params.mode === "signup" && !!user && isGuestAuthUser(user);
    if (user && isEmailVerifiedUser(user) && !guestSignup) {
      redirect(await getPostAuthPath());
    }
  }

  const [t, { language: uiLanguage }] = await Promise.all([getT(), getUiLanguage()]);
  const authError = params.error ? loginErrors[params.error] ?? null : null;
  const authSuccess = params.success ? loginSuccess[params.success] ?? null : null;
  const initialMode =
    params.success === "password_reset"
      ? "signin"
      : params.mode === "signup"
        ? "signup"
        : "signin";

  return (
    <AuroraCanvas>
      <main className="mx-auto w-full max-w-[420px] px-4 pb-[max(3rem,env(safe-area-inset-bottom,0px))] pt-6 sm:px-6 sm:pb-12 sm:pt-8">
        <Link
          href="/"
          className="mb-6 inline-flex text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          ← {t("Back to home")}
        </Link>

        <div className="space-y-4">
          {authError && (
            <div
              className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive"
              role="alert"
            >
              {params.error === "auth_callback_failed" ? authError : t(authError)}
            </div>
          )}
          {authSuccess && (
            <div
              className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-600 dark:text-emerald-400"
              role="status"
            >
              {t(authSuccess)}
            </div>
          )}
          {/* Keyed so client navigation between ?mode=signup and sign-in swaps the form */}
          <LoginForm key={initialMode} initialMode={initialMode} guestSignup={guestSignup} />
        </div>
        <LegalFooter locale={uiLanguage} className="mt-8" />
      </main>
    </AuroraCanvas>
  );
}
