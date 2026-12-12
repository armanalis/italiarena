import type { SupabaseClient } from "@supabase/supabase-js";
import type { UiLanguage } from "@/lib/i18n";
import { REGULAR_MATCH_QUESTIONS } from "@/lib/match";
import type { CorrectAnswer, PublicQuestion } from "@/types/database.types";

/**
 * Columns players may read from questions_active / questions_flagged. Every
 * column except correct_answer (the database grants nothing else).
 */
export const PUBLIC_QUESTION_COLUMNS =
  "id, language, level, category, question_text, option_a, option_b, option_c, option_d, random_float, text_tr, text_it, text_de, text_fr, text_target";

/** Retry only reads. A thrown network failure and an incomplete result are both retryable. */
export async function retryMatchRead<T>(read: () => Promise<T | null>): Promise<T | null> {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt * 150));
    const value = await read().catch(() => null);
    if (value !== null) return value;
  }
  return null;
}

/**
 * Load questions by id from the active pool and the flagged (quarantined)
 * pool, without their answers. Return an empty map on failure, never a subset.
 */
export async function resolveQuestionsByIds(
  supabase: SupabaseClient,
  ids: string[]
): Promise<Map<string, PublicQuestion>> {
  if (ids.length === 0) {
    return new Map();
  }

  const uniqueIds = [...new Set(ids)];
  const questions = await retryMatchRead(async () => {
    // A quarantine move between the two reads can briefly hide a row from both.
    const [active, flagged] = await Promise.all([
      supabase.from("questions_active").select(PUBLIC_QUESTION_COLUMNS).in("id", uniqueIds),
      supabase.from("questions_flagged").select(PUBLIC_QUESTION_COLUMNS).in("id", uniqueIds),
    ]);
    if (active.error || flagged.error || !active.data || !flagged.data) return null;

    const byId = new Map<string, PublicQuestion>();
    for (const question of [...flagged.data, ...active.data] as PublicQuestion[]) {
      byId.set(question.id, question);
    }
    return uniqueIds.every((id) => byId.has(id)) ? byId : null;
  });
  return questions ?? new Map();
}

/** Validate the raw ids before any parser can filter out a malformed round. */
export async function resolveMatchPlaylist(
  supabase: SupabaseClient,
  raw: unknown
): Promise<PublicQuestion[] | null> {
  const ids = raw && typeof raw === "object" && "questionIds" in raw ? raw.questionIds : raw;
  if (
    !Array.isArray(ids) ||
    (ids.length !== REGULAR_MATCH_QUESTIONS && ids.length !== REGULAR_MATCH_QUESTIONS + 1) ||
    !ids.every((id) => typeof id === "string" && id.length > 0)
  ) return null;

  const byId = await resolveQuestionsByIds(supabase, ids);
  if (!byId.size) return null;
  return ids.map((id) => byId.get(id)!);
}

/**
 * The question as the player reads it: with `targetOnly`, its texts in the
 * language being learned where the bank has them (English questions are
 * written in English already); else the app language's texts (text_tr,
 * text_it, text_de, text_fr) where it has them, English otherwise. Display only: speech and reports keep the original.
 */
export function localizeQuestion<
  Q extends Pick<PublicQuestion, "text_tr" | "text_it" | "text_de" | "text_fr" | "text_target"> & { language?: string },
>(question: Q, language: UiLanguage, targetOnly = false): Q {
  if (targetOnly && question.language === "English") return question;
  const text =
    (targetOnly && question.text_target) ||
    (language === "en" ? null : question[`text_${language}`]);
  return text ? { ...question, ...text } : question;
}

export function getOptionText(
  question: Pick<PublicQuestion, "option_a" | "option_b" | "option_c" | "option_d">,
  answer: CorrectAnswer
): string {
  const key = `option_${answer.toLowerCase()}` as
    | "option_a"
    | "option_b"
    | "option_c"
    | "option_d";
  return question[key];
}
