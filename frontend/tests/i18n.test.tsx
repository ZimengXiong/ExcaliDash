import { describe, expect, it } from "vitest";
import {
  loadLocale,
  localeForLanguageCode,
  LOCALES,
  resolveLocale,
  SUPPORTED_LOCALES,
  translate,
} from "../src/i18n";
import { en } from "../src/i18n/locales/en";

describe("i18n", () => {
  it("uses English until a locale is loaded", () => {
    expect(translate("ja", "common.loading")).toBe(en["common.loading"]);
  });

  it("loads every locale", async () => {
    await Promise.all(SUPPORTED_LOCALES.map(loadLocale));
    expect(translate("ja", "common.loading")).toBe("読み込み中…");
  });

  it("uses the locale's own translation when it exists", () => {
    expect(translate("zh-CN", "sidebar.trash")).toBe("回收站");
  });

  it("picks plural forms with the locale's own rules", () => {
    const days = (locale: (typeof SUPPORTED_LOCALES)[number], count: number) =>
      translate(locale, "editor.history.retention", { days: count });
    expect(days("en", 1)).toBe("Versions are kept for 1 day");
    expect(days("en", 0)).toBe("Versions are kept for 0 days");
    expect(days("fr", 0)).toBe("Les versions sont conservées 0 jour");
    expect(days("de", 2)).toBe("Versionen werden 2 Tage aufbewahrt");
    expect(days("ja", 1)).toBe("バージョンは 1 日間保持されます");
  });

  it("interpolates placeholders and leaves unknown ones untouched", () => {
    expect(translate("en", "dashboard.moveItemsTo", { count: 3 })).toBe(
      "Move 3 drawings to…",
    );
    expect(translate("en", "drawing.open")).toBe("Open {name}");
  });

  it("resolves browser and editor language codes to a supported locale", () => {
    expect(resolveLocale("zh-CN")).toBe("zh-CN");
    expect(resolveLocale("zh-TW")).toBe("zh-CN");
    expect(resolveLocale("en-GB")).toBe("en");
    expect(resolveLocale("fr-FR")).toBe("fr");
    expect(resolveLocale("fr-CA")).toBe("fr");
    expect(resolveLocale("de-DE")).toBe("de");
    expect(resolveLocale(null)).toBe("en");
  });

  it("maps locales to the language codes the editor understands", () => {
    expect(LOCALES.fr.languageCode).toBe("fr-FR");
    expect(localeForLanguageCode("fr-FR")).toBe("fr");
    expect(localeForLanguageCode("fr")).toBe("fr");
    expect(localeForLanguageCode("pt-BR")).toBeUndefined();
  });

  it("translates into French with French typography", () => {
    expect(translate("fr", "sidebar.trash")).toBe("Corbeille");
    expect(translate("fr", "auth.login.forgotPassword")).toBe(
      "Mot de passe oublié\u202F?",
    );
  });
});
