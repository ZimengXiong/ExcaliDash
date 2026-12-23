import React, { useCallback, useEffect, useState } from "react";
import {
  Check,
  History,
  X,
  RefreshCw,
  Scissors,
  Trash2,
  Loader2,
  CheckCircle,
  AlertTriangle,
  HardDrive,
} from "lucide-react";
import clsx from "clsx";
import { Modal } from "./Modal";
import {
  getFilesDiff,
  trimDrawing,
  deleteOrphanFiles,
  type FilesDiffResult,
  type FileDiffEntry,
} from "../api";
import { useLocale } from "../context/useLocale";

interface StorageManageModalProps {
  isOpen: boolean;
  drawingId: string;
  drawingName: string;
  onClose: () => void;
}

function formatSize(bytes: number | null): string {
  if (bytes === null || bytes === undefined) return "\u2014";
  if (bytes >= 1_000_000) return `${(bytes / 1_000_000).toFixed(1)} MB`;
  if (bytes >= 1_000) return `${(bytes / 1_000).toFixed(1)} KB`;
  return `${bytes} B`;
}

const statusIconClasses = {
  active: "inline text-emerald-600 dark:text-emerald-400",
  historyOnly: "inline text-amber-600 dark:text-amber-400",
  missing: "inline text-slate-400 dark:text-neutral-500",
};

function StatusIcon({
  active,
  present,
}: {
  active?: boolean;
  present: boolean;
}) {
  const { t } = useLocale();
  if (active) {
    return (
      <span title={t("storage.status.active")}>
        <Check size={15} strokeWidth={3} className={statusIconClasses.active} />
      </span>
    );
  }
  if (present) {
    return (
      <span title={t("storage.status.historyOnly")}>
        <History size={15} className={statusIconClasses.historyOnly} />
      </span>
    );
  }
  return (
    <span title={t("storage.status.missing")}>
      <X size={15} strokeWidth={2.5} className={statusIconClasses.missing} />
    </span>
  );
}

export const StorageManageModal: React.FC<StorageManageModalProps> = ({
  isOpen,
  drawingId,
  drawingName,
  onClose,
}) => {
  const { t } = useLocale();
  const [diffData, setDiffData] = useState<FilesDiffResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [confirmAction, setConfirmAction] = useState<
    "trim" | "delete-orphans" | null
  >(null);
  const [confirmInput, setConfirmInput] = useState("");
  const [actionLoading, setActionLoading] = useState(false);
  const [lastResult, setLastResult] = useState<string | null>(null);

  const loadDiff = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await getFilesDiff(drawingId);
      setDiffData(data);
      // Pre-select files where inCanvasActive === false
      const preSelected = new Set<string>();
      for (const f of data.files) {
        if (!f.inCanvasActive) {
          preSelected.add(f.fileId);
        }
      }
      setSelectedIds(preSelected);
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : t("storage.errors.loadDiff");
      setError(message);
    } finally {
      setLoading(false);
    }
  }, [drawingId, t]);

  useEffect(() => {
    if (isOpen) {
      loadDiff();
      setLastResult(null);
      setConfirmAction(null);
      setConfirmInput("");
    }
  }, [isOpen, loadDiff]);

  const handleToggle = (fileId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(fileId)) {
        next.delete(fileId);
      } else {
        next.add(fileId);
      }
      return next;
    });
  };

  const handleTrim = async () => {
    setActionLoading(true);
    setError(null);
    try {
      const result = await trimDrawing(drawingId, confirmInput);
      const trimmed = result.trimmed;
      setLastResult(
        t("storage.trimComplete", {
          elements: trimmed.elementsRemoved,
          files: trimmed.filesRemoved,
          s3Objects: trimmed.s3ObjectsDeleted,
        }),
      );
      setConfirmAction(null);
      setConfirmInput("");
      await loadDiff();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : t("storage.errors.trim");
      setError(message);
      setConfirmAction(null);
      setConfirmInput("");
    } finally {
      setActionLoading(false);
    }
  };

  const handleDeleteOrphans = async () => {
    setActionLoading(true);
    setError(null);
    try {
      const ids = Array.from(selectedIds);
      const result = await deleteOrphanFiles(drawingId, confirmInput, ids);
      setLastResult(
        t("storage.orphansDeleted", { count: result.deleted }) +
          (result.errors > 0
            ? ` ${t("storage.orphansErrors", { count: result.errors })}`
            : ""),
      );
      setConfirmAction(null);
      setConfirmInput("");
      await loadDiff();
    } catch (err: unknown) {
      const message =
        err instanceof Error ? err.message : t("storage.errors.delete");
      setError(message);
      setConfirmAction(null);
      setConfirmInput("");
    } finally {
      setActionLoading(false);
    }
  };

  if (!isOpen) return null;

  const confirmMatch = confirmInput === drawingName;

  const closeConfirm = () => {
    if (actionLoading) return;
    setConfirmAction(null);
    setConfirmInput("");
  };

  return (
    <>
      <Modal
        title={t("storage.title")}
        subtitle={drawingName}
        icon={<HardDrive size={18} />}
        tileClassName="bg-indigo-400"
        size="lg"
        onClose={onClose}
        footer={
          <p className="mr-auto flex items-center gap-2 text-sm font-semibold text-amber-700 dark:text-amber-300">
            <AlertTriangle size={16} className="shrink-0" />
            {t("storage.irreversible")}
          </p>
        }
      >
        <div className="space-y-5">
          {lastResult && (
            <div className="ui-alert-success flex items-start gap-2.5">
              <CheckCircle size={16} className="mt-0.5 shrink-0" />
              {lastResult}
            </div>
          )}
          {error && (
            <div className="ui-alert-error flex items-start gap-2.5">
              <AlertTriangle size={16} className="mt-0.5 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 flex-1 basis-48 text-sm font-medium text-slate-600 dark:text-neutral-300">
              {t("storage.trimDescription")}
            </p>
            <button
              onClick={() => {
                setConfirmAction("trim");
                setConfirmInput("");
              }}
              className="ui-button-danger"
            >
              <Scissors size={16} />
              {t("storage.trimHistory")}
            </button>
          </div>

          <div className="border-t-2 border-slate-100 pt-5 dark:border-neutral-800">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t("storage.fileComparison")}
                </h3>
                {diffData ? (
                  <p className="mt-0.5 text-xs font-medium text-slate-500 dark:text-neutral-400">
                    {t("storage.canvasRefs")}{" "}
                    <span className="font-bold text-slate-700 dark:text-neutral-200">
                      {diffData.summary.totalCanvasRefs}
                    </span>
                    {" \u00B7 "}SQLite:{" "}
                    <span className="font-bold text-slate-700 dark:text-neutral-200">
                      {diffData.summary.totalSqliteFiles}
                    </span>
                    {" \u00B7 "}S3:{" "}
                    <span className="font-bold text-slate-700 dark:text-neutral-200">
                      {diffData.summary.totalS3Files}
                    </span>
                  </p>
                ) : null}
              </div>
              <button
                onClick={loadDiff}
                disabled={loading}
                className="ui-button-secondary"
              >
                <RefreshCw
                  size={14}
                  className={clsx(loading && "animate-spin")}
                />
                {t("common.refresh")}
              </button>
            </div>

            {loading && !diffData ? (
              <div className="flex items-center justify-center py-12 text-slate-400 dark:text-neutral-500">
                <Loader2 size={24} className="animate-spin" />
              </div>
            ) : diffData ? (
              <>
                <div className="overflow-hidden rounded-xl border-2 border-slate-800 dark:border-neutral-600">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="ui-table-head">
                        <tr>
                          <th className="w-10 text-center">
                            <span className="sr-only">Select</span>
                          </th>
                          <th>{t("storage.columns.fileId")}</th>
                          <th className="text-center">
                            {t("storage.columns.canvas")}
                          </th>
                          <th className="text-center">SQLite</th>
                          <th className="text-center">S3</th>
                          <th className="text-right">
                            {t("storage.columns.size")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
                        {diffData.files.length === 0 ? (
                          <tr>
                            <td
                              colSpan={6}
                              className="px-4 py-6 text-center text-slate-500 dark:text-neutral-400"
                            >
                              {t("storage.noFiles")}
                            </td>
                          </tr>
                        ) : (
                          diffData.files.map((file: FileDiffEntry) => (
                            <tr
                              key={file.fileId}
                              className="hover:bg-slate-50 dark:hover:bg-neutral-800"
                            >
                              <td className="px-4 py-2.5 text-center lg:px-5">
                                <input
                                  type="checkbox"
                                  checked={selectedIds.has(file.fileId)}
                                  disabled={file.inCanvasActive}
                                  onChange={() => handleToggle(file.fileId)}
                                  className="ui-checkbox block"
                                />
                              </td>
                              <td
                                className="max-w-[200px] truncate px-4 py-2.5 text-xs font-semibold text-slate-900 dark:text-neutral-100 lg:px-5"
                                title={file.fileId}
                              >
                                {file.fileId}
                              </td>
                              <td className="px-4 py-2.5 text-center lg:px-5">
                                <StatusIcon
                                  active={file.inCanvasActive}
                                  present={file.inCanvas}
                                />
                              </td>
                              <td className="px-4 py-2.5 text-center lg:px-5">
                                <StatusIcon present={file.inSqlite} />
                              </td>
                              <td className="px-4 py-2.5 text-center lg:px-5">
                                <StatusIcon present={file.inS3} />
                              </td>
                              <td className="whitespace-nowrap px-4 py-2.5 text-right tabular-nums text-slate-600 dark:text-neutral-300 lg:px-5">
                                {formatSize(file.s3SizeBytes)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-slate-500 dark:text-neutral-400">
                    <span className="inline-flex items-center gap-1">
                      <Check
                        size={14}
                        strokeWidth={3}
                        className={statusIconClasses.active}
                      />
                      {t("storage.legend.active")}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <History
                        size={14}
                        className={statusIconClasses.historyOnly}
                      />
                      {t("storage.legend.historyOnly")}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <X
                        size={14}
                        strokeWidth={2.5}
                        className={statusIconClasses.missing}
                      />
                      {t("storage.legend.missing")}
                    </span>
                  </div>
                  <button
                    onClick={() => {
                      setConfirmAction("delete-orphans");
                      setConfirmInput("");
                    }}
                    disabled={selectedIds.size === 0}
                    className="ui-button-danger ml-auto"
                  >
                    <Trash2 size={16} />
                    {t("storage.deleteSelectedOrphans", {
                      count: selectedIds.size,
                    })}
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      </Modal>

      {confirmAction && (
        <Modal
          title={
            confirmAction === "trim"
              ? t("storage.trimHistory")
              : t("storage.deleteOrphanFiles")
          }
          icon={<AlertTriangle size={18} strokeWidth={2.5} />}
          tileClassName="bg-rose-400"
          onClose={closeConfirm}
          footer={
            <>
              <button
                onClick={closeConfirm}
                disabled={actionLoading}
                className="ui-button-secondary px-4 max-sm:flex-1"
              >
                {t("common.cancel")}
              </button>
              <button
                onClick={
                  confirmAction === "trim" ? handleTrim : handleDeleteOrphans
                }
                disabled={!confirmMatch || actionLoading}
                className="ui-button-danger px-4 max-sm:flex-1"
              >
                {actionLoading && (
                  <Loader2 size={16} className="animate-spin" />
                )}
                {t("common.confirm")}
              </button>
            </>
          }
        >
          <p className="mb-3 text-sm font-medium leading-relaxed text-slate-600 dark:text-neutral-300">
            {t("storage.typeToConfirmPrefix")}{" "}
            <span className="font-bold text-slate-900 dark:text-white">
              {drawingName}
            </span>{" "}
            {t("storage.typeToConfirmSuffix")}
          </p>
          <input
            type="text"
            value={confirmInput}
            onChange={(e) => setConfirmInput(e.target.value)}
            placeholder={drawingName}
            autoFocus
            className="ui-input w-full"
          />
        </Modal>
      )}
    </>
  );
};
