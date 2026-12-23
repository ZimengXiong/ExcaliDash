import React, { useState } from "react";
import { Info } from "lucide-react";

type InfoPopoverProps = {
  label: string;
  children: React.ReactNode;
};

export const InfoPopover: React.FC<InfoPopoverProps> = ({
  label,
  children,
}) => {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className="ui-ghost-button"
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Info size={15} />
      </button>
      {open ? (
        <div className="order-last mt-2 w-full basis-full space-y-1 rounded-xl border-2 border-slate-200 bg-slate-50 p-3 text-xs dark:border-neutral-700 dark:bg-neutral-800">
          {children}
        </div>
      ) : null}
    </>
  );
};
