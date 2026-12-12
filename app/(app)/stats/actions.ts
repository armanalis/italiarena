"use server";

import { revalidatePath } from "next/cache";
import { getAuthUserId, getCurrentUserProfile } from "@/lib/auth";
import { DEFAULT_LANGUAGE } from "@/lib/constants";
import { revalidateLeaderboard, revalidateUserDashboard } from "@/lib/dashboard-cache";
import { NOUN_QUESTION_PREFIX } from "@/lib/articles";
import { nextReview, REVIEWS_TO_LEARN } from "@/lib/review";
import { italyToday } from "@/lib/wordle";
import { resolveNounQuestions, resolveQuestionsWithAnswers } from "@/lib/questions-with-answers";
import { getTargetOnlyQuestions, getUiLanguage } from "@/lib/i18n-server";
import type { UiLanguage } from "@/lib/i18n";
import { localizeQuestion } from "@/lib/resolve-match-questions";
import { isAnswerCorrect } from "@/lib/scoring";
import { createClient } from "@/utils/supabase/server";
import type {
  CorrectAnswer,
  QuestionActive,
} from "@/types/database.types";

export type ResetStatsResult =
  | { success: true }
  | { success: false; error: string };

export type MistakeActionResult =
  | { success: true }
  | { success: false; error: string };

export type PracticeAnswerResult =
  | {
      success: true;
      correct: boolean;
      /** Right reviews so far (REVIEWS_TO_LEARN once learned). */
      practiceStreak: number;
      learned: boolean;
      /** null once learned: the mistake is gone. */
      nextReviewOn: string | null;
    }
  | { success: false; error: string };

export type UserMistakeWithQuestion = {
  id: string;
  question_id: string;
  selected_answer: CorrectAnswer | null;
  /** Right reviews so far: lib/review.ts. */
  practice_streak: number;
  next_review_on: string;
  last_mistaken_at: string;
  question: QuestionActive;
};

type MatchMistakeInput = {
  questionId: string;
  selectedAnswer: CorrectAnswer | null;
};

/** Only for questions already in the player's own mistakes list. */
async function resolveQuestionById(
  questionId: string
): Promise<QuestionActive | null> {
  const questions = await resolveQuestionsWithAnswers([questionId]);
  return questions.get(questionId) ?? null;
}

/** Mistakes in the language being played now (each question has its language). */
export async function getUserMistakes(): Promise<UserMistakeWithQuestion[]> {
  const profile = await getCurrentUserProfile();

  if (!profile) {
    return [];
  }

  const language = profile.target_language ?? DEFAULT_LANGUAGE;
  const [{ language: uiLanguage }, targetOnly] = await Promise.all([getUiLanguage(), getTargetOnlyQuestions()]);
  // The full localized list can outgrow a Next Data Cache entry.
  return fetchUserMistakes(language, uiLanguage, targetOnly);
}

export async function getReportedQuestionIds(): Promise<string[]> {
  const userId = await getAuthUserId();

  if (!userId) {
    return [];
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("reports")
    .select("question_id")
    .eq("reporter_id", userId);
  if (error) throw new Error(error.message);

  return [
    ...new Set(
      (data ?? []).map((row) => row.question_id).filter(Boolean) as string[]
    ),
  ];
}

async function fetchUserMistakes(
  language: string,
  uiLanguage: UiLanguage,
  targetOnly: boolean
): Promise<UserMistakeWithQuestion[]> {
  type MistakeRow = Omit<UserMistakeWithQuestion, "question" | "question_id"> &
    ({ question_id: string; noun_id: null } | { question_id: null; noun_id: number });
  const supabase = await createClient();
  const pageSize = 500;
  const results: UserMistakeWithQuestion[] = [];
  let before: MistakeRow | undefined;
  while (true) {
    // Keep Postgres timestamp precision and break ties by id (one Sprint can save many).
    const { data, error } = await supabase.rpc("get_my_mistakes_page", {
      p_language: language,
      p_before_at: before?.last_mistaken_at ?? null,
      p_before_id: before?.id ?? null,
      p_limit: pageSize,
    });
    if (error) throw new Error(error.message);
    const rows: MistakeRow[] = Array.isArray(data) ? data : [];
    const [questionsById, nounsById] = await Promise.all([
      resolveQuestionsWithAnswers(rows.flatMap(row => row.question_id === null ? [] : [row.question_id])),
      resolveNounQuestions(rows.flatMap(row => row.noun_id === null ? [] : [row.noun_id]), uiLanguage),
    ]);

    for (const { question_id, noun_id, ...mistake } of rows) {
      const question = noun_id === null ? questionsById.get(question_id) : nounsById.get(noun_id);
      // The question can move or disappear between the page and answer reads.
      if (!question || question.language !== language) continue;
      results.push({
        ...mistake,
        question_id: question.id,
        question: localizeQuestion(question, uiLanguage, targetOnly),
      });
    }

    if (rows.length < pageSize) return results;
    before = rows[rows.length - 1];
  }
}

/** Legacy clients only. The RPC still validates the session but never replays mistakes. */
export async function recordMatchMistakes(
  sessionId: string,
  mistakes: MatchMistakeInput[]
): Promise<MistakeActionResult> {
  if (mistakes.length === 0) {
    return { success: true };
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Not authenticated." };
  }

  const { error } = await supabase.rpc("record_match_mistakes", {
    p_session_id: sessionId,
    p_mistakes: mistakes,
  });

  return error ? { success: false, error: error.message } : { success: true };
}

export async function submitMistakePracticeAnswer(
  questionId: string,
  answer: CorrectAnswer
): Promise<PracticeAnswerResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Not authenticated." };
  }

  const nounId = questionId.startsWith(NOUN_QUESTION_PREFIX)
    ? Number(questionId.slice(NOUN_QUESTION_PREFIX.length))
    : null;
  const mistakes = supabase
    .from("user_mistakes")
    .select("id, practice_streak, next_review_on")
    .eq("user_id", user.id);
  const { data: mistake, error: mistakeError } = await (nounId
    ? mistakes.eq("noun_id", nounId)
    : mistakes.eq("question_id", questionId)
  ).maybeSingle();

  if (mistakeError || !mistake) {
    return { success: false, error: "Mistake not found." };
  }

  const question = nounId
    ? (await resolveNounQuestions([nounId])).get(nounId) ?? null
    : await resolveQuestionById(questionId);

  if (!question) {
    return { success: false, error: "Question not found." };
  }

  const correct = isAnswerCorrect(answer, question.correct_answer);
  const next = nextReview(
    { streak: mistake.practice_streak, dueOn: mistake.next_review_on },
    correct,
    italyToday()
  );
  const { error } = next.learned
    ? await supabase.from("user_mistakes").delete().eq("id", mistake.id)
    : await supabase
        .from("user_mistakes")
        .update({ practice_streak: next.streak, next_review_on: next.dueOn })
        .eq("id", mistake.id);

  if (error) {
    return { success: false, error: error.message };
  }

  revalidatePath("/stats");
  revalidateUserDashboard(user.id);
  return next.learned
    ? { success: true, correct, learned: true, practiceStreak: REVIEWS_TO_LEARN, nextReviewOn: null }
    : { success: true, correct, learned: false, practiceStreak: next.streak, nextReviewOn: next.dueOn };
}

export async function resetPlayerStatistics(): Promise<ResetStatsResult> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return { success: false, error: "Not authenticated." };
  }

  // One transaction clears statistics, history and mistakes across all languages.
  const { error: resetError } = await supabase.rpc("reset_player_stats");

  if (resetError) {
    return { success: false, error: resetError.message };
  }

  revalidatePath("/stats");
  revalidatePath("/settings");
  revalidatePath("/recent");
  revalidatePath("/leaderboard");
  revalidateUserDashboard(user.id);
  revalidateLeaderboard();
  return { success: true };
}
