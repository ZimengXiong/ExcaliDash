import React from "react";
import { AlertTriangle, CheckCircle } from "lucide-react";
import { Modal } from "./Modal";
import { useLocale } from "../context/useLocale";

interface ConfirmModalProps {
  isOpen: boolean;
  title: string;
  message: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  onConfirm: () => void;
  onCancel: () => void;
  isDangerous?: boolean;
  showCancel?: boolean;
  variant?: "warning" | "success" | "error";
}

export const ConfirmModal: React.FC<ConfirmModalProps> = ({
  isOpen,
  title,
  message,
  confirmText,
  cancelText,
  onConfirm,
  onCancel,
  isDangerous = true,
  showCancel = true,
  variant = "warning",
}) => {
  const { t } = useLocale();
  if (!isOpen) return null;

  const isSuccess = variant === "success";
  const IconComponent = isSuccess ? CheckCircle : AlertTriangle;
  const tileClassName = isSuccess
    ? "bg-emerald-400"
    : isDangerous || variant === "error"
      ? "bg-rose-400"
      : "bg-amber-300";

  return (
    <Modal
      title={title}
      icon={<IconComponent size={18} strokeWidth={2.5} />}
      tileClassName={tileClassName}
      onClose={onCancel}
      footer={
        <>
          {showCancel && (
            <button
              onClick={onCancel}
              className="ui-button-secondary px-4 max-sm:flex-1"
            >
              {cancelText ?? t("common.cancel")}
            </button>
          )}
          <button
            onClick={onConfirm}
            className={`px-4 max-sm:flex-1 ${
              isDangerous ? "ui-button-danger" : "ui-button-primary"
            }`}
          >
            {confirmText ?? t("common.delete")}
          </button>
        </>
      }
    >
      <div className="whitespace-pre-line break-words text-sm font-medium leading-relaxed text-slate-600 dark:text-neutral-300">
        {message}
      </div>
    </Modal>
  );
};
