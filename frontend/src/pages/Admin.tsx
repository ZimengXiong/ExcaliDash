import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Layout } from "../components/Layout";
import { useAuth } from "../context/AuthContext";
import * as api from "../api";
import { AppToaster } from "../components/AppToaster";
import { getPasswordPolicy } from "../utils/passwordPolicy";
import { getApiErrorMessage } from "../utils/getApiErrorMessage";
import { AccessControlCard } from "./admin/AccessControlCard";
import { AdminHeader, AdminStatusMessages } from "./admin/AdminShell";
import { CreateUserForm, type CreateUserInput } from "./admin/CreateUserForm";
import { LoginRateLimitCard } from "./admin/LoginRateLimitCard";
import { UserActionModals } from "./admin/UserActionModals";
import { UsersTable } from "./admin/UsersTable";
import type { AdminUser } from "./admin/types";
import { useAccessControlSettings } from "./admin/useAccessControlSettings";
import { useAdminCollections } from "./admin/useAdminCollections";
import { useLoginRateLimitSettings } from "./admin/useLoginRateLimitSettings";
import {
  IMPERSONATION_KEY,
  type ImpersonationState,
  readImpersonationState,
  USER_KEY,
} from "../utils/impersonation";
import { useLocale } from "../context/useLocale";
import { translateCurrent } from "../i18n";
export const Admin: React.FC = () => {
  const navigate = useNavigate();
  const { t } = useLocale();
  const { user: authUser, authEnabled } = useAuth();
  const isSingleUserOwner = authEnabled === false;
  const isAdmin = isSingleUserOwner || authUser?.role === "ADMIN";
  const passwordPolicy = getPasswordPolicy();
  const {
    collections,
    loadCollections,
    handleSelectCollection,
    handleCreateCollection,
    handleEditCollection,
    handleDeleteCollection,
  } = useAdminCollections(navigate);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [createOpen, setCreateOpen] = useState(false);
  const [impersonateTarget, setImpersonateTarget] = useState<AdminUser | null>(
    null,
  );
  const [resetPasswordLoadingId, setResetPasswordLoadingId] = useState<
    string | null
  >(null);
  const [resetPasswordResult, setResetPasswordResult] = useState<{
    email: string;
    tempPassword: string;
  } | null>(null);
  const accessControl = useAccessControlSettings(isAdmin, setError, setSuccess);
  const loadAccessControl = accessControl.load;
  const loginRateLimit = useLoginRateLimitSettings({
    authEnabled,
    isAdmin,
    setError,
    setSuccess,
  });
  useEffect(() => {
    if (authEnabled && !isAdmin) {
      navigate("/", { replace: true });
      return;
    }
  }, [authEnabled, isAdmin, navigate]);
  const loadUsers = async () => {
    setLoadingUsers(true);
    setError("");
    try {
      const response = await api.api.get<{ users: AdminUser[] }>("/auth/users");
      setUsers(response.data.users || []);
    } catch (err: unknown) {
      setError(
        getApiErrorMessage(err, translateCurrent("admin.errors.loadUsers")),
      );
    } finally {
      setLoadingUsers(false);
    }
  };
  const generateTempPassword = async (target: AdminUser) => {
    setResetPasswordLoadingId(target.id);
    setError("");
    setSuccess("");
    try {
      const response = await api.api.post<{
        tempPassword: string;
        user: { id: string; email: string };
      }>(`/auth/users/${target.id}/reset-password`);
      setResetPasswordResult({
        email: response.data.user?.email || target.email,
        tempPassword: response.data.tempPassword,
      });
      setSuccess(t("admin.tempPasswordGenerated", { email: target.email }));
      await loadUsers();
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t("auth.mustReset.failed")));
    } finally {
      setResetPasswordLoadingId(null);
    }
  };
  useEffect(() => {
    if (!authEnabled || !isAdmin) return;
    void loadCollections();
    void loadUsers();
    void loadAccessControl();
  }, [authEnabled, isAdmin, loadAccessControl, loadCollections, navigate]);
  const handleCreateUser = async (
    payload: CreateUserInput,
  ): Promise<boolean> => {
    setError("");
    setSuccess("");
    try {
      const response = await api.api.post<{ user: AdminUser }>(
        "/auth/users",
        payload,
      );
      setUsers((prev) =>
        [...prev, response.data.user].sort((a, b) =>
          a.createdAt.localeCompare(b.createdAt),
        ),
      );
      setSuccess(t("admin.userCreated"));
      setCreateOpen(false);
      return true;
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t("admin.errors.createUser")));
      return false;
    }
  };
  const patchUser = async (
    id: string,
    data: Partial<
      Pick<
        AdminUser,
        "username" | "name" | "role" | "mustResetPassword" | "isActive"
      >
    >,
  ) => {
    setError("");
    setSuccess("");
    try {
      const response = await api.api.patch<{ user: AdminUser }>(
        `/auth/users/${id}`,
        data,
      );
      setUsers((prev) =>
        prev.map((u) => (u.id === id ? response.data.user : u)),
      );
      setSuccess(t("admin.userUpdated"));
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t("admin.errors.updateUser")));
    }
  };
  const startImpersonation = async (target: AdminUser) => {
    setError("");
    setSuccess("");
    if (readImpersonationState()) {
      setError(t("admin.errors.stopCurrentImpersonation"));
      return;
    }
    const originalUser = localStorage.getItem(USER_KEY);
    if (!originalUser) {
      setError(t("admin.errors.missingSession"));
      return;
    }
    try {
      const response = await api.api.post<{
        user: { id: string; email: string; name: string };
      }>("/auth/impersonate", { userId: target.id });
      const state: ImpersonationState = {
        original: { user: JSON.parse(originalUser) },
        impersonator: {
          id: authUser?.id || "unknown",
          email: authUser?.email || "unknown",
          name: authUser?.name || t("admin.unknownAdmin"),
        },
        target: {
          id: response.data.user.id,
          email: response.data.user.email,
          name: response.data.user.name,
        },
        startedAt: new Date().toISOString(),
      };
      localStorage.setItem(IMPERSONATION_KEY, JSON.stringify(state));
      localStorage.setItem(USER_KEY, JSON.stringify(response.data.user));
      window.location.href = "/";
    } catch (err: unknown) {
      setError(getApiErrorMessage(err, t("admin.errors.impersonate")));
    }
  };
  if (authEnabled === null) {
    return (
      <div className="min-h-screen flex items-center justify-center">
        {" "}
        <div className="text-slate-600 dark:text-neutral-400">
          Loading...
        </div>{" "}
      </div>
    );
  }
  return (
    <Layout
      collections={collections}
      selectedCollectionId="ADMIN"
      onSelectCollection={handleSelectCollection}
      onCreateCollection={handleCreateCollection}
      onEditCollection={handleEditCollection}
      onDeleteCollection={handleDeleteCollection}
    >
      <div className="mx-auto w-full max-w-5xl">
        <AdminHeader
          loadingUsers={loadingUsers}
          showUserActions={Boolean(authEnabled)}
          onRefreshUsers={loadUsers}
          onToggleCreateUser={() => setCreateOpen((value) => !value)}
        />{" "}
        <AdminStatusMessages success={success} error={error} />{" "}
        {authEnabled && createOpen && (
          <CreateUserForm
            oidcEnabled={accessControl.oidcEnabled}
            passwordPolicy={passwordPolicy}
            onSubmit={handleCreateUser}
            onCancel={() => setCreateOpen(false)}
          />
        )}{" "}
        {authEnabled ? (
          <AccessControlCard
            registrationEnabled={accessControl.registrationEnabled}
            localRegistrationAllowed={accessControl.localRegistrationAllowed}
            oidcEnabled={accessControl.oidcEnabled}
            oidcProviderName={accessControl.oidcProviderName}
            oidcJitProvisioningEnabled={
              accessControl.oidcJitProvisioningEnabled
            }
            loading={accessControl.loading}
            onToggleRegistration={accessControl.toggleRegistration}
            onToggleOidcJitProvisioning={
              accessControl.toggleOidcJitProvisioning
            }
          />
        ) : null}{" "}
        {authEnabled && isAdmin ? (
          <LoginRateLimitCard
            loading={loginRateLimit.loading}
            saving={loginRateLimit.saving}
            autoSaveQueued={loginRateLimit.autoSaveQueued}
            dirty={loginRateLimit.dirty}
            enabled={loginRateLimit.enabled}
            windowMinutes={loginRateLimit.windowMinutes}
            maxAttempts={loginRateLimit.maxAttempts}
            resetIdentifier={loginRateLimit.resetIdentifier}
            resetLoading={loginRateLimit.resetLoading}
            userEmails={users.map((user) => user.email)}
            onToggleEnabled={() =>
              loginRateLimit.setEnabled(!loginRateLimit.enabled)
            }
            onWindowMinutesChange={loginRateLimit.setWindowMinutes}
            onMaxAttemptsChange={loginRateLimit.setMaxAttempts}
            onResetIdentifierChange={loginRateLimit.setResetIdentifier}
            onReset={loginRateLimit.reset}
          />
        ) : null}{" "}
        {authEnabled ? (
          <UsersTable
            users={users}
            loading={loadingUsers}
            currentUserId={authUser?.id}
            resetPasswordLoadingId={resetPasswordLoadingId}
            onRoleChange={(user, role) => patchUser(user.id, { role })}
            onToggleActive={(user) =>
              patchUser(user.id, { isActive: !user.isActive })
            }
            onToggleMustReset={(user) =>
              patchUser(user.id, { mustResetPassword: !user.mustResetPassword })
            }
            onImpersonate={setImpersonateTarget}
            onResetPassword={generateTempPassword}
          />
        ) : null}{" "}
        {authEnabled ? (
          <UserActionModals
            impersonateTarget={impersonateTarget}
            resetPasswordResult={resetPasswordResult}
            onConfirmImpersonation={startImpersonation}
            onCancelImpersonation={() => setImpersonateTarget(null)}
            onCopyPassword={(result) =>
              navigator.clipboard?.writeText(result.tempPassword)
            }
            onClosePassword={() => setResetPasswordResult(null)}
          />
        ) : null}
      </div>{" "}
      <AppToaster />{" "}
    </Layout>
  );
};
