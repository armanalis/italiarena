/**
 * The app's own language (menus, buttons, messages), not the language being
 * learned. Texts are written in English in the code and looked up in the
 * dictionary of the app language (lib/i18n-<code>.ts); a text missing there shows in English.
 * Server: getT() in lib/i18n-server.ts. Client: useT() in components/ui-language-provider.tsx.
 * The dictionaries are not imported here: browsers get one from the layout
 * only when they use that language.
 */

/** Every app language the code knows. German and French are built but not offered yet (tmp/french-ui/PLAN.md). */
export const ALL_UI_LANGUAGES = ["en", "tr", "it", "de", "fr"] as const;
export type UiLanguage = (typeof ALL_UI_LANGUAGES)[number];
/** The ones offered (Settings, cookie, browser): a language opens here once its content is translated. */
export const UI_LANGUAGES: readonly UiLanguage[] = ["en", "tr", "it"];
export const DEFAULT_UI_LANGUAGE: UiLanguage = "en";
/** The device's choice; the account keeps a copy for new devices and reminders. */
export const UI_LANGUAGE_COOKIE = "ui_lang";
export const UI_LANGUAGE_MAX_AGE = 60 * 60 * 24 * 365;
/** "target": Arena questions in the language being learned where the bank has that text (this device only). */
export const QUESTION_LANGUAGE_COOKIE = "question_lang";
/** Each language's name in itself, for the switch in Settings. */
export const UI_LANGUAGE_NAMES: Record<UiLanguage, string> = {
  en: "English",
  tr: "Türkçe",
  it: "Italiano",
  de: "Deutsch",
  fr: "Français",
};

export function isUiLanguage(value: unknown): value is UiLanguage {
  return UI_LANGUAGES.includes(value as UiLanguage);
}

/** The first supported language in an Accept-Language header ("tr-TR,tr;q=0.9,en;q=0.8"), by weight. */
export function uiLanguageFromHeader(header: string | null | undefined): UiLanguage {
  const ranked = (header ?? "")
    .split(",")
    .map((part, order) => {
      const [tag, ...params] = part.trim().split(";");
      const q = params.map((p) => p.trim()).find((p) => p.startsWith("q="));
      return { base: tag.trim().toLowerCase().split("-")[0], weight: q ? Number(q.slice(2)) || 0 : 1, order };
    })
    .filter(({ base, weight }) => base && weight > 0)
    .sort((a, b) => b.weight - a.weight || a.order - b.order);
  return ranked.map(({ base }) => base).find(isUiLanguage) ?? DEFAULT_UI_LANGUAGE;
}

export type Vars = Record<string, string | number>;
export type Translate = (text: string, vars?: Vars) => string;
/** English text → its translation; null for English itself. */
export type Dictionary = Readonly<Record<string, string>>;

/** t("{n} to review today", { n: 3 }): the text from `dictionary` (English when missing), with {name} filled in. */
export function translator(dictionary: Dictionary | null): Translate {
  return (text, vars) => {
    const template = dictionary?.[text] ?? text;
    return vars ? template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match)) : template;
  };
}

/** A text the database keeps in English plus each app language. The app language's text when it exists. */
export function pickLocalized(
  language: UiLanguage,
  english: string,
  localized: Partial<Record<Exclude<UiLanguage, "en">, string | null | undefined>>
): string {
  const text = language === "en" ? null : localized[language];
  return text ? text : english;
}
