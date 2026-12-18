import React, { useRef, useState } from "react";
import { Sidebar } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Eye,
  EyeOff,
  GripVertical,
  LocateFixed,
  Play,
  Presentation,
} from "lucide-react";
import clsx from "clsx";
import {
  computeOrderPatches,
  getVisibleSlides,
  isFarFromRatio,
  moveItem,
  withSlideMeta,
  type FrameLike,
  type Slide,
} from "./slideModel";
import { focusFrame } from "./focusFrame";
import { startPresentation } from "./presenterStore";
import { DeckExportBar } from "./DeckExportBar";
import { SlideThumbnail } from "./SlideThumbnail";
import { useSlidesT } from "./slidesI18n";
import { applyFrameCustomData, useSlides } from "./useSlides";
import {
  PANEL_WIDTH_DEFAULT,
  PANEL_WIDTH_MIN,
  usePanelWidth,
} from "./usePanelWidth";
import "./slides.css";

/** Panel width from which thumbnail and notes sit side by side. */
const WIDE_LAYOUT_MIN = 640;
const RESIZE_KEY_STEP = 40;

export const SLIDES_SIDEBAR_NAME = "slides";

/** Toolbar button (top-right of the canvas) that toggles the Slides sidebar. */
export const SlidesTrigger: React.FC = () => {
  const t = useSlidesT();
  return (
    <Sidebar.Trigger
      name={SLIDES_SIDEBAR_NAME}
      title={t("open")}
      className="excalidash-slides-trigger"
      icon={<Presentation size={16} />}
    >
      {t("open")}
    </Sidebar.Trigger>
  );
};

type SlidesSidebarProps = {
  api: ExcalidrawImperativeAPI | null;
  canEdit: boolean;
  /** Used as the file name of PDF / PPTX exports. */
  drawingName: string;
};

/**
 * Slides panel: lists frames in deck order with thumbnails; reorder by drag or
 * buttons, include/exclude, jump to the frame and edit speaker notes. Must be
 * rendered as a child of <Excalidraw>.
 */
export const SlidesSidebar: React.FC<SlidesSidebarProps> = (props) => {
  const { sidebarRef, docked, setDocked, ...width } = usePanelWidth();
  // Excalidraw renders a sidebar's children only while it is open, so the
  // slide list is not recomputed on every canvas change while it is closed.
  return (
    <Sidebar
      name={SLIDES_SIDEBAR_NAME}
      className="excalidash-slides-sidebar"
      ref={sidebarRef}
      docked={docked}
      onDock={setDocked}
    >
      <SlidesPanelBody {...props} {...width} />
    </Sidebar>
  );
};

type PanelWidthControls = Pick<
  ReturnType<typeof usePanelWidth>,
  "width" | "setWidth" | "previewWidth" | "getPanelWidth"
>;

const SlidesPanelBody: React.FC<SlidesSidebarProps & PanelWidthControls> = ({
  api,
  canEdit,
  drawingName,
  width,
  setWidth,
  previewWidth,
  getPanelWidth,
}) => {
  const t = useSlidesT();
  const { slides, contentKeys, renderKey } = useSlides(api);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [resizing, setResizing] = useState(false);
  // Width reached during a drag; committed (one render) on pointer up.
  const dragWidthRef = useRef<number | null>(null);
  const wide = width >= WIDE_LAYOUT_MIN;

  const endResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!resizing) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizing(false);
    if (dragWidthRef.current !== null) setWidth(dragWidthRef.current);
    dragWidthRef.current = null;
  };

  const reorder = (from: number, to: number) => {
    if (!api || !canEdit) return;
    const orderedIds = moveItem(
      slides.map((slide) => slide.frameId),
      from,
      to,
    );
    applyFrameCustomData(
      api,
      computeOrderPatches(api.getSceneElements(), orderedIds),
    );
  };

  const patchSlide = (
    slide: Slide,
    patch: Parameters<typeof withSlideMeta>[1],
  ) => {
    if (!api || !canEdit) return;
    const current = api
      .getSceneElements()
      .find((element) => element.id === slide.frameId);
    if (!current) return;
    applyFrameCustomData(
      api,
      new Map([[slide.frameId, withSlideMeta(current as FrameLike, patch)]]),
    );
  };

  const goTo = (slide: Slide) => {
    if (!api) return;
    const frame = api
      .getSceneElements()
      .find((element) => element.id === slide.frameId);
    if (frame) focusFrame(api, frame, getPanelWidth());
  };

  const endDrag = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  const visibleCount = getVisibleSlides(slides).length;

  return (
    <>
      <div
        className="excalidash-slides-resize"
        role="separator"
        aria-orientation="vertical"
        aria-label={t("resize")}
        aria-valuemin={PANEL_WIDTH_MIN}
        aria-valuenow={width}
        title={t("resize")}
        tabIndex={0}
        data-dragging={resizing}
        onPointerDown={(event) => {
          event.preventDefault();
          event.currentTarget.setPointerCapture(event.pointerId);
          setResizing(true);
        }}
        onPointerMove={(event) => {
          if (!resizing) return;
          const panel = event.currentTarget.closest(".sidebar");
          if (!panel) return;
          dragWidthRef.current = previewWidth(
            panel.getBoundingClientRect().right - event.clientX,
          );
        }}
        onPointerUp={(event) => endResize(event)}
        onPointerCancel={(event) => endResize(event)}
        onDoubleClick={() => setWidth(PANEL_WIDTH_DEFAULT)}
        onKeyDown={(event) => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
            event.preventDefault();
            event.stopPropagation();
            setWidth(
              width +
                (event.key === "ArrowLeft"
                  ? RESIZE_KEY_STEP
                  : -RESIZE_KEY_STEP),
            );
          }
        }}
      />
      <Sidebar.Header>
        <div className="flex items-center gap-2 text-base font-semibold">
          <Presentation
            size={20}
            className="text-indigo-600 dark:text-indigo-400"
          />
          {t("title")}
          {slides.length > 0 ? (
            <span className="rounded-full bg-indigo-100 px-2 text-xs font-semibold text-indigo-700 dark:bg-indigo-900/50 dark:text-indigo-200">
              {slides.length}
            </span>
          ) : null}
          <button
            type="button"
            onClick={() => startPresentation()}
            disabled={visibleCount === 0}
            title={t("present")}
            className="ml-2 flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-1.5 text-sm font-semibold text-white shadow-sm hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Play size={14} fill="currentColor" />
            {t("present")}
          </button>
        </div>
      </Sidebar.Header>
      <div className="excalidash-slides-scroll flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-4 pt-2">
        {slides.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500 dark:text-gray-400">
            {t("empty")}
          </p>
        ) : (
          <p className="text-sm text-gray-600 dark:text-gray-300">
            {t("count", { visible: visibleCount, total: slides.length })}
          </p>
        )}
        {slides.length > 0 ? (
          <DeckExportBar
            api={api}
            drawingName={drawingName}
            visibleCount={visibleCount}
          />
        ) : null}
        {!canEdit && slides.length > 0 ? (
          <p className="text-xs text-amber-700 dark:text-amber-300">
            {t("readOnly")}
          </p>
        ) : null}
        <ol className="flex flex-col gap-3" data-testid="slides-list">
          {slides.map((slide, index) => {
            const label = slide.frame.name || t("slide", { n: index + 1 });
            return (
              <li
                key={slide.frameId}
                data-testid="slides-item"
                draggable={canEdit}
                onDragStart={(event) => {
                  setDragIndex(index);
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", slide.frameId);
                }}
                onDragOver={(event) => {
                  if (dragIndex === null) return;
                  event.preventDefault();
                  event.dataTransfer.dropEffect = "move";
                  if (overIndex !== index) setOverIndex(index);
                }}
                onDrop={(event) => {
                  event.preventDefault();
                  if (dragIndex !== null) reorder(dragIndex, index);
                  endDrag();
                }}
                onDragEnd={endDrag}
                className={clsx(
                  "rounded-xl border p-3 shadow-sm transition-colors",
                  "border-gray-300 bg-white hover:border-indigo-300 dark:border-neutral-600 dark:bg-neutral-900 dark:hover:border-indigo-700",
                  overIndex === index &&
                    dragIndex !== index &&
                    "border-indigo-500 ring-1 ring-indigo-500",
                  dragIndex === index && "opacity-50",
                  slide.hidden && "opacity-60",
                )}
              >
                <div className="mb-2 flex items-center gap-1 text-sm">
                  {canEdit ? (
                    <GripVertical
                      size={16}
                      className="shrink-0 cursor-grab text-gray-400"
                      aria-hidden
                    />
                  ) : null}
                  <span className="flex h-6 min-w-6 shrink-0 items-center justify-center rounded-md bg-indigo-600 px-1.5 text-xs font-bold tabular-nums text-white">
                    {index + 1}
                  </span>
                  <span
                    className={clsx(
                      "min-w-0 flex-1 truncate font-medium",
                      slide.hidden && "line-through",
                    )}
                    title={label}
                  >
                    {label}
                  </span>
                  {slide.hidden ? (
                    <span className="shrink-0 rounded bg-gray-200 px-1.5 text-[10px] font-semibold uppercase tracking-wide text-gray-700 dark:bg-neutral-700 dark:text-gray-200">
                      {t("hiddenBadge")}
                    </span>
                  ) : null}
                  {isFarFromRatio(slide.frame) ? (
                    <span title={t("ratioWarning")}>
                      <AlertTriangle
                        size={16}
                        className="text-amber-500"
                        aria-label={t("ratioWarning")}
                      />
                    </span>
                  ) : null}
                  <IconButton
                    title={t("presentFromHere")}
                    disabled={slide.hidden}
                    onClick={() => startPresentation(slide.frameId)}
                  >
                    <Play size={16} />
                  </IconButton>
                  <IconButton title={t("goTo")} onClick={() => goTo(slide)}>
                    <LocateFixed size={16} />
                  </IconButton>
                  {canEdit ? (
                    <>
                      <IconButton
                        title={slide.hidden ? t("include") : t("exclude")}
                        pressed={!slide.hidden}
                        onClick={() =>
                          patchSlide(slide, { hidden: !slide.hidden })
                        }
                      >
                        {slide.hidden ? (
                          <EyeOff size={16} />
                        ) : (
                          <Eye size={16} />
                        )}
                      </IconButton>
                      <IconButton
                        title={t("moveUp")}
                        disabled={index === 0}
                        onClick={() => reorder(index, index - 1)}
                      >
                        <ChevronUp size={16} />
                      </IconButton>
                      <IconButton
                        title={t("moveDown")}
                        disabled={index === slides.length - 1}
                        onClick={() => reorder(index, index + 1)}
                      >
                        <ChevronDown size={16} />
                      </IconButton>
                    </>
                  ) : null}
                </div>
                <div
                  className={clsx(
                    "grid gap-3",
                    wide ? "grid-cols-[3fr_2fr]" : "grid-cols-1",
                  )}
                >
                  <button
                    type="button"
                    className="block w-full"
                    onClick={() => goTo(slide)}
                    title={t("goTo")}
                  >
                    {api ? (
                      <SlideThumbnail
                        api={api}
                        frameId={slide.frameId}
                        renderKey={`${renderKey}|${contentKeys.get(slide.frameId)}`}
                        label={label}
                        failedLabel={t("previewFailed")}
                      />
                    ) : null}
                  </button>
                  <NotesField
                    notes={slide.notes}
                    readOnly={!canEdit}
                    label={t("notes")}
                    placeholder={t("notesPlaceholder")}
                    onCommit={(notes) => patchSlide(slide, { notes })}
                    tall={wide}
                  />
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </>
  );
};

const IconButton: React.FC<{
  title: string;
  onClick: () => void;
  disabled?: boolean;
  pressed?: boolean;
  children: React.ReactNode;
}> = ({ title, onClick, disabled, pressed, children }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    aria-pressed={pressed}
    disabled={disabled}
    onClick={onClick}
    className="rounded-md p-1.5 text-gray-700 hover:bg-indigo-50 hover:text-indigo-700 disabled:opacity-30 disabled:hover:bg-transparent dark:text-gray-200 dark:hover:bg-neutral-800 dark:hover:text-indigo-300"
  >
    {children}
  </button>
);

/**
 * Notes textarea. While focused it edits a local draft; the frame is updated
 * once on blur (one undo step, one sync delta) instead of on every keystroke.
 * When not focused it shows the live value, so remote edits appear.
 */
const NotesField: React.FC<{
  notes: string;
  readOnly: boolean;
  label: string;
  placeholder: string;
  onCommit: (notes: string) => void;
  /** Fill the height next to the thumbnail (wide layout). */
  tall?: boolean;
}> = ({ notes, readOnly, label, placeholder, onCommit, tall }) => {
  const [draft, setDraft] = useState<string | null>(null);
  if (readOnly && !notes) return null;
  return (
    <textarea
      aria-label={label}
      placeholder={placeholder}
      readOnly={readOnly}
      rows={tall ? 5 : 3}
      value={draft ?? notes}
      onFocus={() => setDraft(notes)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={() => {
        if (draft !== null && draft !== notes) onCommit(draft);
        setDraft(null);
      }}
      onKeyDown={(event) => {
        // Keep Excalidraw shortcuts (e.g. Delete, letters) out of the canvas.
        event.stopPropagation();
        if (event.key === "Escape") event.currentTarget.blur();
      }}
      className={clsx(
        "excalidash-slides-notes w-full resize-y rounded-md border border-gray-300 bg-transparent px-2 py-1.5 text-sm outline-none focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 dark:border-neutral-600",
        tall && "h-full min-h-24",
      )}
    />
  );
};
