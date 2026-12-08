import { useI18n } from "@excalidraw/excalidraw";

/**
 * Slides UI strings. Excalidraw's locale files have no keys for this feature,
 * so the strings live here and are picked by Excalidraw's current `langCode`
 * (from `useI18n`, so they follow the editor language selector). Missing
 * languages or keys fall back to English.
 */
const en = {
  title: "Slides",
  open: "Slides",
  empty:
    "No frames yet. Add frames (F) to the canvas; each frame becomes a slide.",
  slide: "Slide {n}",
  hiddenBadge: "Hidden",
  include: "Include in presentation",
  exclude: "Exclude from presentation",
  moveUp: "Move up",
  moveDown: "Move down",
  goTo: "Go to frame",
  notes: "Speaker notes",
  notesPlaceholder: "Notes for this slide…",
  ratioWarning:
    "Frame shape is far from 16:9; it will show bars when presented.",
  count: "{visible} of {total} slides included",
  previewFailed: "Preview not updated",
  present: "Present",
  presentFromHere: "Present from this slide",
  noSlides: "No slides to present. Include at least one frame.",
  endOfShow: "End of slide show. Press Esc to exit.",
  renderFailed: "This slide could not be rendered.",
  previous: "Previous (←, PageUp)",
  next: "Next (→, Space, PageDown)",
  counter: "{n} / {total}",
  fade: "Fade between slides",
  black: "Black screen (B)",
  fullscreen: "Full screen (F)",
  exit: "Exit (Esc)",
  readOnly: "Read-only: slide order and notes cannot be changed.",
  resize: "Drag to resize the panel (double-click to reset)",
};

export type SlidesStringKey = keyof typeof en;

const catalogs: Record<string, Partial<Record<SlidesStringKey, string>>> = {
  en,
};

export const translateSlides = (
  langCode: string,
  key: SlidesStringKey,
  vars?: Record<string, string | number>,
) => {
  const base = langCode.split("-")[0];
  const template =
    catalogs[langCode]?.[key] ?? catalogs[base]?.[key] ?? en[key];
  return vars
    ? template.replace(/\{(\w+)\}/g, (match, name: string) =>
        name in vars ? String(vars[name]) : match,
      )
    : template;
};

export const useSlidesT = () => {
  const { langCode } = useI18n();
  return (key: SlidesStringKey, vars?: Record<string, string | number>) =>
    translateSlides(langCode, key, vars);
};
