import { nounQuestion, type ArticleNoun } from "@/lib/articles";
import { createAdminClient } from "@/utils/supabase/admin";
import { translator, type UiLanguage } from "@/lib/i18n";
import { dictionaryFor } from "@/lib/i18n-server";
import type { QuestionActive } from "@/types/database.types";

// PostgREST sends .in() in the URL. Keep even UUID lists well below URL and row limits.
function* idBatches<T>(ids: T[]) {
  const unique = [...new Set(ids)];
  const size = 100;
  for (let i = 0; i < unique.length; i += size) {
    yield unique.slice(i, i + size);
  }
}

/**
 * Server-only: questions INCLUDING correct_answer, read with the service role
 * (players can no longer select that column). Only call this for questions
 * the player has already answered — their mistakes or finished matches.
 */
export async function resolveQuestionsWithAnswers(
  ids: string[]
): Promise<Map<string, QuestionActive>> {
  const byId = new Map<string, QuestionActive>();
  if (!ids.length) return byId;
  const admin = createAdminClient();

  for (const batch of idBatches(ids)) {
    const [active, flagged] = await Promise.all([
      admin.from("questions_active").select("*").in("id", batch),
      admin.from("questions_flagged").select("*").in("id", batch),
    ]);
    if (active.error) throw new Error(active.error.message);
    if (flagged.error) throw new Error(flagged.error.message);

    for (const question of active.data) {
      byId.set(question.id, question as QuestionActive);
    }

    for (const question of flagged.data) {
      if (!byId.has(question.id)) {
        const { report_count: _reportCount, ...rest } = question;
        byId.set(question.id, rest as QuestionActive);
      }
    }
  }

  return byId;
}

/**
 * Server-only: missed article-game nouns as Mistakes questions (players cannot
 * read the noun bank), worded in `uiLanguage`.
 */
export async function resolveNounQuestions(
  ids: number[],
  uiLanguage: UiLanguage = "en"
): Promise<Map<number, QuestionActive>> {
  const byId = new Map<number, QuestionActive>();
  if (!ids.length) return byId;
  const admin = createAdminClient();
  const t = translator(dictionaryFor(uiLanguage));
  for (const batch of idBatches(ids)) {
    const { data, error } = await admin.from("article_nouns").select("*").in("id", batch);
    if (error) throw new Error(error.message);
    for (const noun of data as ArticleNoun[]) {
      byId.set(noun.id, nounQuestion(noun, t, uiLanguage));
    }
  }
  return byId;
}
