import React from "react";
import type { TranslationKey } from "../i18n";
import { useLocale } from "../context/useLocale";
import { Logo } from "./Logo";

type AuthStatusErrorPanelProps = {
  message: TranslationKey;
  onRetry: () => void | Promise<void>;
};

export const AuthStatusErrorPanel: React.FC<AuthStatusErrorPanelProps> = ({
  message,
  onRetry,
}) => {
  const { t } = useLocale();
  return (
    <div className="auth-page">
      <div className="auth-wrap">
        <Logo className="mx-auto h-12 w-auto" />
        <div className="auth-panel">
          <div className="ui-alert-error">{t(message)}</div>
          <button
            type="button"
            onClick={() => void onRetry()}
            className="ui-button-primary w-full"
          >
            {t("auth.retryConnection")}
          </button>
        </div>
      </div>
    </div>
  );
};
