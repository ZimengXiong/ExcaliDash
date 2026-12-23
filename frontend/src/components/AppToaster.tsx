import React from "react";
import { Toaster } from "sonner";

export const AppToaster: React.FC = () => (
  <Toaster position="bottom-center" toastOptions={{ className: "ui-toast" }} />
);
