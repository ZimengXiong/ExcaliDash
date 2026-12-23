import { en, type TranslationKey } from "./locales/en";
import { getLocaleResources, LOCALES, type Locale } from "./registry";

export type { Locale, TranslationKey };
export { isLocaleLoaded, loadLocale, LOCALES } from "./registry";

export type TranslationParams = Record<string, string | number>;

export const DEFAULT_LOCALE: Locale = "en";
export const SUPPORTED_LOCALES = Object.keys(LOCALES) as Locale[];

export const localeForLanguageCode = (value: string): Locale | undefined =>
  SUPPORTED_LOCALES.find(
    (locale) => locale === value || LOCALES[locale].languageCode === value,
  );

const languagePrefix = (value: string) => value.toLowerCase().split("-")[0];

export const resolveLocale = (value: string | null | undefined): Locale => {
  if (!value) return DEFAULT_LOCALE;
  const exact = SUPPORTED_LOCALES.find(
    (locale) => locale.toLowerCase() === value.toLowerCase(),
  );
  if (exact) return exact;
  const prefix = languagePrefix(value);
  return (
    SUPPORTED_LOCALES.find((locale) => languagePrefix(locale) === prefix) ??
    DEFAULT_LOCALE
  );
};

const PLURAL_PATTERN = /\{(\w+), plural,((?:\s*\w+ \{[^{}]*\})+)\s*\}/g;
const PLURAL_FORM_PATTERN = /(\w+) \{([^{}]*)\}/g;
const pluralRules = new Map<Locale, Intl.PluralRules>();

const pluralRulesFor = (locale: Locale) => {
  let rules = pluralRules.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRules.set(locale, rules);
  }
  return rules;
};

const interpolate = (
  locale: Locale,
  template: string,
  params?: TranslationParams,
) => {
  if (!params) return template;
  return template
    .replace(PLURAL_PATTERN, (match, name: string, source: string) => {
      if (!(name in params)) return match;
      const forms = new Map(
        Array.from(source.matchAll(PLURAL_FORM_PATTERN), (form) => [
          form[1],
          form[2],
        ]),
      );
      const category = pluralRulesFor(locale).select(Number(params[name]));
      const text = forms.get(category) ?? forms.get("other") ?? "";
      return text.replaceAll("#", String(params[name]));
    })
    .replace(/\{(\w+)\}/g, (match, name: string) =>
      name in params ? String(params[name]) : match,
    );
};

export const translate = (
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string => {
  const messages = getLocaleResources(locale)?.messages;
  return messages
    ? interpolate(locale, messages[key], params)
    : interpolate(DEFAULT_LOCALE, en[key], params);
};

let currentLocale: Locale = DEFAULT_LOCALE;

export const setCurrentLocale = (locale: Locale) => {
  currentLocale = locale;
};

export const translateCurrent = (
  key: TranslationKey,
  params?: TranslationParams,
): string => translate(currentLocale, key, params);

export const getCurrentLocale = (): Locale => currentLocale;
