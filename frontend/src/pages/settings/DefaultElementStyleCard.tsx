/**
 * Settings row for the personal "default style for new shapes": button rows
 * mirroring Excalidraw's style panel, saved as the defaultElementStyle
 * preference.
 */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import clsx from "clsx";
import { Shapes } from "lucide-react";
import {
  BACKGROUND_COLOR_PICKS,
  FILL_STYLE_OPTIONS,
  FONT_FAMILY_OPTIONS,
  FONT_SIZE_OPTIONS,
  ROUGHNESS_OPTIONS,
  ROUNDNESS_OPTIONS,
  STROKE_COLOR_PICKS,
  STROKE_STYLE_OPTIONS,
  STROKE_WIDTH_OPTIONS,
  normalizeDefaultElementStyle,
  type DefaultElementStyle,
} from "../../utils/defaultElementStyle";
import { useLocale } from "../../context/useLocale";
import type { TranslationKey } from "../../i18n";
import { SettingsRow, settingsButtonClass } from "./SettingsRow";

// What Excalidraw starts with, shown as selected for fields left unset.
const EXCALIDRAW_DEFAULTS: Required<DefaultElementStyle> = {
  strokeColor: "#1e1e1e",
  backgroundColor: "transparent",
  fillStyle: "solid",
  strokeWidth: 2,
  strokeStyle: "solid",
  roughness: 1,
  roundness: "round",
  fontFamily: 5,
  fontSize: 20,
};

type DefaultElementStyleCardProps = {
  style: DefaultElementStyle | null | undefined;
  onChange: (style: DefaultElementStyle | null) => void;
};

const itemClass = (selected: boolean) =>
  clsx(
    "ui-button-group-item w-auto min-w-[34px] px-2.5 text-xs font-bold",
    selected &&
      "bg-indigo-600 text-white hover:bg-indigo-600 hover:text-white dark:bg-indigo-500 dark:text-white dark:hover:bg-indigo-500 dark:hover:text-white",
  );

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-2">
    <span className="ui-field-label">{label}</span>
    <div className="ui-button-group flex-wrap" role="group" aria-label={label}>
      {children}
    </div>
  </div>
);

const ColorField = ({
  label,
  customLabel,
  picks,
  value,
  onChange,
}: {
  label: string;
  customLabel: string;
  picks: readonly string[];
  value: string;
  onChange: (color: string) => void;
}) => {
  const isCustom = !picks.includes(value);
  const inputRef = useRef<HTMLInputElement>(null);
  const onChangeRef = useRef(onChange);
  useLayoutEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);
  // The native picker only takes #rrggbb. Otherwise show a preset hex, so
  // that any non-preset color (black and white included) is a change.
  const pickerValue = /^#[0-9a-f]{6}$/i.test(value)
    ? value
    : (picks.find((color) => /^#[0-9a-f]{6}$/i.test(color)) ?? "#000000");
  // React's onChange on a color input fires on every drag step; the native
  // change event fires once the color is chosen, so preferences save once.
  // Bound once to the same node: remounting it would close a modeless OS
  // color panel (macOS) after the first pick.
  useEffect(() => {
    const input = inputRef.current;
    if (!input) return;
    const commit = () => onChangeRef.current(input.value);
    input.addEventListener("change", commit);
    return () => input.removeEventListener("change", commit);
  }, []);
  useEffect(() => {
    if (inputRef.current) inputRef.current.value = pickerValue;
  }, [pickerValue]);
  return (
    <Field label={label}>
      {picks.map((color) => (
        <button
          key={color}
          type="button"
          className={itemClass(value === color)}
          aria-pressed={value === color}
          aria-label={`${label} ${color}`}
          title={color}
          onClick={() => onChange(color)}
        >
          <span
            className="h-4 w-4 rounded border border-slate-400 dark:border-neutral-500"
            style={
              color === "transparent"
                ? {
                    background:
                      "repeating-conic-gradient(#cbd5e1 0% 25%, #fff 0% 50%) 0 0 / 8px 8px",
                  }
                : { background: color }
            }
          />
        </button>
      ))}
      <label
        className={clsx(itemClass(isCustom), "cursor-pointer gap-1")}
        title={customLabel}
      >
        <input
          ref={inputRef}
          type="color"
          aria-label={customLabel}
          className="h-4 w-5 cursor-pointer border-0 bg-transparent p-0"
          defaultValue={pickerValue}
        />
      </label>
    </Field>
  );
};

export const DefaultElementStyleCard = ({
  style,
  onChange,
}: DefaultElementStyleCardProps) => {
  const { t } = useLocale();
  const saved = normalizeDefaultElementStyle(style);
  const current = { ...EXCALIDRAW_DEFAULTS, ...saved };
  const set = <K extends keyof DefaultElementStyle>(
    field: K,
    value: DefaultElementStyle[K],
  ) => onChange({ ...saved, [field]: value });

  const options = <K extends keyof DefaultElementStyle>(
    label: string,
    field: K,
    choices: readonly ({ value: DefaultElementStyle[K] } & (
      { label: string } | { labelKey: TranslationKey }
    ))[],
  ) => (
    <Field label={label}>
      {choices.map((choice) => (
        <button
          key={String(choice.value)}
          type="button"
          className={itemClass(current[field] === choice.value)}
          aria-pressed={current[field] === choice.value}
          onClick={() => set(field, choice.value)}
        >
          {"labelKey" in choice ? t(choice.labelKey) : choice.label}
        </button>
      ))}
    </Field>
  );

  return (
    <div data-testid="default-element-style">
      <SettingsRow
        icon={<Shapes size={20} />}
        tileClassName="border-black bg-lime-400 text-black dark:border-neutral-700 dark:bg-lime-400 dark:text-black"
        title={t("settings.defaultStyle.title")}
        description={t("settings.defaultStyle.description")}
      >
        <button
          type="button"
          className={settingsButtonClass}
          disabled={!saved}
          onClick={() => onChange(null)}
        >
          {t("settings.defaultStyle.reset")}
        </button>
      </SettingsRow>
      <div className="grid gap-3 px-4 pb-4 sm:px-5">
        <ColorField
          label={t("settings.defaultStyle.stroke")}
          customLabel={t("settings.defaultStyle.customStroke")}
          picks={STROKE_COLOR_PICKS}
          value={current.strokeColor}
          onChange={(color) => set("strokeColor", color)}
        />
        <ColorField
          label={t("settings.defaultStyle.background")}
          customLabel={t("settings.defaultStyle.customBackground")}
          picks={BACKGROUND_COLOR_PICKS}
          value={current.backgroundColor}
          onChange={(color) => set("backgroundColor", color)}
        />
        {options(
          t("settings.defaultStyle.fill"),
          "fillStyle",
          FILL_STYLE_OPTIONS,
        )}
        {options(
          t("settings.defaultStyle.strokeWidth"),
          "strokeWidth",
          STROKE_WIDTH_OPTIONS,
        )}
        {options(
          t("settings.defaultStyle.strokeStyle"),
          "strokeStyle",
          STROKE_STYLE_OPTIONS,
        )}
        {options(
          t("settings.defaultStyle.sloppiness"),
          "roughness",
          ROUGHNESS_OPTIONS,
        )}
        {options(
          t("settings.defaultStyle.edges"),
          "roundness",
          ROUNDNESS_OPTIONS,
        )}
        {options(
          t("settings.defaultStyle.fontFamily"),
          "fontFamily",
          FONT_FAMILY_OPTIONS,
        )}
        {options(
          t("settings.defaultStyle.fontSize"),
          "fontSize",
          FONT_SIZE_OPTIONS,
        )}
      </div>
    </div>
  );
};
