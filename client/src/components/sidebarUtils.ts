import type { Entry } from "../types";

export type SidebarFilters = {
  q: string;
  project: string;
  tag: string;
  from: string;
  to: string;
};

export type SortOption =
  | "updated_desc"
  | "updated_asc"
  | "created_desc"
  | "created_asc"
  | "title_asc"
  | "title_desc";

export const SORT_OPTIONS: Array<{ value: SortOption; label: string }> = [
  { value: "updated_desc", label: "Updated (newest)" },
  { value: "updated_asc", label: "Updated (oldest)" },
  { value: "created_desc", label: "Created (newest)" },
  { value: "created_asc", label: "Created (oldest)" },
  { value: "title_asc", label: "Title (A to Z)" },
  { value: "title_desc", label: "Title (Z to A)" }
];

export function isSortOption(value: string | null): value is SortOption {
  return SORT_OPTIONS.some((option) => option.value === value);
}

export function getSortOptionLabel(value: SortOption) {
  return SORT_OPTIONS.find((option) => option.value === value)?.label ?? "Updated (newest)";
}

export function sortEntries(entries: Entry[], sortValue: SortOption) {
  const copy = [...entries];
  switch (sortValue) {
    case "title_asc":
      return copy.sort((a, b) => a.title.localeCompare(b.title));
    case "title_desc":
      return copy.sort((a, b) => b.title.localeCompare(a.title));
    case "created_asc":
      return copy.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    case "created_desc":
      return copy.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    case "updated_asc":
      return copy.sort((a, b) => new Date(a.updatedAt).getTime() - new Date(b.updatedAt).getTime());
    case "updated_desc":
    default:
      return copy.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
  }
}

export function collectAvailableEntryTags(seedTags: string[], entries: Entry[]) {
  const seen = new Map<string, string>();
  const push = (tag: string) => {
    const trimmed = tag.trim();
    if (!trimmed) return;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.set(key, trimmed);
      return;
    }
    const existing = seen.get(key) ?? "";
    if (existing === existing.toLowerCase() && trimmed !== trimmed.toLowerCase()) {
      seen.set(key, trimmed);
    }
  };

  seedTags.forEach(push);
  entries.forEach((entry) => {
    entry.tags.forEach(push);
  });

  return Array.from(seen.values()).sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" }));
}

export function countAppliedSidebarFilters(filters: Pick<SidebarFilters, "project" | "tag" | "from" | "to">) {
  let total = 0;
  if (filters.project) total += 1;
  if (filters.tag) total += 1;
  if (filters.from || filters.to) total += 1;
  return total;
}
