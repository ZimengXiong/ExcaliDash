import React, { useRef, useState } from "react";
import { Sidebar } from "@excalidraw/excalidraw";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { Play, Plus, Presentation } from "lucide-react";
import clsx from "clsx";
import { useLocale } from "../../../context/useLocale";
import { ExportMenu } from "./ExportMenu";
import { focusEditor, focusFrame } from "./focusFrame";
import { SLIDE_SHORTCUT_KEYS, useSlideShortcuts } from "./useSlideShortcuts";
import { startPresentation } from "./presenterStore";
import { addSlide, deleteSlide, duplicateSlide } from "./sceneSlides";
import { SlideCard } from "./SlideCard";
import {
  computeOrderPatches,
  getVisibleSlides,
  moveItem,
  withSlideMeta,
  type FrameLike,
} from "./slideModel";
import {
  applyFrameCustomData,
  useFrameSelection,
  useSlides,
} from "./useSlides";
import {
  PANEL_WIDTH_DEFAULT,
  PANEL_WIDTH_MIN,
  usePanelWidth,
} from "./usePanelWidth";
import "./slides.css";

const RESIZE_KEY_STEP = 40;
const LABELLED_ADD_MIN_WIDTH = 370;

const SLIDES_SIDEBAR_NAME = "slides";

export const SlidesTrigger: React.FC = () => {
  const { t } = useLocale();
  return (
    <Sidebar.Trigger
      name={SLIDES_SIDEBAR_NAME}
      title={t("slides.title")}
      className="excalidash-slides-trigger"
      icon={<Presentation size={16} />}
    >
      {t("slides.title")}
    </Sidebar.Trigger>
  );
};

type SlidesSidebarProps = {
  api: ExcalidrawImperativeAPI | null;
  canEdit: boolean;
  drawingName: string;
};

export const SlidesSidebar: React.FC<SlidesSidebarProps> = (props) => {
  const { sidebarRef, docked, setDocked, ...width } = usePanelWidth();
  // Kept here, not in the body, so it also works while the panel is closed.
  const { api } = props;
  const [pickedId, setPickedId] = useState<string | null>(null);
  useFrameSelection(api, setPickedId);
  useSlideShortcuts(api, pickedId, setPickedId, width.getPanelWidth);
  return (
    <Sidebar
      name={SLIDES_SIDEBAR_NAME}
      className="excalidash-slides-sidebar"
      ref={sidebarRef}
      docked={docked}
      onDock={setDocked}
    >
      <SlidesPanelBody
        {...props}
        {...width}
        pickedId={pickedId}
        setPickedId={setPickedId}
      />
    </Sidebar>
  );
};

type PanelWidthControls = Pick<
  ReturnType<typeof usePanelWidth>,
  "width" | "setWidth" | "previewWidth" | "getPanelWidth"
>;

type PickedSlide = {
  pickedId: string | null;
  setPickedId: (frameId: string | null) => void;
};

const SlidesPanelBody: React.FC<
  SlidesSidebarProps & PanelWidthControls & PickedSlide
> = ({
  api,
  canEdit,
  drawingName,
  getPanelWidth,
  pickedId,
  setPickedId,
  ...resize
}) => {
  const { t } = useLocale();
  const { slides, contentKeys, renderKey } = useSlides(api);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  const [sideBySide, setSideBySide] = useState(false);
  const listRef = useRef<HTMLOListElement>(null);

  const activeId = slides.some((slide) => slide.frameId === pickedId)
    ? pickedId
    : (slides[0]?.frameId ?? null);
  const visible = getVisibleSlides(slides);
  const visibleCount = visible.length;
  const numbers = new Map(
    visible.map((slide, index) => [slide.frameId, index + 1]),
  );
  const compact = resize.width < LABELLED_ADD_MIN_WIDTH;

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
    frameId: string,
    patch: Parameters<typeof withSlideMeta>[1],
  ) => {
    if (!api || !canEdit) return;
    const frame = api
      .getSceneElements()
      .find((element) => element.id === frameId);
    if (!frame) return;
    applyFrameCustomData(
      api,
      new Map([[frameId, withSlideMeta(frame as FrameLike, patch)]]),
    );
  };

  const goTo = (frameId: string | null) => {
    if (!api || !frameId) return;
    setPickedId(frameId);
    const frame = api
      .getSceneElements()
      .find((element) => element.id === frameId);
    if (frame) focusFrame(api, frame, getPanelWidth());
  };

  const remove = (index: number) => {
    if (!api || !canEdit) return;
    const { frameId } = slides[index];
    if (frameId === activeId) {
      setPickedId((slides[index + 1] ?? slides[index - 1])?.frameId ?? null);
    }
    deleteSlide(api, frameId);
  };

  const startDrag = (index: number) => {
    if (listRef.current) {
      const columns = getComputedStyle(listRef.current).gridTemplateColumns;
      setSideBySide(columns.split(" ").length > 1);
    }
    setDragIndex(index);
  };

  const endDrag = () => {
    setDragIndex(null);
    setOverIndex(null);
  };

  const dropSideOf = (index: number) => {
    if (dragIndex === null || overIndex !== index || dragIndex === index) {
      return null;
    }
    return index < dragIndex ? "before" : "after";
  };

  return (
    <>
      <ResizeHandle {...resize} />
      <Sidebar.Header>
        <div className="flex min-w-0 items-center gap-3">
          <div className="ui-tile h-9 w-9 bg-indigo-400">
            <Presentation size={17} />
          </div>
          <h2 className="ui-panel-title">{t("slides.title")}</h2>
          {slides.length > 0 ? (
            <span
              title={t("slides.count", {
                visible: visibleCount,
                total: slides.length,
              })}
              className="ui-count"
            >
              {visibleCount}
            </span>
          ) : null}
        </div>
      </Sidebar.Header>
      {slides.length > 0 ? (
        <div className="relative z-10 border-b-2 border-slate-200 px-4 pb-3.5 dark:border-neutral-700">
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => startPresentation()}
              disabled={visibleCount === 0}
              className="ui-button-primary h-10 min-w-0 flex-1 basis-0"
            >
              <Play size={14} fill="currentColor" className="shrink-0" />
              <span className="truncate">{t("slides.present")}</span>
            </button>
            {canEdit ? (
              <button
                type="button"
                onClick={() => api && goTo(addSlide(api, activeId))}
                title={t("slides.add")}
                aria-label={t("slides.add")}
                className={clsx(
                  "ui-button-secondary h-10 shrink-0",
                  compact && "w-10 px-0",
                )}
              >
                <Plus size={16} strokeWidth={2.5} className="shrink-0" />
                {compact ? null : t("slides.add")}
              </button>
            ) : null}
            <ExportMenu
              api={api}
              drawingName={drawingName}
              visibleCount={visibleCount}
            />
          </div>
          {visibleCount > 1 ? (
            <p className="mt-2.5 text-center text-xs font-medium text-slate-500 dark:text-neutral-400 [@media(hover:none)]:hidden">
              {t("slides.jumpHint", { keys: SLIDE_SHORTCUT_KEYS })}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="px-4">
          {canEdit ? (
            <button
              type="button"
              onClick={(event) => {
                if (!api) return;
                focusEditor(event.currentTarget);
                goTo(addSlide(api, null));
              }}
              className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-400 text-slate-700 transition-colors hover:border-indigo-600 hover:bg-indigo-50 hover:text-indigo-600 dark:border-neutral-600 dark:text-neutral-200 dark:hover:border-indigo-400 dark:hover:bg-neutral-800 dark:hover:text-indigo-300"
            >
              <Plus size={28} />
              <span className="font-display text-lg">{t("slides.add")}</span>
            </button>
          ) : (
            <p className="pt-10 text-center text-sm font-semibold text-slate-500 dark:text-neutral-400">
              {t("slides.empty")}
            </p>
          )}
          <p className="mt-3 text-center text-xs font-medium text-slate-500 dark:text-neutral-400">
            {t("slides.emptyHint")}
          </p>
        </div>
      )}
      <ol
        ref={listRef}
        className="custom-scrollbar grid min-h-0 flex-1 auto-rows-min grid-cols-[repeat(auto-fill,minmax(260px,1fr))] items-start gap-4 overflow-y-auto bg-slate-50 p-4 empty:hidden dark:bg-neutral-950"
        data-testid="slides-list"
      >
        {slides.map((slide, index) => (
          <SlideCard
            key={slide.frameId}
            api={api}
            slide={slide}
            renderKey={`${renderKey}|${contentKeys.get(slide.frameId)}`}
            number={numbers.get(slide.frameId) ?? null}
            isFirst={index === 0}
            isLast={index === slides.length - 1}
            isActive={slide.frameId === activeId}
            canEdit={canEdit}
            dropSide={dropSideOf(index)}
            sideBySide={sideBySide}
            isDragging={dragIndex === index}
            onSelect={() => goTo(slide.frameId)}
            onActivate={() => setPickedId(slide.frameId)}
            onPresent={() => startPresentation(slide.frameId)}
            onToggleHidden={() =>
              patchSlide(slide.frameId, { hidden: !slide.hidden })
            }
            onMove={(offset) => reorder(index, index + offset)}
            onDuplicate={() => api && goTo(duplicateSlide(api, slide.frameId))}
            onDelete={() => remove(index)}
            onNotes={(notes) => patchSlide(slide.frameId, { notes })}
            onDragStart={() => startDrag(index)}
            onDragOver={() => {
              if (dragIndex === null) return false;
              if (overIndex !== index) setOverIndex(index);
              return true;
            }}
            onDrop={() => {
              if (dragIndex !== null) reorder(dragIndex, index);
              endDrag();
            }}
            onDragEnd={endDrag}
          />
        ))}
      </ol>
    </>
  );
};

const ResizeHandle: React.FC<Omit<PanelWidthControls, "getPanelWidth">> = ({
  width,
  setWidth,
  previewWidth,
}) => {
  const { t } = useLocale();
  const [resizing, setResizing] = useState(false);
  const dragWidthRef = useRef<number | null>(null);

  const endResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (!resizing) return;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    setResizing(false);
    if (dragWidthRef.current !== null) setWidth(dragWidthRef.current);
    dragWidthRef.current = null;
  };

  return (
    <div
      className="excalidash-slides-resize"
      role="separator"
      aria-orientation="vertical"
      aria-label={t("slides.resize")}
      aria-valuemin={PANEL_WIDTH_MIN}
      aria-valuenow={width}
      title={t("slides.resize")}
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
      onPointerUp={endResize}
      onPointerCancel={endResize}
      onDoubleClick={() => setWidth(PANEL_WIDTH_DEFAULT)}
      onKeyDown={(event) => {
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault();
          event.stopPropagation();
          setWidth(
            width +
              (event.key === "ArrowLeft" ? RESIZE_KEY_STEP : -RESIZE_KEY_STEP),
          );
        }
      }}
    />
  );
};
