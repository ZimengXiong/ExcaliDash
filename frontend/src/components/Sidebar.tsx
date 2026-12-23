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
          <h1 className="flex items-center gap-3 font-display text-2xl tracking-tight text-slate-900 dark:text-white">
            <Logo className="w-10 h-10 shrink-0" />
            <span className="mt-1">ExcaliDash</span>
            <span className="mt-2 whitespace-nowrap font-sans text-xs font-bold tracking-normal text-red-500">
              {t("common.beta")}
            </span>
          </h1>
        </div>
        <nav
          className="flex-1 overflow-y-auto py-3 sm:py-4 space-y-4 sm:space-y-8 custom-scrollbar"
          onContextMenu={handleBackgroundContextMenu}
        >
          <div className="space-y-1">
            <div className="ui-field-label px-6 pb-2">
              {t("sidebar.library")}
            </div>
            <div className="pl-3 pr-2">
              <button
                onClick={() => onSelectCollection(undefined)}
                className={clsx(
                  "ui-nav-item",
                  selectedCollectionId === undefined && "ui-nav-item-active",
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
              <span className="ui-field-label">{t("sidebar.collections")}</span>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setIsCreating(true);
                }}
                className="ui-ghost-button -my-1 h-7 w-7 rounded-lg"
                title={t("sidebar.newCollection")}
                aria-label={t("sidebar.newCollection")}
              >
                <Plus size={16} strokeWidth={2.5} />
              </button>
            </div>
            {isCreating && (
              <form
                onSubmit={handleCreateSubmit}
                className="pl-3 pr-2"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="relative">
                  <Folder
                    size={18}
                    className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-neutral-500"
                  />
                  <input
                    autoFocus
                    type="text"
                    value={newCollectionName}
                    onChange={(e) => setNewCollectionName(e.target.value)}
                    placeholder={t("sidebar.newCollectionPlaceholder")}
                    aria-label={t("collection.name")}
                    className="ui-input w-full pl-11 font-semibold"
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
                        <span className="ui-tag ui-tag-success">
                          {t("sidebar.shared")}
                        </span>
                      )}
                      {/* Only show roles for collections shared with this user. */}
                      {collection.isOwner === false && (
                        <span
                          className={clsx(
                            "ui-tag",
                            collection.sharedRole === "edit"
                              ? "ui-tag-success"
                              : "ui-tag-warning",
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
