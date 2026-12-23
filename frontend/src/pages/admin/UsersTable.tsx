import React from "react";
import { Shield, ShieldCheck, LogIn, KeyRound, User } from "lucide-react";
import { PlayfulSelect } from "../../components/PlayfulSelect";
import { SettingsSectionHeader } from "../settings/SettingsRow";
import type { AdminUser } from "./types";
import { useLocale } from "../../context/useLocale";

type UsersTableProps = {
  users: AdminUser[];
  loading: boolean;
  currentUserId?: string;
  resetPasswordLoadingId: string | null;
  onRoleChange: (user: AdminUser, role: string) => void;
  onToggleActive: (user: AdminUser) => void;
  onToggleMustReset: (user: AdminUser) => void;
  onImpersonate: (user: AdminUser) => void;
  onResetPassword: (user: AdminUser) => void | Promise<void>;
};

export const UsersTable: React.FC<UsersTableProps> = ({
  users,
  loading,
  currentUserId,
  resetPasswordLoadingId,
  onRoleChange,
  onToggleActive,
  onToggleMustReset,
  onImpersonate,
  onResetPassword,
}) => {
  const { t } = useLocale();
  return (
    <section>
      <SettingsSectionHeader
        icon={<Shield size={20} />}
        tileClassName="bg-indigo-400"
        title={t("admin.users.title")}
      >
        {loading ? (
          <span className="ui-field-label">{t("admin.access.loading")}</span>
        ) : null}
      </SettingsSectionHeader>

      <div className="ui-card overflow-hidden">
        <div className="custom-scrollbar overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="ui-table-head">
              <tr>
                <th>{t("admin.users.user")}</th>
                <th>{t("admin.role")}</th>
                <th>{t("admin.active")}</th>
                <th>{t("admin.users.reset")}</th>
                <th>{t("admin.users.actions")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
              {users.map((user) => (
                <tr key={user.id}>
                  <td className="px-4 py-3 lg:px-5 min-w-[160px] lg:min-w-[220px]">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {user.name}
                    </div>
                    <div className="truncate text-xs font-medium text-slate-500 dark:text-neutral-400">
                      {user.email}
                    </div>
                    {user.username && (
                      <div className="text-xs text-slate-500 dark:text-neutral-400">
                        @{user.username}
                      </div>
                    )}
                  </td>
                  <td className="px-4 py-3 lg:px-5">
                    <PlayfulSelect
                      ariaLabel={t("admin.users.roleFor", { name: user.name })}
                      value={user.role}
                      disabled={
                        user.id === currentUserId ||
                        user.id === "bootstrap-admin"
                      }
                      onChange={(role) => onRoleChange(user, role)}
                      size="sm"
                      portal
                      options={[
                        {
                          value: "USER",
                          label: t("admin.role.user"),
                          icon: <User size={13} />,
                        },
                        {
                          value: "ADMIN",
                          label: t("admin.role.admin"),
                          icon: <ShieldCheck size={13} />,
                        },
                      ]}
                    />
                  </td>
                  <td className="px-4 py-3 lg:px-5">
                    <button
                      onClick={() => onToggleActive(user)}
                      disabled={user.id === currentUserId}
                      className={`ui-button-sm ${
                        user.isActive
                          ? "ui-button-success"
                          : "ui-button-secondary"
                      }`}
                    >
                      {user.isActive ? t("admin.active") : t("admin.inactive")}
                    </button>
                  </td>
                  <td className="px-4 py-3 lg:px-5">
                    <button
                      onClick={() => onToggleMustReset(user)}
                      className="ui-button-secondary ui-button-sm"
                    >
                      {user.mustResetPassword
                        ? t("common.yes")
                        : t("common.no")}
                    </button>
                  </td>
                  <td className="px-4 py-3 lg:px-5">
                    <div className="flex flex-nowrap items-center gap-2 whitespace-nowrap">
                      <button
                        onClick={() => onImpersonate(user)}
                        className="ui-button-secondary ui-button-sm"
                      >
                        <LogIn size={14} />
                        {t("admin.impersonate.confirm")}
                      </button>
                      <button
                        onClick={() => void onResetPassword(user)}
                        disabled={
                          user.id === currentUserId ||
                          resetPasswordLoadingId === user.id
                        }
                        className="ui-button-secondary ui-button-sm"
                        title={
                          user.id === currentUserId
                            ? t("admin.users.useProfileForOwn")
                            : t("admin.users.generateTempPassword")
                        }
                      >
                        <KeyRound size={14} />
                        {resetPasswordLoadingId === user.id
                          ? t("admin.users.generating")
                          : t("admin.reset")}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {users.length === 0 && !loading && (
                <tr>
                  <td
                    colSpan={5}
                    className="px-4 py-6 font-medium text-slate-500 dark:text-neutral-400 sm:px-5"
                  >
                    {t("admin.users.empty")}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
};
