"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { setTargetOnlyQuestions, setUiLanguage } from "@/app/(app)/settings/actions";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { useT, useTargetOnlyQuestions, useUiLanguage } from "@/components/ui-language-provider";
import { UI_LANGUAGE_NAMES, UI_LANGUAGES } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/** English or Türkçe for menus and messages; each name is written in its own language. */
export function UiLanguageCard() {
  const t = useT();
  const current = useUiLanguage();
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  return (
    <Card className="border-border/60">
      <CardHeader>
        <CardTitle>{t("App language")}</CardTitle>
        <CardDescription>{t("Menus, buttons and messages. The language you are learning stays the same.")}</CardDescription>
      </CardHeader>
      <CardContent className="flex gap-2" role="group" aria-label={t("App language")}>
        {UI_LANGUAGES.map((option) => (
          <button
            key={option}
            type="button"
            lang={option}
            aria-pressed={option === current}
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await setUiLanguage(option);
                if (result.success) {
                  router.refresh();
                } else {
                  toast.error(t(result.error));
                }
              })
            }
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-60",
              option === current
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-transparent text-foreground hover:bg-muted"
            )}
          >
            {UI_LANGUAGE_NAMES[option]}
          </button>
        ))}
      </CardContent>
    </Card>
  );
}

/** Arena questions and their answers in the app language, or only in the language being learned. */
export function QuestionLanguageCard() {
  const t = useT();
  const targetOnly = useTargetOnlyQuestions();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const options = [
    { value: false, label: t("App language") },
    { value: true, label: t("Language I'm learning") },
  ];

  return (
    <Card className="border-border/60">
      <CardHeader>
        <CardTitle>{t("Question language")}</CardTitle>
        <CardDescription>
          {t("Arena questions and their answers. A question not yet written in the language you are learning stays as it is.")}
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap gap-2" role="group" aria-label={t("Question language")}>
        {options.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={option.value === targetOnly}
            disabled={pending}
            onClick={() =>
              startTransition(async () => {
                const result = await setTargetOnlyQuestions(option.value);
                if (result.success) {
                  router.refresh();
                } else {
                  toast.error(t(result.error));
                }
              })
            }
            className={cn(
              "min-h-11 rounded-full border px-4 text-sm font-medium transition-colors disabled:opacity-60",
              option.value === targetOnly
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-transparent text-foreground hover:bg-muted"
            )}
          >
            {option.label}
          </button>
        ))}
      </CardContent>
    </Card>
  );
}
