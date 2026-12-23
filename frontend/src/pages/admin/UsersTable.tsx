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
        tileClassName="border-black bg-indigo-400 text-black dark:border-neutral-700 dark:bg-indigo-400 dark:text-black"
        title={t("admin.users.title")}
      >
        {loading ? (
          <span className="text-xs font-bold text-slate-400 dark:text-neutral-500">
            {t("admin.access.loading")}
          </span>
        ) : null}
      </SettingsSectionHeader>

      <div className="overflow-hidden rounded-2xl border-2 border-slate-800 bg-white shadow-[3px_3px_0px_0px_rgba(30,41,59,0.9)] dark:border-neutral-700 dark:bg-neutral-900 dark:shadow-[3px_3px_0px_0px_rgba(255,255,255,0.18)]">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 dark:bg-neutral-800/70">
              <tr className="text-left">
                <th className="px-4 py-2.5 text-xs font-semibold text-slate-500 dark:text-neutral-400 sm:px-6">
                  {t("admin.users.user")}
                </th>
                <th className="px-4 py-2.5 text-xs font-semibold text-slate-500 dark:text-neutral-400 sm:px-6">
                  {t("admin.role")}
                </th>
                <th className="px-4 py-2.5 text-xs font-semibold text-slate-500 dark:text-neutral-400 sm:px-6">
                  {t("admin.active")}
                </th>
                <th className="px-4 py-2.5 text-xs font-semibold text-slate-500 dark:text-neutral-400 sm:px-6">
                  {t("admin.users.reset")}
                </th>
                <th className="px-4 py-2.5 text-xs font-semibold text-slate-500 dark:text-neutral-400 sm:px-6">
                  {t("admin.users.actions")}
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => (
                <tr
                  key={user.id}
                  className="border-t border-slate-100 dark:border-neutral-800"
                >
                  <td className="px-4 sm:px-6 py-3 min-w-[220px]">
                    <div className="font-bold text-slate-900 dark:text-white truncate">
                      {user.name}
                    </div>
                    <div className="text-slate-500 dark:text-neutral-400 truncate">
                      {user.email}
                    </div>
                    {user.username && (
                      <div className="text-xs text-slate-400 dark:text-neutral-500">
                        @{user.username}
                      </div>
                    )}
                  </td>
                  <td className="px-4 sm:px-6 py-3">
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
                  <td className="px-4 sm:px-6 py-3">
                    <button
                      onClick={() => onToggleActive(user)}
                      disabled={user.id === currentUserId}
                      className={`ui-button-secondary px-2.5 py-1.5 text-xs ${
                        user.isActive
                          ? "border-slate-800 dark:border-neutral-700 bg-emerald-400 dark:bg-emerald-400 text-black"
                          : "border-slate-800 dark:border-neutral-700 bg-slate-200 dark:bg-neutral-700 text-slate-700 dark:text-neutral-300"
                      }`}
                    >
                      {user.isActive ? t("admin.active") : t("admin.inactive")}
                    </button>
                  </td>
                  <td className="px-4 sm:px-6 py-3">
                    <button
                      onClick={() => onToggleMustReset(user)}
                      className="ui-button-secondary px-2.5 py-1.5 text-xs"
                    >
                      {user.mustResetPassword
                        ? t("common.yes")
                        : t("common.no")}
                    </button>
                  </td>
                  <td className="px-4 sm:px-6 py-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        onClick={() => onImpersonate(user)}
                        className="ui-button-secondary px-2.5 py-1.5 text-xs"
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
                        className="ui-button-secondary px-2.5 py-1.5 text-xs"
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
                    className="px-6 py-6 text-slate-500 dark:text-neutral-500 font-medium"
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
