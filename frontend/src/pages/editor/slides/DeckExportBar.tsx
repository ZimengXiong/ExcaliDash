import React, { useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { FileDown, Loader2 } from "lucide-react";
import clsx from "clsx";
import { toast } from "sonner";
import { isDeckRatio, type DeckRatio } from "./deckLayout";
import { exportDeckPdf, exportDeckPptx } from "./exportDeck";
import { useSlidesT } from "./slidesI18n";

const RATIO_STORAGE_KEY = "excalidash.slides.deckRatio";

const readRatio = (): DeckRatio => {
  try {
    const stored = window.localStorage.getItem(RATIO_STORAGE_KEY);
    return isDeckRatio(stored) ? stored : "16:9";
  } catch {
    return "16:9";
  }
};

type Busy = { format: "pdf" | "pptx"; done: number; total: number } | null;

/**
 * Export row of the Slides panel: deck format (16:9 or 4:3, remembered per
 * browser) and PDF / PPTX download of the included slides.
 */
export const DeckExportBar: React.FC<{
  api: ExcalidrawImperativeAPI | null;
  drawingName: string;
  visibleCount: number;
}> = ({ api, drawingName, visibleCount }) => {
  const t = useSlidesT();
  const [ratio, setRatio] = useState<DeckRatio>(readRatio);
  const [busy, setBusy] = useState<Busy>(null);

  const chooseRatio = (next: DeckRatio) => {
    setRatio(next);
    try {
      window.localStorage.setItem(RATIO_STORAGE_KEY, next);
    } catch {
      // storage unavailable: keep for this session only
    }
  };

  const run = async (format: "pdf" | "pptx") => {
    if (!api || busy) return;
    setBusy({ format, done: 0, total: visibleCount });
    try {
      const exporter = format === "pdf" ? exportDeckPdf : exportDeckPptx;
      const count = await exporter(api, {
        ratio,
        drawingName,
        slideTitle: (n) => t("slide", { n }),
        onProgress: (done, total) => setBusy({ format, done, total }),
      });
      if (count > 0) {
        toast.success(
          t(format === "pdf" ? "exportedPdf" : "exportedPptx", { count }),
        );
      } else {
        toast.error(t("noSlides"));
      }
    } catch (error) {
      console.warn("[slides] export failed", error);
      toast.error(t("exportFailed"));
    } finally {
      setBusy(null);
    }
  };

  const disabled = !api || visibleCount === 0 || busy !== null;

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-gray-200 px-2 py-1.5 text-sm dark:border-neutral-700">
      <span className="text-gray-600 dark:text-gray-300">{t("export")}</span>
      <div
        className="flex overflow-hidden rounded-md border border-gray-300 dark:border-neutral-600"
        role="group"
        aria-label={t("deckFormat")}
      >
        {(["16:9", "4:3"] as const).map((option) => (
          <button
            key={option}
            type="button"
            aria-pressed={ratio === option}
            onClick={() => chooseRatio(option)}
            disabled={busy !== null}
            className={clsx(
              "px-2 py-0.5 text-xs tabular-nums",
              ratio === option
                ? "bg-indigo-600 text-white"
                : "hover:bg-gray-100 dark:hover:bg-neutral-800",
            )}
          >
            {option}
          </button>
        ))}
      </div>
      <ExportButton
        label="PDF"
        title={t("exportPdf")}
        busy={busy?.format === "pdf"}
        disabled={disabled}
        onClick={() => void run("pdf")}
      />
      <ExportButton
        label="PPTX"
        title={t("exportPptx")}
        busy={busy?.format === "pptx"}
        disabled={disabled}
        onClick={() => void run("pptx")}
      />
      {busy ? (
        <span
          className="text-xs tabular-nums text-gray-500 dark:text-gray-400"
          role="status"
        >
          {t("exportProgress", { done: busy.done, total: busy.total })}
        </span>
      ) : null}
    </div>
  );
};

const ExportButton: React.FC<{
  label: string;
  title: string;
  busy: boolean;
  disabled: boolean;
  onClick: () => void;
}> = ({ label, title, busy, disabled, onClick }) => (
  <button
    type="button"
    title={title}
    aria-label={title}
    onClick={onClick}
    disabled={disabled}
    className="flex items-center gap-1 rounded-md border border-gray-300 px-2 py-0.5 text-xs font-semibold hover:bg-gray-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-neutral-600 dark:hover:bg-neutral-800"
  >
    {busy ? (
      <Loader2 size={13} className="animate-spin" />
    ) : (
      <FileDown size={13} />
    )}
    {label}
  </button>
);
