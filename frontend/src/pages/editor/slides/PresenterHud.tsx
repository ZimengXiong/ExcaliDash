import React from "react";
import {
  Blend,
  ChevronLeft,
  ChevronRight,
  Maximize,
  Minimize,
  MonitorOff,
  NotepadText,
  ScreenShare,
  X,
} from "lucide-react";
import clsx from "clsx";
import { useLocale } from "../../../context/useLocale";
import { keepFocusOnButtonPress } from "./presenterNav";

type PresenterHudProps = {
  controlsRef: React.RefObject<HTMLDivElement>;
  index: number;
  total: number;
  notes: string | null;
  notesOpen: boolean;
  fade: boolean;
  black: boolean;
  fullscreen: boolean;
  viewConnected: boolean;
  secondScreen: boolean;
  onPrev: () => void;
  onNext: () => void;
  onToggleNotes: () => void;
  onToggleFade: () => void;
  onToggleBlack: () => void;
  onToggleFullscreen: () => void;
  onOpenView: () => void;
  onExit: () => void;
};

export const PresenterHud: React.FC<PresenterHudProps> = ({
  controlsRef,
  index,
  total,
  notes,
  notesOpen,
  fade,
  black,
  fullscreen,
  viewConnected,
  secondScreen,
  onPrev,
  onNext,
  onToggleNotes,
  onToggleFade,
  onToggleBlack,
  onToggleFullscreen,
  onOpenView,
  onExit,
}) => {
  const { t } = useLocale();
  return (
    <div
      className="excalidash-presenter-hud"
      onMouseDown={keepFocusOnButtonPress}
      onClick={(event) => event.stopPropagation()}
    >
      {notesOpen && notes !== null ? (
        <div
          role="region"
          aria-label={t("slides.notes")}
          className="excalidash-presenter-surface custom-scrollbar max-h-[28vh] w-full select-text overflow-y-auto whitespace-pre-wrap px-5 py-4 text-lg leading-relaxed [overflow-wrap:anywhere]"
        >
          {notes || (
            <span className="text-slate-500 dark:text-neutral-400">
              {t("slides.show.noNotes")}
            </span>
          )}
        </div>
      ) : null}
      <div
        ref={controlsRef}
        className="excalidash-presenter-surface excalidash-presenter-controls"
      >
        <HudButton
          title={t("slides.show.previous")}
          disabled={index <= 0}
          onClick={onPrev}
        >
          <ChevronLeft size={20} />
        </HudButton>
        <span className="min-w-14 text-center text-sm font-bold tabular-nums">
          {index < total ? `${index + 1} / ${total}` : t("slides.show.ended")}
        </span>
        <HudButton
          title={t("slides.show.next")}
          disabled={index >= total}
          onClick={onNext}
        >
          <ChevronRight size={20} />
        </HudButton>
        <HudSeparator />
        <HudButton
          title={t("slides.show.notes")}
          pressed={notesOpen}
          onClick={onToggleNotes}
        >
          <NotepadText size={18} />
        </HudButton>
        <HudButton
          title={t(
            secondScreen
              ? "slides.show.openViewSecond"
              : "slides.show.openView",
          )}
          pressed={viewConnected}
          highlight={secondScreen}
          onClick={onOpenView}
        >
          <ScreenShare size={18} />
        </HudButton>
        <HudSeparator />
        <HudButton
          title={t("slides.show.fade")}
          pressed={fade}
          onClick={onToggleFade}
        >
          <Blend size={18} />
        </HudButton>
        <HudButton
          title={t("slides.show.black")}
          pressed={black}
          onClick={onToggleBlack}
        >
          <MonitorOff size={18} />
        </HudButton>
        <HudButton
          title={t("slides.show.fullscreen")}
          onClick={onToggleFullscreen}
        >
          {fullscreen ? <Minimize size={18} /> : <Maximize size={18} />}
        </HudButton>
        <HudSeparator />
        <HudButton title={t("slides.show.exit")} onClick={onExit}>
          <X size={20} />
        </HudButton>
      </div>
    </div>
  );
};

const HudSeparator: React.FC = () => (
  <span className="mx-1 h-6 w-0.5 shrink-0 rounded-full bg-slate-200 max-[480px]:hidden dark:bg-neutral-600" />
);

const HudButton: React.FC<{
  title: string;
  onClick: () => void;
  pressed?: boolean;
  highlight?: boolean;
  disabled?: boolean;
  children: React.ReactNode;
}> = ({ title, onClick, pressed, highlight, disabled, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
    className={clsx(
      "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors disabled:pointer-events-none disabled:text-slate-300 max-[480px]:w-8 dark:disabled:text-neutral-600",
      pressed
        ? "bg-indigo-600 text-white hover:bg-indigo-500"
        : "hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-neutral-700 dark:hover:text-indigo-300",
      highlight &&
        !pressed &&
        "text-indigo-600 ring-2 ring-inset ring-indigo-600 dark:text-indigo-300 dark:ring-indigo-400",
    )}
  >
    {children}
  </button>
);
