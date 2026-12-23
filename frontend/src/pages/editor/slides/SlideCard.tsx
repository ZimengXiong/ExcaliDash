import React, { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  Play,
  Trash2,
} from "lucide-react";
import clsx from "clsx";
import { useLocale } from "../../../context/useLocale";
import { focusEditor } from "./focusFrame";
import { isFarFromRatio, type FrameLike, type Slide } from "./slideModel";
import { SlideNotes } from "./SlideNotes";
import { SlideThumbnail } from "./SlideThumbnail";

type SlideCardProps = {
  api: ExcalidrawImperativeAPI | null;
  slide: Slide<FrameLike>;
  renderKey: string;
  position: number;
  isLast: boolean;
  isActive: boolean;
  canEdit: boolean;
  dropSide: "before" | "after" | null;
  isDragging: boolean;
  onSelect: () => void;
  onActivate: () => void;
  onPresent: () => void;
  onToggleHidden: () => void;
  onMove: (offset: -1 | 1) => void;
  onDuplicate: () => void;
  onDelete: () => void;
  onNotes: (notes: string) => void;
  onDragStart: () => void;
  onDragOver: () => boolean;
  onDrop: () => void;
  onDragEnd: () => void;
};

export const SlideCard: React.FC<SlideCardProps> = ({
  api,
  slide,
  renderKey,
  position,
  isLast,
  isActive,
  canEdit,
  dropSide,
  isDragging,
  onSelect,
  onActivate,
  onPresent,
  onToggleHidden,
  onMove,
  onDuplicate,
  onDelete,
  onNotes,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}) => {
  const { t } = useLocale();
  const itemRef = useRef<HTMLLIElement>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const label = slide.frame.name || t("slides.untitled", { n: position });

  useEffect(() => {
    if (isActive) itemRef.current?.scrollIntoView({ block: "nearest" });
  }, [isActive]);

  return (
    <li
      ref={itemRef}
      data-testid="slides-item"
      aria-current={isActive || undefined}
      onDragOver={(event) => {
        if (!onDragOver()) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      onMouseLeave={() => setConfirmingDelete(false)}
      className="group relative scroll-my-4"
    >
      {dropSide ? (
        <div
          className={clsx(
            "absolute inset-x-1 h-1 rounded-full bg-indigo-600 dark:bg-indigo-400",
            dropSide === "before" ? "-top-2.5" : "-bottom-2.5",
          )}
        />
      ) : null}
      <div
        className={clsx(
          "rounded-xl border-2 bg-white transition-shadow dark:bg-neutral-900",
          isActive
            ? "border-indigo-600 shadow-[3px_3px_0px_0px_rgba(79,70,229,0.9)] dark:border-indigo-400 dark:shadow-[3px_3px_0px_0px_rgba(129,140,248,0.55)]"
            : "border-slate-800 shadow-[1.5px_1.5px_0px_0px_rgba(30,41,59,0.9)] hover:shadow-[3px_3px_0px_0px_rgba(30,41,59,0.9)] dark:border-neutral-700 dark:shadow-[1.5px_1.5px_0px_0px_rgba(255,255,255,0.15)] dark:hover:shadow-[3px_3px_0px_0px_rgba(255,255,255,0.18)]",
          isDragging && "opacity-50",
        )}
      >
        <div
          draggable={canEdit}
          onDragStart={(event) => {
            event.dataTransfer.effectAllowed = "move";
            event.dataTransfer.setData("text/plain", slide.frameId);
            onDragStart();
          }}
          onDragEnd={onDragEnd}
          className={clsx(canEdit && "cursor-grab active:cursor-grabbing")}
        >
          <div className="relative">
            <button
              type="button"
              onClick={onSelect}
              title={t("slides.goTo")}
              aria-label={label}
              className="block w-full rounded-t-[10px]"
            >
              {api ? (
                <SlideThumbnail
                  api={api}
                  frameId={slide.frameId}
                  renderKey={renderKey}
                  failedLabel={t("slides.previewFailed")}
                  dimmed={slide.hidden}
                />
              ) : null}
            </button>
            {slide.hidden ? null : (
              <button
                type="button"
                title={t("slides.presentFromHere")}
                aria-label={t("slides.presentFromHere")}
                onClick={onPresent}
                className="excalidash-slide-reveal ui-icon-button absolute bottom-2 right-2 h-8 w-8 rounded-lg"
              >
                <Play size={14} fill="currentColor" />
              </button>
            )}
          </div>
          <div
            className={clsx(
              "relative flex h-11 items-center gap-2 border-t-2 px-2",
              isActive
                ? "border-indigo-600 dark:border-indigo-400"
                : "border-slate-800 dark:border-neutral-700",
            )}
          >
            <span
              className={clsx(
                "flex h-6 min-w-6 shrink-0 items-center justify-center rounded-lg px-1 text-xs font-bold tabular-nums",
                isActive
                  ? "bg-indigo-600 text-white dark:bg-indigo-500"
                  : "bg-slate-100 text-slate-700 dark:bg-neutral-800 dark:text-neutral-200",
              )}
            >
              {position}
            </span>
            <span
              className={clsx(
                "min-w-0 flex-1 truncate text-sm font-bold",
                slide.hidden
                  ? "text-slate-500 dark:text-neutral-400"
                  : "text-slate-800 dark:text-neutral-100",
              )}
              title={label}
            >
              {label}
            </span>
            {isFarFromRatio(slide.frame) ? (
              <span title={t("slides.ratioWarning")} className="shrink-0">
                <AlertTriangle
                  size={16}
                  className="text-amber-500"
                  aria-label={t("slides.ratioWarning")}
                />
              </span>
            ) : null}
            {slide.hidden ? (
              <span className="shrink-0 pr-1 text-xs font-semibold text-slate-500 dark:text-neutral-400">
                {t("slides.hidden")}
              </span>
            ) : null}
            {canEdit && confirmingDelete ? (
              <button
                type="button"
                autoFocus
                onBlur={() => setConfirmingDelete(false)}
                onClick={(event) => {
                  focusEditor(event.currentTarget);
                  onDelete();
                }}
                className="ui-button-danger absolute right-1.5 bg-rose-600 px-2.5 py-1 text-xs hover:translate-y-0 hover:bg-rose-600"
              >
                <Trash2 size={13} />
                {t("slides.delete")}
              </button>
            ) : canEdit ? (
              <div className="excalidash-slide-reveal absolute right-1.5 flex bg-white pl-1.5 dark:bg-neutral-900">
                <CardAction
                  title={t(slide.hidden ? "slides.include" : "slides.exclude")}
                  onClick={onToggleHidden}
                >
                  {slide.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                </CardAction>
                <CardAction
                  title={t("slides.moveUp")}
                  disabled={position === 1}
                  onClick={() => onMove(-1)}
                >
                  <ChevronUp size={16} />
                </CardAction>
                <CardAction
                  title={t("slides.moveDown")}
                  disabled={isLast}
                  onClick={() => onMove(1)}
                >
                  <ChevronDown size={16} />
                </CardAction>
                <CardAction title={t("slides.duplicate")} onClick={onDuplicate}>
                  <Copy size={15} />
                </CardAction>
                <CardAction
                  title={t("slides.delete")}
                  danger
                  onClick={() => setConfirmingDelete(true)}
                >
                  <Trash2 size={15} />
                </CardAction>
              </div>
            ) : null}
          </div>
        </div>
        <SlideNotes
          notes={slide.notes}
          readOnly={!canEdit}
          onOpen={onActivate}
          onCommit={onNotes}
        />
      </div>
    </li>
  );
};

const CardAction: React.FC<{
  title: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
  children: React.ReactNode;
}> = ({ title, onClick, disabled, danger, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    disabled={disabled}
    onClick={onClick}
    className={clsx(
      "ui-button-group-item h-7 w-7 rounded-lg",
      danger &&
        "hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400",
    )}
  >
    {children}
  </button>
);
