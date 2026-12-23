import React, { useEffect, useRef, useState } from "react";
import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import {
  ChevronDown,
  FileDown,
  FileText,
  Loader2,
  Presentation,
} from "lucide-react";
import clsx from "clsx";
import { toast } from "sonner";
import { useLocale } from "../../../context/useLocale";
import { isDeckRatio, type DeckRatio } from "./deckLayout";
import { exportDeckPdf, exportDeckPptx } from "./exportDeck";

const RATIO_STORAGE_KEY = "excalidash.slides.deckRatio";
const TOAST_ID = "slides-export";

const readRatio = (): DeckRatio => {
  try {
    const stored = window.localStorage.getItem(RATIO_STORAGE_KEY);
    return isDeckRatio(stored) ? stored : "16:9";
  } catch {
    return "16:9";
  }
};

export const ExportMenu: React.FC<{
  api: ExcalidrawImperativeAPI | null;
  drawingName: string;
  visibleCount: number;
}> = ({ api, drawingName, visibleCount }) => {
  const { t } = useLocale();
  const rootRef = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [ratio, setRatio] = useState<DeckRatio>(readRatio);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  const chooseRatio = (next: DeckRatio) => {
    setRatio(next);
    try {
      window.localStorage.setItem(RATIO_STORAGE_KEY, next);
    } catch {
      return;
    }
  };

  const run = async (format: "pdf" | "pptx") => {
    if (!api || busy) return;
    setOpen(false);
    setBusy(true);
    const showProgress = (done: number, total: number) =>
      toast.loading(t("slides.export.progress", { done, total }), {
        id: TOAST_ID,
      });
    showProgress(0, visibleCount);
    try {
      const exporter = format === "pdf" ? exportDeckPdf : exportDeckPptx;
      const count = await exporter(api, {
        ratio,
        drawingName,
        slideTitle: (n) => t("slides.untitled", { n }),
        onProgress: showProgress,
      });
      if (count > 0) {
        toast.success(
          t(
            format === "pdf"
              ? "slides.export.pdfDone"
              : "slides.export.pptxDone",
            { count },
          ),
          { id: TOAST_ID },
        );
      } else {
        toast.error(t("slides.show.none"), { id: TOAST_ID });
      }
    } catch (error) {
      console.warn("[slides] export failed", error);
      toast.error(t("slides.export.failed"), { id: TOAST_ID });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="relative ml-auto shrink-0" ref={rootRef}>
      <button
        type="button"
        title={t("slides.export")}
        aria-label={t("slides.export")}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={!api || visibleCount === 0 || busy}
        onClick={() => setOpen(!open)}
        className={clsx(
          "ui-button-secondary h-10 gap-1 px-2.5",
          open && "bg-indigo-50 dark:bg-neutral-700",
        )}
      >
        {busy ? (
          <Loader2 size={17} className="animate-spin" />
        ) : (
          <FileDown size={17} />
        )}
        <ChevronDown
          size={14}
          className={clsx("transition-transform", open && "rotate-180")}
        />
      </button>
      {open ? (
        <div
          role="menu"
          aria-label={t("slides.export")}
          className="ui-menu absolute right-0 top-full z-20 mt-2 w-max min-w-56 border-2 animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="flex items-center justify-between gap-4 py-1 pl-2.5 pr-1">
            <span className="text-xs font-semibold text-slate-500 dark:text-neutral-400">
              {t("slides.export.format")}
            </span>
            <div
              className="flex rounded-lg bg-slate-100 p-0.5 dark:bg-neutral-800"
              role="group"
              aria-label={t("slides.export.format")}
            >
              {(["16:9", "4:3"] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={ratio === option}
                  onClick={() => chooseRatio(option)}
                  className={clsx(
                    "rounded-md px-2 py-1 text-xs font-bold tabular-nums transition-colors",
                    ratio === option
                      ? "bg-indigo-600 text-white dark:bg-indigo-500"
                      : "text-slate-600 hover:text-indigo-600 dark:text-neutral-300 dark:hover:text-indigo-300",
                  )}
                >
                  {option}
                </button>
              ))}
            </div>
          </div>
          <div className="ui-menu-separator" />
          <button
            type="button"
            role="menuitem"
            onClick={() => void run("pdf")}
            className="ui-menu-item"
          >
            <FileText size={16} />
            {t("slides.export.pdf")}
          </button>
          <button
            type="button"
            role="menuitem"
            onClick={() => void run("pptx")}
            className="ui-menu-item"
          >
            <Presentation size={16} />
            {t("slides.export.pptx")}
          </button>
        </div>
      ) : null}
    </div>
  );
};
