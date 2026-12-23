import React from "react";
import { Eye, Pencil } from "lucide-react";
import { PlayfulSelect, type PlayfulSelectOption } from "./PlayfulSelect";
import type { CollectionShareRole } from "../types";
import { useLocale } from "../context/useLocale";

export const RoleSelect: React.FC<{
  value: CollectionShareRole;
  onChange: (val: string) => void;
  size?: "sm" | "md";
  ariaLabel?: string;
  extraOptions?: PlayfulSelectOption[];
}> = ({ value, onChange, size = "md", ariaLabel, extraOptions = [] }) => {
  const { t } = useLocale();
  const iconSize = size === "sm" ? 13 : 14;
  const options: PlayfulSelectOption[] = [
    {
      label: t("sidebar.viewer"),
      value: "view",
      icon: <Eye size={iconSize} />,
    },
    {
      label: t("sidebar.editor"),
      value: "edit",
      icon: <Pencil size={iconSize} />,
    },
    ...extraOptions,
  ];
  return (
    <PlayfulSelect
      ariaLabel={ariaLabel ?? t("collection.access")}
      value={value}
      onChange={onChange}
      options={options}
      align="right"
      size={size}
      portal
    />
  );
};
