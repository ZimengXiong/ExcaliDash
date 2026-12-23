import React, { useId } from "react";
import { createPortal } from "react-dom";
import clsx from "clsx";
import { X } from "lucide-react";
import { useLocale } from "../context/useLocale";

type ModalProps = {
  title: string;
  subtitle?: string;
  icon: React.ReactNode;
  tileClassName: string;
  size?: "sm" | "md" | "lg";
  footer?: React.ReactNode;
  overlay?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
};

const sizeClasses = {
  sm: "max-w-md",
  md: "max-w-lg",
  lg: "max-w-3xl",
};

export const Modal: React.FC<ModalProps> = ({
  title,
  subtitle,
  icon,
  tileClassName,
  size = "sm",
  footer,
  overlay,
  onClose,
  children,
}) => {
  const { t } = useLocale();
  const titleId = useId();

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
      <div className="ui-backdrop absolute inset-0" onClick={onClose} />

      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className={clsx(
          "ui-card relative flex max-h-[calc(100dvh-2rem)] w-full flex-col overflow-hidden",
          sizeClasses[size],
        )}
      >
        <div className="ui-panel-header sm:px-5">
          <div className={clsx("ui-tile", tileClassName)}>{icon}</div>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="ui-panel-title" title={title}>
              {title}
            </h2>
            {subtitle ? (
              <p className="truncate text-xs font-medium text-slate-500 dark:text-neutral-400">
                {subtitle}
              </p>
            ) : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="ui-ghost-button"
            aria-label={t("common.close")}
          >
            <X size={18} />
          </button>
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5">
          {children}
        </div>

        {footer ? (
          <div className="ui-panel-footer flex-wrap justify-end sm:px-5">
            {footer}
          </div>
        ) : null}

        {overlay}
      </div>
    </div>,
    document.body,
  );
};
