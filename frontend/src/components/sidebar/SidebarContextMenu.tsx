import React from "react";
import { Pencil, Plus, Share2, Trash2 } from "lucide-react";
import type { Collection } from "../../types";
import { ContextMenu } from "../ContextMenu";
import { useLocale } from "../../context/useLocale";

export type SidebarContextMenuState = {
  x: number;
  y: number;
  type: "item" | "background";
  id?: string;
};

interface SidebarContextMenuProps {
  contextMenu: SidebarContextMenuState;
  collections: Collection[];
  onClose: () => void;
  onCreateCollection: () => void;
  onRenameCollection: (collection: Collection) => void;
  onShareCollection: (id: string) => void;
  onDeleteCollection: (id: string) => void;
}

export const SidebarContextMenu: React.FC<SidebarContextMenuProps> = ({
  contextMenu,
  collections,
  onClose,
  onCreateCollection,
  onRenameCollection,
  onShareCollection,
  onDeleteCollection,
}) => {
  const { t } = useLocale();
  return (
    <ContextMenu position={contextMenu} onClose={onClose} className="w-52">
      {contextMenu.type === "item" && contextMenu.id ? (
        <>
          <button
            onClick={() => {
              onShareCollection(contextMenu.id!);
              onClose();
            }}
            className="ui-menu-item"
          >
            <Share2 size={14} /> {t("collection.share")}
          </button>
          <button
            onClick={() => {
              const collection = collections.find(
                (c) => c.id === contextMenu.id,
              );
              if (collection) onRenameCollection(collection);
              onClose();
            }}
            className="ui-menu-item"
          >
            <Pencil size={14} /> {t("collection.rename")}
          </button>
          <div className="ui-menu-separator" />
          <button
            onClick={() => {
              onDeleteCollection(contextMenu.id!);
              onClose();
            }}
            className="ui-menu-item ui-menu-item-danger"
          >
            <Trash2 size={14} /> {t("sidebar.deleteCollection")}
          </button>
        </>
      ) : (
        <button
          onClick={() => {
            onCreateCollection();
            onClose();
          }}
          className="ui-menu-item"
        >
          <Plus size={14} /> {t("sidebar.newCollection")}
        </button>
      )}
    </ContextMenu>
  );
};
