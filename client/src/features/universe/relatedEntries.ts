import type { RegistryItem } from "../../types";
import { computeDomainNameSimilarity } from "./domainArchitecture";
import { SUPPORTED_UNIVERSE_KINDS } from "./universeRegistryItems";

export type RelatedEntryTarget = {
  registryId: number;
  sourceRegistryIds: number[];
  relatedRegistryIds: number[];
  referenceRegistryIds: number[];
  name: string;
  uniprotId?: string;
};

export type RelatedEntryMatch = {
  item: Pick<RegistryItem, "id" | "name" | "kind" | "canEdit">;
  score: number;
  reason: string;
  similarity: number;
  matchedName?: string;
  isManual: boolean;
  isReciprocal: boolean;
  isReferenceMatch: boolean;
};

type ProteinIdentity = {
  name: string;
  canonicalName: string;
  uniprotId?: string;
};

const REFERENCE_ID_FIELDS = ["proteinRefId", "plasmidRefId", "expressionPlasmidRefId"] as const;
const STRONG_NAME_MATCH_THRESHOLD = 0.95;
const SUGGESTED_NAME_MATCH_THRESHOLD = 0.8;

function canonicalProteinName(value: string) {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .replace(/\b(?:post|pre)\s*tev\s*cleaved\b/g, " ")
    .replace(/\btev\s*cleaved\b/g, " ")
    .replace(/\b(?:mbp|his(?:6|8|10)?|gst|sumo|flag|strep)[\s_-]*/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeUniProtId(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim().toUpperCase() : "";
}

function uniqNumbers(values: number[]) {
  return Array.from(new Set(values.filter((value) => Number.isInteger(value) && value > 0)));
}

function pushIdentity(
  identities: ProteinIdentity[],
  seenKeys: Set<string>,
  name: unknown,
  uniprotId: unknown
) {
  if (typeof name !== "string" || !name.trim()) return;
  const trimmedName = name.trim();
  const canonicalName = canonicalProteinName(trimmedName);
  const normalizedUniProtId = normalizeUniProtId(uniprotId) || undefined;
  const key = `${canonicalName || trimmedName.toLowerCase()}|${normalizedUniProtId ?? ""}`;
  if (!canonicalName || seenKeys.has(key)) return;
  seenKeys.add(key);
  identities.push({
    name: trimmedName,
    canonicalName,
    uniprotId: normalizedUniProtId
  });
}

function readEncodedProteins(metadata: RegistryItem["metadata"]) {
  return Array.isArray(metadata?.encodedProteins) ? metadata.encodedProteins : [];
}

function readComplexMembers(metadata: RegistryItem["metadata"]) {
  return Array.isArray(metadata?.complexMembers) ? metadata.complexMembers : [];
}

export function readRelatedRegistryIds(value: unknown) {
  return uniqNumbers(Array.isArray(value) ? value.map((entry) => Number(entry)) : []);
}

function readMetadataReferenceRegistryIds(metadata: RegistryItem["metadata"]) {
  if (!metadata || typeof metadata !== "object") return [];
  return uniqNumbers(
    REFERENCE_ID_FIELDS.map((field) => {
      const rawValue = metadata[field];
      return typeof rawValue === "number" ? rawValue : Number(rawValue);
    })
  );
}

function readCandidateManualRelatedRegistryIds(item: RegistryItem) {
  const ids: number[] = [];
  ids.push(...readRelatedRegistryIds(item.metadata?.relatedRegistryIds));
  readEncodedProteins(item.metadata).forEach((protein) => {
    ids.push(...readRelatedRegistryIds((protein as { relatedRegistryIds?: unknown }).relatedRegistryIds));
  });
  return uniqNumbers(ids);
}

function extractRegistryProteinIdentities(item: RegistryItem) {
  const identities: ProteinIdentity[] = [];
  const seenKeys = new Set<string>();
  const metadata = item.metadata ?? {};
  const sharedUniProtId = normalizeUniProtId(metadata.uniprotId);

  pushIdentity(identities, seenKeys, metadata.proteinName, sharedUniProtId);
  pushIdentity(identities, seenKeys, metadata.insert, sharedUniProtId);
  pushIdentity(identities, seenKeys, item.name, sharedUniProtId);

  if (item.kind === "Plasmid") {
    const encodedProteins = readEncodedProteins(metadata);
    const defaultUniProtId = encodedProteins.length <= 1 ? sharedUniProtId : "";
    encodedProteins.forEach((protein) => {
      const proteinUniProtId = normalizeUniProtId(protein.uniprotId) || defaultUniProtId;
      pushIdentity(identities, seenKeys, protein.name, proteinUniProtId);
      pushIdentity(identities, seenKeys, protein.gene, proteinUniProtId);
      pushIdentity(identities, seenKeys, protein.product, proteinUniProtId);
    });
  }

  if (item.kind === "Protein preparation") {
    readComplexMembers(metadata).forEach((member) => {
      pushIdentity(identities, seenKeys, member.name, member.uniprotId ?? sharedUniProtId);
    });
  }

  return identities;
}

function scoreRelatedEntryMatch(target: RelatedEntryTarget, item: RegistryItem): RelatedEntryMatch | null {
  const itemSummary = {
    id: item.id,
    name: item.name,
    kind: item.kind,
    canEdit: item.canEdit
  } satisfies Pick<RegistryItem, "id" | "name" | "kind" | "canEdit">;
  const isSourceEntry = target.sourceRegistryIds.includes(item.id);
  const candidateManualRelatedIds = readCandidateManualRelatedRegistryIds(item);
  const candidateReferenceIds = readMetadataReferenceRegistryIds(item.metadata);
  const targetCanonicalName = canonicalProteinName(target.name);
  const candidateIdentities = extractRegistryProteinIdentities(item);
  const isManual = target.relatedRegistryIds.includes(item.id);
  const isReciprocal = candidateManualRelatedIds.some((registryId) => target.sourceRegistryIds.includes(registryId));
  const isReferenceMatch =
    target.referenceRegistryIds.includes(item.id) ||
    candidateReferenceIds.some((registryId) => target.sourceRegistryIds.includes(registryId));

  if (isSourceEntry) {
    return {
      item: itemSummary,
      score: 3.2,
      reason: "Source plasmid",
      similarity: 1,
      isManual,
      isReciprocal,
      isReferenceMatch
    };
  }

  if (isManual || isReciprocal) {
    return {
      item: itemSummary,
      score: 3,
      reason: isManual && isReciprocal ? "Manual link" : isManual ? "Linked here" : "Linked from related entry",
      similarity: 1,
      isManual,
      isReciprocal,
      isReferenceMatch
    };
  }

  if (isReferenceMatch) {
    return {
      item: itemSummary,
      score: 2.5,
      reason: "Registry reference",
      similarity: 1,
      isManual: false,
      isReciprocal: false,
      isReferenceMatch: true
    };
  }

  if (!SUPPORTED_UNIVERSE_KINDS.has(item.kind)) return null;

  if (target.uniprotId) {
    const uniprotMatch = candidateIdentities.find((identity) => identity.uniprotId === target.uniprotId);
    if (uniprotMatch) {
      return {
        item: itemSummary,
        score: 2.2,
        reason: "UniProt match",
        similarity: 1,
        matchedName: uniprotMatch.name,
        isManual: false,
        isReciprocal: false,
        isReferenceMatch: false
      };
    }
  }

  const exactNameMatch = candidateIdentities.find((identity) => identity.canonicalName === targetCanonicalName);
  if (targetCanonicalName && exactNameMatch) {
    return {
      item: itemSummary,
      score: 1.8,
      reason: "Name match",
      similarity: 1,
      matchedName: exactNameMatch.name,
      isManual: false,
      isReciprocal: false,
      isReferenceMatch: false
    };
  }

  let bestMatchedName = "";
  let bestSimilarity = 0;
  candidateIdentities.forEach((identity) => {
    const similarity = computeDomainNameSimilarity(targetCanonicalName, identity.canonicalName);
    if (similarity > bestSimilarity) {
      bestSimilarity = similarity;
      bestMatchedName = identity.name;
    }
  });

  if (bestMatchedName && bestSimilarity >= STRONG_NAME_MATCH_THRESHOLD) {
    return {
      item: itemSummary,
      score: 1.2 + bestSimilarity,
      reason: `Similar name (${Math.round(bestSimilarity * 100)}%)`,
      similarity: bestSimilarity,
      matchedName: bestMatchedName,
      isManual: false,
      isReciprocal: false,
      isReferenceMatch: false
    };
  }

  if (bestMatchedName && bestSimilarity >= SUGGESTED_NAME_MATCH_THRESHOLD) {
    return {
      item: itemSummary,
      score: 0.4 + bestSimilarity,
      reason: `Possible match (${Math.round(bestSimilarity * 100)}%)`,
      similarity: bestSimilarity,
      matchedName: bestMatchedName,
      isManual: false,
      isReciprocal: false,
      isReferenceMatch: false
    };
  }

  return null;
}

export function buildRelatedEntryMatches(target: RelatedEntryTarget, registryItems: RegistryItem[]) {
  const relatedEntries: RelatedEntryMatch[] = [];
  const suggestedEntries: RelatedEntryMatch[] = [];

  registryItems.forEach((item) => {
    const match = scoreRelatedEntryMatch(target, item);
    if (!match) return;
    if (
      match.isManual ||
      match.isReciprocal ||
      match.isReferenceMatch ||
      match.reason === "UniProt match" ||
      match.reason === "Name match" ||
      match.similarity >= STRONG_NAME_MATCH_THRESHOLD
    ) {
      relatedEntries.push(match);
      return;
    }
    suggestedEntries.push(match);
  });

  const sortMatches = (left: RelatedEntryMatch, right: RelatedEntryMatch) =>
    right.score - left.score || left.item.name.localeCompare(right.item.name) || left.item.id - right.item.id;

  const relatedIds = new Set(relatedEntries.map((entry) => entry.item.id));
  return {
    relatedEntries: relatedEntries.sort(sortMatches),
    suggestedEntries: suggestedEntries.filter((entry) => !relatedIds.has(entry.item.id)).sort(sortMatches)
  };
}
