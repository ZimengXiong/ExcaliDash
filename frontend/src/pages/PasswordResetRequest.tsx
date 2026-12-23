import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";
import { authPasswordResetCapability, authPasswordResetRequest } from "../api";
import { useLocale } from "../context/useLocale";

export const PasswordResetRequest: React.FC = () => {
  const { t } = useLocale();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    authPasswordResetCapability()
      .then((available) => {
        if (active) setEnabled(available);
      })
      .catch(() => {
        if (active) setEnabled(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setLoading(true);
    try {
      await authPasswordResetRequest(email);
      setSubmitted(true);
    } catch {
      setError(t("auth.resetRequest.failed"));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-wrap">
        <div className="text-center">
          <Logo className="mx-auto h-12 w-auto" />
          <h2 className="auth-heading">
            {enabled
              ? t("auth.mustReset.title")
              : t("auth.resetRequest.helpTitle")}
          </h2>
          <p className="auth-subtitle">
            {enabled
              ? t("auth.resetRequest.subtitle")
              : enabled === null
                ? t("auth.resetRequest.checking")
                : t("auth.resetRequest.unavailable")}
          </p>
        </div>

        <div className="space-y-6">
          {enabled && !submitted ? (
            <form className="auth-panel" onSubmit={handleSubmit}>
              <div>
                <label className="sr-only" htmlFor="reset-email">
                  {t("auth.emailAddress")}
                </label>
                <input
                  id="reset-email"
                  className="ui-input block w-full"
                  type="email"
                  placeholder={t("auth.emailAddress")}
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>
              {error ? <div className="ui-alert-error">{error}</div> : null}
              <button
                className="ui-button-primary w-full"
                type="submit"
                disabled={loading}
              >
                {loading
                  ? t("auth.resetRequest.sending")
                  : t("auth.resetRequest.submit")}
              </button>
            </form>
          ) : enabled && submitted ? (
            <div className="auth-panel text-sm font-medium text-slate-700 dark:text-neutral-200">
              {t("auth.resetRequest.sent")}
            </div>
          ) : enabled === false ? (
            <div className="auth-panel !space-y-3 text-left">
              <div className="text-sm text-slate-700 dark:text-neutral-200">
                {t("auth.resetRequest.askAdmin")}
              </div>
              <div className="text-xs text-slate-600 dark:text-neutral-300">
                {t("auth.resetRequest.adminLockedOut")}
              </div>
              <pre className="ui-code">
                cd backend && node scripts/admin-recover.cjs --identifier
                you@example.com --generate --activate --disable-login-rate-limit
              </pre>
            </div>
          ) : null}

          <div className="text-center">
            <Link to="/login" className="ui-link text-sm">
              {t("auth.backToLogin")}
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};
