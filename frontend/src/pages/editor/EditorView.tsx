import React from "react";
import type { DrawingSnapshotFull } from "../../api";
import { HistoryPreviewCanvas } from "./HistoryPreviewCanvas";
import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CloudOff,
  Download,
  History,
  Loader2,
  Pencil,
  Share2,
} from "lucide-react";
import clsx from "clsx";
import { AppToaster } from "../../components/AppToaster";
import { LanguageSelector } from "../../components/LanguageSelector";
import { InlineEditInput } from "../../components/InlineEditInput";
import { GridStepSelector } from "../../components/GridStepSelector";
import { ShareModal } from "../../components/ShareModal";
import { UserAvatar as ProfileAvatar } from "../../components/UserAvatar";
import type { UserIdentity } from "../../utils/identity";
import { UIOptions, validateEmbeddableUrl } from "./shared";
import { useLocale } from "../../context/useLocale";
import type { Peer } from "./useEditorCollaboration";
import { SlidesSidebar, SlidesTrigger } from "./slides/SlidesPanel";
import { PresentMenuItem, SlidesPresenter } from "./slides/Presenter";

type EditorViewProps = {
  id?: string;
  accessLevel: "none" | "view" | "edit" | "owner";
  autoHideEnabled: boolean;
  autosaveFailing: boolean;
  canEdit: boolean;
  drawingName: string;
  editorContainerRef: React.RefObject<HTMLDivElement>;
  initialData: any;
  isHeaderVisible: boolean;
  isHistoryOpen: boolean;
  historyPreview: DrawingSnapshotFull | null;
  historyButtonRef: React.RefObject<HTMLButtonElement>;
  shareButtonRef: React.RefObject<HTMLButtonElement>;
  isRenaming: boolean;
  isSavingOnLeave: boolean;
  isSceneLoading: boolean;
  langCode: string;
  loadError: string | null;
  me: UserIdentity;
  newName: string;
  peers: Peer[];
  followedUserId: string | null;
  onToggleFollow: (peer: Peer) => void;
  theme: string;
  onBackClick: () => void;
  onBackIntent: () => void;
  onCanvasChange: (
    elements: readonly any[],
    appState: any,
    files?: Record<string, any>,
  ) => void;
  onCanvasDropCapture: (event: React.DragEvent<HTMLDivElement>) => void;
  generateIdForFile: (file: File) => string | Promise<string>;
  onExportClick: () => void;
  onLibraryChange: (items: readonly any[]) => void;
  onNavigateHome: () => void;
  onNewNameChange: (value: string) => void;
  onPointerUpdate: (payload: any) => void;
  onRenameCancel: () => void;
  onRenameStart: () => void;
  onRenameSubmit: () => void;
  onSetExcalidrawAPI: (api: any) => void;
  /** Excalidraw API once the editor is ready, for the Slides panel. */
  slidesAPI: any;
  onSetLangCode: (langCode: string) => void;
  gridStep: number;
  onSetGridStep: (gridStep: number) => void;
  onShareOpen: () => void;
  isShareOpen: boolean;
  onCloseShare: () => void;
  onHistoryOpen: () => void;
  onToggleAutoHide: () => void;
  onToggleTheme: () => void;
  hasBoardDefaultStyle: boolean;
  onSetBoardDefaultStyle: () => void;
  onClearBoardDefaultStyle: () => void;
};

const CollaboratorAvatar = ({
  user,
  label,
  inactive = false,
  followed = false,
  onClick,
}: {
  user: UserIdentity;
  label: string;
  inactive?: boolean;
  followed?: boolean;
  onClick?: () => void;
}) => {
  const { t } = useLocale();
  const title = onClick
    ? t(followed ? "editor.stopFollowing" : "editor.follow", { name: label })
    : label;
  const avatar = (
    <ProfileAvatar
      name={user.name}
      size="toolbar"
      className={clsx(
        "transition-all duration-300",
        inactive && "opacity-30 grayscale",
      )}
    />
  );
  return (
    <div className="relative group" data-testid="collaborator-avatar">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-pressed={followed}
          aria-label={title}
          className={clsx(
            "block rounded-[38%]",
            followed &&
              "ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-neutral-900",
          )}
        >
          {avatar}
        </button>
      ) : (
        avatar
      )}
      <div className="pointer-events-none absolute right-0 top-full z-50 mt-2 whitespace-nowrap rounded-lg border-2 border-slate-800 bg-slate-900 px-2 py-1 text-xs font-semibold text-white dark:border-neutral-600 dark:bg-neutral-800 opacity-0 transition-opacity group-hover:opacity-100">
        {title}
      </div>
    </div>
  );
};

export const EditorView: React.FC<EditorViewProps> = ({
  id,
  accessLevel,
  autoHideEnabled,
  autosaveFailing,
  canEdit,
  drawingName,
  editorContainerRef,
  initialData,
  isHeaderVisible,
  isHistoryOpen,
  historyPreview,
  historyButtonRef,
  shareButtonRef,
  isRenaming,
  isSavingOnLeave,
  isSceneLoading,
  langCode,
  loadError,
  me,
  newName,
  peers,
  followedUserId,
  onToggleFollow,
  theme,
  onBackClick,
  onBackIntent,
  onCanvasChange,
  onCanvasDropCapture,
  generateIdForFile,
  onExportClick,
  onLibraryChange,
  onNavigateHome,
  onNewNameChange,
  onPointerUpdate,
  onRenameCancel,
  onRenameStart,
  onRenameSubmit,
  onSetExcalidrawAPI,
  slidesAPI,
  onSetLangCode,
  gridStep,
  onSetGridStep,
  onShareOpen,
  isShareOpen,
  onCloseShare,
  onHistoryOpen,
  onToggleAutoHide,
  onToggleTheme,
  hasBoardDefaultStyle,
  onSetBoardDefaultStyle,
  onClearBoardDefaultStyle,
}) => {
  const { t } = useLocale();
  return (
    <div
      className="h-screen flex flex-col bg-white dark:bg-neutral-950 overflow-hidden"
      onKeyDownCapture={(event) => {
        if (event.altKey && event.shiftKey && event.code === "KeyD") {
          event.preventDefault();
          event.stopPropagation();
          onToggleTheme();
        }
      }}
    >
      <header
        className={clsx(
          "fixed left-0 right-0 top-0 z-10 flex h-16 items-center justify-between gap-2 border-b-2 border-slate-800 bg-white px-2 transition-all duration-300 sm:px-4 dark:border-neutral-600 dark:bg-neutral-900",
          isHeaderVisible || isShareOpen
            ? "translate-y-0"
            : "-translate-y-full",
        )}
      >
        <div className="flex min-w-0 flex-1 items-center gap-1 sm:gap-2">
          <button
            onClick={onBackClick}
            onPointerEnter={onBackIntent}
            onFocus={onBackIntent}
            disabled={isSavingOnLeave}
            aria-label={t("editor.backToDashboard")}
            className={clsx(
              "ui-toolbar-button gap-2 disabled:cursor-wait",
              isSavingOnLeave && "!w-auto px-3",
            )}
          >
            {isSavingOnLeave ? (
              <>
                <Loader2 size={20} className="animate-spin" />
                <span className="whitespace-nowrap text-sm font-semibold">
                  {t("editor.savingChanges")}
                </span>
              </>
            ) : (
              <ArrowLeft size={20} />
            )}
          </button>
          {isRenaming ? (
            <InlineEditInput
              aria-label={t("drawing.name")}
              value={newName}
              onChange={(e) => onNewNameChange(e.target.value)}
              onCommit={onRenameSubmit}
              onCancel={onRenameCancel}
              className="ui-input min-w-0 max-w-full px-2 text-base font-bold sm:min-w-[200px]"
              style={{ width: `${Math.max(200, newName.length * 9 + 20)}px` }}
            />
          ) : (
            <div className="flex min-w-0 items-center gap-1">
              <h1
                className="min-w-0 cursor-text truncate rounded-lg px-1 py-1 text-base font-bold text-slate-900 hover:bg-indigo-50 sm:px-2 dark:text-white dark:hover:bg-neutral-800"
                title={drawingName}
                onDoubleClick={onRenameStart}
              >
                {drawingName}
              </h1>
              {canEdit ? (
                <button
                  type="button"
                  onClick={onRenameStart}
                  aria-label={t("editor.renameDrawing")}
                  title={t("editor.renameDrawing")}
                  className="ui-ghost-button h-7 w-7 rounded-lg"
                >
                  <Pencil size={14} aria-hidden="true" />
                </button>
              ) : null}
            </div>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-0.5 sm:gap-2">
          {canEdit && autosaveFailing ? (
            <span
              className="ui-tag ui-tag-danger"
              title={t("editor.unsavedChangesHint")}
              role="status"
            >
              <CloudOff size={14} />
              <span className="max-sm:sr-only">
                {t("editor.unsavedChanges")}
              </span>
            </span>
          ) : null}
          {!canEdit && accessLevel !== "none" ? (
            <span className="ui-tag ui-tag-warning">
              {t("editor.readOnly")}
            </span>
          ) : null}
          {canEdit && id ? (
            <button
              ref={historyButtonRef}
              onClick={onHistoryOpen}
              className="ui-toolbar-button"
              title={t("editor.versionHistory")}
              aria-label={t("editor.history.title")}
            >
              <History size={20} />
            </button>
          ) : null}
          {accessLevel === "owner" && id ? (
            <div className="relative inline-flex">
              <button
                ref={shareButtonRef}
                onClick={onShareOpen}
                className="ui-toolbar-button"
                title={t("editor.share")}
                aria-label={t("editor.share.title")}
              >
                <Share2 size={20} />
              </button>
            </div>
          ) : null}
          <button
            onClick={onToggleAutoHide}
            className="ui-toolbar-button"
            title={
              autoHideEnabled
                ? t("editor.disableAutoHide")
                : t("editor.enableAutoHide")
            }
            aria-label={
              autoHideEnabled
                ? t("editor.disableHeaderAutoHide")
                : t("editor.enableHeaderAutoHide")
            }
          >
            {autoHideEnabled ? (
              <ChevronUp size={20} />
            ) : (
              <ChevronDown size={20} />
            )}
          </button>
          <div className="h-6 w-0.5 rounded-full bg-slate-200 max-sm:hidden dark:bg-neutral-700" />
          <button
            onClick={onExportClick}
            className="ui-toolbar-button"
            title={t("editor.exportDrawing")}
            aria-label={t("editor.exportDrawing")}
          >
            <Download size={20} />
          </button>
          <div className="h-6 w-0.5 rounded-full bg-slate-200 max-sm:hidden dark:bg-neutral-700" />
          <div className="flex items-center">
            <CollaboratorAvatar
              user={me}
              label={t("editor.you", { name: me.name })}
            />
            {peers.length > 0 ? (
              <>
                <div className="mx-2 h-6 w-0.5 rounded-full bg-slate-200 max-sm:mx-0.5 max-sm:bg-transparent dark:bg-neutral-700 max-sm:dark:bg-transparent" />
                <div className="no-scrollbar flex items-center gap-2 max-sm:max-w-10 max-sm:overflow-x-auto">
                  {peers.map((peer) => (
                    <CollaboratorAvatar
                      key={peer.id}
                      user={peer}
                      label={peer.name}
                      inactive={!peer.isActive}
                      followed={peer.id === followedUserId}
                      onClick={() => onToggleFollow(peer)}
                    />
                  ))}
                </div>
              </>
            ) : null}
          </div>
        </div>
      </header>
      {accessLevel === "owner" && id ? (
        <ShareModal
          drawingId={id}
          drawingName={drawingName}
          isOpen={isShareOpen}
          onClose={onCloseShare}
          anchorRef={shareButtonRef}
        />
      ) : null}
      <div
        ref={editorContainerRef}
        className="relative w-full flex-1"
        onDropCapture={(event) => {
          if (isHistoryOpen) {
            event.preventDefault();
            event.stopPropagation();
            return;
          }
          onCanvasDropCapture(event);
        }}
        style={{
          height: isHeaderVisible ? "calc(100vh - 4rem)" : "100vh",
          marginTop: isHeaderVisible ? "4rem" : "0",
        }}
      >
        {loadError ? (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-white dark:bg-neutral-950 px-6">
            <div className="text-center">
              <h2 className="ui-section-title">{t("editor.unableToOpen")}</h2>
              <p className="mt-2 text-sm font-medium text-slate-600 dark:text-neutral-400">
                {loadError}
              </p>
            </div>
            <button
              onClick={onNavigateHome}
              className="ui-button-secondary px-4"
            >
              {t("editor.backToDashboard")}
            </button>
          </div>
        ) : initialData ? (
          <Excalidraw
            key={id}
            theme={theme === "dark" ? "dark" : "light"}
            langCode={langCode}
            initialData={initialData}
            onChange={onCanvasChange}
            onPointerUpdate={onPointerUpdate}
            generateIdForFile={generateIdForFile}
            onLibraryChange={onLibraryChange}
            excalidrawAPI={onSetExcalidrawAPI}
            UIOptions={UIOptions}
            validateEmbeddable={validateEmbeddableUrl}
            viewModeEnabled={!canEdit || isHistoryOpen}
            renderTopRightUI={() => <SlidesTrigger />}
          >
            <SlidesSidebar
              api={slidesAPI}
              canEdit={canEdit && !isHistoryOpen}
              drawingName={drawingName}
            />
            <SlidesPresenter api={slidesAPI} />
            <MainMenu>
              <MainMenu.Item onSelect={onToggleTheme} shortcut="Shift+Alt+D">
                {theme === "dark"
                  ? t("editor.lightMode")
                  : t("editor.darkMode")}
              </MainMenu.Item>
              <PresentMenuItem />
              <MainMenu.DefaultItems.SaveAsImage />
              <MainMenu.DefaultItems.ClearCanvas />
              <MainMenu.DefaultItems.ChangeCanvasBackground />
              <MainMenu.DefaultItems.Help />
              {canEdit && id && !isHistoryOpen ? (
                <>
                  <MainMenu.Separator />
                  <MainMenu.Item onSelect={onSetBoardDefaultStyle}>
                    {t("editor.boardDefault.set")}
                  </MainMenu.Item>
                  {hasBoardDefaultStyle ? (
                    <MainMenu.Item onSelect={onClearBoardDefaultStyle}>
                      {t("editor.boardDefault.clear")}
                    </MainMenu.Item>
                  ) : null}
                </>
              ) : null}
              <MainMenu.Separator />
              <MainMenu.ItemCustom>
                <GridStepSelector
                  gridStep={gridStep}
                  onChange={onSetGridStep}
                />
              </MainMenu.ItemCustom>
              <MainMenu.ItemCustom>
                <LanguageSelector
                  langCode={langCode}
                  onChange={onSetLangCode}
                />
              </MainMenu.ItemCustom>
            </MainMenu>
          </Excalidraw>
        ) : (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-slate-500 dark:text-neutral-400">
            <span className="text-sm font-medium">
              {isSceneLoading
                ? t("editor.loadingDrawing")
                : t("editor.preparingCanvas")}
            </span>
          </div>
        )}
        {historyPreview ? (
          <HistoryPreviewCanvas
            snapshot={historyPreview}
            theme={theme}
            langCode={langCode}
          />
        ) : null}
        <AppToaster />
      </div>
    </div>
  );
};
