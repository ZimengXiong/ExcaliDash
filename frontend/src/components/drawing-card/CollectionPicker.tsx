import React from "react";
import clsx from "clsx";
import type { Collection, DrawingSummary } from "../../types";
import { CollectionMoveOptions } from "./CollectionMoveOptions";
import { useAuth } from "../../context/AuthContext";
import { useLocale } from "../../context/useLocale";

interface CollectionPickerProps {
  drawing: DrawingSummary;
  collections: Collection[];
  isShared: boolean;
  isSharedCollection: boolean;
  isOpen: boolean;
  onToggle: () => void;
  onClose: () => void;
  onMoveToCollection: (id: string, collectionId: string | null) => void;
}

export const CollectionPicker: React.FC<CollectionPickerProps> = ({
  drawing,
  collections,
  isShared,
  isSharedCollection,
  isOpen,
  onToggle,
  onClose,
  onMoveToCollection,
}) => {
  const { user } = useAuth();
  const { t } = useLocale();
  const showOwner = Boolean(
    user && drawing.userId && drawing.userId !== user.id,
  );
  const collectionName = drawing.collectionId
    ? collections.find((collection) => collection.id === drawing.collectionId)
        ?.name || t("collection.fallbackName")
    : t("sidebar.unorganized");

  return (
    <div onClick={(e) => e.stopPropagation()}>
      <div className="flex items-center gap-1 justify-end">
        <div className="relative">
          <button
            onClick={() => {
              if (isShared || isSharedCollection) return;
              onToggle();
            }}
            data-testid={`collection-picker-${drawing.id}`}
            aria-label={t("drawing.moveToFolder", {
              name: drawing.name,
              collection: isShared ? t("sidebar.shared") : collectionName,
            })}
            aria-haspopup="listbox"
            aria-expanded={isOpen}
            disabled={isShared || isSharedCollection}
            className={clsx(
              "ui-tag block max-w-[140px] truncate transition-colors",
              isShared && "ui-tag-success",
              isShared || isSharedCollection
                ? "cursor-not-allowed"
                : "cursor-pointer hover:border-indigo-400 hover:bg-indigo-50 hover:text-indigo-700 dark:hover:border-indigo-500 dark:hover:bg-indigo-950 dark:hover:text-indigo-300",
            )}
          >
            {isShared ? t("sidebar.shared") : collectionName}
          </button>

          {!isShared && isOpen && (
            <>
              <div className="fixed inset-0 z-10" onClick={onClose} />
              <div className="ui-menu absolute right-0 bottom-full mb-1.5 w-56 z-20 max-h-56 overflow-y-auto custom-scrollbar animate-in fade-in slide-in-from-bottom-2 duration-150">
                <CollectionMoveOptions
                  collections={collections}
                  currentCollectionId={drawing.collectionId}
                  drawingId={drawing.id}
                  onMoveToCollection={onMoveToCollection}
                  onDone={onClose}
                  optionClassName="ui-menu-item justify-between"
                  selectedClassName="ui-menu-item-selected"
                  unselectedClassName=""
                  checkSize={13}
                />
              </div>
            </>
          )}
        </div>

        {showOwner && drawing.creatorName && (
          <span
            title={drawing.creatorName}
            className="ui-tag ui-tag-accent block max-w-[120px] truncate"
          >
            {drawing.creatorName}
          </span>
        )}

        {isSharedCollection &&
          drawing.accessLevel &&
          drawing.accessLevel !== "owner" && (
            <span
              className={clsx(
                "ui-tag",
                drawing.accessLevel === "edit"
                  ? "ui-tag-success"
                  : "ui-tag-warning",
              )}
            >
              {drawing.accessLevel === "edit"
                ? t("sidebar.editor")
                : t("sidebar.viewer")}
            </span>
          )}
      </div>
    </div>
  );
};
