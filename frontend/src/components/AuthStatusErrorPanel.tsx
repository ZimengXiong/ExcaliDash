import React from "react";
import type { TranslationKey } from "../i18n";
import { useLocale } from "../context/useLocale";

type AuthStatusErrorPanelProps = {
  message: TranslationKey;
  onRetry: () => void | Promise<void>;
  fullScreen?: boolean;
};

export const AuthStatusErrorPanel: React.FC<AuthStatusErrorPanelProps> = ({
  message,
  onRetry,
  fullScreen = false,
}) => {
  const { t } = useLocale();
  const panel = (
    <div className="ui-alert-error max-w-lg p-4">
      <div>{t(message)}</div>
      <button
        type="button"
        onClick={() => void onRetry()}
        className="ui-button-secondary mt-3"
      >
        {t("auth.retryConnection")}
      </button>
    </div>
  );

  if (!fullScreen) {
    return panel;
  }

  return <div className="auth-page">{panel}</div>;
};
