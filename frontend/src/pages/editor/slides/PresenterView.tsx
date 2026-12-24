import React, { useEffect, useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  Minus,
  MonitorOff,
  Pause,
  Play,
  Plus,
  RotateCcw,
  X,
} from "lucide-react";
import clsx from "clsx";
import { useLocale } from "../../../context/useLocale";
import { keepFocusOnButtonPress } from "./presenterNav";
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
    <div
      className="flex h-screen flex-col gap-4 overflow-y-auto bg-slate-50 p-5 text-slate-900 max-md:pb-40 dark:bg-neutral-950 dark:text-neutral-100"
      onMouseDown={keepFocusOnButtonPress}
    >
      {audienceFullscreen ? null : (
        <p
          role="status"
          className="text-balance rounded-xl border-2 border-slate-800 bg-amber-300 px-4 py-2 text-center text-sm font-semibold text-slate-900 dark:border-neutral-600"
        >
          {t("slides.view.notFullscreen")}
        </p>
      )}
      <main className="grid flex-1 grid-cols-[3fr_2fr] gap-6 max-md:flex-none max-md:grid-cols-1">
        <section className="flex min-w-0 flex-col gap-2">
          <SectionLabel
            text={t("slides.view.current")}
            detail={current ? label(current, index) : null}
          />
          <SlidePreview
            image={current ? currentImage : null}
            reservedHeight="19.5rem"
            cover={
              black ? (
                <span className="font-display flex items-center gap-3 text-2xl">
                  <MonitorOff size={24} />
                  {t("slides.view.black")}
                </span>
              ) : current ? null : (
                <span className="font-display text-2xl">
                  {t(total > 0 ? "slides.show.end" : "slides.show.none")}
                </span>
              )
            }
          />
          <SectionLabel className="mt-3" text={t("slides.notes")}>
            <button
              type="button"
              title={t("slides.view.notesSmaller")}
              aria-label={t("slides.view.notesSmaller")}
              disabled={notesSize <= NOTES_SIZE_MIN}
              onClick={() => changeNotesSize(-2)}
              className="ui-icon-button h-8 w-8 rounded-lg"
            >
              <Minus size={16} />
            </button>
            <button
              type="button"
              title={t("slides.view.notesLarger")}
              aria-label={t("slides.view.notesLarger")}
              disabled={notesSize >= NOTES_SIZE_MAX}
              onClick={() => changeNotesSize(2)}
              className="ui-icon-button h-8 w-8 rounded-lg"
            >
              <Plus size={16} />
            </button>
          </SectionLabel>
          <div
            className="ui-card custom-scrollbar min-h-28 flex-1 basis-0 overflow-y-auto whitespace-pre-wrap px-5 py-4 leading-snug [overflow-wrap:anywhere] max-md:flex-none"
            style={{ fontSize: `${notesSize}px` }}
          >
            {current?.notes ? (
              current.notes
            ) : current ? (
              <span className="text-slate-500 dark:text-neutral-400">
                {t("slides.show.noNotes")}
              </span>
            ) : null}
          </div>
        </section>

        <section className="flex min-w-0 flex-col gap-2">
          <SectionLabel
            text={t("slides.view.next")}
            detail={next ? label(next, index + 1) : null}
          />
          <SlidePreview
            image={next ? nextImage : null}
            reservedHeight="26rem"
            empty={
              next ? null : (
                <span className="text-sm font-semibold text-slate-500 dark:text-neutral-400">
                  {current ? t("slides.show.ended") : null}
                </span>
              )
            }
          />
          <SectionLabel className="mt-3" text={t("slides.view.elapsed")}>
            <span className="flex items-center gap-2 text-lg font-semibold tabular-nums text-slate-600 dark:text-neutral-300">
              <Clock size={18} />
              {clock}
            </span>
          </SectionLabel>
          <div className="ui-card flex items-center gap-3 px-5 py-4">
            <span
              className={clsx(
                "min-w-0 flex-1 text-5xl font-bold tabular-nums",
                paused && "text-amber-600 dark:text-amber-400",
              )}
            >
              {formatDuration(elapsedMs(timer, now))}
            </span>
            <ViewButton
              title={t(
                paused ? "slides.view.timerResume" : "slides.view.timerPause",
              )}
              onClick={onTimerToggle}
            >
              {paused ? <Play size={18} /> : <Pause size={18} />}
            </ViewButton>
            <ViewButton
              title={t("slides.view.timerReset")}
              onClick={onTimerReset}
            >
              <RotateCcw size={18} />
            </ViewButton>
          </div>
          <div className="mt-auto flex flex-col gap-3 pt-3 max-md:fixed max-md:inset-x-0 max-md:bottom-0 max-md:border-t-2 max-md:border-slate-800 max-md:bg-white max-md:p-4 dark:max-md:border-neutral-600 dark:max-md:bg-neutral-900">
            <div className="flex items-center gap-3">
              <ViewButton
                title={t("slides.show.previous")}
                disabled={index <= 0}
                onClick={onPrev}
              >
                <ChevronLeft size={24} />
              </ViewButton>
              <span className="min-w-16 text-center text-xl font-bold tabular-nums">
                {current ? `${index + 1} / ${total}` : t("slides.show.ended")}
              </span>
              <button
                type="button"
                title={t("slides.show.next")}
                disabled={!current}
                onClick={onNext}
                className="ui-button-primary h-12 min-w-0 flex-1 text-base"
              >
                <span className="truncate">{t("slides.view.next")}</span>
                <ChevronRight size={22} className="shrink-0" />
              </button>
            </div>
            <div className="flex items-center justify-between gap-3">
              <ViewButton
                title={t("slides.show.black")}
                pressed={black}
                onClick={onBlack}
              >
                <MonitorOff size={20} />
              </ViewButton>
              <span
                className={clsx(
                  "text-2xl font-bold tabular-nums md:hidden",
                  paused && "text-amber-600 dark:text-amber-400",
                )}
              >
                {formatDuration(elapsedMs(timer, now))}
              </span>
              <button
                type="button"
                onClick={onEnd}
                className="ui-button-danger h-12 min-w-0 px-4"
              >
                <X size={18} className="shrink-0" />
                <span className="truncate">{t("slides.view.end")}</span>
              </button>
            </div>
          </div>
        </section>
      </main>
    </div>
  );
};

const SectionLabel: React.FC<{
  text: string;
  detail?: string | null;
  className?: string;
  children?: React.ReactNode;
}> = ({ text, detail, className, children }) => (
  <div className={clsx("flex h-8 shrink-0 items-center gap-2", className)}>
    <h2 className="font-display shrink-0 text-xl">{text}</h2>
    <span className="min-w-0 flex-1 truncate pl-1 text-sm font-semibold text-slate-500 dark:text-neutral-400">
      {detail}
    </span>
    {children}
  </div>
);

const SlidePreview: React.FC<{
  image: string | null | undefined;
  reservedHeight: string;
  cover?: React.ReactNode;
  empty?: React.ReactNode;
}> = ({ image, reservedHeight, cover, empty }) => {
  const { t } = useLocale();
  return (
    <div
      className={clsx(
        "ui-card w-full shrink-0 overflow-hidden",
        empty ? "border-dashed shadow-none" : "bg-slate-200 dark:bg-black",
      )}
    >
      <div
        className="relative flex aspect-video min-h-36 w-full items-center justify-center"
        style={{ maxHeight: `calc(100vh - ${reservedHeight})` }}
      >
        {empty ??
          (image ? (
            <img
              src={image}
              alt=""
              className="h-full w-full object-contain"
              draggable={false}
            />
          ) : (
            <span className="text-sm font-semibold text-slate-600 dark:text-neutral-400">
              {t(
                image === undefined
                  ? "slides.view.rendering"
                  : "slides.show.renderFailed",
              )}
            </span>
          ))}
        {cover ? (
          <div className="absolute inset-0 flex items-center justify-center bg-black p-6 text-center text-white">
            {cover}
          </div>
        ) : null}
      </div>
    </div>
  );
};

const ViewButton: React.FC<{
  title: string;
  onClick: () => void;
  pressed?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ title, onClick, pressed, disabled, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
    className={clsx(
      "ui-icon-button h-12 w-12",
      pressed &&
        "bg-indigo-600 text-white hover:bg-indigo-500 hover:text-white dark:bg-indigo-600 dark:text-white dark:hover:bg-indigo-500 dark:hover:text-white",
    )}
  >
    {children}
  </button>
);
