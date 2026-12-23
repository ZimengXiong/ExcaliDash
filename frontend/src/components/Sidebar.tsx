import React, { useState, useEffect } from "react";
import {
  LayoutGrid,
  Folder,
  Plus,
  Archive,
  FolderOpen,
  Users,
} from "lucide-react";
import type { Collection } from "../types";
import clsx from "clsx";
import { ConfirmModal } from "./ConfirmModal";
import { ShareCollectionModal } from "./ShareCollectionModal";
import { Logo } from "./Logo";
import { useAuth } from "../context/AuthContext";
import { displayFontFamily } from "../utils/displayFont";
import { SidebarItem } from "./sidebar/SidebarItem";
import { SidebarFooter } from "./sidebar/SidebarFooter";
import {
  SidebarContextMenu,
  type SidebarContextMenuState,
} from "./sidebar/SidebarContextMenu";
import { useLocale } from "../context/useLocale";

interface SidebarProps {
  collections: Collection[];
  selectedCollectionId: string | null | undefined;
  onSelectCollection: (id: string | null | undefined) => void;
  onCreateCollection: (name: string) => void;
  onEditCollection: (id: string, name: string) => void;
  onDeleteCollection: (id: string) => void;
  onDrop?: (e: React.DragEvent, collectionId: string | null) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  collections,
  selectedCollectionId,
  onSelectCollection,
  onCreateCollection,
  onEditCollection,
  onDeleteCollection,
  onDrop,
}) => {
  const { logout, user, authEnabled } = useAuth();
  const { t } = useLocale();
  const [isCreating, setIsCreating] = useState(false);
  const [newCollectionName, setNewCollectionName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [contextMenu, setContextMenu] =
    useState<SidebarContextMenuState | null>(null);
  const [collectionToDelete, setCollectionToDelete] = useState<string | null>(
    null,
  );
  const [collectionToShare, setCollectionToShare] = useState<string | null>(
    null,
  );
  useEffect(() => {
    const handleClickOutside = () => setContextMenu(null);
    document.addEventListener("click", handleClickOutside);
    return () => document.removeEventListener("click", handleClickOutside);
  }, []);
  const handleCreateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (newCollectionName.trim()) {
      onCreateCollection(newCollectionName);
      setNewCollectionName("");
      setIsCreating(false);
    }
  };
  const handleEditCommit = () => {
    const id = editingId;
    const trimmed = editName.trim();
    setEditingId(null);
    if (!id || !trimmed) return;
    const current = collections.find((c) => c.id === id);
    if (current && current.name === trimmed) return;
    onEditCollection(id, trimmed);
  };
  const handleItemContextMenu = (e: React.MouseEvent, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    const collection = collections.find((c) => c.id === id);
    if (!collection?.isOwner && collection?.isOwner !== undefined) return;
    setContextMenu({ x: e.clientX, y: e.clientY, type: "item", id });
  };
  const handleBackgroundContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setContextMenu({ x: e.clientX, y: e.clientY, type: "background" });
  };
  return (
    <>
      <div className="w-full flex flex-col h-full bg-transparent">
        <div className="p-4 sm:p-5 pb-2">
          <h1
            className="text-2xl text-slate-900 dark:text-white flex items-center gap-3 tracking-tight"
            style={{ fontFamily: displayFontFamily }}
          >
            <Logo className="w-10 h-10 shrink-0" />
            <span className="mt-1">ExcaliDash</span>
            <span className="mt-2 whitespace-nowrap font-sans text-xs font-bold text-red-500">
              {t("common.beta")}
            </span>
          </h1>
        </div>
        <nav
          className="flex-1 overflow-y-auto py-3 sm:py-4 space-y-4 sm:space-y-8 custom-scrollbar"
          onContextMenu={handleBackgroundContextMenu}
        >
          <div className="space-y-1">
            <div className="px-6 pb-2 text-xs font-semibold text-slate-400 dark:text-neutral-500">
              {t("sidebar.library")}
            </div>
            <div className="pl-3 pr-2">
              <button
                onClick={() => onSelectCollection(undefined)}
                className={clsx(
                  "w-full flex items-center gap-3 px-3 py-2 text-sm font-semibold rounded-xl border-2",
                  selectedCollectionId === undefined
                    ? "bg-indigo-50 dark:bg-indigo-500/10 text-indigo-900 dark:text-indigo-100 border-slate-800 dark:border-neutral-600 shadow-[1.5px_1.5px_0px_0px_rgba(30,41,59,0.9)] dark:shadow-[1.5px_1.5px_0px_0px_rgba(255,255,255,0.18)]"
                    : "text-slate-600 dark:text-neutral-400 border-transparent hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-neutral-800 dark:hover:text-neutral-100",
                )}
              >
                <LayoutGrid
                  size={18}
                  className={clsx(
                    selectedCollectionId === undefined
                      ? "text-indigo-600 dark:text-indigo-300"
                      : "text-slate-400 dark:text-neutral-500",
                  )}
                />
                <span className="min-w-0 flex-1 text-left">
                  {t("sidebar.allDrawings")}
                </span>
              </button>
            </div>
            <SidebarItem
              id={"shared"}
              icon={<Users size={18} />}
              label={t("sidebar.sharedWithMe")}
              isActive={selectedCollectionId === "shared"}
              onClick={() => onSelectCollection("shared")}
            />
            <SidebarItem
              id={null}
              icon={<Archive size={18} />}
              label={t("sidebar.unorganized")}
              isActive={selectedCollectionId === null}
              onClick={() => onSelectCollection(null)}
              onDrop={onDrop}
            />
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between px-6 pb-2 group/header">
              <span className="text-xs font-semibold text-slate-400 dark:text-neutral-500">
                {t("sidebar.collections")}
              </span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCreating(true);
                }}
                className="ui-icon-button h-7 w-7 border-transparent bg-transparent text-slate-400 shadow-none opacity-70 hover:opacity-100 group-hover/header:opacity-100 dark:border-transparent dark:bg-transparent dark:text-neutral-500 dark:shadow-none"
                title={t("sidebar.newCollection")}
                aria-label={t("sidebar.newCollection")}
              >
                <Plus size={14} strokeWidth={2.5} />
              </button>
            </div>
            {isCreating && (
              <form
                onSubmit={handleCreateSubmit}
                className="mb-2 pl-3 pr-2"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-1 dark:bg-neutral-800">
                  <Folder
                    size={18}
                    className="shrink-0 text-slate-400 dark:text-neutral-500"
                  />
                  <input
                    autoFocus
                    type="text"
                    value={newCollectionName}
                    onChange={(e) => setNewCollectionName(e.target.value)}
                    placeholder={t("sidebar.newCollectionPlaceholder")}
                    aria-label={t("collection.name")}
                    className="ui-input min-w-0 w-full py-1.5 font-medium"
                    onBlur={() => !newCollectionName && setIsCreating(false)}
                    onKeyDown={(event) => {
                      if (event.key === "Escape") {
                        setNewCollectionName("");
                        setIsCreating(false);
                      }
                    }}
                  />
                </div>
              </form>
            )}
            {collections
              .filter((c) => c.id !== "trash")
              .map((collection) => (
                <SidebarItem
                  key={collection.id}
                  id={collection.id}
                  icon={
                    selectedCollectionId === collection.id ? (
                      <FolderOpen size={18} />
                    ) : (
                      <Folder size={18} />
                    )
                  }
                  label={collection.name}
                  isActive={selectedCollectionId === collection.id}
                  onClick={() => onSelectCollection(collection.id)}
                  onDoubleClick={() => {
                    setEditingId(collection.id);
                    setEditName(collection.name);
                  }}
                  onContextMenu={(e) => handleItemContextMenu(e, collection.id)}
                  isEditing={editingId === collection.id}
                  editValue={editName}
                  onEditChange={setEditName}
                  onEditCommit={handleEditCommit}
                  onEditCancel={() => setEditingId(null)}
                  onDrop={onDrop}
                  extraAction={
                    <div className="flex items-center gap-1">
                      {/* Shared indicator — only for owned collections that have been shared */}
                      {collection.isOwner !== false && collection.isShared && (
                        <span className="rounded border border-emerald-200 bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-600 dark:border-emerald-800 dark:bg-emerald-900/20 dark:text-emerald-400">
                          {t("sidebar.shared")}
                        </span>
                      )}
                      {/* Only show roles for collections shared with this user. */}
                      {collection.isOwner === false && (
                        <span
                          className={clsx(
                            "shrink-0 rounded border px-1.5 py-0.5 text-[10px] font-semibold",
                            collection.sharedRole === "edit"
                              ? "bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"
                              : "bg-amber-50 dark:bg-amber-900/20 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-800",
                          )}
                        >
                          {collection.sharedRole === "edit"
                            ? t("sidebar.editor")
                            : t("sidebar.viewer")}
                        </span>
                      )}
                    </div>
                  }
                />
              ))}
          </div>
        </nav>
        <SidebarFooter
          selectedCollectionId={selectedCollectionId}
          authEnabled={authEnabled}
          user={user}
          onDrop={onDrop}
          onLogout={logout}
        />
      </div>
      {contextMenu && (
        <SidebarContextMenu
          contextMenu={contextMenu}
          collections={collections}
          onClose={() => setContextMenu(null)}
          onCreateCollection={() => setIsCreating(true)}
          onRenameCollection={(collection) => {
            setEditingId(collection.id);
            setEditName(collection.name);
          }}
          onShareCollection={setCollectionToShare}
          onDeleteCollection={setCollectionToDelete}
        />
      )}
      <ConfirmModal
        isOpen={!!collectionToDelete}
        title={t("sidebar.deleteCollection")}
        message={t("sidebar.deleteCollectionMessage")}
        confirmText={t("sidebar.deleteCollection")}
        onConfirm={() => {
          if (collectionToDelete) {
            onDeleteCollection(collectionToDelete);
            setCollectionToDelete(null);
          }
        }}
        onCancel={() => setCollectionToDelete(null)}
      />
      <ShareCollectionModal
        isOpen={!!collectionToShare}
        collectionId={collectionToShare ?? ""}
        collectionName={
          collections.find((c) => c.id === collectionToShare)?.name ?? ""
        }
        onClose={() => setCollectionToShare(null)}
      />
    </>
  );
};
