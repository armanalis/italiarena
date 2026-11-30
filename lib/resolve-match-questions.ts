import type { SupabaseClient } from "@supabase/supabase-js";
import type { UiLanguage } from "@/lib/i18n";
import type { CorrectAnswer, PublicQuestion } from "@/types/database.types";

/**
 * Columns players may read from questions_active / questions_flagged. Every
 * column except correct_answer (the database grants nothing else).
 */
export const PUBLIC_QUESTION_COLUMNS =
  "id, language, level, category, question_text, option_a, option_b, option_c, option_d, random_float, text_tr, text_it, text_de, text_fr, text_target";

/**
 * Load questions by id from the active pool and the flagged (quarantined)
 * pool, without their answers. Safe for any client.
 */
export async function resolveQuestionsByIds(
  supabase: SupabaseClient,
  ids: string[]
): Promise<Map<string, PublicQuestion>> {
  if (ids.length === 0) {
    return new Map();
  }

  const uniqueIds = [...new Set(ids)];
  const byId = new Map<string, PublicQuestion>();

  const [{ data: active }, { data: flagged }] = await Promise.all([
    supabase.from("questions_active").select(PUBLIC_QUESTION_COLUMNS).in("id", uniqueIds),
    supabase.from("questions_flagged").select(PUBLIC_QUESTION_COLUMNS).in("id", uniqueIds),
  ]);

  for (const question of (active ?? []) as PublicQuestion[]) {
    byId.set(question.id, question);
  }

  for (const question of (flagged ?? []) as PublicQuestion[]) {
    if (!byId.has(question.id)) {
      byId.set(question.id, question);
    }
  }

  return byId;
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
