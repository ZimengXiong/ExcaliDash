import React, { useCallback, useEffect, useState, useRef } from "react";
import { Layout } from "../components/Layout";
import { Loader2 } from "lucide-react";
import { useNavigate, useSearchParams, useLocation } from "react-router-dom";
import { AppToaster } from "../components/AppToaster";
import { useDebounce } from "../hooks/useDebounce";
import { ConfirmModal } from "../components/ConfirmModal";
import { useUploadFiles } from "../context/UploadContext";
import { useAuth } from "../context/AuthContext";
import { DragOverlayPortal } from "./dashboard/shared";
import { DashboardToolbar } from "./dashboard/DashboardToolbar";
import {
  DragPreview,
  DrawingsGrid,
  FileDropOverlay,
  ViewerActionToast,
} from "./dashboard/DashboardPanels";
import {
  matchesDrawingSearch,
  useDashboardData,
} from "./dashboard/useDashboardData";
import { useDashboardCollectionActions } from "./dashboard/useDashboardCollectionActions";
import { useDashboardDrawingActions } from "./dashboard/useDashboardDrawingActions";
import { useDashboardSelection } from "./dashboard/useDashboardSelection";
import { useDashboardSort } from "./dashboard/useDashboardSort";
import { isSlowConnection, preloadEditor } from "../editorRoute";
import { prefetchDrawing } from "../utils/drawingPrefetch";
import { hasPendingPreviewFetches } from "../utils/previewSvg";
import type { DrawingSummary } from "../types";
import { useLocale } from "../context/useLocale";
const PAGE_SIZE = 24;
const EDITOR_PRELOAD_POLL_MS = 300;
export const Dashboard: React.FC = () => {
  const { sessionGeneration } = useAuth();
  return <DashboardView key={sessionGeneration} />;
};

const DashboardView: React.FC = () => {
  const [searchParams] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { t } = useLocale();
  const selectedCollectionId = React.useMemo(() => {
    if (location.pathname === "/") return undefined;
    if (location.pathname === "/collections") {
      const id = searchParams.get("id");
      if (id === "unorganized") return null;
      return id || undefined;
    }
    return undefined;
  }, [location.pathname, searchParams]);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 200);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [showHidden, setShowHidden] = useState(false);
  const [showBulkMoveMenu, setShowBulkMoveMenu] = useState(false);
  const [showSortMenu, setShowSortMenu] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const loaderRef = useRef<HTMLDivElement>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const {
    sortConfig,
    sortOptions,
    currentSortOption,
    handleSortFieldChange: setSortField,
    handleSortDirectionToggle,
  } = useDashboardSort();
  const uploadFiles = useUploadFiles();
  const resetSelection = React.useCallback(() => {
    setSelectedIds(new Set());
  }, [setSelectedIds]);
  const setSelectedCollectionId = (id: string | null | undefined) => {
    if (id !== selectedCollectionId) resetSelection();
    if (id === undefined) {
      navigate("/");
    } else if (id === null) {
      navigate("/collections?id=unorganized");
    } else {
      navigate(`/collections?id=${id}`);
    }
  };
  const {
    listKey,
    drawings,
    setDrawings,
    collections,
    setCollections,
    setTotalCount,
    isFetchingMore,
    isLoading,
    hasMore,
    refreshData,
    refreshDrawings,
    refreshCurrentDrawings,
    fetchMore,
  } = useDashboardData({
    debouncedSearch,
    selectedCollectionId,
    sortField: sortConfig.field,
    sortDirection: sortConfig.direction,
    pageSize: PAGE_SIZE,
    showHidden,
    onRefreshSuccess: resetSelection,
  });
  useEffect(() => {
    if (isLoading || isSlowConnection()) return;
    let idle: number | null = null;
    const poll = window.setInterval(() => {
      if (hasPendingPreviewFetches()) return;
      window.clearInterval(poll);
      const preload = () => void preloadEditor().catch(() => undefined);
      if (typeof window.requestIdleCallback === "function") {
        idle = window.requestIdleCallback(preload);
      } else {
        preload();
      }
    }, EDITOR_PRELOAD_POLL_MS);
    return () => {
      window.clearInterval(poll);
      if (idle !== null) window.cancelIdleCallback(idle);
    };
  }, [isLoading]);
  const [selectionView, setSelectionView] = useState(listKey);
  if (selectionView !== listKey) {
    setSelectionView(listKey);
    setSelectedIds(new Set());
    setShowBulkMoveMenu(false);
  }
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore) {
          fetchMore();
        }
      },
      { threshold: 0.1 },
    );
    if (loaderRef.current) {
      observer.observe(loaderRef.current);
    }
    return () => observer.disconnect();
  }, [fetchMore, hasMore]);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const dragCounter = useRef(0);
  const handleDragEnter = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes("Files")) {
      dragCounter.current += 1;
      if (dragCounter.current === 1) {
        setIsDraggingFile(true);
      }
    }
  }, []);
  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.dataTransfer.types.includes("Files")) {
      dragCounter.current -= 1;
      if (dragCounter.current === 0) {
        setIsDraggingFile(false);
      }
    }
  }, []);
  // Filter by the live search term while the debounced request is pending,
  // so each keystroke narrows the grid immediately.
  const sortedDrawings = React.useMemo(
    () => drawings.filter((drawing) => matchesDrawingSearch(drawing, search)),
    [drawings, search],
  );
  const selection = useDashboardSelection({
    drawings: sortedDrawings,
    selectedIds,
    setSelectedIds,
    searchInputRef,
  });
  const { handleToggleSelection, shouldSelectDrawing } = selection;
  const handleDrawingClick = useCallback(
    (drawing: DrawingSummary, event: React.MouseEvent) => {
      if (shouldSelectDrawing(event)) {
        handleToggleSelection(drawing.id, event);
      } else {
        prefetchDrawing(drawing.id);
        navigate(`/editor/${drawing.id}`, {
          state: { drawingName: drawing.name },
        });
      }
    },
    [handleToggleSelection, navigate, shouldSelectDrawing],
  );
  const changeSearch = useCallback(
    (next: string) => {
      setSearch(next);
      resetSelection();
    },
    [resetSelection, setSearch],
  );
  const clearSearch = useCallback(() => changeSearch(""), [changeSearch]);
  const handleSortFieldChange = (field: typeof sortConfig.field) => {
    setSortField(field);
    setShowSortMenu(false);
  };
  const actions = useDashboardDrawingActions({
    listKey,
    sortField: sortConfig.field,
    sortDirection: sortConfig.direction,
    drawings,
    setDrawings,
    collections,
    selectedCollectionId,
    selectedIds,
    setSelectedIds,
    setTotalCount,
    showHidden,
    uploadFiles,
    refreshDrawings,
    refreshCurrentDrawings,
    navigate,
  });
  const collectionActions = useDashboardCollectionActions({
    selectedCollectionId,
    setSelectedCollectionId,
    setCollections,
    refreshData,
  });
  const viewTitle = React.useMemo(() => {
    if (selectedCollectionId === undefined) return t("sidebar.allDrawings");
    if (selectedCollectionId === null) return t("sidebar.unorganized");
    if (selectedCollectionId === "shared") return t("sidebar.sharedWithMe");
    if (selectedCollectionId === "trash") return t("sidebar.trash");
    const collection = collections.find((c) => c.id === selectedCollectionId);
    return collection ? collection.name : t("collection.fallbackName");
  }, [selectedCollectionId, collections, t]);
  const visibleCollections = React.useMemo(
    () => collections.filter((c) => c.id !== "trash"),
    [collections],
  );
  return (
    <Layout
      collections={visibleCollections}
      selectedCollectionId={selectedCollectionId}
      onSelectCollection={setSelectedCollectionId}
      onCreateCollection={collectionActions.handleCreateCollection}
      onEditCollection={collectionActions.handleEditCollection}
      onDeleteCollection={collectionActions.handleDeleteCollection}
      onDrop={actions.isSharedView ? undefined : actions.handleDrop}
    >
      {" "}
      <AppToaster />
      <DragPreview preview={actions.dragPreviewDrawings} />{" "}
      {selection.isDragSelecting && selection.selectionBounds && (
        <DragOverlayPortal>
          {" "}
          <div
            className="fixed z-50 pointer-events-none rounded-md border-2 border-indigo-600 bg-indigo-500/15 dark:border-indigo-400"
            style={{
              left: selection.selectionBounds.left,
              top: selection.selectionBounds.top,
              width: selection.selectionBounds.width,
              height: selection.selectionBounds.height,
            }}
          />{" "}
        </DragOverlayPortal>
      )}{" "}
      <h1 className="ui-page-title"> {viewTitle} </h1>{" "}
      <ViewerActionToast message={actions.viewerActionError} />{" "}
      <DashboardToolbar
        search={search}
        searchInputRef={searchInputRef}
        sortConfig={sortConfig}
        sortOptions={sortOptions}
        currentSortOption={currentSortOption}
        showSortMenu={showSortMenu}
        sortedDrawingsCount={sortedDrawings.length}
        allSelected={selection.allSelected}
        hasSelection={selection.hasSelection}
        isTrashView={actions.isTrashView}
        isSharedView={actions.isSharedView}
        isSharedCollection={actions.isSharedCollection}
        currentCollection={actions.currentCollection}
        showBulkMoveMenu={showBulkMoveMenu}
        selectedCount={selectedIds.size}
        showHidden={showHidden}
        collections={collections}
        onSearchChange={changeSearch}
        onShowSortMenuChange={setShowSortMenu}
        onSortFieldChange={handleSortFieldChange}
        onSortDirectionToggle={handleSortDirectionToggle}
        onShowHiddenChange={setShowHidden}
        onSelectAll={selection.handleSelectAll}
        onBulkDeleteClick={actions.handleBulkDeleteClick}
        onBulkDuplicate={actions.handleBulkDuplicate}
        onShowBulkMoveMenuChange={setShowBulkMoveMenu}
        onBulkMove={actions.handleBulkMove}
        onImportDrawings={actions.handleImportDrawings}
        onCreateDrawing={actions.handleCreateDrawing}
        onViewerActionError={actions.handleViewerActionError}
      />{" "}
      <div
        className="min-h-full select-none relative"
        onMouseDown={selection.handleMouseDown}
        ref={containerRef}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDraggingFile && e.dataTransfer.types.includes("Files")) {
            setIsDraggingFile(true);
          }
        }}
        onDragEnter={handleDragEnter}
        onDragLeave={handleDragLeave}
        onDrop={(e) => {
          setIsDraggingFile(false);
          dragCounter.current = 0;
          const target =
            selectedCollectionId === undefined ? null : selectedCollectionId;
          if (actions.isSharedView) return;
          actions.handleDrop(e, target);
        }}
      >
        {" "}
        {isDraggingFile && <FileDropOverlay viewTitle={viewTitle} />}{" "}
        <DrawingsGrid
          drawings={sortedDrawings}
          collections={collections}
          selectedIds={selectedIds}
          emptySearch={sortedDrawings.length === 0 ? search : ""}
          isLoading={isLoading && sortedDrawings.length === 0}
          isDraggingFile={isDraggingFile}
          isTrashView={actions.isTrashView}
          isSharedView={actions.isSharedView}
          isSharedCollection={actions.isSharedCollection}
          sharedRole={
            actions.isSharedCollection
              ? (actions.currentCollection?.sharedRole ?? undefined)
              : undefined
          }
          onClearSearch={clearSearch}
          onToggleSelection={handleToggleSelection}
          onRename={actions.handleRenameDrawing}
          onDelete={actions.handleDeleteDrawing}
          onHide={actions.handleHideSharedDrawing}
          onUnhide={actions.handleUnhideSharedDrawing}
          onDuplicate={actions.handleDuplicateDrawing}
          onMoveToCollection={actions.handleMoveToCollection}
          onClick={handleDrawingClick}
          onDragStart={actions.handleCardDragStart}
          onDragEnd={actions.handleCardDragEnd}
          onPreviewReady={actions.handlePreviewReady}
        />{" "}
        <div
          ref={loaderRef}
          className="py-8 flex justify-center items-center h-20"
        >
          {" "}
          {isFetchingMore && (
            <div className="flex items-center gap-2 font-bold text-indigo-600 dark:text-indigo-400 animate-in fade-in slide-in-from-bottom-2">
              {" "}
              <Loader2 size={24} className="animate-spin" />{" "}
              <span>{t("dashboard.loadingMore")}</span>{" "}
            </div>
          )}{" "}
        </div>{" "}
      </div>{" "}
      <ConfirmModal
        isOpen={!!actions.drawingToDelete}
        title={t("dashboard.deleteDrawing.title")}
        message={t("dashboard.deleteDrawing.message")}
        confirmText={t("dashboard.deletePermanently")}
        onConfirm={() =>
          actions.drawingToDelete &&
          actions.executePermanentDelete(actions.drawingToDelete)
        }
        onCancel={() => actions.setDrawingToDelete(null)}
      />{" "}
      <ConfirmModal
        isOpen={actions.showBulkDeleteConfirm}
        title={t("dashboard.bulkDelete.title")}
        message={t("dashboard.bulkDelete.message", { count: selectedIds.size })}
        confirmText={t("dashboard.bulkDelete.confirm", {
          count: selectedIds.size,
        })}
        onConfirm={actions.executeBulkPermanentDelete}
        onCancel={() => actions.setShowBulkDeleteConfirm(false)}
      />{" "}
      <ConfirmModal
        isOpen={actions.showImportError.isOpen}
        title={t("dashboard.importFailed")}
        message={actions.showImportError.message}
        confirmText={t("common.ok")}
        showCancel={false}
        isDangerous={false}
        variant="error"
        onConfirm={() =>
          actions.setShowImportError({ isOpen: false, message: "" })
        }
        onCancel={() =>
          actions.setShowImportError({ isOpen: false, message: "" })
        }
      />{" "}
    </Layout>
  );
};
