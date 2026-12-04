import type { RegistryItem } from "../types";

export function asPositiveInt(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseInt(value, 10);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

const HIERARCHY_STAGE_ORDER: Record<string, number> = {
  primers: 0,
  primer: 0,
  plasmid: 1,
  protein: 2,
  expression: 2,
  "protein preparation": 3
};

type RawParentLink = {
  parentRegistryId?: unknown;
  parentId?: unknown;
  relation?: unknown;
};

export type ParentLink = {
  parentRegistryId: number;
  relation?: string;
};

function parseParentIdsFromUnknown(value: unknown): number[] {
  if (Array.isArray(value)) {
    return value
      .map((entry) => asPositiveInt(entry))
      .filter((entry): entry is number => entry != null);
  }
  if (typeof value === "string" && value.trim()) {
    return value
      .split(",")
      .map((entry) => asPositiveInt(entry))
      .filter((entry): entry is number => entry != null);
  }
  const single = asPositiveInt(value);
  return single ? [single] : [];
}

function normalizeRelation(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

export function getHierarchyStage(kind: string | null | undefined): number | null {
  if (!kind) return null;
  const normalized = kind.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(HIERARCHY_STAGE_ORDER, normalized)
    ? HIERARCHY_STAGE_ORDER[normalized]
    : null;
}

export function parseParentLinks(metadata: Record<string, unknown> | null | undefined): ParentLink[] {
  if (!metadata || typeof metadata !== "object") return [];
  const source = metadata as {
    parentLinks?: unknown;
    parentRegistryIds?: unknown;
    parentRegistryId?: unknown;
    parentRelation?: unknown;
  };
  const links: ParentLink[] = [];
  const add = (parentRegistryId: number, relation?: string) => {
    const existing = links.find((link) => link.parentRegistryId === parentRegistryId);
    if (existing) {
      if (!existing.relation && relation) {
        existing.relation = relation;
      }
      return;
    }
    links.push({ parentRegistryId, ...(relation ? { relation } : {}) });
  };

  if (Array.isArray(source.parentLinks)) {
    source.parentLinks.forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const typed = entry as RawParentLink;
      const parentRegistryId = asPositiveInt(typed.parentRegistryId ?? typed.parentId);
      if (!parentRegistryId) return;
      add(parentRegistryId, normalizeRelation(typed.relation));
    });
  }

  const sharedRelation = normalizeRelation(source.parentRelation);
  parseParentIdsFromUnknown(source.parentRegistryIds).forEach((parentRegistryId) => add(parentRegistryId, sharedRelation));
  const legacyParent = asPositiveInt(source.parentRegistryId);
  if (legacyParent) add(legacyParent, sharedRelation);

  return links;
}

export function parseParentIds(metadata: Record<string, unknown> | null | undefined): number[] {
  return parseParentLinks(metadata).map((link) => link.parentRegistryId);
}

export function buildHierarchyMaps(items: RegistryItem[]) {
  const parentsByChild = new Map<number, number[]>();
  const childrenByParent = new Map<number, number[]>();

  items.forEach((item) => {
    const parentIds = parseParentIds((item.metadata ?? null) as Record<string, unknown> | null)
      .filter((parentId, index, source) => source.indexOf(parentId) === index)
      .filter((parentId) => parentId !== item.id);
    if (parentIds.length === 0) return;
    parentsByChild.set(item.id, parentIds);
    parentIds.forEach((parentId) => {
      const existing = childrenByParent.get(parentId) ?? [];
      existing.push(item.id);
      childrenByParent.set(parentId, existing);
    });
  });

  return { parentsByChild, childrenByParent };
}

export function wouldCreateHierarchyCycle(
  parentsByChild: Map<number, number[]>,
  candidateParentId: number,
  childId: number
): boolean {
  const queue: number[] = [candidateParentId];
  const visited = new Set<number>();
  while (queue.length > 0) {
    const current = queue.shift();
    if (current == null) continue;
    if (current === childId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const parents = parentsByChild.get(current) ?? [];
    parents.forEach((parent) => queue.push(parent));
  }
  return false;
}

export function canUseAsParentCandidate(
  candidateParentId: number,
  editingId: number | null,
  currentKind: string,
  kindById: Map<number, string>,
  parentsByChild: Map<number, number[]>
): boolean {
  if (editingId != null && candidateParentId === editingId) return false;
  const childStage = getHierarchyStage(currentKind);
  const parentStage = getHierarchyStage(kindById.get(candidateParentId) ?? "");
  if (childStage != null && (parentStage == null || parentStage >= childStage)) return false;
  if (editingId != null && wouldCreateHierarchyCycle(parentsByChild, candidateParentId, editingId)) return false;
  return true;
}

export function buildHierarchyAncestors(parentsByChild: Map<number, number[]>, itemId: number): number[] {
  if (!Number.isInteger(itemId) || itemId <= 0) return [];
  const ancestors: number[] = [];
  const visited = new Set<number>([itemId]);
  const queue: number[] = [...(parentsByChild.get(itemId) ?? [])];
  while (queue.length > 0) {
    const parentId = queue.shift();
    if (parentId == null || visited.has(parentId)) continue;
    visited.add(parentId);
    ancestors.push(parentId);
    const nextParents = parentsByChild.get(parentId) ?? [];
    nextParents.forEach((nextParent) => queue.push(nextParent));
  }
  return ancestors;
}

export function buildHierarchyDescendants(childrenByParent: Map<number, number[]>, itemId: number): number[] {
  if (!Number.isInteger(itemId) || itemId <= 0) return [];
  const descendants: number[] = [];
  const visited = new Set<number>([itemId]);
  const queue: number[] = [itemId];

  while (queue.length > 0) {
    const currentId = queue.shift();
    if (currentId == null) continue;
    const children = childrenByParent.get(currentId) ?? [];
    children.forEach((childId) => {
      if (visited.has(childId)) return;
      visited.add(childId);
      descendants.push(childId);
      queue.push(childId);
    });
  }

  return descendants;
}

export function buildHierarchySelectionSet(
  parentsByChild: Map<number, number[]>,
  childrenByParent: Map<number, number[]>,
  itemId: number
): Set<number> {
  const ancestors = buildHierarchyAncestors(parentsByChild, itemId);
  const descendants = buildHierarchyDescendants(childrenByParent, itemId);
  return new Set<number>([itemId, ...ancestors, ...descendants]);
}
