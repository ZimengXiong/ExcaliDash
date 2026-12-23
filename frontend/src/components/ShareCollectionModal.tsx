import React, { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Search, Share2, Trash2, Users } from "lucide-react";
import * as api from "../api";
import type {
  CollectionShareRow,
  CollectionShareRole,
  CollectionShareUser,
} from "../types";
import { useAuth } from "../context/AuthContext";
import { RoleSelect } from "./RoleSelect";
import { BusyOverlay } from "./BusyOverlay";
import { Modal } from "./Modal";
import { PersonResults } from "./share-modal/PersonResults";
import { PersonRow } from "./share-modal/PersonRow";
import { useLocale } from "../context/useLocale";

type Props = {
  collectionId: string;
  collectionName: string;
  isOpen: boolean;
  onClose: () => void;
};

export const ShareCollectionModal: React.FC<Props> = ({
  collectionId,
  collectionName,
  isOpen,
  onClose,
}) => {
  const { user } = useAuth();
  const { t } = useLocale();
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [shares, setShares] = useState<CollectionShareRow[]>([]);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CollectionShareUser[]>([]);
  const [addRole, setAddRole] = useState<CollectionShareRole>("view");

  const refresh = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const data = await api.getCollectionShares(collectionId);
      setShares(data.shares);
    } catch (err: unknown) {
      let msg = t("collection.share.errors.load");
      if (api.isAxiosError(err)) {
        const s = err.response?.data?.message;
        if (typeof s === "string") msg = s;
      }
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  }, [collectionId, t]);

  useEffect(() => {
    if (!isOpen) return;
    setQuery("");
    setResults([]);
    setAddRole("view");
    setError(null);
    void refresh();
  }, [isOpen, refresh]);

  // Debounced user search
  useEffect(() => {
    if (!isOpen) return;
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      return;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const users = await api.resolveCollectionShareUsers(collectionId, q);
        if (!cancelled) setResults(users);
      } catch {
        if (!cancelled) setResults([]);
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, collectionId, isOpen]);

  const handleAdd = async (u: CollectionShareUser) => {
    setIsLoading(true);
    setError(null);
    try {
      await api.addCollectionShare(collectionId, u.email, addRole);
      await refresh();
      setQuery("");
      setResults([]);
    } catch (err: unknown) {
      let msg = t("collection.share.errors.add");
      if (api.isAxiosError(err)) {
        const s = err.response?.data?.message ?? err.response?.data?.error;
        if (typeof s === "string") msg = s;
      }
      setError(msg);
    } finally {
      setIsLoading(false);
    }
  };

  const handleRoleChange = async (userId: string, val: string) => {
    if (val === "remove") {
      await handleRemove(userId);
      return;
    }
    setIsLoading(true);
    setError(null);
    try {
      await api.updateCollectionShare(
        collectionId,
        userId,
        val as CollectionShareRole,
      );
      await refresh();
    } catch {
      setError(t("collection.share.errors.updateRole"));
    } finally {
      setIsLoading(false);
    }
  };

  const handleRemove = async (userId: string) => {
    setIsLoading(true);
    setError(null);
    try {
      await api.removeCollectionShare(collectionId, userId);
      await refresh();
    } catch {
      setError(t("collection.share.errors.remove"));
    } finally {
      setIsLoading(false);
    }
  };

  if (!isOpen) return null;

  return (
    <Modal
      title={t("collection.share.title", { name: collectionName })}
      icon={<Share2 size={18} />}
      tileClassName="bg-indigo-400"
      size="md"
      onClose={onClose}
      footer={
        <button onClick={onClose} className="ui-button-primary px-5">
          {t("common.done")}
        </button>
      }
      overlay={isLoading ? <BusyOverlay /> : null}
    >
      <div className="space-y-5">
        {error && (
          <div className="ui-alert-error flex items-center gap-2.5">
            <AlertTriangle size={16} className="shrink-0" />
            {error}
          </div>
        )}

        <section>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <Search
                size={16}
                className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400 dark:text-neutral-400"
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("collection.share.searchPlaceholder")}
                className="ui-input w-full pl-10"
              />
            </div>
            <RoleSelect
              value={addRole}
              onChange={(v) => setAddRole(v as CollectionShareRole)}
            />
          </div>
          <PersonResults people={results} onPick={handleAdd} />
        </section>

        <section>
          <h3 className="ui-field-label mb-1">
            {t("collection.share.peopleWithAccess")}
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-neutral-800">
            <PersonRow name={user?.name ?? ""} email={user?.email} isYou>
              <span className="ui-tag">{t("sidebar.owner")}</span>
            </PersonRow>

            {shares.map((s) => (
              <PersonRow
                key={s.id}
                name={s.granteeUser.name}
                email={s.granteeUser.email}
              >
                <RoleSelect
                  value={s.role}
                  onChange={(val) => handleRoleChange(s.granteeUserId, val)}
                  size="sm"
                  extraOptions={[
                    {
                      label: t("collection.share.removeAccess"),
                      value: "remove",
                      icon: <Trash2 size={13} />,
                      danger: true,
                    },
                  ]}
                />
              </PersonRow>
            ))}
          </div>

          {shares.length === 0 && (
            <div className="flex flex-col items-center gap-2 py-6 text-slate-500 dark:text-neutral-400">
              <Users size={28} strokeWidth={1.5} />
              <p className="text-sm font-semibold">
                {t("collection.share.noOneElse")}
              </p>
            </div>
          )}
        </section>
      </div>
    </Modal>
  );
};
