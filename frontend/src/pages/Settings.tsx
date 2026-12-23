import React, { useEffect, useState } from "react";
import { Layout } from "../components/Layout";
import { useNavigate } from "react-router-dom";
import * as api from "../api";
import type { Collection } from "../types";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { usePreference } from "../context/PreferencesContext";
import { SettingsMainGrid } from "./settings/SettingsMainGrid";
import { AdvancedSettings } from "./settings/AdvancedSettings";
import { SettingsConfirmModals } from "./settings/SettingsConfirmModals";
import { ApiKeysCard } from "./profile/ApiKeysCard";
import { Toaster } from "sonner";
import { displayFontFamily } from "../utils/displayFont";
import { useLocale } from "../context/useLocale";
import { translateCurrent, type TranslationKey } from "../i18n";
import { isExcalidashFile } from "../utils/importUtils";
import { resetImageCompressionMemo } from "../utils/imageCompression";
import {
  IMAGE_COMPRESSION_ENABLED_KEY,
  readImageCompressionEnabled,
  readImageCompressionThresholdMb,
  writeImageCompressionThresholdMb,
} from "../utils/imageCompressionSettings";
const NO_DEFAULT_ELEMENT_STYLE = {};
export const Settings: React.FC = () => {
  const [collections, setCollections] = useState<Collection[]>([]);
  const navigate = useNavigate();
  const { t } = useLocale();
  const { theme, themePreference, setThemePreference } = useTheme();
  const { authEnabled, user, authMode } = useAuth();
  const [editorAutoHide, setEditorAutoHide] = usePreference(
    "editorAutoHide",
    false,
  );
  const [compactSidebar, setCompactSidebar] = usePreference(
    "compactSidebar",
    true,
  );
  const [appendDroppedDrawings, setAppendDroppedDrawings] = usePreference(
    "appendDroppedDrawings",
    false,
  );
  const [defaultElementStyle, setDefaultElementStyle] = usePreference(
    "defaultElementStyle",
    NO_DEFAULT_ELEMENT_STYLE,
  );
  const mustResetPassword = Boolean(user?.mustResetPassword);
  const [settingsSuccess, setSettingsSuccess] = useState("");
  const [legacyDbImportConfirmation, setLegacyDbImportConfirmation] = useState<{
    isOpen: boolean;
    file: File | null;
    info: null | {
      drawings: number;
      collections: number;
      legacyLatestMigration: string | null;
      currentLatestMigration: string | null;
    };
  }>({ isOpen: false, file: null, info: null });
  const [importError, setImportError] = useState({
    isOpen: false,
    message: "",
  });
  const [importSuccess, setImportSuccess] = useState<{
    isOpen: boolean;
    message: React.ReactNode;
  }>({ isOpen: false, message: "" });
  const [legacyDbImportLoading, setLegacyDbImportLoading] = useState(false);
  const [authToggleLoading, setAuthToggleLoading] = useState(false);
  const [authToggleError, setAuthToggleError] = useState<string | null>(null);
  const [authToggleConfirm, setAuthToggleConfirm] = useState<{
    isOpen: boolean;
    nextEnabled: boolean | null;
  }>({ isOpen: false, nextEnabled: null });
  const [authDisableFinalConfirmOpen, setAuthDisableFinalConfirmOpen] =
    useState(false);
  const [backupImportConfirmation, setBackupImportConfirmation] = useState<{
    isOpen: boolean;
    file: File | null;
    info: null | {
      formatVersion: number;
      exportedAt: string;
      excalidashBackendVersion: string | null;
      collections: number;
      drawings: number;
      missingImages: number;
    };
  }>({ isOpen: false, file: null, info: null });
  const [backupExportDialog, setBackupExportDialog] = useState<{
    isOpen: boolean;
    message: string;
    canRecover: boolean;
    titleKey: TranslationKey;
  }>({
    isOpen: false,
    message: "",
    canRecover: false,
    titleKey: "settings.backup.exportFailedTitle",
  });
  const [backupImportLoading, setBackupImportLoading] = useState(false);
  const [backupImportSuccess, setBackupImportSuccess] = useState(false);
  const [backupImportError, setBackupImportError] = useState<{
    isOpen: boolean;
    message: string;
  }>({ isOpen: false, message: "" });
  const appVersion =
    import.meta.env.VITE_APP_VERSION || t("settings.unknownVersion");
  const buildLabel = import.meta.env.VITE_APP_BUILD_LABEL;
  const isManagedAuthMode = authMode !== "local";
  const UPDATE_CHANNEL_KEY = "excalidash-update-channel";
  const UPDATE_INFO_KEY = "excalidash-update-info";
  const [updateChannel, setUpdateChannel] = useState<api.UpdateChannel>(() => {
    const raw =
      typeof window === "undefined"
        ? null
        : (window.localStorage?.getItem?.(UPDATE_CHANNEL_KEY) ?? null);
    return raw === "prerelease" ? "prerelease" : "stable";
  });
  const [updateInfo, setUpdateInfo] = useState<api.UpdateInfo | null>(null);
  const [updateLoading, setUpdateLoading] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  useEffect(() => {
    const fetchCollections = async () => {
      try {
        const data = await api.getCollections();
        setCollections(data);
      } catch (err) {
        console.error("Failed to fetch collections:", err);
      }
    };
    fetchCollections();
  }, []);
  const [imageCompression, setImageCompression] = useState(
    readImageCompressionEnabled,
  );
  const [imageCompressionThresholdMb, setImageCompressionThresholdMb] =
    useState(readImageCompressionThresholdMb);
  const toggleImageCompression = () => {
    const next = !imageCompression;
    try {
      window.localStorage?.setItem?.(
        IMAGE_COMPRESSION_ENABLED_KEY,
        String(next),
      );
    } catch {
      // Ignore unavailable storage in private/embedded contexts.
    }
    resetImageCompressionMemo();
    setImageCompression(next);
  };
  const updateImageCompressionThreshold = (value: number) => {
    const next = writeImageCompressionThresholdMb(value);
    resetImageCompressionMemo();
    setImageCompressionThresholdMb(next);
  };
  const checkForUpdates = async (channel: api.UpdateChannel) => {
    setUpdateLoading(true);
    setUpdateError(null);
    try {
      const info = await api.getUpdateInfo(channel);
      setUpdateInfo(info);
      try {
        window.localStorage?.setItem?.(
          `${UPDATE_INFO_KEY}:${channel}`,
          JSON.stringify(info),
        );
      } catch {
        // Ignore unavailable storage in private/embedded contexts.
      }
    } catch (err: unknown) {
      let message = translateCurrent("settings.errors.checkUpdates");
      if (api.isAxiosError(err)) {
        message =
          err.response?.data?.message || err.response?.data?.error || message;
      }
      setUpdateError(message);
    } finally {
      setUpdateLoading(false);
    }
  };
  useEffect(() => {
    void checkForUpdates(updateChannel);
  }, [updateChannel]);
  const setAuthEnabled = async (enabled: boolean) => {
    setAuthToggleLoading(true);
    setAuthToggleError(null);
    try {
      const response = await api.api.post<{
        authEnabled: boolean;
        bootstrapRequired?: boolean;
      }>("/auth/auth-enabled", { enabled });
      if (response.data.authEnabled) {
        window.location.href = response.data.bootstrapRequired
          ? "/register"
          : "/login";
        return;
      }
      window.location.reload();
    } catch (err: unknown) {
      let message = t("settings.errors.updateAuth");
      if (api.isAxiosError(err)) {
        message =
          err.response?.data?.message || err.response?.data?.error || message;
      }
      setAuthToggleError(message);
    } finally {
      setAuthToggleLoading(false);
    }
  };
  const confirmToggleAuthEnabled = () => {
    if (authEnabled === null) return;
    if (authToggleLoading) return;
    setAuthToggleConfirm({ isOpen: true, nextEnabled: !authEnabled });
  };
  const exportBackup = async (recovery = false) => {
    try {
      const response = await api.api.get("/export/excalidash", {
        responseType: "blob",
        params: recovery ? { recovery: "1" } : undefined,
      });
      const blob = new Blob([response.data], { type: "application/zip" });
      const url = window.URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      const date = new Date().toISOString().split("T")[0];
      const missingImages = Number(
        response.headers["x-excalidash-missing-images"] || 0,
      );
      link.download = `excalidash-${missingImages ? "recovery" : "backup"}-${date}.excalidash`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      window.URL.revokeObjectURL(url);
      const uploadLimit = Number(
        response.headers["x-excalidash-upload-limit"] || Infinity,
      );
      const exceededLimit =
        response.headers["x-excalidash-exceeds-limit"] ||
        (blob.size > uploadLimit ? "UPLOAD_MAX_MB" : "");
      const limitWarning = exceededLimit
        ? t("settings.backup.importLimit", { variable: exceededLimit })
        : "";
      if (missingImages > 0 || limitWarning) {
        setBackupExportDialog({
          isOpen: true,
          canRecover: false,
          titleKey:
            missingImages > 0
              ? "settings.backup.recoveredTitle"
              : "settings.backup.exportedTitle",
          message: [
            missingImages > 0
              ? t("settings.backup.recoveredMessage", { count: missingImages })
              : "",
            limitWarning,
          ]
            .filter(Boolean)
            .join(" "),
        });
      }
    } catch (err: unknown) {
      console.error("Backup export failed:", err);
      let message = t("settings.errors.exportBackup");
      let canRecover = false;
      if (api.isAxiosError(err)) {
        let data = err.response?.data;
        if (data instanceof Blob) {
          try {
            data = JSON.parse(await data.text());
          } catch {
            data = null;
          }
        }
        if (data && typeof data === "object") {
          if (typeof data.message === "string") message = data.message;
          canRecover =
            err.response?.status === 409 &&
            data.code === "BACKUP_MISSING_IMAGES";
        }
      }
      setBackupExportDialog({
        isOpen: true,
        message,
        canRecover,
        titleKey: "settings.backup.exportFailedTitle",
      });
    }
  };
  const verifyBackupFile = async (file: File) => {
    if (!isExcalidashFile(file)) {
      setBackupImportError({
        isOpen: true,
        message: t("settings.errors.excalidashRequired"),
      });
      return;
    }
    setBackupImportLoading(true);
    try {
      const formData = new FormData();
      formData.append("archive", file);
      const response = await api.api.post<{
        valid: boolean;
        formatVersion: number;
        exportedAt: string;
        excalidashBackendVersion: string | null;
        collections: number;
        drawings: number;
        missingImages?: number;
      }>("/import/excalidash/verify", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setBackupImportConfirmation({
        isOpen: true,
        file,
        info: {
          formatVersion: response.data.formatVersion,
          exportedAt: response.data.exportedAt,
          excalidashBackendVersion:
            response.data.excalidashBackendVersion ?? null,
          collections: response.data.collections,
          drawings: response.data.drawings,
          missingImages: response.data.missingImages ?? 0,
        },
      });
    } catch (err: unknown) {
      console.error("Backup verify failed:", err);
      let message = t("settings.errors.verifyBackup");
      if (api.isAxiosError(err)) {
        message =
          err.response?.data?.message || err.response?.data?.error || message;
      }
      setBackupImportError({ isOpen: true, message });
    } finally {
      setBackupImportLoading(false);
    }
  };
  const verifyLegacyDbFile = async (file: File) => {
    setLegacyDbImportLoading(true);
    try {
      const formData = new FormData();
      formData.append("db", file);
      const response = await api.api.post<{
        valid: boolean;
        drawings: number;
        collections: number;
        latestMigration: string | null;
        currentLatestMigration: string | null;
      }>("/import/sqlite/legacy/verify", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setLegacyDbImportConfirmation({
        isOpen: true,
        file,
        info: {
          drawings: response.data.drawings,
          collections: response.data.collections,
          legacyLatestMigration: response.data.latestMigration ?? null,
          currentLatestMigration: response.data.currentLatestMigration ?? null,
        },
      });
    } catch (err: unknown) {
      console.error("Legacy DB verify failed:", err);
      let message = t("settings.errors.verifyLegacyDb");
      if (api.isAxiosError(err)) {
        message =
          err.response?.data?.message || err.response?.data?.error || message;
      }
      setImportError({ isOpen: true, message });
    } finally {
      setLegacyDbImportLoading(false);
    }
  };
  const handleCreateCollection = async (name: string) => {
    await api.createCollection(name);
    const newCollections = await api.getCollections();
    setCollections(newCollections);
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
  const handleSelectCollection = (id: string | null | undefined) => {
    if (id === undefined) navigate("/");
    else if (id === null) navigate("/collections?id=unorganized");
    else navigate(`/collections?id=${id}`);
  };
  return (
    <Layout
      collections={collections}
      selectedCollectionId="SETTINGS"
      onSelectCollection={handleSelectCollection}
      onCreateCollection={handleCreateCollection}
      onEditCollection={handleEditCollection}
      onDeleteCollection={handleDeleteCollection}
    >
      {" "}
      <div className="mx-auto w-full max-w-3xl">
        <Toaster position="top-right" />
        <h1
          className="text-3xl sm:text-4xl lg:text-5xl mb-6 lg:mb-8 text-slate-900 dark:text-white pl-1"
          style={{ fontFamily: displayFontFamily }}
        >
          {" "}
          {t("sidebar.settings")}{" "}
        </h1>{" "}
        {authToggleError && (
          <div className="mb-6 p-4 bg-red-50 dark:bg-red-900/20 border-2 border-red-200 dark:border-red-800 rounded-xl">
            {" "}
            <p className="text-red-800 dark:text-red-200 font-medium">
              {authToggleError}
            </p>{" "}
          </div>
        )}{" "}
        {settingsSuccess && (
          <div className="mb-6 rounded-xl border-2 border-green-200 bg-green-50 p-4 dark:border-green-800 dark:bg-green-950">
            <p className="font-medium text-green-800 dark:text-green-200">
              {settingsSuccess}
            </p>
          </div>
        )}{" "}
        {/* API keys are per-user, so they only exist with auth on. */}
        {authEnabled !== false && (
          <div className="mb-10">
            <ApiKeysCard
              disabled={mustResetPassword}
              onSuccess={setSettingsSuccess}
            />
          </div>
        )}
        <div>
          <SettingsMainGrid
            exportBackup={() => void exportBackup()}
            theme={theme}
            themePreference={themePreference}
            onThemePreferenceChange={setThemePreference}
            imageCompression={imageCompression}
            toggleImageCompression={toggleImageCompression}
            imageCompressionThresholdMb={imageCompressionThresholdMb}
            onImageCompressionThresholdChange={updateImageCompressionThreshold}
            editorAutoHide={editorAutoHide}
            onEditorAutoHideChange={setEditorAutoHide}
            compactSidebar={compactSidebar}
            onCompactSidebarChange={setCompactSidebar}
            appendDroppedDrawings={appendDroppedDrawings}
            onAppendDroppedDrawingsChange={setAppendDroppedDrawings}
            defaultElementStyle={defaultElementStyle}
            onDefaultElementStyleChange={setDefaultElementStyle}
            updateChannel={updateChannel}
            updateInfo={updateInfo}
            updateLoading={updateLoading}
            updateError={updateError}
            onUpdateChannelChange={(next) => {
              try {
                window.localStorage?.setItem?.(UPDATE_CHANNEL_KEY, next);
              } catch {
                // Ignore unavailable storage in private/embedded contexts.
              }
              setUpdateChannel(next);
              void checkForUpdates(next);
            }}
            onCheckForUpdates={() => void checkForUpdates(updateChannel)}
          />
        </div>{" "}
        <AdvancedSettings
          authEnabled={authEnabled}
          authMode={authMode}
          authToggleLoading={authToggleLoading}
          backupImportLoading={backupImportLoading}
          legacyDbImportLoading={legacyDbImportLoading}
          isManagedAuthMode={isManagedAuthMode}
          user={user}
          appVersion={appVersion}
          buildLabel={buildLabel}
          verifyBackupFile={verifyBackupFile}
          verifyLegacyDbFile={verifyLegacyDbFile}
          confirmToggleAuthEnabled={confirmToggleAuthEnabled}
          setImportError={setImportError}
          setImportSuccess={setImportSuccess}
        />{" "}
        <SettingsConfirmModals
          legacyDbImportConfirmation={legacyDbImportConfirmation}
          setLegacyDbImportConfirmation={setLegacyDbImportConfirmation}
          importError={importError}
          setImportError={setImportError}
          importSuccess={importSuccess}
          setImportSuccess={setImportSuccess}
          authToggleConfirm={authToggleConfirm}
          setAuthToggleConfirm={setAuthToggleConfirm}
          authDisableFinalConfirmOpen={authDisableFinalConfirmOpen}
          setAuthDisableFinalConfirmOpen={setAuthDisableFinalConfirmOpen}
          setAuthEnabled={setAuthEnabled}
          backupImportConfirmation={backupImportConfirmation}
          setBackupImportConfirmation={setBackupImportConfirmation}
          backupImportSuccess={backupImportSuccess}
          setBackupImportSuccess={setBackupImportSuccess}
          backupExportDialog={backupExportDialog}
          closeBackupExportDialog={() =>
            setBackupExportDialog({
              isOpen: false,
              message: "",
              canRecover: false,
              titleKey: "settings.backup.exportFailedTitle",
            })
          }
          exportRecoveryCopy={() => {
            setBackupExportDialog({
              isOpen: false,
              message: "",
              canRecover: false,
              titleKey: "settings.backup.exportFailedTitle",
            });
            void exportBackup(true);
          }}
          backupImportError={backupImportError}
          setBackupImportError={setBackupImportError}
          setBackupImportLoading={setBackupImportLoading}
        />{" "}
      </div>
    </Layout>
  );
};
