import React, { useState } from "react";
import clsx from "clsx";
import { InlineEditInput } from "../InlineEditInput";
import { useLocale } from "../../context/useLocale";

interface SidebarItemProps {
  id: string | null;
  icon: React.ReactNode;
  label: string;
  isActive: boolean;
  onClick: () => void;
  onDoubleClick?: () => void;
  onContextMenu?: (e: React.MouseEvent) => void;
  extraAction?: React.ReactNode;
  isEditing?: boolean;
  editValue?: string;
  onEditChange?: (val: string) => void;
  onEditCommit?: () => void;
  onEditCancel?: () => void;
  onDrop?: (e: React.DragEvent, collectionId: string | null) => void;
}

export const SidebarItem: React.FC<SidebarItemProps> = ({
  id,
  icon,
  label,
  isActive,
  onClick,
  onDoubleClick,
  onContextMenu,
  extraAction,
  isEditing,
  editValue,
  onEditChange,
  onEditCommit,
  onEditCancel,
  onDrop,
}) => {
  const { t } = useLocale();
  const [isDragOver, setIsDragOver] = useState(false);

  return (
    <div className="relative group/item pl-3 pr-2">
      {isEditing ? (
        <div>
          <InlineEditInput
            value={editValue}
            onChange={(e) => onEditChange?.(e.target.value)}
            onCommit={() => onEditCommit?.()}
            onCancel={() => onEditCancel?.()}
            aria-label={t("collection.name")}
            className="ui-input w-full font-semibold"
          />
        </div>
      ) : (
        <div
          role="button"
          tabIndex={0}
          onClick={onClick}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onClick();
            }
          }}
          onDoubleClick={onDoubleClick}
          onContextMenu={onContextMenu}
          onDragOver={(e) => {
            e.preventDefault();
            setIsDragOver(true);
          }}
          onDragLeave={() => setIsDragOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setIsDragOver(false);
            onDrop?.(e, id);
          }}
          className={clsx(
            "ui-nav-item group focus-visible:ring-2 focus-visible:ring-indigo-500",
            (isActive || isDragOver) && "ui-nav-item-active",
          )}
        >
          <span
            className={clsx(
              isActive || isDragOver
                ? "text-indigo-600 dark:text-indigo-300"
                : "text-slate-400 dark:text-neutral-500 group-hover:text-slate-900 dark:group-hover:text-neutral-200",
            )}
          >
            {icon}
          </span>
          <span className="min-w-0 flex-1 truncate text-left">{label}</span>
          {extraAction && (
            <div className="flex items-center gap-1 flex-shrink-0">
              {extraAction}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
