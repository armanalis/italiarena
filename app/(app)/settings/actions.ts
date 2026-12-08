"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { recordMatchMistakes } from "@/app/(app)/stats/actions";
import { getAuthUserId, getCurrentUserProfile, isGuestUser } from "@/lib/auth";
import {
  cachedDashboardQuery,
  dashboardTag,
  revalidateLeaderboard,
  revalidateUserDashboard,
} from "@/lib/dashboard-cache";
import { createClient } from "@/utils/supabase/server";
import {
  isUiLanguage,
  QUESTION_LANGUAGE_COOKIE,
  UI_LANGUAGE_COOKIE,
  UI_LANGUAGE_MAX_AGE,
  type UiLanguage,
} from "@/lib/i18n";
import {
  DEFAULT_LANGUAGE,
  isProficiencyLevel,
  isTargetLanguage,
  type ProficiencyLevel,
  type TargetLanguage,
} from "@/lib/constants";
import type { MatchHistoryEntry } from "@/lib/types";
import {
  isUsernameTaken,
  normalizeUsername,
  validateUsername,
} from "@/lib/username";
import {
  isSamePasswordError,
  SAME_PASSWORD_MESSAGE,
  validateNewPassword,
} from "@/lib/password-rules";
import { mapUsernameSaveError, USERNAME_TAKEN_MESSAGE } from "@/lib/username-errors";
import type { CorrectAnswer, PlayerStats } from "@/types/database.types";

export type SettingsActionResult =
  | { success: true; redirectTo?: string }
  | { success: false; error: string };

export async function getSettingsData() {
  const profile = await getCurrentUserProfile();

  if (!profile) {
    redirect("/login");
  }

  const language = profile.target_language ?? DEFAULT_LANGUAGE;
  return cachedDashboardQuery(
    // v2: adds showDailyResults; never serve a copy cached before it existed.
    ["settings-data-v2", profile.id, language],
    dashboardTag(profile.id, "settings"),
    async () => {
      const supabase = await createClient();
      const { data: recentMatches, error: matchesError } = await supabase
        .from("match_history")
        .select("*")
        .eq("user_id", profile.id)
        .eq("language", language)
        .order("played_at", { ascending: false })
        .limit(10);
      // Throw, never cache a fallback: a failed privacy read would show the
      // toggles as "visible" even when the player turned them off.
      if (matchesError) throw new Error(matchesError.message);
      const { data: privacy, error: privacyError } = await supabase
        .from("users")
        .select("show_last_seen, show_daily_results")
        .eq("id", profile.id)
        .maybeSingle();
      if (privacyError) throw new Error(privacyError.message);

      return {
        profile,
        recentMatches: (recentMatches ?? []) as MatchHistoryEntry[],
        showLastSeen: privacy?.show_last_seen ?? true,
        showDailyResults: privacy?.show_daily_results ?? true,
        languageLevels: await readLanguageLevels(profile.id),
      };
    }
  );
}

export async function updateLearningProfile(formData: FormData): Promise<SettingsActionResult> {
  const targetLanguage = String(formData.get("target_language") ?? "");
  const proficiencyLevel = String(formData.get("proficiency_level") ?? "");
  const displayName = normalizeUsername(String(formData.get("display_name") ?? ""));

  if (!isTargetLanguage(targetLanguage)) {
    return { success: false, error: "Choose a language." };
  }

  if (!isProficiencyLevel(proficiencyLevel)) {
    return { success: false, error: "Choose a valid proficiency level." };
  }

  if (!displayName) {
    return { success: false, error: "Username is required." };
  }

  const usernameError = validateUsername(displayName);
  if (usernameError) {
    return { success: false, error: usernameError };
  }

  const profile = await getCurrentUserProfile();

  if (!profile) {
    return { success: false, error: "Not authenticated." };
  }

  if (isGuestUser(profile)) {
    return {
      success: false,
      error: "Guest accounts cannot change their profile. Sign up for a full account.",
    };
  }

  if (await isUsernameTaken(displayName, profile.id)) {
    return { success: false, error: USERNAME_TAKEN_MESSAGE };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("users")
    .update({
      target_language: targetLanguage,
      proficiency_level: proficiencyLevel,
      display_name: displayName,
    })
    .eq("id", profile.id);

  if (error) {
    return { success: false, error: mapUsernameSaveError(error) };
  }

  revalidatePath("/settings");
  revalidatePath("/");
  revalidateUserDashboard(profile.id);
  revalidateLeaderboard();
  return { success: true };
}

/**
 * The level the player last used in each language (users.language_levels,
 * kept by a trigger). Empty until multi-language-1-profile-2026-11.sql runs.
 */
async function readLanguageLevels(
  userId: string
): Promise<Partial<Record<TargetLanguage, ProficiencyLevel>>> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("users")
    .select("language_levels")
    .eq("id", userId)
    .maybeSingle();
  if (error) throw new Error(error.message);
  return (data?.language_levels as Partial<Record<TargetLanguage, ProficiencyLevel>> | null) ?? {};
}

export type SwitchLanguageResult = SettingsActionResult | { success: false; needsLevel: true };

/**
 * Makes `language` the one being played, at `level` or else the level last
 * used in it. With neither, nothing changes and the caller asks for a level.
 * Guests may switch too: it changes what they play, not their account.
 */
export async function switchLanguage(
  language: string,
  level?: string
): Promise<SwitchLanguageResult> {
  if (!isTargetLanguage(language)) {
    return { success: false, error: "Choose a language." };
  }
  if (level !== undefined && !isProficiencyLevel(level)) {
    return { success: false, error: "Choose a valid proficiency level." };
  }

  const userId = await getAuthUserId();
  if (!userId) {
    return { success: false, error: "Not authenticated." };
  }

  // A failed read just asks the player for the level, which is safe.
  const levels = await readLanguageLevels(userId).catch((error) => {
    console.error("language_levels read failed", error);
    return {} as Awaited<ReturnType<typeof readLanguageLevels>>;
  });
  const proficiencyLevel = level ?? levels[language];
  if (!proficiencyLevel) {
    return { success: false, needsLevel: true };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("users")
    .update({ target_language: language, proficiency_level: proficiencyLevel })
    .eq("id", userId);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/", "layout");
  revalidateUserDashboard(userId);
  return { success: true };
}

export async function updateGameplayPreferences(
  soundEnabled: boolean,
  hapticsEnabled: boolean
): Promise<SettingsActionResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Not authenticated." };
  }

  const { error } = await supabase
    .from("users")
    .update({
      sound_enabled: soundEnabled,
      haptics_enabled: hapticsEnabled,
    })
    .eq("id", user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/settings");
  revalidateUserDashboard(user.id);
  return { success: true };
}

/** The app language: this device keeps it in a cookie, the account for new devices and reminders. */
export async function setUiLanguage(language: UiLanguage): Promise<SettingsActionResult> {
  if (!isUiLanguage(language)) {
    return { success: false, error: "Could not change the language. Try again." };
  }
  const userId = await getAuthUserId();
  if (userId) {
    const { error } = await (await createClient()).from("users").update({ ui_language: language }).eq("id", userId);
    if (error) {
      return { success: false, error: "Could not change the language. Try again." };
    }
  }
  (await cookies()).set(UI_LANGUAGE_COOKIE, language, { path: "/", maxAge: UI_LANGUAGE_MAX_AGE, sameSite: "lax" });
  // Every page was drawn in the old language.
  revalidatePath("/", "layout");
  return { success: true };
}

/** Arena questions in the language being learned (where the bank has them), on this device. */
export async function setTargetOnlyQuestions(targetOnly: boolean): Promise<SettingsActionResult> {
  if (typeof targetOnly !== "boolean") {
    return { success: false, error: "Unknown setting." };
  }
  const jar = await cookies();
  if (targetOnly) {
    jar.set(QUESTION_LANGUAGE_COOKIE, "target", { path: "/", maxAge: UI_LANGUAGE_MAX_AGE, sameSite: "lax" });
  } else {
    jar.delete(QUESTION_LANGUAGE_COOKIE);
  }
  // Mistakes and recent matches were drawn with the other texts.
  revalidatePath("/", "layout");
  return { success: true };
}

/** What friends may see: last seen, and today's game results (get_friends_today). */
export async function updateFriendPrivacy(
  setting: "show_last_seen" | "show_daily_results",
  value: boolean
): Promise<SettingsActionResult> {
  // A server action is a public endpoint: only these two switches, only true/false.
  if ((setting !== "show_last_seen" && setting !== "show_daily_results") || typeof value !== "boolean") {
    return { success: false, error: "Unknown setting." };
  }
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Not authenticated." };
  }

  const { error } = await supabase
    .from("users")
    .update({ [setting]: value })
    .eq("id", user.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/settings");
  revalidateUserDashboard(user.id);
  return { success: true };
}

export async function updateDailyReminderPreferences(options: {
  enabled?: boolean;
  hour?: number;
  timezone?: string;
}): Promise<SettingsActionResult> {
  const profile = await getCurrentUserProfile();

  if (!profile) {
    return { success: false, error: "Not authenticated." };
  }

  if (isGuestUser(profile)) {
    return {
      success: false,
      error: "Guest accounts cannot enable notifications. Sign up for a full account.",
    };
  }

  const updates: {
    daily_reminder_enabled?: boolean;
    daily_reminder_hour?: number;
    timezone?: string;
  } = {};

  if (typeof options.enabled === "boolean") {
    updates.daily_reminder_enabled = options.enabled;
  }

  if (
    typeof options.hour === "number" &&
    Number.isInteger(options.hour) &&
    options.hour >= 0 &&
    options.hour <= 23
  ) {
    updates.daily_reminder_hour = options.hour;
  } else if (options.hour !== undefined) {
    return { success: false, error: "Choose a valid reminder hour." };
  }

  if (typeof options.timezone === "string" && options.timezone.trim()) {
    try {
      Intl.DateTimeFormat(undefined, { timeZone: options.timezone });
      updates.timezone = options.timezone;
    } catch {
      return { success: false, error: "Could not save your timezone." };
    }
  }

  if (Object.keys(updates).length === 0) {
    return { success: false, error: "Nothing to update." };
  }

  const supabase = await createClient();
  const { error } = await supabase
    .from("users")
    .update(updates)
    .eq("id", profile.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/settings");
  revalidateUserDashboard(profile.id);
  return { success: true };
}

export async function changePassword(formData: FormData): Promise<SettingsActionResult> {
  const currentPassword = String(formData.get("current_password") ?? "");
  const newPassword = String(formData.get("new_password") ?? "");
  const confirmPassword = String(formData.get("confirm_password") ?? "");

  if (!currentPassword || !newPassword || !confirmPassword) {
    return { success: false, error: "All password fields are required." };
  }

  const rules = validateNewPassword(newPassword, confirmPassword);
  if (!rules.ok) {
    return { success: false, error: rules.error };
  }

  if (newPassword === currentPassword) {
    return {
      success: false,
      error: SAME_PASSWORD_MESSAGE,
    };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user?.email) {
    return { success: false, error: "Not authenticated." };
  }

  const profile = await getCurrentUserProfile();
  if (!profile || isGuestUser(profile)) {
    return {
      success: false,
      error: "Guest accounts cannot change their password. Sign up for a full account.",
    };
  }

  const { error: verifyError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: currentPassword,
  });

  if (verifyError) {
    return { success: false, error: "Current password is incorrect." };
  }

  const { error } = await supabase.auth.updateUser({ password: newPassword });

  if (error) {
    if (isSamePasswordError(error.message)) {
      return { success: false, error: SAME_PASSWORD_MESSAGE };
    }
    return { success: false, error: error.message };
  }

  return { success: true };
}

export async function deleteAccount(formData: FormData): Promise<SettingsActionResult> {
  const confirmation = String(formData.get("confirmation") ?? "").trim();

  if (confirmation !== "DELETE") {
    return { success: false, error: 'Type DELETE to confirm account removal.' };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Not authenticated." };
  }

  const { error } = await supabase.rpc("delete_own_account");

  if (error) {
    return { success: false, error: error.message };
  }

  await supabase.auth.signOut();
  return { success: true, redirectTo: "/login" };
}

/** Stats for the language being played now; each language keeps its own. */
export async function getPlayerStatistics(): Promise<PlayerStats | null> {
  const profile = await getCurrentUserProfile();

  if (!profile) {
    return null;
  }

  const userId = profile.id;
  const language = profile.target_language ?? DEFAULT_LANGUAGE;
  return cachedDashboardQuery(
    ["player-stats", userId, language],
    dashboardTag(userId, "statistics"),
    async () => {
      const supabase = await createClient();
      const { data, error } = await supabase
        .from("player_stats")
        .select("*")
        .eq("user_id", userId)
        .eq("language", language)
        .maybeSingle();
      // Throw, never cache "no stats yet" for a failed read.
      if (error) throw new Error(error.message);

      return data as PlayerStats | null;
    }
  );
}

/** A forfeit or an article Sprint is recorded by the database, so nothing else clears these caches. */
export async function refreshDashboardAfterMatch(): Promise<void> {
  const userId = await getAuthUserId();
  if (userId) {
    revalidateUserDashboard(userId);
    revalidateLeaderboard();
  }
}

/** Score, result and opponent type are worked out on the server (finalize_match_result). */
export async function saveMatchResult(payload: {
  sessionId: string;
  opponentDisplayName: string;
  mistakes: Array<{
    questionId: string;
    selectedAnswer: CorrectAnswer | null;
  }>;
}): Promise<SettingsActionResult> {
  try {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Not authenticated." };
  }

  const { error: finalizeError } = await supabase.rpc("finalize_match_result", {
    p_session_id: payload.sessionId,
    p_opponent_display_name: payload.opponentDisplayName,
    // Already marked as seen when the match page opened (getMatchSession).
    p_question_ids: [],
  });

  if (finalizeError) {
    return { success: false, error: finalizeError.message };
  }

  const mistakeResult = await recordMatchMistakes(
    payload.sessionId,
    payload.mistakes
  );

  if (!mistakeResult.success) {
    return mistakeResult;
  }

  revalidatePath("/settings");
  revalidatePath("/stats");
  revalidatePath("/recent");
  revalidatePath("/leaderboard");
  revalidateUserDashboard(user.id);
  revalidateLeaderboard();
  return { success: true };
  } catch (error) {
    return {
      success: false,
      error:
        error instanceof Error
          ? error.message
          : "Could not save match result.",
    };
  }
}
