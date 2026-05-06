import type { Entry, RegistryItem } from "../types";
import { getRegistryFields, type RegistryField } from "./registryFields";

export type AtCommandAction =
  | "table"
  | "new-registry"
  | "back-root"
  | "back-registry";

export type AtCommandItem =
  | {
      kind: "action";
      id: string;
      action: AtCommandAction;
      label: string;
      description: string;
    }
  | {
      kind: "widget";
      id: string;
      widgetType: string;
      label: string;
      description: string;
    }
  | {
      kind: "entry";
      id: string;
      entry: Entry;
      label: string;
      description: string;
    }
  | {
      kind: "registry";
      id: string;
      registry: RegistryItem;
      label: string;
      description: string;
    }
  | {
      kind: "field";
      id: string;
      registry: RegistryItem;
      field: RegistryField;
      label: string;
      description: string;
    };

export type AtCommandMode =
  | { kind: "root"; query: string }
  | { kind: "entry"; query: string }
  | { kind: "registry"; query: string }
  | { kind: "registry-field"; registryId: number; query: string };

export type AtCommandWidgetOption = {
  type: string;
  label: string;
  description: string;
};

export function parseAtCommandQuery(query: string): AtCommandMode {
  const raw = query ?? "";
  const entryMatch = raw.match(/^entry:(.*)$/i);
  if (entryMatch) {
    return { kind: "entry", query: entryMatch[1] ?? "" };
  }

  const registryFieldMatch = raw.match(/^registry-field:(\d+):?(.*)$/i);
  if (registryFieldMatch) {
    const registryId = Number(registryFieldMatch[1]);
    return { kind: "registry-field", registryId, query: registryFieldMatch[2] ?? "" };
  }

  const registryMatch = raw.match(/^registry:(.*)$/i);
  if (registryMatch) {
    return { kind: "registry", query: registryMatch[1] ?? "" };
  }

  return { kind: "root", query: raw };
}

type BuildOptions = {
  query: string;
  entries: Entry[];
  registryItems: RegistryItem[];
  widgetOptions?: AtCommandWidgetOption[];
  limit?: number;
  canCreateRegistry?: boolean;
};

const rootActions: AtCommandItem[] = [
  {
    kind: "action",
    id: "action-table",
    action: "table",
    label: "Table",
    description: "Insert a 3×3 table."
  },
  {
    kind: "action",
    id: "action-new-registry",
    action: "new-registry",
    label: "New registry entry",
    description: "Create and insert a registry item."
  }
];

export function buildAtCommandItems({
  query,
  entries,
  registryItems,
  widgetOptions = [],
  limit = 12,
  canCreateRegistry = true
}: BuildOptions): AtCommandItem[] {
  const mode = parseAtCommandQuery(query);
  const normalize = (value: string) => value.trim().toLowerCase();

  if (mode.kind === "entry") {
    const q = normalize(mode.query);
    const filtered = entries.filter((entry) => {
      const title = (entry.title ?? "").toLowerCase();
      const project = (entry.project ?? "").toLowerCase();
      return !q || title.includes(q) || project.includes(q);
    });
    const items: AtCommandItem[] = filtered.slice(0, limit).map((entry) => ({
      kind: "entry",
      id: `entry-${entry.id}`,
      entry,
      label: entry.title || "Untitled entry",
      description: entry.project ? `Project: ${entry.project}` : "Entry"
    }));
    return [
      {
        kind: "action",
        id: "action-back-root",
        action: "back-root",
        label: "Back to insert menu",
        description: "Return to the main insert menu."
      },
      ...items
    ];
  }

  if (mode.kind === "registry") {
    const q = normalize(mode.query);
    const filtered = registryItems.filter((item) => {
      const name = (item.name ?? "").toLowerCase();
      const kind = (item.kind ?? "").toLowerCase();
      const desc = (item.description ?? "").toLowerCase();
      return !q || name.includes(q) || kind.includes(q) || desc.includes(q);
    });
    const items: AtCommandItem[] = filtered.slice(0, limit).map((item) => ({
      kind: "registry",
      id: `registry-${item.id}`,
      registry: item,
      label: item.name || "Untitled registry item",
      description: item.kind || "Registry"
    }));
    return [
      {
        kind: "action",
        id: "action-back-root",
        action: "back-root",
        label: "Back to insert menu",
        description: "Return to the main insert menu."
      },
      ...items
    ];
  }

  if (mode.kind === "registry-field") {
    const registry = registryItems.find((item) => item.id === mode.registryId) ?? null;
    const fields = getRegistryFields(registry);
    const q = normalize(mode.query);
    const filteredFields = fields.filter((field) => {
      if (!q) return true;
      return field.label.toLowerCase().includes(q) || field.id.toLowerCase().includes(q);
    });
    const items: AtCommandItem[] = registry
      ? filteredFields.slice(0, limit).map((field) => ({
          kind: "field",
          id: `registry-${registry.id}-field-${field.id}`,
          registry,
          field,
          label: field.label,
          description: registry.name ? `From ${registry.name}` : "Registry field"
        }))
      : [];
    return [
      {
        kind: "action",
        id: "action-back-registry",
        action: "back-registry",
        label: "Back to registry list",
        description: "Choose a different registry item."
      },
      ...items
    ];
  }

  const q = normalize(mode.query);
  const actions = canCreateRegistry
    ? rootActions
    : rootActions.filter((item) => item.kind === "action" && item.action !== "new-registry");
  const actionMatches = actions.filter((item) => {
    if (!q) return true;
    return (
      item.label.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q) ||
      (item.kind === "action" && item.action.toLowerCase().includes(q))
    );
  });
  const widgetMatches: AtCommandItem[] = widgetOptions
    .filter((item) => {
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.type.toLowerCase().includes(q)
      );
    })
    .slice(0, limit)
    .map((item) => ({
      kind: "widget",
      id: `widget-${item.type}`,
      widgetType: item.type,
      label: item.label,
      description: item.description
    }));
  const entryMatches: AtCommandItem[] = entries
    .filter((entry) => {
      if (!q) return true;
      const title = (entry.title ?? "").toLowerCase();
      const project = (entry.project ?? "").toLowerCase();
      return title.includes(q) || project.includes(q);
    })
    .slice(0, limit)
    .map((entry) => ({
      kind: "entry",
      id: `entry-${entry.id}`,
      entry,
      label: entry.title || "Untitled entry",
      description: entry.project ? `Project: ${entry.project}` : "Entry"
    }));
  const registryMatches: AtCommandItem[] = registryItems
    .filter((item) => {
      if (!q) return true;
      const name = (item.name ?? "").toLowerCase();
      const kind = (item.kind ?? "").toLowerCase();
      const desc = (item.description ?? "").toLowerCase();
      return name.includes(q) || kind.includes(q) || desc.includes(q);
    })
    .slice(0, limit)
    .map((item) => ({
      kind: "registry",
      id: `registry-${item.id}`,
      registry: item,
      label: item.name || "Untitled registry item",
      description: item.kind || "Registry"
    }));
  return [...actionMatches, ...widgetMatches, ...entryMatches, ...registryMatches].slice(0, limit);
}
