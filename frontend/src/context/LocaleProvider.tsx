import React, { useEffect, useMemo, useState } from "react";
import {
  DEFAULT_LOCALE,
  isLocaleLoaded,
  loadLocale,
  resolveLocale,
  setCurrentLocale,
  translate,
  type Locale,
} from "../i18n";
import { LocaleContext, type LocaleContextValue } from "./localeContext";
import { usePreference } from "./PreferencesContext";

export const LocaleProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const defaultLanguage =
    typeof navigator === "undefined" ? "en" : navigator.language;
  const [language, setLanguage] = usePreference("language", defaultLanguage);
  const requested = resolveLocale(language);
  const [settled, setSettled] = useState<Locale | null>(null);
  const locale = isLocaleLoaded(requested) ? requested : settled;
  if (locale) setCurrentLocale(locale);

  useEffect(() => {
    let cancelled = false;
    loadLocale(requested)
      .then(() => {
        if (!cancelled) setSettled(requested);
      })
      .catch((error) => {
        console.error("Failed to load translations", error);
        if (!cancelled) setSettled((current) => current ?? DEFAULT_LOCALE);
      });
    return () => {
      cancelled = true;
    };
  }, [requested]);

  useEffect(() => {
    if (locale) document.documentElement.lang = locale;
  }, [locale]);

  const value = useMemo<LocaleContextValue | null>(
    () =>
      locale && {
        locale,
        language,
        setLanguage,
        t: (key, params) => translate(locale, key, params),
      },
    [locale, language, setLanguage],
  );

  if (!value) return null;
  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
};
