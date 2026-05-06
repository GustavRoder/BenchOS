import type { RegistryItem } from "../../types";

export const SUPPORTED_UNIVERSE_KINDS = new Set(["Plasmid", "Protein preparation"]);

function hasText(value: unknown) {
  return typeof value === "string" && value.trim().length > 0;
}

function hasSequence(value: unknown) {
  return typeof value === "string" && value.replace(/\s+/g, "").length > 0;
}

function hasPositiveNumber(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value > 0;
}

function hasLengthSource(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string, unknown>;
  return (
    hasSequence(record.sequenceAA) ||
    hasPositiveNumber(record.sequenceLength) ||
    hasSequence(record.cleavedSequence) ||
    hasPositiveNumber(record.cleavedSequenceLength)
  );
}

function getObjectArray(value: unknown) {
  return Array.isArray(value) ? value.filter((entry) => entry && typeof entry === "object") as Record<string, unknown>[] : [];
}

function hasUniProtSource(value: unknown) {
  if (!value || typeof value !== "object") return false;
  return hasText((value as Record<string, unknown>).uniprotId);
}

function hasDisplayableProteinSource(
  protein: Record<string, unknown>,
  options: { allowDefaultUniProt: boolean; defaultUniProtAvailable: boolean }
) {
  return (
    hasLengthSource(protein) ||
    hasUniProtSource(protein) ||
    (options.allowDefaultUniProt && options.defaultUniProtAvailable)
  );
}

export function hasUniverseDisplayableRegistryData(item: RegistryItem) {
  if (!SUPPORTED_UNIVERSE_KINDS.has(item.kind)) return false;
  const meta = (item.metadata ?? {}) as Record<string, unknown>;
  const hasSharedLengthSource = hasLengthSource(meta);
  const hasSharedUniProtSource = hasUniProtSource(meta);

  if (item.kind === "Plasmid") {
    const encodedProteins = getObjectArray(meta.encodedProteins);
    const candidateProteins = encodedProteins.filter(
      (protein) => hasLengthSource(protein) || hasUniProtSource(protein) || hasSharedUniProtSource
    );
    const targetProteins = candidateProteins.filter((protein) => protein.isTarget === true);
    const filteredProteins = targetProteins.length > 0 ? targetProteins : candidateProteins;
    const allowDefaultUniProt = filteredProteins.length <= 1;
    if (
      filteredProteins.some((protein) =>
        hasDisplayableProteinSource(protein, {
          allowDefaultUniProt,
          defaultUniProtAvailable: hasSharedUniProtSource
        })
      )
    ) {
      return true;
    }
    if (filteredProteins.length > 0) return false;
    return hasSharedLengthSource || hasSharedUniProtSource;
  }

  if (item.kind === "Protein preparation") {
    const complexMembers = getObjectArray(meta.complexMembers);
    return (
      complexMembers.some((member) => hasLengthSource(member) || hasUniProtSource(member)) ||
      (complexMembers.length > 0 && (hasSharedLengthSource || hasSharedUniProtSource)) ||
      hasSharedLengthSource ||
      hasSharedUniProtSource
    );
  }

  return false;
}
