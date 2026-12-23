import React from "react";
import { UserAvatar } from "../UserAvatar";
import { useLocale } from "../../context/useLocale";

type PersonRowProps = {
  name: string;
  email?: string | null;
  isYou?: boolean;
  children?: React.ReactNode;
};

export const PersonRow: React.FC<PersonRowProps> = ({
  name,
  email,
  isYou = false,
  children,
}) => {
  const { t } = useLocale();
  return (
    <div className="flex min-h-[52px] items-center gap-3 py-2">
      <UserAvatar name={name || t("common.user")} size="sm" />
      <div className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold text-slate-800 dark:text-neutral-100">
          {name}
          {isYou ? (
            <span className="font-medium text-slate-500 dark:text-neutral-400">
              {" "}
              {t("collection.share.you")}
            </span>
          ) : null}
        </div>
        <div className="truncate text-xs font-medium text-slate-500 dark:text-neutral-400">
          {email}
        </div>
      </div>
      {children}
    </div>
  );
};
