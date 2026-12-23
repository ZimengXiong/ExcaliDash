import React, { useState, useRef, useEffect } from "react";
import { useUpload } from "../context/UploadContext";
import { useLocale } from "../context/useLocale";
import {
  Loader2,
  CheckCircle2,
  AlertCircle,
  X,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import clsx from "clsx";

export const UploadStatus: React.FC = () => {
  const { t } = useLocale();
  const { tasks, clearCompleted, clearSuccessful, removeTask, isUploading } =
    useUpload();
  const [isOpen, setIsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const autoClearTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (tasks.length > 0) {
      setIsOpen(true);
    }
  }, [tasks.length]);

  useEffect(() => {
    if (isUploading) {
      setIsOpen(true);
    }
  }, [isUploading]);

  const hasActive = tasks.some(
    (t) =>
      t.status === "pending" ||
      t.status === "uploading" ||
      t.status === "processing",
  );
  const hasSuccess = tasks.some((t) => t.status === "success");
  const hasErrors = tasks.some((t) => t.status === "error");

  useEffect(() => {
    if (autoClearTimerRef.current) {
      window.clearTimeout(autoClearTimerRef.current);
      autoClearTimerRef.current = null;
    }

    if (!hasActive && hasSuccess) {
      autoClearTimerRef.current = window.setTimeout(
        () => {
          clearSuccessful();
          if (!hasErrors) setIsOpen(false);
        },
        hasErrors ? 5000 : 1200,
      );
    }

    return () => {
      if (autoClearTimerRef.current) {
        window.clearTimeout(autoClearTimerRef.current);
        autoClearTimerRef.current = null;
      }
    };
  }, [hasActive, hasSuccess, hasErrors, clearSuccessful]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (
        popoverRef.current &&
        !popoverRef.current.contains(event.target as Node)
      ) {
        setIsOpen(false);
      }
    };

    if (isOpen) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isOpen]);

  if (tasks.length === 0) return null;

  const activeCount = tasks.filter(
    (t) =>
      t.status === "pending" ||
      t.status === "uploading" ||
      t.status === "processing",
  ).length;
  const completedCount = tasks.filter((t) => t.status === "success").length;
  const errorCount = tasks.filter((t) => t.status === "error").length;

  return (
    <div
      className="fixed bottom-6 right-6 z-50 flex flex-col items-end gap-2 isolate"
      ref={popoverRef}
    >
      {isOpen && (
        <div
          className="ui-card mb-2 w-80 max-w-[calc(100vw-3rem)] overflow-hidden animate-in slide-in-from-bottom-5 fade-in duration-200"
          role="status"
          aria-live="polite"
        >
          <div className="ui-panel-header justify-between py-3">
            <h3 className="ui-panel-title">
              {t("upload.title", {
                status:
                  activeCount > 0
                    ? t("upload.activeCount", { count: activeCount })
                    : t("upload.done"),
              })}
            </h3>
            {(completedCount > 0 || errorCount > 0) && !isUploading && (
              <button
                onClick={clearCompleted}
                className="ui-button-secondary ui-button-sm"
              >
                {t("upload.clearAll")}
              </button>
            )}
          </div>

          <div className="max-h-60 overflow-y-auto no-scrollbar p-1">
            {tasks.map((task) => (
              <div
                key={task.id}
                className="group flex items-center gap-3 p-2 hover:bg-slate-50 dark:hover:bg-neutral-800 rounded-lg transition-colors"
              >
                <div className="flex-shrink-0">
                  {task.status === "uploading" && (
                    <Loader2
                      size={18}
                      className="animate-spin text-indigo-600 dark:text-indigo-400"
                    />
                  )}
                  {task.status === "processing" && (
                    <Loader2
                      size={18}
                      className="animate-spin text-indigo-600 dark:text-indigo-400"
                    />
                  )}
                  {task.status === "success" && (
                    <CheckCircle2 size={18} className="text-emerald-500" />
                  )}
                  {task.status === "error" && (
                    <AlertCircle size={18} className="text-rose-500" />
                  )}
                  {task.status === "pending" && (
                    <div className="w-[18px] h-[18px] rounded-full border-2 border-slate-300 dark:border-neutral-600" />
                  )}
                </div>

                <div className="flex-1 min-w-0">
                  <div className="flex items-center justify-between">
                    <p
                      className="text-sm font-medium text-slate-800 dark:text-neutral-100 truncate"
                      title={task.fileName}
                    >
                      {task.fileName}
                    </p>
                    <button
                      onClick={() => removeTask(task.id)}
                      className="ui-ghost-button h-7 w-7 rounded-lg opacity-0 focus-visible:opacity-100 group-hover:opacity-100"
                      aria-label={t("upload.remove", { name: task.fileName })}
                    >
                      <X size={14} />
                    </button>
                  </div>

                  <div className="flex items-center gap-2 mt-1">
                    <div className="flex-1 h-1.5 bg-slate-100 dark:bg-neutral-800 rounded-full overflow-hidden">
                      <div
                        className={clsx(
                          "h-full transition-all duration-300 ease-out rounded-full",
                          task.status === "error"
                            ? "bg-rose-500"
                            : task.status === "success"
                              ? "bg-emerald-500"
                              : "bg-indigo-600",
                        )}
                        style={{ width: `${task.progress}%` }}
                      />
                    </div>
                    {task.status === "error" ? (
                      <span
                        className="max-w-[80px] truncate text-[11px] font-medium text-rose-600 dark:text-rose-400"
                        title={task.error}
                      >
                        {task.error || t("upload.failed")}
                      </span>
                    ) : (
                      <span className="w-8 text-right text-[11px] font-medium tabular-nums text-slate-500 dark:text-neutral-400">
                        {task.progress}%
                      </span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <button
        onClick={() => setIsOpen(!isOpen)}
        aria-label={isOpen ? t("upload.hideStatus") : t("upload.showStatus")}
        aria-expanded={isOpen}
        className={clsx(
          "relative flex h-12 w-12 items-center justify-center rounded-full border-2 border-slate-800 bg-white text-slate-900 shadow-hard-sm transition-all hover:-translate-y-0.5 hover:shadow-hard active:translate-y-0 dark:border-neutral-600 dark:bg-neutral-800 dark:text-white",
          isOpen && "bg-indigo-50 dark:bg-neutral-700",
        )}
      >
        {isUploading ? (
          <div className="relative">
            <Loader2
              size={24}
              className="animate-spin text-indigo-600 dark:text-indigo-400"
            />
            <span className="absolute -top-1 -right-1 flex h-3 w-3">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-indigo-400 opacity-75"></span>
              <span className="relative inline-flex rounded-full h-3 w-3 bg-indigo-500"></span>
            </span>
          </div>
        ) : (
          <div className="relative">
            {isOpen ? <ChevronDown size={24} /> : <ChevronUp size={24} />}
            {(completedCount > 0 || errorCount > 0) && (
              <span
                className={clsx(
                  "absolute -right-1 -top-1 h-3 w-3 rounded-full border-2 border-white dark:border-neutral-800",
                  errorCount > 0 ? "bg-rose-500" : "bg-emerald-500",
                )}
              />
            )}
          </div>
        )}
      </button>
    </div>
  );
};
