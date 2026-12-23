import React from "react";
import { Eye, Pencil, Search, Trash2 } from "lucide-react";
import * as api from "../../api";
import { PlayfulSelect } from "../PlayfulSelect";
import { PersonResults } from "./PersonResults";
import { PersonRow } from "./PersonRow";
import { useLocale } from "../../context/useLocale";

type Props = {
  user: { name?: string | null; email?: string | null } | null | undefined;
  sharing: { permissions: api.DrawingPermissionRow[] } | null;
  userQuery: string;
  userPermission: "view" | "edit";
  userResults: api.ShareResolvedUser[];
  setUserQuery: (value: string) => void;
  setUserPermission: (value: "view" | "edit") => void;
  handleAddUser: (userId: string) => void | Promise<void>;
  handleRevokeUser: (permissionId: string) => void | Promise<void>;
  handleUpdateUserPermission: (
    granteeUserId: string,
    permission: "view" | "edit",
  ) => void | Promise<void>;
};

export const SharePeopleSection: React.FC<Props> = ({
  user,
  sharing,
  userQuery,
  userPermission,
  userResults,
  setUserQuery,
  setUserPermission,
  handleAddUser,
  handleRevokeUser,
  handleUpdateUserPermission,
}) => {
  const { t } = useLocale();
  const permissionOptions = [
    {
      label: t("editor.share.canView"),
      value: "view",
      icon: <Eye size={14} />,
    },
    {
      label: t("editor.share.canEdit"),
      value: "edit",
      icon: <Pencil size={14} />,
    },
  ];
  return (
    <>
      <section>
        <div className="flex items-center gap-2">
          <div className="relative min-w-0 flex-1">
            <Search
              size={16}
              className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-neutral-400"
            />
            <input
              value={userQuery}
              onChange={(event) => setUserQuery(event.target.value)}
              placeholder={t("collection.share.searchPlaceholder")}
              className="ui-input w-full pl-10"
            />
          </div>
          <PlayfulSelect
            ariaLabel={t("editor.share.newPeoplePermission")}
            portal
            value={userPermission}
            onChange={(value) => setUserPermission(value as "view" | "edit")}
            options={permissionOptions}
            align="right"
          />
        </div>
        <PersonResults
          people={userResults}
          onPick={(candidate) => handleAddUser(candidate.id)}
          hint={(candidate) =>
            `Give ${candidate.name} ${
              userPermission === "edit" ? "edit" : "view"
            } access`
          }
        />
      </section>

      <section>
        <h3 className="ui-field-label mb-1">{t("editor.share.people")}</h3>
        <div className="divide-y divide-slate-100 dark:divide-neutral-800">
          <PersonRow name={user?.name ?? ""} email={user?.email} isYou>
            <span className="ui-tag">{t("sidebar.owner")}</span>
          </PersonRow>

          {(sharing?.permissions || []).map((permission) => (
            <PersonRow
              key={permission.id}
              name={permission.granteeUser.name}
              email={permission.granteeUser.email}
            >
              <PlayfulSelect
                ariaLabel={t("editor.share.accessFor", {
                  name: permission.granteeUser.name,
                })}
                portal
                value={permission.permission}
                onChange={async (value) => {
                  if (value === "remove") await handleRevokeUser(permission.id);
                  else if (value === "view" || value === "edit")
                    await handleUpdateUserPermission(
                      permission.granteeUserId,
                      value,
                    );
                }}
                options={[
                  {
                    label: t("sidebar.viewer"),
                    value: "view",
                    icon: <Eye size={13} />,
                  },
                  {
                    label: t("sidebar.editor"),
                    value: "edit",
                    icon: <Pencil size={13} />,
                  },
                  {
                    label: t("editor.share.remove"),
                    value: "remove",
                    icon: <Trash2 size={13} />,
                    danger: true,
                  },
                ]}
                align="right"
                size="sm"
                showCheck={false}
              />
            </PersonRow>
          ))}
        </div>
      </section>
    </>
  );
};
