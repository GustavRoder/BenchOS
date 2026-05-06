export type EquipmentDisplayTarget = {
  publicRef: string;
  blobSlug: string;
  aliases: string[];
};

const EQUIPMENT_DISPLAY_TARGETS: EquipmentDisplayTarget[] = [
  {
    publicRef: "akta-atlanta",
    blobSlug: "akta-atlanta",
    aliases: ["AKTA Atlanta"]
  },
  {
    publicRef: "akta-berlin",
    blobSlug: "akta-berlin",
    aliases: ["AKTA Berlin"]
  },
  {
    publicRef: "akta-cairo",
    blobSlug: "akta-cairo",
    aliases: ["AKTA Cairo", "AKTA Cairo + PrepCell"]
  },
  {
    publicRef: "akta-gatineau",
    blobSlug: "akta-gatineau",
    aliases: ["AKTA Gatineau"]
  },
  {
    publicRef: "akta-fortaleza",
    blobSlug: "akta-fortaleza",
    aliases: ["AKTA Fortaleza", "AKTA Fortaleza + PrepCell"]
  },
  {
    publicRef: "akta-delhi",
    blobSlug: "akta-delhi",
    aliases: ["AKTA Delhi"]
  },
  {
    publicRef: "akta-guadalajara",
    blobSlug: "akta-guadalajara",
    aliases: ["AKTA Guadalajara"]
  }
];

function normalizeEquipmentDisplayTargetRef(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function toValues(input: string | null | undefined | Array<string | null | undefined>) {
  return (Array.isArray(input) ? input : [input])
    .map((value) => value?.trim() ?? "")
    .filter(Boolean);
}

export function listEquipmentDisplayTargets() {
  return EQUIPMENT_DISPLAY_TARGETS;
}

export function findEquipmentDisplayTarget(input: string | null | undefined | Array<string | null | undefined>) {
  const normalizedValues = toValues(input).map(normalizeEquipmentDisplayTargetRef);
  if (normalizedValues.length === 0) return null;
  return (
    EQUIPMENT_DISPLAY_TARGETS.find((target) => {
      const targetValues = [target.publicRef, target.blobSlug, ...target.aliases].map(normalizeEquipmentDisplayTargetRef);
      return normalizedValues.some((value) => targetValues.includes(value));
    }) ?? null
  );
}

export function resolveEquipmentDisplayCanonicalRef(input: string | null | undefined | Array<string | null | undefined>) {
  const target = findEquipmentDisplayTarget(input);
  if (target) return target.publicRef;
  const fallback = toValues(input)[0] ?? "";
  return normalizeEquipmentDisplayTargetRef(fallback);
}

export function resolveEquipmentDisplayBlobSlug(input: string | null | undefined | Array<string | null | undefined>) {
  const target = findEquipmentDisplayTarget(input);
  if (target) return target.blobSlug;
  const fallback = toValues(input)[0] ?? "";
  return normalizeEquipmentDisplayTargetRef(fallback);
}
