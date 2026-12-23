/**
 * Presenter view <-> slideshow messages over BroadcastChannel. The slideshow
 * (audience view, in the editor tab) owns the state; the presenter view is a
 * separate page that renders what it receives and sends commands back.
 * Parsing is defensive: anything malformed is ignored. Pure, unit-tested.
 */
import type { TimerState } from "./presenterTimer";

export const PRESENTER_VIEW_PATH = "/presenter-view";

export const channelName = (session: string) =>
  `excalidash-slides-presenter:${session}`;

export const presenterViewUrl = (session: string) =>
  `${PRESENTER_VIEW_PATH}?session=${encodeURIComponent(session)}`;

export const newSessionId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

export type SlideInfo = {
  /** Identifies the rendered image; changes when the slide changes. */
  key: string;
  title: string;
  notes: string;
};

export type PresenterState = {
  index: number;
  total: number;
  black: boolean;
  audienceFullscreen: boolean;
  langCode: string;
  timer: TimerState;
  current: SlideInfo | null;
  next: SlideInfo | null;
};

export type ViewCommand =
  | "next"
  | "prev"
  | "first"
  | "last"
  | "black"
  | "end"
  | "timerToggle"
  | "timerReset";

/** Slideshow -> presenter view. */
export type ToViewMessage =
  | { type: "state"; state: PresenterState }
  | { type: "image"; key: string; dataUrl: string | null }
  | { type: "ended" };

/** Presenter view -> slideshow. */
export type ToShowMessage =
  | { type: "hello" }
  | { type: "bye" }
  | { type: "command"; command: ViewCommand };

const VIEW_COMMANDS: readonly ViewCommand[] = [
  "next",
  "prev",
  "first",
  "last",
  "black",
  "end",
  "timerToggle",
  "timerReset",
];

const isObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === "object" && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);

const parseSlideInfo = (value: unknown): SlideInfo | null | undefined => {
  if (value === null) return null;
  if (
    !isObject(value) ||
    typeof value.key !== "string" ||
    typeof value.title !== "string" ||
    typeof value.notes !== "string"
  ) {
    return undefined;
  }
  return { key: value.key, title: value.title, notes: value.notes };
};

const parseTimer = (value: unknown): TimerState | undefined => {
  if (
    !isObject(value) ||
    !isFiniteNumber(value.startedAt) ||
    !isFiniteNumber(value.pausedTotal) ||
    !(value.pausedAt === null || isFiniteNumber(value.pausedAt))
  ) {
    return undefined;
  }
  return {
    startedAt: value.startedAt,
    pausedAt: value.pausedAt as number | null,
    pausedTotal: value.pausedTotal,
  };
};

const parseState = (value: unknown): PresenterState | null => {
  if (!isObject(value)) return null;
  const timer = parseTimer(value.timer);
  const current = parseSlideInfo(value.current);
  const next = parseSlideInfo(value.next);
  if (
    !isFiniteNumber(value.index) ||
    !isFiniteNumber(value.total) ||
    typeof value.black !== "boolean" ||
    typeof value.audienceFullscreen !== "boolean" ||
    typeof value.langCode !== "string" ||
    !timer ||
    current === undefined ||
    next === undefined
  ) {
    return null;
  }
  return {
    index: value.index,
    total: value.total,
    black: value.black,
    audienceFullscreen: value.audienceFullscreen,
    langCode: value.langCode,
    timer,
    current,
    next,
  };
};

export const parseToViewMessage = (data: unknown): ToViewMessage | null => {
  if (!isObject(data)) return null;
  if (data.type === "ended") return { type: "ended" };
  if (data.type === "state") {
    const state = parseState(data.state);
    return state ? { type: "state", state } : null;
  }
  if (
    data.type === "image" &&
    typeof data.key === "string" &&
    (data.dataUrl === null ||
      (typeof data.dataUrl === "string" &&
        data.dataUrl.startsWith("data:image/")))
  ) {
    return { type: "image", key: data.key, dataUrl: data.dataUrl };
  }
  return null;
};

export const parseToShowMessage = (data: unknown): ToShowMessage | null => {
  if (!isObject(data)) return null;
  if (data.type === "hello" || data.type === "bye") return { type: data.type };
  if (
    data.type === "command" &&
    typeof data.command === "string" &&
    (VIEW_COMMANDS as readonly string[]).includes(data.command)
  ) {
    return { type: "command", command: data.command as ViewCommand };
  }
  return null;
};
