import React, { useRef } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { useStayInViewport } from "../hooks/useStayInViewport";

type ContextMenuProps = {
  position: { x: number; y: number };
  className: string;
  onClose: () => void;
  children: React.ReactNode;
};

export const ContextMenu: React.FC<ContextMenuProps> = ({
  position,
  className,
  onClose,
  children,
}) => {
  const menuRef = useRef<HTMLDivElement>(null);
  useStayInViewport(menuRef);

  return createPortal(
    <div
      className="fixed inset-0 z-50"
      onClick={onClose}
      onContextMenu={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      <div
        ref={menuRef}
        className={clsx("ui-menu absolute", className)}
        style={{ top: position.y, left: position.x }}
        onClick={(event) => event.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
};
