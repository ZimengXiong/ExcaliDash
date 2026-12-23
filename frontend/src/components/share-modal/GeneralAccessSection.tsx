import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eye, Globe, Lock, Pencil, Clock, Check } from "lucide-react";
import * as api from "../../api";
import { PlayfulSelect } from "../PlayfulSelect";
import {
  EXPIRY_OPTIONS_FOR_EDIT,
  calculateExpiresAt,
  EXPIRY_OPTIONS,
} from "./shareUtils";
import clsx from "clsx";
import { useLocale } from "../../context/useLocale";

type Props = {
  activeLink: api.DrawingLinkShareRow | null;
  linkPermission: "view" | "edit";
  expiryOption: string;
  customExpiry: string;
  setLinkPermission: (value: "view" | "edit") => void;
  setExpiryOption: (value: string) => void;
  setCustomExpiry: (value: string) => void;
  handleUpdateLink: (
    permission?: "view" | "edit",
    expiresAt?: string | null,
  ) => void | Promise<void>;
  handleRevokeLink: () => void | Promise<void>;
};

export const LinkExpirySelect: React.FC<{
  expiryOption: string;
  customExpiry: string;
  setExpiryOption: (value: string) => void;
  setCustomExpiry: (value: string) => void;
  handleUpdateLink: (
    permission?: "view" | "edit",
    expiresAt?: string | null,
  ) => void | Promise<void>;
  linkPermission: "view" | "edit";
}> = ({
  expiryOption,
  customExpiry,
  setExpiryOption,
  setCustomExpiry,
  handleUpdateLink,
  linkPermission,
}) => {
  const { t } = useLocale();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [portalPosition, setPortalPosition] = useState<React.CSSProperties>();

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      // If the datetime-local input is currently focused, do not close the menu
      if (
        document.activeElement &&
        document.activeElement.tagName === "INPUT" &&
        (document.activeElement as HTMLInputElement).type === "datetime-local"
      ) {
        return;
      }
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node) &&
        !menuRef.current?.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    if (open) {
      document.addEventListener("mousedown", handleClickOutside);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const button = buttonRef.current;
      if (!button) return;

      const rect = button.getBoundingClientRect();
      const menuHeight = menuRef.current?.offsetHeight ?? 0;
      const gap = 8;
      const openUpward =
        menuHeight > 0 &&
        rect.bottom + gap + menuHeight > window.innerHeight &&
        rect.top - gap - menuHeight >= 0;

      setPortalPosition({
        position: "fixed",
        top: openUpward ? rect.top - gap - menuHeight : rect.bottom + gap,
        right: window.innerWidth - rect.right,
        minWidth: "240px",
      });
    };

    updatePosition();
    const r = requestAnimationFrame(updatePosition);

    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      cancelAnimationFrame(r);
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open]);

  const options =
    linkPermission === "edit" ? EXPIRY_OPTIONS_FOR_EDIT : EXPIRY_OPTIONS;

  const menu = open ? (
    <div
      ref={menuRef}
      role="listbox"
      style={portalPosition}
      className="ui-menu fixed z-[210] w-60 animate-in fade-in zoom-in-95 duration-100"
    >
      {options.map((option) => {
        const selected = expiryOption === option.value;
        return (
          <button
            key={option.value}
            type="button"
            onClick={() => {
              setExpiryOption(option.value);
              if (option.value !== "custom") {
                void handleUpdateLink(
                  undefined,
                  calculateExpiresAt(option.value),
                );
                setOpen(false);
              }
            }}
            className={clsx(
              "ui-menu-item",
              selected && "ui-menu-item-selected",
            )}
          >
            <span>{t(option.labelKey)}</span>
            {selected && (
              <Check size={13} strokeWidth={3} className="ml-auto shrink-0" />
            )}
          </button>
        );
      })}

      {expiryOption === "custom" && (
        <div className="mt-1 flex flex-col gap-1.5 border-t-2 border-slate-100 px-1.5 pb-1.5 pt-2 dark:border-neutral-800">
          <span className="ui-field-label">
            {t("editor.share.customExpiry")}
          </span>
          <input
            type="datetime-local"
            value={customExpiry}
            onChange={(event) => setCustomExpiry(event.target.value)}
            onBlur={() => void handleUpdateLink()}
            onClick={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
            className="ui-input w-full px-2.5 text-xs"
          />
        </div>
      )}
    </div>
  ) : null;

  return (
    <div className="relative inline-flex" ref={containerRef}>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen(!open)}
        className={clsx(
          "ui-icon-button",
          open && "bg-indigo-50 dark:bg-neutral-700",
        )}
        title={t("editor.share.setExpiration")}
        aria-label={t("editor.share.setExpiration")}
      >
        <Clock size={16} className="text-indigo-600 dark:text-indigo-400" />
      </button>

      {menu && createPortal(menu, document.body)}
    </div>
  );
};

export const GeneralAccessSection: React.FC<Props> = ({
  activeLink,
  linkPermission,
  expiryOption,
  customExpiry,
  setExpiryOption,
  setCustomExpiry,
  handleUpdateLink,
  handleRevokeLink,
}) => {
  const { t } = useLocale();
  return (
    <section className="border-t-2 border-slate-100 pt-4 dark:border-neutral-800">
      <h3 className="ui-field-label mb-2">{t("editor.share.generalAccess")}</h3>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0 flex-1 max-sm:basis-full">
          <PlayfulSelect
            ariaLabel={t("editor.share.linkAccess")}
            portal
            value={activeLink ? "anyone" : "restricted"}
            onChange={(value) => {
              if (value === "anyone") void handleUpdateLink();
              else void handleRevokeLink();
            }}
            options={[
              {
                label: t("editor.share.restricted"),
                value: "restricted",
                icon: <Lock size={14} />,
              },
              {
                label: t("editor.share.anyoneWithLink"),
                value: "anyone",
                icon: <Globe size={14} />,
              },
            ]}
            showCheck={false}
            className="max-sm:w-full"
          />
        </div>

        {activeLink && (
          <div className="flex shrink-0 items-center gap-2 animate-in fade-in duration-150 max-sm:ml-auto">
            <LinkExpirySelect
              expiryOption={expiryOption}
              customExpiry={customExpiry}
              setExpiryOption={setExpiryOption}
              setCustomExpiry={setCustomExpiry}
              handleUpdateLink={handleUpdateLink}
              linkPermission={linkPermission}
            />
            <PlayfulSelect
              ariaLabel={t("editor.share.linkPermission")}
              portal
              value={linkPermission}
              onChange={(value) => handleUpdateLink(value as "view" | "edit")}
              options={[
                {
                  label: t("sidebar.viewer"),
                  value: "view",
                  icon: <Eye size={14} />,
                },
                {
                  label: t("sidebar.editor"),
                  value: "edit",
                  icon: <Pencil size={14} />,
                },
              ]}
              align="right"
            />
          </div>
        )}
      </div>
    </section>
  );
};
