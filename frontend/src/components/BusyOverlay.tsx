import React from "react";
import { RefreshCw } from "lucide-react";

export const BusyOverlay: React.FC<{ label?: string }> = ({ label }) => (
  <div
    className="pointer-events-none absolute inset-0 z-[300] flex items-center justify-center bg-white/40 dark:bg-black/30"
    role="status"
    aria-label={label}
  >
    <div className="ui-card rounded-xl p-3">
      <RefreshCw
        size={22}
        strokeWidth={2.5}
        className="animate-spin text-indigo-600 dark:text-indigo-400"
      />
    </div>
  </div>
);
