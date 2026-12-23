import React, { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Copy,
  Eye,
  EyeOff,
  Play,
  Trash2,
} from "lucide-react";
import clsx from "clsx";
import { toast } from "sonner";
import { useLocale } from "../../../context/useLocale";
import { focusEditor } from "./focusFrame";
import { isFarFromRatio, type FrameLike, type Slide } from "./slideModel";
import { SlideNotes } from "./SlideNotes";
import { SlideThumbnail } from "./SlideThumbnail";

const CONFIRM_DELAY_MS = 400;

type SlideCardProps = {
  api: ExcalidrawImperativeAPI | null;
  slide: Slide<FrameLike>;
  renderKey: string;
  number: number | null;
  isFirst: boolean;
  isLast: boolean;
  isActive: boolean;
  canEdit: boolean;
  dropSide: "before" | "after" | null;
  sideBySide: boolean;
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
  number,
  isFirst,
  isLast,
  isActive,
  canEdit,
  dropSide,
  sideBySide,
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
  const confirmShownAtRef = useRef(0);
  const label =
    slide.frame.name || t("slides.untitled", { n: number ?? "" }).trim();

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
            "absolute rounded-full bg-indigo-600 dark:bg-indigo-400",
            sideBySide ? "inset-y-1 w-1" : "inset-x-1 h-1",
            dropSide === "before"
              ? sideBySide
                ? "-left-2.5"
                : "-top-2.5"
              : sideBySide
                ? "-right-2.5"
                : "-bottom-2.5",
          )}
        />
      ) : null}
      <div
        className={clsx(
          "rounded-xl border-2 bg-white transition-shadow dark:bg-neutral-900",
          isActive
            ? "border-indigo-600 dark:border-indigo-400"
            : "border-slate-800 dark:border-neutral-600",
          slide.hidden
            ? "border-dashed shadow-none"
            : isActive
              ? "shadow-[3px_3px_0px_0px_rgba(79,70,229,0.9)] dark:shadow-[3px_3px_0px_0px_rgba(129,140,248,0.55)]"
              : "shadow-[1.5px_1.5px_0px_0px_rgba(30,41,59,0.9)] hover:shadow-[3px_3px_0px_0px_rgba(30,41,59,0.9)] dark:shadow-[1.5px_1.5px_0px_0px_rgba(255,255,255,0.18)] dark:hover:shadow-[3px_3px_0px_0px_rgba(255,255,255,0.18)]",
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
            {canEdit && confirmingDelete ? (
              <button
                type="button"
                autoFocus
                onBlur={() => setConfirmingDelete(false)}
                onMouseDown={(event) => event.preventDefault()}
                onKeyDown={(event) => {
                  if (event.repeat) event.preventDefault();
                }}
                onClick={(event) => {
                  const shownFor = Date.now() - confirmShownAtRef.current;
                  if (shownFor < CONFIRM_DELAY_MS) return;
                  focusEditor(event.currentTarget);
                  onDelete();
                }}
                className="ui-button-danger absolute bottom-2 right-2 h-9 bg-rose-600 px-3 py-0 hover:translate-y-0 hover:bg-rose-600"
              >
                <Trash2 size={15} />
                {t("common.delete")}
              </button>
            ) : canEdit || !slide.hidden ? (
              <div
                className={clsx(
                  "excalidash-slide-reveal ui-button-group absolute bottom-2 right-2",
                  isDragging && "invisible",
                )}
              >
                {slide.hidden ? null : (
                  <CardAction
                    title={t("slides.presentFromHere")}
                    onClick={onPresent}
                  >
                    <Play size={14} fill="currentColor" />
                  </CardAction>
                )}
                {canEdit ? (
                  <>
                    <CardAction
                      title={t(
                        slide.hidden ? "slides.include" : "slides.exclude",
                      )}
                      onClick={onToggleHidden}
                    >
                      {slide.hidden ? <EyeOff size={16} /> : <Eye size={16} />}
                    </CardAction>
                    <CardAction
                      title={t("slides.moveUp")}
                      disabled={isFirst}
                      onClick={() => onMove(-1)}
                    >
                      <ArrowUp size={16} />
                    </CardAction>
                    <CardAction
                      title={t("slides.moveDown")}
                      disabled={isLast}
                      onClick={() => onMove(1)}
                    >
                      <ArrowDown size={16} />
                    </CardAction>
                    <CardAction
                      title={t("slides.duplicate")}
                      onClick={onDuplicate}
                    >
                      <Copy size={15} />
                    </CardAction>
                    <CardAction
                      title={t("slides.delete")}
                      danger
                      onClick={() => {
                        confirmShownAtRef.current = Date.now();
                        setConfirmingDelete(true);
                      }}
                    >
                      <Trash2 size={15} />
                    </CardAction>
                  </>
                ) : null}
              </div>
            ) : null}
          </div>
          <div
            className={clsx(
              "flex h-11 items-center gap-2 border-t-2 px-2",
              slide.hidden && "border-dashed",
              isActive
                ? "border-indigo-600 dark:border-indigo-400"
                : "border-slate-800 dark:border-neutral-600",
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
              {number ?? <EyeOff size={14} aria-hidden="true" />}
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
              <button
                type="button"
                title={t("slides.ratioWarning")}
                aria-label={t("slides.ratioWarning")}
                onClick={() =>
                  toast.warning(t("slides.ratioWarning"), {
                    id: "slides-ratio",
                  })
                }
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-amber-600 transition-colors hover:bg-slate-100 dark:text-amber-400 dark:hover:bg-neutral-800"
              >
                <AlertTriangle size={16} />
              </button>
            ) : null}
            {slide.hidden ? (
              <span className="shrink-0 pr-1 text-xs font-semibold text-slate-500 dark:text-neutral-400">
                {t("slides.hidden")}
              </span>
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
      "ui-button-group-item h-7 w-7 rounded-lg [@media(hover:none)]:h-9 [@media(hover:none)]:w-9",
      danger &&
        "hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400",
    )}
  >
    {children}
  </button>
);
