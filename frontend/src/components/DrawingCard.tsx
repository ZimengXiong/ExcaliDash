import React, { memo, useState, useEffect, useCallback } from "react";
import { PenTool, Check, Clock, Pencil } from "lucide-react";
import type { DrawingSummary, Collection } from "../types";
import { useLocale } from "../context/useLocale";
import { formatDateTime, formatRelativeTime } from "../i18n/format";
import clsx from "clsx";
import { StorageManageModal } from "./StorageManageModal";
import { CollectionPicker } from "./drawing-card/CollectionPicker";
import { DrawingCardContextMenu } from "./drawing-card/DrawingCardContextMenu";
import { hasCachedDrawingPreview } from "./drawing-card/previewCache";
import { useDrawingPreview } from "./drawing-card/useDrawingPreview";
import { usePreviewVisibility } from "./drawing-card/usePreviewVisibility";
import * as api from "../api";
import { InlineEditInput } from "./InlineEditInput";
import { preloadEditor } from "../editorRoute";

interface DrawingCardProps {
  drawing: DrawingSummary;
  collections: Collection[];
  isSelected: boolean;
  isTrash?: boolean;
  isShared?: boolean;
  isSharedCollection?: boolean;
  sharedRole?: DrawingSummary["accessLevel"];
  onToggleSelection: (id: string, e: React.MouseEvent) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onHide?: (id: string) => void;
  onUnhide?: (id: string) => void;
  onMoveToCollection: (id: string, collectionId: string | null) => void;
  onDuplicate: (id: string) => void;
  onClick: (drawing: DrawingSummary, e: React.MouseEvent) => void;
  onDragStart?: (e: React.DragEvent, id: string) => void;
  onDragEnd?: () => void;
  onPreviewReady?: (id: string, preview: string) => () => void;
}

export const DrawingCard = memo(function DrawingCard({
  drawing: summary,
  collections,
  isSelected,
  isTrash = false,
  isShared = false,
  isSharedCollection = false,
  sharedRole,
  onToggleSelection,
  onRename,
  onDelete,
  onHide,
  onUnhide,
  onMoveToCollection,
  onDuplicate,
  onClick,
  onDragStart,
  onDragEnd,
  onPreviewReady,
}: DrawingCardProps) {
  const drawing = sharedRole
    ? { ...summary, accessLevel: sharedRole }
    : summary;
  const [isRenaming, setIsRenaming] = useState(false);
  const [showMoveSubmenu, setShowMoveSubmenu] = useState(false);
  const [showCollectionDropdown, setShowCollectionDropdown] = useState(false);
  const [newName, setNewName] = useState(drawing.name);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [storageAvailable, setStorageAvailable] = useState(false);
  const [showStorageModal, setShowStorageModal] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const { locale, t } = useLocale();
  const { previewContainerRef, isNearViewport, hasBeenNearViewport } =
    usePreviewVisibility(hasCachedDrawingPreview(drawing.id));
  const { previewSvg, buildExportDrawing } = useDrawingPreview(
    drawing,
    hasBeenNearViewport,
  );

  useEffect(() => {
    if (previewSvg) return onPreviewReady?.(drawing.id, previewSvg);
  }, [drawing.id, onPreviewReady, previewSvg]);

  useEffect(() => {
    if (!contextMenu || isShared || isTrash) return;
    let cancelled = false;
    api.isS3Enabled().then((enabled) => {
      if (!cancelled) setStorageAvailable(enabled);
    });
    return () => {
      cancelled = true;
    };
  }, [contextMenu, isShared, isTrash]);

  const handleExport = useCallback(async () => {
    try {
      setIsExporting(true);
      setExportError(null);
      const [{ exportDrawingToFile }, data] = await Promise.all([
        import("../utils/exportUtils"),
        buildExportDrawing(),
      ]);
      await exportDrawingToFile(data);
    } catch (error) {
      console.error("Failed to export drawing", error);
      setExportError(t("drawing.errors.exportFailed"));
      setTimeout(() => setExportError(null), 3000);
    } finally {
      setIsExporting(false);
    }
  }, [buildExportDrawing, t]);

  useEffect(() => {
    if (!contextMenu) return;
    const handleClick = () => setContextMenu(null);
    document.addEventListener("click", handleClick);
    return () => document.removeEventListener("click", handleClick);
  }, [contextMenu]);

  const startRename = () => {
    setNewName(drawing.name);
    setIsRenaming(true);
  };

  const handleRenameCommit = () => {
    const trimmed = newName.trim();
    setIsRenaming(false);
    if (trimmed && trimmed !== drawing.name) {
      onRename(drawing.id, trimmed);
    } else {
      setNewName(drawing.name);
    }
  };

  const handleRenameCancel = () => {
    setIsRenaming(false);
    setNewName(drawing.name);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setContextMenu({ x: e.clientX, y: e.clientY });
    setShowMoveSubmenu(false);
  };

  const preloadDrawing = () => {
    if (isTrash) return;
    void preloadEditor().catch(() => undefined);
  };

  return (
    <>
      <div
        id={`drawing-card-${drawing.id}`}
        onContextMenu={handleContextMenu}
        onPointerEnter={preloadDrawing}
        onFocus={preloadDrawing}
        draggable={!isRenaming && !isShared}
        onDragStart={(e) => {
          if (isRenaming) {
            e.preventDefault();
            return;
          }
          if (isShared) {
            e.preventDefault();
            return;
          }
          e.dataTransfer.setData("drawingId", drawing.id);
          onDragStart?.(e, drawing.id);
        }}
        onDragEnd={onDragEnd}
        className={clsx(
          "drawing-card group relative flex flex-col rounded-2xl border-2 bg-white transition-all duration-200 ease-out dark:bg-neutral-900",
          !isTrash && "hover:-translate-y-1",
          drawing.hidden && "opacity-60",
          isTrash && "opacity-80 grayscale-[0.5]",
          isSelected
            ? "border-indigo-600 shadow-accent dark:border-indigo-400"
            : "border-slate-800 shadow-hard-sm dark:border-neutral-600",
          !isTrash && !isSelected && "hover:shadow-hard",
        )}
      >
        <div
          className="absolute top-2.5 right-2.5 z-20 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200"
          style={{ opacity: isSelected ? 1 : undefined }}
        >
          <button
            onClick={(e) => {
              e.stopPropagation();
              onToggleSelection(drawing.id, e);
            }}
            data-testid={`select-drawing-${drawing.id}`}
            aria-pressed={isSelected}
            aria-label={t(isSelected ? "drawing.deselect" : "drawing.select", {
              name: drawing.name,
            })}
            className={clsx(
              "w-6 h-6 rounded-full border-2 flex items-center justify-center transition-all duration-200",
              isSelected
                ? "bg-indigo-600 dark:bg-indigo-500 border-slate-800 dark:border-indigo-300/60 text-white scale-110"
                : "bg-white dark:bg-neutral-800 border-slate-800 dark:border-neutral-500 hover:bg-indigo-50 dark:hover:bg-neutral-700",
            )}
          >
            {isSelected && <Check size={14} strokeWidth={3} />}
          </button>
        </div>

        <div
          ref={previewContainerRef}
          onClick={(e) => !isTrash && onClick(drawing, e)}
          role={isTrash ? undefined : "button"}
          tabIndex={isTrash ? undefined : 0}
          aria-label={
            isTrash ? undefined : t("drawing.open", { name: drawing.name })
          }
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              e.currentTarget.click();
            }
          }}
          className={clsx(
            "aspect-[16/10] [content-visibility:auto] [contain-intrinsic-size:auto_0px] bg-slate-50 dark:bg-neutral-800/40 relative overflow-hidden flex items-center justify-center border-b-2 rounded-t-[14px] transition-colors",
            isSelected
              ? "border-indigo-600 dark:border-indigo-400"
              : "border-slate-800 dark:border-neutral-600",
            !isTrash && "cursor-pointer active:opacity-70",
            isTrash && "cursor-default",
          )}
        >
          <div className="absolute inset-0 opacity-[0.25] bg-[linear-gradient(to_right,#80808012_1px,transparent_1px),linear-gradient(to_bottom,#80808012_1px,transparent_1px)] [background-size:24px_24px]"></div>
          {isNearViewport && previewSvg ? (
            <div
              className={clsx(
                "w-full h-full p-4 sm:p-5 flex items-center justify-center [&>svg]:w-auto [&>svg]:h-auto [&>svg]:max-w-full [&>svg]:max-h-full [&>svg]:drop-shadow-xs transition-transform duration-550",
                "drawing-preview",
              )}
              dangerouslySetInnerHTML={{ __html: previewSvg }}
            />
          ) : isNearViewport ? (
            <div className="w-16 h-16 sm:w-20 sm:h-20 lg:w-24 lg:h-24 bg-white dark:bg-neutral-900 rounded-2xl flex items-center justify-center text-slate-400 dark:text-neutral-400 border-2 border-slate-200 dark:border-neutral-700 transform group-hover:scale-105 group-hover:rotate-1 transition-all duration-500">
              <PenTool
                size={32}
                strokeWidth={1.5}
                className="sm:w-9 sm:h-9 lg:w-10 lg:h-10"
              />
            </div>
          ) : null}
        </div>

        <div className="px-4 pt-3.5 pb-3 bg-white dark:bg-neutral-900 rounded-b-[14px] relative z-10 flex-1 flex flex-col justify-between gap-2.5">
          <div>
            {isRenaming ? (
              <div
                onClick={(e) => e.stopPropagation()}
                onPointerDown={(e) => e.stopPropagation()}
                onMouseDown={(e) => e.stopPropagation()}
              >
                <InlineEditInput
                  aria-label={t("drawing.name")}
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  onCommit={handleRenameCommit}
                  onCancel={handleRenameCancel}
                  onDragStart={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  className="ui-input -ml-2 h-8 w-[calc(100%+1rem)] rounded-lg px-2 font-bold sm:text-base"
                />
              </div>
            ) : (
              <div className="flex items-center justify-between gap-1.5">
                <h3
                  className="min-w-0 flex-1 text-sm sm:text-base font-bold text-slate-800 dark:text-neutral-100 truncate cursor-text select-none group-hover:text-neutral-900 dark:group-hover:text-white transition-colors"
                  title={drawing.name}
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    const canRename =
                      !isTrash &&
                      (!isShared ||
                        drawing.accessLevel === "edit" ||
                        drawing.accessLevel === "owner");
                    if (canRename) startRename();
                  }}
                >
                  {drawing.name}
                </h3>
                {!isTrash &&
                  (!isShared ||
                    drawing.accessLevel === "edit" ||
                    drawing.accessLevel === "owner") && (
                    <button
                      type="button"
                      aria-label={t("drawing.rename", { name: drawing.name })}
                      title={t("drawing.rename", { name: drawing.name })}
                      onClick={(e) => {
                        e.stopPropagation();
                        startRename();
                      }}
                      className="ui-ghost-button -my-1 -mr-2 h-7 w-7 rounded-lg"
                    >
                      <Pencil size={13} aria-hidden="true" />
                    </button>
                  )}
              </div>
            )}
          </div>

          <div className="relative">
            <div className="flex items-center justify-between gap-2">
              <p
                className="min-w-0 truncate text-[11px] font-medium text-slate-500 dark:text-neutral-400 flex items-center gap-1.5"
                title={formatDateTime(drawing.updatedAt, locale)}
              >
                <Clock size={11} className="shrink-0" />
                <span className="truncate">
                  {formatRelativeTime(drawing.updatedAt, locale)}
                </span>
              </p>

              <CollectionPicker
                drawing={drawing}
                collections={collections}
                isShared={isShared}
                isSharedCollection={isSharedCollection}
                isOpen={showCollectionDropdown}
                onToggle={() =>
                  setShowCollectionDropdown(!showCollectionDropdown)
                }
                onClose={() => setShowCollectionDropdown(false)}
                onMoveToCollection={onMoveToCollection}
              />
            </div>
          </div>
        </div>
      </div>

      {contextMenu && (
        <DrawingCardContextMenu
          drawing={drawing}
          collections={collections}
          position={contextMenu}
          isTrash={isTrash}
          isShared={isShared}
          storageAvailable={!isShared && !isTrash && storageAvailable}
          isExporting={isExporting}
          exportError={exportError}
          showMoveSubmenu={showMoveSubmenu}
          onShowMoveSubmenu={setShowMoveSubmenu}
          onClose={() => setContextMenu(null)}
          onRename={() => {
            startRename();
            setContextMenu(null);
          }}
          onMoveToCollection={onMoveToCollection}
          onDuplicate={onDuplicate}
          onDelete={onDelete}
          onHide={onHide}
          onUnhide={onUnhide}
          onManageStorage={() => {
            setShowStorageModal(true);
            setContextMenu(null);
          }}
          onExport={async (e) => {
            e.stopPropagation();
            await handleExport();
            setContextMenu(null);
          }}
        />
      )}
      {showStorageModal && (
        <StorageManageModal
          isOpen
          drawingId={drawing.id}
          drawingName={drawing.name}
          onClose={() => setShowStorageModal(false)}
        />
      )}
    </>
  );
});
