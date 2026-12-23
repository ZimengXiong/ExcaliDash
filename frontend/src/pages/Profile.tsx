import React, { useState, useEffect } from "react";
import { Layout } from "../components/Layout";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import * as api from "../api";
import type { Collection } from "../types";
import { Save } from "lucide-react";
import { PasswordCard } from "./profile/PasswordCard";
import { getApiErrorMessage } from "../utils/getApiErrorMessage";
import { PasswordInput } from "../components/PasswordInput";
import { UserAvatar } from "../components/UserAvatar";
import { useLocale } from "../context/useLocale";
import {
  SettingsCard,
  settingsButtonClass,
  settingsPrimaryButtonClass,
  settingsSelectClass,
} from "./settings/SettingsRow";

export const Profile: React.FC = () => {
  const {
    user: authUser,
    logout,
    authEnabled,
    authMode,
    updateUser,
  } = useAuth();
  const navigate = useNavigate();
  const { t } = useLocale();
  const mustResetPassword = Boolean(authUser?.mustResetPassword);
  const [collections, setCollections] = useState<Collection[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [showEmailForm, setShowEmailForm] = useState(false);
  const [emailCurrentPassword, setEmailCurrentPassword] = useState("");
  const [emailLoading, setEmailLoading] = useState(false);

  useEffect(() => {
    const fetchData = async () => {
      try {
        const collectionsData = await api.getCollections();
        setCollections(collectionsData);

        if (authUser) {
          setName(authUser.name);
          setEmail(authUser.email);
        }
      } catch (err) {
        console.error("Failed to fetch data:", err);
      }
    };
    fetchData();
  }, [authEnabled, authUser, navigate]);

  const handleSelectCollection = (id: string | null | undefined) => {
    if (id === undefined) navigate("/");
    else if (id === null) navigate("/collections?id=unorganized");
    else navigate(`/collections?id=${id}`);
  };

  const handleCreateCollection = async (name: string) => {
    const collection = await api.createCollection(name);
    setCollections((prev) => [...prev, collection]);
  };

  const handleEditCollection = async (id: string, name: string) => {
    setCollections((prev) =>
      prev.map((c) => (c.id === id ? { ...c, name } : c)),
    );
    await api.updateCollection(id, name);
  };

  const handleDeleteCollection = async (id: string) => {
    setCollections((prev) => prev.filter((c) => c.id !== id));
    await api.deleteCollection(id);
  };

  const handleUpdateName = async () => {
    if (mustResetPassword) {
      setError(t("profile.errors.resetBeforeProfile"));
      return;
    }
    if (!name.trim()) {
      setError(t("profile.errors.nameEmpty"));
      return;
    }

    setLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await api.api.put<{
        user: {
          id: string;
          email: string;
          name: string;
          createdAt: string;
          updatedAt: string;
        };
      }>("/auth/profile", { name: name.trim() });
      setSuccess(t("profile.nameUpdated"));
      if (response.data?.user) {
        updateUser(response.data.user);
      }
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t("profile.errors.updateName")));
    } finally {
      setLoading(false);
    }
  };

  const handleUpdateEmail = async () => {
    if (mustResetPassword) {
      setError(t("profile.errors.resetBeforeEmail"));
      return;
    }
    if (!email.trim()) {
      setError(t("profile.errors.emailEmpty"));
      return;
    }
    if (!emailCurrentPassword) {
      setError(t("profile.errors.currentPasswordRequired"));
      return;
    }

    setEmailLoading(true);
    setError("");
    setSuccess("");

    try {
      const response = await api.api.put<{
        user: {
          id: string;
          email: string;
          name: string;
          createdAt: string;
          updatedAt: string;
        };
      }>("/auth/email", {
        email: email.trim(),
        currentPassword: emailCurrentPassword,
      });

      updateUser(response.data.user);

      setSuccess(t("profile.emailUpdated"));
      setShowEmailForm(false);
      setEmailCurrentPassword("");
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t("profile.errors.updateEmail")));
    } finally {
      setEmailLoading(false);
    }
  };

  return (
    <Layout
      collections={collections}
      selectedCollectionId="PROFILE"
      onSelectCollection={handleSelectCollection}
      onCreateCollection={handleCreateCollection}
      onEditCollection={handleEditCollection}
      onDeleteCollection={handleDeleteCollection}
    >
      <div className="mx-auto w-full max-w-3xl">
        <h1 className="ui-page-title">{t("sidebar.profile")}</h1>

        {success && <div className="ui-alert-success mb-6">{success}</div>}
        {error && <div className="ui-alert-error mb-6">{error}</div>}

        <div className="space-y-8">
          {authEnabled ? (
            <section>
              {mustResetPassword && (
                <div className="ui-alert-warning mb-6">
                  <p className="font-bold">{t("profile.resetRequired")}</p>
                  <p className="mt-0.5 text-xs">
                    {t("profile.resetRequiredHint")}
                  </p>
                </div>
              )}

              <SettingsCard>
                {authUser && (
                  <div className="bg-indigo-50 px-4 py-5 dark:bg-indigo-500/10 sm:px-5">
                    <div className="flex flex-wrap items-center gap-5">
                      <UserAvatar name={authUser.name} size="lg" />
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
                        <input
                          id="name"
                          aria-label={t("profile.displayName")}
                          type="text"
                          value={name}
                          onChange={(e) => setName(e.target.value)}
                          className={`${settingsSelectClass} min-w-40 flex-1`}
                          placeholder={t("auth.yourName")}
                        />
                        <button
                          onClick={handleUpdateName}
                          disabled={
                            mustResetPassword ||
                            loading ||
                            !name.trim() ||
                            name === authUser?.name
                          }
                          className={settingsPrimaryButtonClass}
                        >
                          <Save size={14} />
                          {t("common.save")}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
                <div className="px-4 py-3.5 sm:px-5">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <div className="min-w-0 flex-1 basis-32">
                      <h3 className="text-sm font-bold text-slate-900 dark:text-white sm:text-base">
                        {t("profile.email")}
                      </h3>
                      <p className="mt-0.5 truncate text-xs font-medium text-slate-500 dark:text-neutral-400">
                        {email}
                      </p>
                    </div>
                    {!showEmailForm && (
                      <button
                        onClick={() => {
                          setShowEmailForm(true);
                          setEmailCurrentPassword("");
                          setError("");
                          setSuccess("");
                        }}
                        disabled={mustResetPassword}
                        className={`${settingsButtonClass} ml-auto`}
                      >
                        {t("profile.change")}
                      </button>
                    )}
                  </div>

                  {showEmailForm && (
                    <div className="mt-3 max-w-md space-y-3">
                      <div>
                        <label
                          htmlFor="email"
                          className="ui-field-label mb-1 block"
                        >
                          {t("profile.newEmail")}
                        </label>
                        <input
                          id="email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className={`${settingsSelectClass} w-full`}
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="emailCurrentPassword"
                          className="ui-field-label mb-1 block"
                        >
                          {t("password.currentPassword")}
                        </label>
                        <PasswordInput
                          id="emailCurrentPassword"
                          value={emailCurrentPassword}
                          onChange={(e) =>
                            setEmailCurrentPassword(e.target.value)
                          }
                          className={`${settingsSelectClass} w-full`}
                          placeholder={t("password.enterCurrent")}
                        />
                      </div>
                      <div className="flex justify-end gap-2 pt-1">
                        <button
                          onClick={() => {
                            setShowEmailForm(false);
                            setEmail(authUser?.email || "");
                            setEmailCurrentPassword("");
                            setError("");
                          }}
                          disabled={emailLoading}
                          className={settingsButtonClass}
                        >
                          {t("common.cancel")}
                        </button>
                        <button
                          onClick={handleUpdateEmail}
                          disabled={
                            emailLoading ||
                            !email.trim() ||
                            !emailCurrentPassword ||
                            email.trim() === authUser?.email
                          }
                          className={settingsPrimaryButtonClass}
                        >
                          {emailLoading
                            ? t("common.saving")
                            : t("profile.saveEmail")}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </SettingsCard>
            </section>
          ) : null}

          {authEnabled && authMode !== "oidc_enforced" ? (
            <PasswordCard
              mustResetPassword={mustResetPassword}
              logout={logout}
              onError={setError}
              onSuccess={setSuccess}
            />
          ) : null}
        </div>
      </div>
    </Layout>
  );
};
