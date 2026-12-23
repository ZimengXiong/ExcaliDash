import React from "react";
import { ConfirmModal } from "../../components/ConfirmModal";
import type { AdminUser } from "./types";
import { useLocale } from "../../context/useLocale";

type PasswordResult = {
  email: string;
  tempPassword: string;
};

type UserActionModalsProps = {
  impersonateTarget: AdminUser | null;
  resetPasswordResult: PasswordResult | null;
  onConfirmImpersonation: (user: AdminUser) => void | Promise<void>;
  onCancelImpersonation: () => void;
  onCopyPassword: (result: PasswordResult) => void | Promise<void>;
  onClosePassword: () => void;
};

export const UserActionModals: React.FC<UserActionModalsProps> = ({
  impersonateTarget,
  resetPasswordResult,
  onConfirmImpersonation,
  onCancelImpersonation,
  onCopyPassword,
  onClosePassword,
}) => {
  const { t } = useLocale();
  return (
    <>
      <ConfirmModal
        isOpen={Boolean(impersonateTarget)}
        title={t("admin.impersonate.title")}
        message={
          impersonateTarget
            ? t("admin.impersonate.message", { email: impersonateTarget.email })
            : ""
        }
        confirmText={t("admin.impersonate.confirm")}
        onConfirm={() => {
          if (impersonateTarget) {
            void onConfirmImpersonation(impersonateTarget);
          }
          onCancelImpersonation();
        }}
        onCancel={onCancelImpersonation}
      />

      <ConfirmModal
        isOpen={Boolean(resetPasswordResult)}
        title={t("admin.tempPassword.title")}
        message={
          resetPasswordResult ? (
            <div className="space-y-3">
              <div>
                {t("admin.tempPassword.forPrefix")}{" "}
                <span className="font-bold text-slate-900 dark:text-neutral-100">
                  {resetPasswordResult.email}
                </span>
                {t("admin.tempPassword.forSuffix")}
              </div>
              <div className="ui-code break-all text-sm font-bold">
                {resetPasswordResult.tempPassword}
              </div>
            </div>
          ) : (
            ""
          )
        }
        confirmText={t("common.copy")}
        cancelText={t("common.close")}
        isDangerous={false}
        variant="success"
        onConfirm={() => {
          if (!resetPasswordResult) return;
          void onCopyPassword(resetPasswordResult);
          onClosePassword();
        }}
        onCancel={onClosePassword}
      />
    </>
  );
};
