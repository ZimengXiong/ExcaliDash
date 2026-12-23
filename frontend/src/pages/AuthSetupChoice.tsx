import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, Shield, ShieldOff } from "lucide-react";
import { Logo } from "../components/Logo";
import { useAuth } from "../context/AuthContext";
import * as api from "../api";
import { AuthStatusErrorPanel } from "../components/AuthStatusErrorPanel";
import { useLocale } from "../context/useLocale";

type Step = "choice" | "confirm-disable";

export const AuthSetupChoice: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLocale();
  const {
    loading: authLoading,
    authEnabled,
    authStatusError,
    retryAuthStatus,
    bootstrapRequired,
    isAuthenticated,
    authOnboardingRequired,
    authOnboardingMode,
  } = useAuth();

  const [step, setStep] = useState<Step>("choice");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (authStatusError) return;
    if (authLoading || authEnabled === null) return;
    if (authOnboardingRequired) return;

    if (!authEnabled) {
      navigate("/", { replace: true });
      return;
    }

    if (bootstrapRequired) {
      navigate("/register", { replace: true });
      return;
    }

    if (isAuthenticated) {
      navigate("/", { replace: true });
      return;
    }

    navigate("/login", { replace: true });
  }, [
    authEnabled,
    authLoading,
    authOnboardingRequired,
    authStatusError,
    bootstrapRequired,
    isAuthenticated,
    navigate,
  ]);

  const isMigrationMode = authOnboardingMode === "migration";

  const applyChoice = async (enableAuth: boolean) => {
    setSubmitting(true);
    setError("");
    try {
      const response = await api.authOnboardingChoice(enableAuth);
      localStorage.setItem(
        "excalidash-auth-enabled",
        String(response.authEnabled),
      );

      if (response.authEnabled) {
        window.location.href = response.bootstrapRequired
          ? "/register"
          : "/login";
        return;
      }

      window.location.href = "/";
    } catch (err: unknown) {
      let message = t("authSetup.failed");
      if (api.isAxiosError(err)) {
        message =
          err.response?.data?.message || err.response?.data?.error || message;
      }
      setError(message);
      setSubmitting(false);
    }
  };

  if (authLoading || authEnabled === null || !authOnboardingRequired) {
    if (authStatusError) {
      return (
        <AuthStatusErrorPanel
          message={authStatusError}
          onRetry={retryAuthStatus}
          fullScreen
        />
      );
    }
    return (
      <div className="auth-page">
        <div className="text-slate-600 dark:text-neutral-400">
          {t("common.loading")}
        </div>
      </div>
    );
  }

  return (
    <div className="auth-page">
      <div className="auth-wrap">
        <div className="text-center">
          <Logo className="mx-auto h-12 w-auto" />
          <h1 className="auth-heading">
            {step === "choice"
              ? t("authSetup.chooseTitle")
              : t("authSetup.confirmDisableTitle")}
          </h1>
          <p className="auth-subtitle">
            {step === "choice"
              ? isMigrationMode
                ? t("authSetup.existingData")
                : t("authSetup.secureWorkspace")
              : t("authSetup.trustedNetworkOnly")}
          </p>
        </div>

        <div className="auth-panel">
          {error && <div className="ui-alert-error">{error}</div>}

          {step === "choice" ? (
            <>
              <div className="ui-alert-info">
                <div className="mb-0.5 font-bold">
                  {t("authSetup.secureTitle")}
                </div>
                <div>{t("authSetup.secureDescription")}</div>
              </div>

              <div className="grid gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    void applyChoice(true);
                  }}
                  className="ui-button-primary"
                >
                  <Shield size={16} />
                  {t("authSetup.enable")}
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStep("confirm-disable")}
                  className="ui-button-secondary"
                >
                  <ShieldOff size={16} />
                  {t("authSetup.keepDisabled")}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="ui-alert-error">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle size={16} className="mt-0.5 shrink-0" />
                  <div>{t("authSetup.disableWarning")}</div>
                </div>
              </div>

              <div className="grid gap-3">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => setStep("choice")}
                  className="ui-button-secondary"
                >
                  {t("common.goBack")}
                </button>

                <button
                  type="button"
                  disabled={submitting}
                  onClick={() => {
                    void applyChoice(false);
                  }}
                  className="ui-button-danger"
                >
                  {t("authSetup.disable")}
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
