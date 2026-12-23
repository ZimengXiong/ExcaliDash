import React, { useState } from "react";
import clsx from "clsx";
import { ChevronDown, NotepadText, Plus } from "lucide-react";
import { useLocale } from "../../../context/useLocale";

export const SlideNotes: React.FC<{
  notes: string;
  readOnly: boolean;
  onOpen: () => void;
  onCommit: (notes: string) => void;
}> = ({ notes, readOnly, onOpen, onCommit }) => {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);
  if (readOnly && !notes) return null;

  const summary = notes.trim().split("\n")[0];
  const empty = !open && !summary;

  return (
    <div className="border-t-2 border-slate-100 dark:border-neutral-800">
      <button
        type="button"
        aria-expanded={open}
        aria-label={t("slides.notes")}
        onClick={() => {
          if (!open) onOpen();
          setOpen(!open);
        }}
        className={clsx(
          "flex h-9 w-full items-center gap-2 rounded-b-[10px] px-3 text-left text-xs transition-colors hover:text-indigo-600 dark:hover:text-indigo-300",
          empty
            ? "text-slate-500 dark:text-neutral-400"
            : "font-medium text-slate-700 dark:text-neutral-300",
        )}
      >
        {empty ? (
          <Plus size={14} className="shrink-0" />
        ) : (
          <NotepadText size={14} className="shrink-0" />
        )}
        <span className="min-w-0 flex-1 truncate">
          {open ? t("slides.notes") : summary || t("slides.addNotes")}
        </span>
        {empty ? null : (
          <ChevronDown
            size={14}
            className={clsx(
              "shrink-0 transition-transform",
              open && "rotate-180",
            )}
          />
        )}
      </button>
      {open ? (
        <div className="px-2.5 pb-2.5">
          <textarea
            autoFocus={!readOnly}
            aria-label={t("slides.notes")}
            placeholder={t("slides.notesPlaceholder")}
            readOnly={readOnly}
            rows={4}
            value={draft ?? notes}
            onFocus={(event) => {
              setDraft(notes);
              const end = event.currentTarget.value.length;
              event.currentTarget.setSelectionRange(end, end);
            }}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => {
              if (draft !== null && draft !== notes) onCommit(draft);
              setDraft(null);
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Escape") {
                event.currentTarget.blur();
                setOpen(false);
              }
            }}
            className="excalidash-slides-notes custom-scrollbar"
          />
        </div>
      ) : null}
    </div>
  );
};
