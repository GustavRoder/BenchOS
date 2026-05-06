import type { ReactNode } from "react";
import { Beaker, Calculator, Package } from "lucide-react";

export type WidgetOption = {
  type: string;
  label: string;
  description: string;
  icon: ReactNode;
  allowedKinds: "any" | string[];
  requiresRegistry?: boolean;
};

export const widgetOptions: WidgetOption[] = [
  {
    type: "registryLink",
    label: "Registry Link",
    description: "Reference any registry item inline.",
    icon: <Package size={16} />,
    allowedKinds: "any",
    requiresRegistry: true
  },
  {
    type: "proteinParams",
    label: "Protein Parameters",
    description: "Show MW, e280, and pI from a registry item.",
    icon: <Beaker size={16} />,
    allowedKinds: ["Plasmid", "Protein preparation"],
    requiresRegistry: true
  },
  {
    type: "a280Calculator",
    label: "A280 Calculator",
    description: "Compute concentration from absorbance.",
    icon: <Calculator size={16} />,
    allowedKinds: ["Protein preparation", "Plasmid"],
    requiresRegistry: true
  }
];

export function getWidgetOptionsForKind(kind: string) {
  const normalized = kind.trim();
  if (!normalized) return widgetOptions;
  return widgetOptions.filter((option) => {
    if (option.allowedKinds === "any") return true;
    return option.allowedKinds.includes(normalized);
  });
}

export function getWidgetOption(type: string) {
  return widgetOptions.find((option) => option.type === type) ?? null;
}

export function getAllowedRegistryKinds(type: string) {
  const option = getWidgetOption(type);
  return option?.allowedKinds ?? "any";
}
