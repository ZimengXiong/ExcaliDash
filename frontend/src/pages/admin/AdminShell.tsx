import React from "react";
import { RefreshCw, UserPlus } from "lucide-react";
import { useLocale } from "../../context/useLocale";

type AdminHeaderProps = {
  loadingUsers: boolean;
  showUserActions?: boolean;
  onRefreshUsers: () => void;
  onToggleCreateUser: () => void;
};

export const AdminHeader: React.FC<AdminHeaderProps> = ({
  loadingUsers,
  showUserActions = true,
  onRefreshUsers,
  onToggleCreateUser,
}) => {
  const { t } = useLocale();
  return (
    <div className="flex flex-col md:flex-row md:items-start justify-between gap-4 mb-6 sm:mb-8 min-w-0">
      <div className="min-w-0">
        <h1 className="ui-page-title !mb-2">{t("sidebar.admin")}</h1>
        <p className="pl-1 text-sm font-medium text-slate-600 dark:text-neutral-400">
          {showUserActions
            ? t("admin.subtitle")
            : t("admin.subtitleSingleUser")}
        </p>
      </div>
      {showUserActions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 md:justify-end">
          <button
            onClick={onRefreshUsers}
            disabled={loadingUsers}
            className="ui-button-secondary px-4"
          >
            <RefreshCw size={16} /> {t("common.refresh")}
          </button>
          <button
            onClick={onToggleCreateUser}
            className="ui-button-primary px-4"
          >
            <UserPlus size={16} /> {t("admin.newUser")}
          </button>
        </div>
      ) : null}
    </div>
  );
};

type AdminStatusMessagesProps = {
  success: string;
  error: string;
};

export const AdminStatusMessages: React.FC<AdminStatusMessagesProps> = ({
  success,
  error,
}) => (
  <>
    {success && <div className="ui-alert-success mb-6">{success}</div>}
    {error && <div className="ui-alert-error mb-6">{error}</div>}
  </>
);
