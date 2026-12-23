import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Minus,
  Pause,
  Play,
  Plus,
  RotateCcw,
  Square,
  X,
} from "lucide-react";
import clsx from "clsx";
import { useLocale } from "../../../context/useLocale";
import type { FrameLike, Slide } from "./slideModel";
import { elapsedMs, formatDuration, type TimerState } from "./presenterTimer";

const NOTES_SIZE_KEY = "excalidash.slides.notesSize";
const NOTES_SIZE_DEFAULT = 22;
const NOTES_SIZE_MIN = 14;
const NOTES_SIZE_MAX = 48;

const readNotesSize = () => {
  try {
    const stored = Number(window.localStorage.getItem(NOTES_SIZE_KEY));
    return stored >= NOTES_SIZE_MIN && stored <= NOTES_SIZE_MAX
      ? stored
      : NOTES_SIZE_DEFAULT;
  } catch {
    return NOTES_SIZE_DEFAULT;
  }
};

/** Re-renders every `intervalMs` and returns the current time. */
const useNow = (intervalMs: number) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);
  return now;
};

export type PresenterViewProps = {
  langCode: string;
  index: number;
  total: number;
  current: Slide<FrameLike> | null;
  next: Slide<FrameLike> | null;
  /** PNG data URLs; undefined while rendering, null if rendering failed. */
  currentImage: string | null | undefined;
  nextImage: string | null | undefined;
  black: boolean;
  timer: TimerState;
  onTimerToggle: () => void;
  onTimerReset: () => void;
  onPrev: () => void;
  onNext: () => void;
  onBlack: () => void;
  onEnd: () => void;
  /** Whether the slides window is full screen (it can only be made full
   * screen by a click or key press in that window). */
  audienceFullscreen: boolean;
};

/**
 * Presenter view, rendered into the presenter-view window: current and next
 * slide, speaker notes, timer and clock. Navigation drives the same state as
 * the audience view.
 */
export const PresenterView: React.FC<PresenterViewProps> = ({
  langCode,
  index,
  total,
  current,
  next,
  currentImage,
  nextImage,
  black,
  timer,
  onTimerToggle,
  onTimerReset,
  onPrev,
  onNext,
  onBlack,
  onEnd,
  audienceFullscreen,
}) => {
  const { t } = useLocale();
  const now = useNow(500);
  const [notesSize, setNotesSize] = useState(readNotesSize);
  const changeNotesSize = (delta: number) =>
    setNotesSize((size) => {
      const nextSize = Math.min(
        NOTES_SIZE_MAX,
        Math.max(NOTES_SIZE_MIN, size + delta),
      );
      try {
        window.localStorage.setItem(NOTES_SIZE_KEY, String(nextSize));
      } catch {
        // storage unavailable: keep for this presentation only
      }
      return nextSize;
    });

  const paused = timer.pausedAt !== null;
  const clock = new Date(now).toLocaleTimeString(langCode, {
    hour: "2-digit",
    minute: "2-digit",
  });
  const label = (slide: Slide<FrameLike>, position: number) =>
    slide.frame.name || t("slides.untitled", { n: position + 1 });

  return (
    <div className="flex h-screen flex-col gap-3 bg-neutral-900 p-4 text-neutral-100">
      <header className="flex flex-wrap items-center gap-3">
        <div
          className={clsx(
            "font-mono text-4xl font-semibold tabular-nums",
            paused && "text-amber-400",
          )}
          aria-label={t("slides.view.elapsed")}
          title={t("slides.view.elapsed")}
        >
          {formatDuration(elapsedMs(timer, now))}
        </div>
        <ViewButton
          title={
            paused ? t("slides.view.timerResume") : t("slides.view.timerPause")
          }
          onClick={onTimerToggle}
        >
          {paused ? <Play size={18} /> : <Pause size={18} />}
        </ViewButton>
        <ViewButton title={t("slides.view.timerReset")} onClick={onTimerReset}>
          <RotateCcw size={18} />
        </ViewButton>
        <div className="ml-4 text-2xl tabular-nums text-neutral-400">
          {clock}
        </div>
        <div className="ml-auto flex items-center gap-2">
          {black ? (
            <span className="rounded bg-neutral-700 px-2 py-1 text-xs font-semibold uppercase tracking-wide">
              {t("slides.view.black")}
            </span>
          ) : null}
          {audienceFullscreen ? null : (
            <span
              className="max-w-xs rounded bg-amber-600/90 px-2 py-1 text-xs font-semibold"
              role="status"
            >
              {t("slides.view.notFullscreen")}
            </span>
          )}
          <button
            type="button"
            onClick={onEnd}
            className="flex items-center gap-1.5 rounded-lg bg-red-600 px-3 py-1.5 text-sm font-semibold hover:bg-red-700"
          >
            <X size={16} />
            {t("slides.view.end")}
          </button>
        </div>
      </header>

      <main className="grid min-h-0 flex-1 grid-cols-[3fr_2fr] gap-4">
        <section className="flex min-h-0 flex-col gap-2">
          <h2 className="text-sm uppercase tracking-wide text-neutral-400">
            {t("slides.view.current")}
            {current ? ` · ${label(current, index)}` : ""}
          </h2>
          <SlideImage
            image={currentImage}
            emptyText={current ? null : t("slides.show.end")}
            renderingText={t("slides.view.rendering")}
            failedText={t("slides.show.renderFailed")}
            highlight
          />
        </section>
        <section className="flex min-h-0 flex-col gap-2">
          <h2 className="text-sm uppercase tracking-wide text-neutral-400">
            {t("slides.view.next")}
            {next ? ` · ${label(next, index + 1)}` : ""}
          </h2>
          <div className="w-full">
            <SlideImage
              image={nextImage}
              emptyText={next ? null : t("slides.show.end")}
              renderingText={t("slides.view.rendering")}
              failedText={t("slides.show.renderFailed")}
            />
          </div>
          <div className="mt-2 flex items-center gap-2">
            <h2 className="text-sm uppercase tracking-wide text-neutral-400">
              {t("slides.notes")}
            </h2>
            <div className="ml-auto flex items-center gap-1">
              <ViewButton
                title={t("slides.view.notesSmaller")}
                onClick={() => changeNotesSize(-2)}
              >
                <Minus size={16} />
              </ViewButton>
              <ViewButton
                title={t("slides.view.notesLarger")}
                onClick={() => changeNotesSize(2)}
              >
                <Plus size={16} />
              </ViewButton>
            </div>
          </div>
          <div
            className="min-h-0 flex-1 overflow-y-auto whitespace-pre-wrap rounded-lg bg-neutral-800 p-4 leading-snug"
            style={{ fontSize: `${notesSize}px` }}
          >
            {current?.notes ? (
              current.notes
            ) : (
              <span className="text-neutral-500">
                {t("slides.show.noNotes")}
              </span>
            )}
          </div>
        </section>
      </main>

      <footer className="flex items-center justify-center gap-3">
        <ViewButton title={t("slides.show.previous")} onClick={onPrev} large>
          <ChevronLeft size={28} />
        </ViewButton>
        <span className="min-w-24 text-center text-xl tabular-nums">
          {Math.min(index + 1, total)} / {total}
        </span>
        <ViewButton title={t("slides.show.next")} onClick={onNext} large>
          <ChevronRight size={28} />
        </ViewButton>
        <ViewButton
          title={t("slides.show.black")}
          onClick={onBlack}
          pressed={black}
        >
          <Square size={18} />
        </ViewButton>
      </footer>
    </div>
  );
};

const SlideImage: React.FC<{
  image: string | null | undefined;
  /** Text when there is no slide (end of show); null when there is one. */
  emptyText: string | null;
  renderingText: string;
  failedText: string;
  highlight?: boolean;
}> = ({ image, emptyText, renderingText, failedText, highlight }) => (
  <div
    className={clsx(
      "flex aspect-video max-h-full w-full items-center justify-center overflow-hidden rounded-lg bg-black",
      highlight && "ring-2 ring-indigo-500",
    )}
  >
    {image && emptyText === null ? (
      <img
        src={image}
        alt=""
        className="max-h-full max-w-full object-contain"
        draggable={false}
      />
    ) : (
      <span className="text-sm text-neutral-500">
        {emptyText ?? (image === undefined ? renderingText : failedText)}
      </span>
    )}
  </div>
);

const ViewButton: React.FC<{
  title: string;
  onClick: () => void;
  pressed?: boolean;
  large?: boolean;
  children: React.ReactNode;
}> = ({ title, onClick, pressed, large, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={pressed}
    onClick={onClick}
    className={clsx(
      "rounded-lg border border-neutral-700 hover:bg-neutral-800",
      large ? "p-3" : "p-2",
      pressed && "bg-neutral-700",
    )}
  >
    {children}
  </button>
);
