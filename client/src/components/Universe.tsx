import { useMemo, useState, useEffect, useRef } from "react";
import { SeqViz } from "seqviz";
import { ChevronDown, Circle, Database, ExternalLink, Maximize2, Minimize2, Plus, Trash2 } from "lucide-react";
import {
  fetchCuratedInteractionModelStructure,
  fetchCuratedInteractionModelPae,
  fetchCuratedInteractions,
  fetchPredictomesArtifacts,
  fetchPredictomesModelPdb,
  fetchPredictomesPartners,
  fetchRegistryAttachmentSeqviz,
  fetchRegistryAttachments,
  uploadCuratedInteractionSet,
  type CuratedInteractionModel,
  type CuratedInteractionSet,
  type PredictomesArtifactsResponse,
  type PredictomesPartnersResponse,
  type SeqVizPayload
} from "../api";
import type { Attachment, RegistryItem } from "../types";
import MolstarViewer, { type MolstarColorMode, type MolstarStructureSource } from "./MolstarViewer";
import { hasUniverseDisplayableRegistryData } from "../features/universe/universeRegistryItems";
import { buildDomainLaneLayout } from "../features/universe/domainArchitecture";
import { buildRelatedEntryMatches, readRelatedRegistryIds } from "../features/universe/relatedEntries";

type UniverseDomain = {
  id: string;
  name: string;
  start: number;
  end: number;
  color: string;
  description: string;
  status?: string;
};

type UniverseTrackItem = {
  id: string;
  position: number;
  label: string;
  color: string;
  description?: string;
};

type UniverseTrack = {
  id: string;
  label: string;
  color: string;
  items: UniverseTrackItem[];
};

type UniverseConstruct = {
  id: string;
  label: string;
  range: string;
  system: string;
  status: string;
  color: string;
};

type UniverseStat = {
  label: string;
  value: string | number;
};

type UniProtSummaryInput = {
  lengthAa?: number;
  molecularWeightDa?: number;
  entryName?: string;
  proteinName?: string;
  sequenceAA?: string;
  preferredPdbId?: string;
  preferredPdbChains?: string;
  preferredPdbChainCount?: number;
  oligomericState?: string;
  structures?: UniProtStructureInput[];
};

type UniProtStructureInput = {
  key?: string;
  source?: "alphafold" | "pdb";
  id?: string;
  method?: string;
  methodCategory?: "alphafold" | "cryo-em" | "x-ray" | "nmr" | "model" | "other";
  label?: string;
  resolutionA?: number;
  chains?: string;
  chainCount?: number;
};

type UniverseStructure = {
  key: string;
  type: "alphafold" | "pdb";
  id: string;
  label: string;
  detail: string;
  methodCategory: "alphafold" | "cryo-em" | "x-ray" | "nmr" | "model" | "other";
};

type UniverseProtein = {
  id: string;
  registryId: number;
  sourceRegistryIds: number[];
  relatedRegistryIds: number[];
  referenceRegistryIds: number[];
  registryKind: string;
  encodedProteinIndex?: number;
  canEdit?: boolean;
  name: string;
  subtitle: string;
  length: number;
  sequenceAA?: string;
  uniprotId?: string;
  pdb?: string;
  reference?: string;
  structures: UniverseStructure[];
  domains: UniverseDomain[];
  tracks: UniverseTrack[];
  constructs: UniverseConstruct[];
  preferredStats: UniverseStat[];
  uniprotStats: UniverseStat[];
  userInputStats: UniverseStat[];
  summary: {
    label: string;
    description: string;
    status?: string;
  };
};

type UniverseProps = {
  registryItems?: RegistryItem[];
  activeRegistryId?: number | null;
  activeProteinId?: string | null;
  currentUserId?: number | null;
  onActiveRegistryIdChange?: (id: number | null) => void;
  onActiveProteinIdChange?: (id: string | null) => void;
  onOpenRegistry?: () => void;
  onSaveRegistryMetadata?: (registryId: number, metadata: Record<string, unknown>) => Promise<void>;
};

type RelatedEntryMetadataRow = {
  label: string;
  value: string;
};

type SeqVizSelection = {
  start: number;
  end: number;
};

type RelatedEntryPreviewMode = "plasmid" | "sequence";

type AnnotationMode = "domain" | "track" | "construct" | "related";
type InteractionPanelTab = "predictomes" | "curated";

type PredictomesSortKey = "rank" | "partner" | "spoc" | "fdr" | "models";
type PredictomesSortDirection = "asc" | "desc";
type PredictomesDisplayCount = 10 | 25 | 50 | "all";

type DomainInput = {
  id?: string;
  name?: string;
  start?: number;
  end?: number;
  color?: string;
  description?: string;
  status?: string;
};

type TrackItemInput = {
  id?: string;
  position?: number;
  start?: number;
  end?: number;
  label?: string;
  color?: string;
  description?: string;
};

type TrackInput = {
  id?: string;
  label?: string;
  color?: string;
  items?: TrackItemInput[];
};

type ConstructInput = {
  id?: string;
  label?: string;
  range?: string;
  system?: string;
  status?: string;
  color?: string;
};

type UniProtRecordPayload = {
  primaryAccession?: unknown;
  sequence?: {
    length?: unknown;
    molWeight?: unknown;
    value?: unknown;
  };
  uniProtkbId?: unknown;
  proteinDescription?: {
    recommendedName?: {
      fullName?: {
        value?: unknown;
      };
    };
  };
  features?: Array<{
    type?: unknown;
    featureId?: unknown;
    description?: unknown;
    location?: {
      start?: { value?: unknown };
      end?: { value?: unknown };
    };
  }>;
  uniProtKBCrossReferences?: Array<{
    database?: unknown;
    id?: unknown;
    properties?: Array<{
      key?: unknown;
      value?: unknown;
    }>;
  }>;
  comments?: Array<{
    commentType?: unknown;
    texts?: Array<{ value?: unknown }>;
  }>;
};

const domainPalette = [
  "#E6C684",
  "#E7A0B8",
  "#C6B4E5",
  "#99D0C6",
  "#F0C08A",
  "#A7BEE6",
  "#C9D59A"
];

const trackPalette = ["#7C3AED", "#E11D48", "#0EA5E9", "#16A34A"];
const constructPalette = ["#34D399", "#F87171", "#60A5FA", "#FBBF24", "#A78BFA", "#F472B6"];
const curatedAf3RelevantFilePattern =
  /(?:_job_request\.json|_summary_confidences_\d+\.json|_full_data_\d+\.json|_model_\d+\.(?:cif|pdb))$/i;
const defaultTrackDefinitions = [
  { id: "key-residues", label: "Key residues", color: trackPalette[0] },
  { id: "mutations", label: "Mutations & Truncations", color: trackPalette[1] },
  { id: "crosslinks", label: "Crosslinks (XL-MS)", color: trackPalette[2] },
  { id: "interactions", label: "Interactions", color: trackPalette[3] }
] as const;

const fallbackStats: UniverseStat[] = [
  { label: "Annotations", value: 41 },
  { label: "Resolution", value: "3.1 Å" },
  { label: "Particles", value: 446195 },
  { label: "BS3 crosslinks", value: 549 }
];

const fallbackProtein: UniverseProtein = {
  id: "rtf1",
  registryId: 0,
  sourceRegistryIds: [0],
  relatedRegistryIds: [],
  referenceRegistryIds: [],
  registryKind: "Protein preparation",
  name: "RTF1",
  subtitle: "Regulator of Ty1 Transposition 1",
  length: 710,
  uniprotId: "Q92541",
  pdb: "6TED",
  reference: "Vos, BenchOS et al. 2020 NSMB",
  domains: [
    {
      id: "hmd",
      name: "HMD",
      start: 170,
      end: 280,
      color: domainPalette[0],
      description: "Histone modification domain."
    },
    {
      id: "plus3",
      name: "Plus3",
      start: 390,
      end: 550,
      color: domainPalette[1],
      description: "Plus3 domain region."
    },
    {
      id: "pincer",
      name: "Pincer helices",
      start: 505,
      end: 554,
      color: domainPalette[2],
      description: "Antiparallel pair; associates with LEO1 extension."
    },
    {
      id: "ctr",
      name: "CTR",
      start: 600,
      end: 700,
      color: domainPalette[3],
      description: "C-terminal region."
    }
  ],
  tracks: [
    {
      id: "key-residues",
      label: "Key residues",
      color: trackPalette[0],
      items: [
        { id: "kr1", position: 220, label: "R230", color: trackPalette[0] },
        { id: "kr2", position: 530, label: "K532", color: trackPalette[0] }
      ]
    },
    {
      id: "mutations",
      label: "Mutations & Truncations",
      color: trackPalette[1],
      items: [
        { id: "mut1", position: 554, label: "1-554 trunc", color: trackPalette[1] }
      ]
    },
    {
      id: "crosslinks",
      label: "Crosslinks (XL-MS)",
      color: trackPalette[2],
      items: [{ id: "xl1", position: 488, label: "XL", color: trackPalette[2] }]
    },
    {
      id: "interactions",
      label: "Interactions",
      color: trackPalette[3],
      items: [{ id: "int1", position: 515, label: "LEO1", color: trackPalette[3] }]
    }
  ],
  constructs: [
    { id: "fl", label: "FL", range: "1–710", system: "Insect", status: "stimulates", color: "#34D399" },
    { id: "1-586", label: "1–586", range: "1–586", system: "Insect", status: "inactive", color: "#F87171" },
    { id: "486-710", label: "486–710", range: "486–710", system: "E. coli", status: "stimulates", color: "#60A5FA" },
    { id: "delta", label: "Δ6A", range: "1–710", system: "Insect", status: "reduced", color: "#FBBF24" }
  ],
  preferredStats: fallbackStats,
  uniprotStats: [],
  userInputStats: fallbackStats,
  structures: [
    {
      key: "alphafold:Q92541",
      type: "alphafold",
      id: "Q92541",
      label: "AlphaFold",
      detail: "Predicted model",
      methodCategory: "alphafold"
    },
    {
      key: "pdb:6TED",
      type: "pdb",
      id: "6TED",
      label: "Cryo-EM",
      detail: "3.1 A",
      methodCategory: "cryo-em"
    }
  ],
  summary: {
    label: "Pincer helices",
    description: "Antiparallel pair. Associates with LEO1 extension along protrusion and upstream DNA.",
    status: "Resolved"
  }
};

export function findPreferredProtein(
  proteins: UniverseProtein[],
  registryItems: RegistryItem[] = [],
  currentUserId: number | null = null
) {
  if (proteins.length === 0) return undefined;
  if (currentUserId != null) {
    const userProteinItems = registryItems
      .filter(
        (item) =>
          item.kind === "Protein preparation" &&
          hasUniverseDisplayableRegistryData(item) &&
          item.createdByUserId === currentUserId
      )
      .slice()
      .sort((left, right) => left.name.localeCompare(right.name));
    for (const item of userProteinItems) {
      const matchedProtein = proteins.find(
        (protein) => protein.sourceRegistryIds.includes(item.id) || protein.registryId === item.id
      );
      if (matchedProtein) return matchedProtein;
    }
  }
  return proteins[0];
}

function buildDomainsFromLength(length: number) {
  if (!length) return [];
  const third = Math.floor(length / 3);
  return [
    {
      id: "nterm",
      name: "N-terminal region",
      start: 1,
      end: third,
      color: domainPalette[0],
      description: "N-terminal region."
    },
    {
      id: "core",
      name: "Core domain",
      start: third + 1,
      end: third * 2,
      color: domainPalette[1],
      description: "Core domain."
    },
    {
      id: "cterm",
      name: "C-terminal region",
      start: third * 2 + 1,
      end: length,
      color: domainPalette[3],
      description: "C-terminal region."
    }
  ];
}

function toFiniteNumber(value: unknown) {
  const numeric = Number(value);
  return Number.isFinite(numeric) ? numeric : null;
}

function normalizeDomainNameForComparison(value: unknown) {
  return String(value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function isSyntheticLengthSplitDomains(rawDomains: DomainInput[] | undefined, length: number) {
  if (!Array.isArray(rawDomains) || rawDomains.length !== 3 || length <= 0) return false;
  const normalized = rawDomains
    .map((domain) => {
      const start = toFiniteNumber(domain.start);
      const end = toFiniteNumber(domain.end);
      if (start == null || end == null) return null;
      return {
        name: normalizeDomainNameForComparison(domain.name),
        start: Math.max(1, Math.floor(start)),
        end: Math.max(1, Math.floor(end))
      };
    })
    .filter((domain): domain is { name: string; start: number; end: number } => Boolean(domain))
    .sort((left, right) => left.start - right.start || left.end - right.end);
  if (normalized.length !== 3) return false;
  const namesLookSynthetic =
    normalized[0].name.includes("n terminal") &&
    normalized[1].name.includes("core domain") &&
    normalized[2].name.includes("c terminal");
  if (!namesLookSynthetic) return false;
  const third = Math.floor(length / 3);
  return (
    normalized[0].start === 1 &&
    normalized[0].end === third &&
    normalized[1].start === third + 1 &&
    normalized[1].end === third * 2 &&
    normalized[2].start === third * 2 + 1 &&
    normalized[2].end === length
  );
}

function pickPreferredDomainSource(
  manualDomains: DomainInput[] | undefined,
  fetchedUniProtDomains: DomainInput[] | undefined,
  length: number
) {
  const hasManualDomains = Array.isArray(manualDomains) && manualDomains.length > 0;
  const hasFetchedDomains = Array.isArray(fetchedUniProtDomains) && fetchedUniProtDomains.length > 0;
  if (hasManualDomains) {
    if (hasFetchedDomains && isSyntheticLengthSplitDomains(manualDomains, length)) {
      return fetchedUniProtDomains;
    }
    return manualDomains;
  }
  return fetchedUniProtDomains;
}

function normalizeStructureMethodCategory(value: unknown): UniverseStructure["methodCategory"] {
  const normalized = String(value ?? "")
    .trim()
    .toLowerCase();
  if (!normalized) return "other";
  if (normalized === "em" || normalized.includes("cryo")) return "cryo-em";
  if (normalized.includes("x-ray")) return "x-ray";
  if (normalized.includes("nmr")) return "nmr";
  if (normalized.includes("model")) return "model";
  if (normalized.includes("alphafold")) return "alphafold";
  return "other";
}

function structureMethodLabel(value: UniverseStructure["methodCategory"]) {
  switch (value) {
    case "alphafold":
      return "AlphaFold";
    case "cryo-em":
      return "Cryo-EM";
    case "x-ray":
      return "X-ray";
    case "nmr":
      return "NMR";
    case "model":
      return "Model";
    default:
      return "Structure";
  }
}

function structureMethodSourceLabel(value: UniverseStructure["methodCategory"]) {
  switch (value) {
    case "alphafold":
      return "alphafold";
    case "cryo-em":
      return "cryo-em";
    case "x-ray":
      return "x-ray";
    case "nmr":
      return "nmr";
    case "model":
      return "model";
    default:
      return "structure";
  }
}

function structureMethodRank(value: UniverseStructure["methodCategory"]) {
  switch (value) {
    case "alphafold":
      return 0;
    case "cryo-em":
      return 1;
    case "x-ray":
      return 2;
    case "nmr":
      return 3;
    case "model":
      return 4;
    default:
      return 5;
  }
}

function normalizePdbIdentifier(value: unknown) {
  const text = String(value ?? "")
    .trim()
    .toUpperCase();
  return text || "";
}

function formatStructureDetail(input: {
  source: UniverseStructure["type"];
  methodCategory: UniverseStructure["methodCategory"];
  resolutionA?: number;
  chains?: string;
}) {
  const parts: string[] = [];
  if (input.source === "alphafold") {
    parts.push("Predicted model");
  }
  if (typeof input.resolutionA === "number" && Number.isFinite(input.resolutionA)) {
    parts.push(`${input.resolutionA.toFixed(2)} A`);
  }
  if (typeof input.chains === "string" && input.chains.trim()) {
    parts.push(input.chains.trim());
  }
  if (parts.length === 0 && input.methodCategory !== "alphafold") {
    parts.push(structureMethodLabel(input.methodCategory));
  }
  return parts.join(" | ");
}

function parseAlphaFoldModelVersion(structure: UniverseStructure) {
  const fields = [structure.id, structure.key, structure.label, structure.detail];
  let version = 0;
  fields.forEach((field) => {
    const matches = field.match(/(?:MODEL[_-]?V|[_-]V)(\d+)\b/gi) ?? [];
    matches.forEach((match) => {
      const parsed = Number(match.replace(/[^0-9]/g, ""));
      if (Number.isFinite(parsed)) {
        version = Math.max(version, parsed);
      }
    });
  });
  return version;
}

function compareUniverseStructures(left: UniverseStructure, right: UniverseStructure) {
  const rankDelta = structureMethodRank(left.methodCategory) - structureMethodRank(right.methodCategory);
  if (rankDelta !== 0) return rankDelta;
  if (left.methodCategory === "alphafold" && right.methodCategory === "alphafold") {
    const versionDelta = parseAlphaFoldModelVersion(right) - parseAlphaFoldModelVersion(left);
    if (versionDelta !== 0) return versionDelta;
  }
  return left.id.localeCompare(right.id);
}

function formatStructureSourceLabel(structure: UniverseStructure | null) {
  if (!structure) return "No structure source";
  return `${structureMethodSourceLabel(structure.methodCategory)} ${structure.id}`;
}

function buildStructureOptions(input: {
  uniprotId?: string;
  summary?: UniProtSummaryInput;
  manualPdbIds?: Array<string | undefined>;
}) {
  const normalizedUniProt = normalizePdbIdentifier(input.uniprotId);
  const deduped = new Map<string, UniverseStructure>();
  const register = (structure: UniverseStructure | null) => {
    if (!structure) return;
    deduped.set(structure.key, structure);
  };

  const summaryStructures = Array.isArray(input.summary?.structures) ? input.summary.structures : [];
  summaryStructures.forEach((rawStructure) => {
    const source = rawStructure.source === "pdb" ? "pdb" : rawStructure.source === "alphafold" ? "alphafold" : null;
    const id = normalizePdbIdentifier(rawStructure.id);
    if (!source || !id) return;
    const methodCategory =
      rawStructure.methodCategory && rawStructure.methodCategory !== "other"
        ? rawStructure.methodCategory
        : normalizeStructureMethodCategory(rawStructure.method);
    const key = `${source}:${id}`;
    register({
      key,
      type: source,
      id,
      label:
        typeof rawStructure.label === "string" && rawStructure.label.trim()
          ? rawStructure.label.trim()
          : structureMethodLabel(methodCategory),
      detail: formatStructureDetail({
        source,
        methodCategory,
        resolutionA: toFiniteNumber(rawStructure.resolutionA) ?? undefined,
        chains: typeof rawStructure.chains === "string" ? rawStructure.chains : undefined
      }),
      methodCategory
    });
  });

  if (normalizedUniProt && !deduped.has(`alphafold:${normalizedUniProt}`)) {
    register({
      key: `alphafold:${normalizedUniProt}`,
      type: "alphafold",
      id: normalizedUniProt,
      label: "AlphaFold",
      detail: "Predicted model",
      methodCategory: "alphafold"
    });
  }

  (input.manualPdbIds ?? []).forEach((rawId) => {
    const id = normalizePdbIdentifier(rawId);
    if (!id) return;
    register({
      key: `pdb:${id}`,
      type: "pdb",
      id,
      label: "PDB",
      detail: "Registry structure",
      methodCategory: "other"
    });
  });

  return Array.from(deduped.values()).sort(compareUniverseStructures);
}

function pickDefaultStructure(structures: UniverseStructure[]) {
  return structures.slice().sort(compareUniverseStructures)[0] ?? null;
}

function mergeUniverseStructures(structureLists: UniverseStructure[][]) {
  const byKey = new Map<string, UniverseStructure>();
  structureLists.forEach((structures) => {
    structures.forEach((structure) => {
      const existing = byKey.get(structure.key);
      if (!existing) {
        byKey.set(structure.key, structure);
        return;
      }
      byKey.set(structure.key, {
        ...existing,
        detail: existing.detail || structure.detail,
        label: existing.label || structure.label
      });
    });
  });
  return Array.from(byKey.values()).sort(compareUniverseStructures);
}

function parseUniProtRecordPayload(data: UniProtRecordPayload) {
  const accession =
    typeof data.primaryAccession === "string" && data.primaryAccession.trim()
      ? data.primaryAccession.trim().toUpperCase()
      : undefined;
  const sequence = data.sequence;
  const lengthAa = toFiniteNumber(sequence?.length) ?? undefined;
  const molecularWeightDa = toFiniteNumber(sequence?.molWeight) ?? undefined;
  const sequenceAA =
    typeof sequence?.value === "string" ? sequence.value.replace(/\s+/g, "").toUpperCase() : undefined;
  const entryName = typeof data.uniProtkbId === "string" && data.uniProtkbId.trim() ? data.uniProtkbId : undefined;
  const proteinName =
    typeof data.proteinDescription?.recommendedName?.fullName?.value === "string" &&
    data.proteinDescription.recommendedName.fullName.value.trim()
      ? data.proteinDescription.recommendedName.fullName.value
      : undefined;
  const allowedTypes = new Set(["Domain", "Region", "Repeat", "Motif", "Coiled coil", "Topological domain"]);
  const domains = (Array.isArray(data.features) ? data.features : [])
    .filter((feature) => allowedTypes.has(String(feature.type ?? "")))
    .map((feature, index): DomainInput | null => {
      const start = toFiniteNumber(feature.location?.start?.value);
      const end = toFiniteNumber(feature.location?.end?.value);
      if (start == null || end == null) return null;
      const description = typeof feature.description === "string" ? feature.description.trim() : "";
      const type = typeof feature.type === "string" ? feature.type.trim() : "";
      return {
        id:
          typeof feature.featureId === "string" && feature.featureId.trim()
            ? feature.featureId
            : `feature-${index + 1}`,
        name: description || type || `Domain ${index + 1}`,
        start,
        end,
        description: description || type || "—",
        status: type || undefined
      } satisfies DomainInput;
    })
    .filter((domain): domain is DomainInput => domain !== null);
  const pdbRefs = (Array.isArray(data.uniProtKBCrossReferences) ? data.uniProtKBCrossReferences : []).filter(
    (reference) => reference?.database === "PDB"
  );
  const structures: UniProtStructureInput[] = [];
  if (accession) {
    structures.push({
      key: `alphafold:${accession}`,
      source: "alphafold",
      id: accession,
      method: "AlphaFold",
      methodCategory: "alphafold",
      label: "AlphaFold"
    });
  }
  pdbRefs.forEach((reference) => {
    const id = typeof reference.id === "string" ? reference.id.trim().toUpperCase() : "";
    if (!id) return;
    const propertyMap = new Map<string, string>();
    (Array.isArray(reference.properties) ? reference.properties : []).forEach((property) => {
      const key = typeof property?.key === "string" ? property.key.trim() : "";
      const value = typeof property?.value === "string" ? property.value.trim() : "";
      if (!key) return;
      propertyMap.set(key, value);
    });
    const method = propertyMap.get("Method") ?? "";
    const methodCategory = normalizeStructureMethodCategory(method);
    const resolutionText = propertyMap.get("Resolution") ?? "";
    const resolutionMatch = resolutionText.match(/([0-9]+(?:\.[0-9]+)?)\s*A/i);
    structures.push({
      key: `pdb:${id}`,
      source: "pdb",
      id,
      method: method || structureMethodLabel(methodCategory),
      methodCategory,
      label: structureMethodLabel(methodCategory),
      resolutionA: resolutionMatch ? Number(resolutionMatch[1]) : undefined,
      chains: propertyMap.get("Chains") ?? undefined
    });
  });
  const preferredPdbId =
    typeof pdbRefs[0]?.id === "string" && pdbRefs[0].id.trim() ? String(pdbRefs[0].id).trim().toUpperCase() : undefined;
  const oligomericComment = (Array.isArray(data.comments) ? data.comments : []).find(
    (comment) => comment?.commentType === "SUBUNIT"
  );
  const oligomericState =
    Array.isArray(oligomericComment?.texts) &&
    typeof oligomericComment.texts[0]?.value === "string" &&
    oligomericComment.texts[0].value.trim()
      ? oligomericComment.texts[0].value.trim()
      : undefined;
  return {
    domains,
    summary: {
      lengthAa,
      molecularWeightDa,
      entryName,
      proteinName,
      sequenceAA,
      preferredPdbId,
      oligomericState,
      structures
    } satisfies UniProtSummaryInput
  };
}

function slugify(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function uniqueSlugId(existingIds: string[], seed: string, fallbackPrefix: string) {
  const base = slugify(seed) || fallbackPrefix;
  if (!existingIds.includes(base)) return base;
  let counter = 2;
  while (existingIds.includes(`${base}-${counter}`)) {
    counter += 1;
  }
  return `${base}-${counter}`;
}

function isHexColor(value: string | undefined) {
  if (!value) return false;
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value.trim());
}

function expandHexColor(value: string) {
  const trimmed = value.trim();
  if (!/^#([0-9a-fA-F]{3})$/.test(trimmed)) return trimmed;
  const hex = trimmed.slice(1);
  return `#${hex[0]}${hex[0]}${hex[1]}${hex[1]}${hex[2]}${hex[2]}`;
}

function colorForPicker(value: string | undefined, fallback: string) {
  if (!value || !isHexColor(value)) return fallback;
  return expandHexColor(value);
}

function parseConstructRange(range: string | undefined, maxLength: number) {
  if (!range || !maxLength) return null;
  const matches = range.match(/\d+/g);
  if (!matches || matches.length < 2) return null;
  const first = Number(matches[0]);
  const second = Number(matches[1]);
  if (!Number.isFinite(first) || !Number.isFinite(second)) return null;
  const start = Math.max(1, Math.min(first, second));
  const end = Math.max(start, Math.max(first, second));
  const clampedStart = Math.min(start, maxLength);
  const clampedEnd = Math.min(end, maxLength);
  if (clampedEnd < clampedStart) return null;
  return { start: clampedStart, end: clampedEnd };
}

function normalizeDomains(
  rawDomains: DomainInput[] | undefined,
  length: number,
  options?: { allowLengthFallback?: boolean }
): UniverseDomain[] {
  const domains = (rawDomains ?? [])
    .map((domain, index) => {
      const parsedStart = toFiniteNumber(domain.start);
      const parsedEnd = toFiniteNumber(domain.end);
      if (parsedStart == null || parsedEnd == null) return null;
      const safeName = (domain.name ?? `Domain ${index + 1}`).trim() || `Domain ${index + 1}`;
      const start = Math.max(1, Math.floor(parsedStart));
      const end = Math.max(start, Math.floor(parsedEnd));
      const clampedStart = length ? Math.min(start, length) : start;
      const clampedEnd = length ? Math.min(end, length) : end;
      const normalized: UniverseDomain = {
        id: (domain.id ?? slugify(safeName)) || `domain-${index + 1}`,
        name: safeName,
        start: clampedStart,
        end: clampedEnd,
        color: domain.color ?? domainPalette[index % domainPalette.length],
        description: domain.description ?? "—"
      };
      if (typeof domain.status === "string" && domain.status.trim()) {
        normalized.status = domain.status;
      }
      return normalized;
    })
    .filter((domain): domain is UniverseDomain => domain !== null);

  if (domains.length > 0) return domains;
  if ((options?.allowLengthFallback ?? true) && length > 0) return buildDomainsFromLength(length);
  return [
    {
      id: "unannotated",
      name: "Unannotated",
      start: 1,
      end: Math.max(1, length),
      color: domainPalette[0],
      description: "No annotations available."
    }
  ];
}

function normalizeSequence(sequence: string | undefined) {
  return (sequence ?? "").replace(/\s+/g, "").toUpperCase();
}

const plasmidMapAttachmentPriority = [".gb", ".gbk", ".genbank", ".ape", ".dna"];

function getPlasmidMapAttachment(attachments: Attachment[]) {
  return [...attachments]
    .sort((left, right) => {
      const leftExt = left.fileName.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
      const rightExt = right.fileName.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? "";
      const leftIndex = plasmidMapAttachmentPriority.indexOf(leftExt);
      const rightIndex = plasmidMapAttachmentPriority.indexOf(rightExt);
      const normalizedLeftIndex = leftIndex === -1 ? plasmidMapAttachmentPriority.length : leftIndex;
      const normalizedRightIndex = rightIndex === -1 ? plasmidMapAttachmentPriority.length : rightIndex;
      return normalizedLeftIndex - normalizedRightIndex || left.fileName.localeCompare(right.fileName);
    })
    .find((attachment) => /\.(gb|gbk|genbank|ape|dna)$/i.test(attachment.fileName));
}

function summarizeRelatedEntryMetadata(item: RegistryItem): RelatedEntryMetadataRow[] {
  const metadata = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
  const rows: RelatedEntryMetadataRow[] = [];
  const push = (label: string, value: unknown) => {
    if (value == null) return;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (!trimmed) return;
      rows.push({ label, value: trimmed });
      return;
    }
    if (typeof value === "number") {
      if (!Number.isFinite(value)) return;
      rows.push({ label, value: String(value) });
      return;
    }
    if (typeof value === "boolean") {
      rows.push({ label, value: value ? "Yes" : "No" });
    }
  };

  push("Entry ID", item.id);
  push("Plasmid ID", (metadata as { plasmidId?: unknown }).plasmidId);
  push("Insert", (metadata as { insert?: unknown }).insert);
  push("Backbone", (metadata as { backbone?: unknown }).backbone);
  push("Resistance", (metadata as { resistance?: unknown }).resistance);
  push("Host", (metadata as { host?: unknown }).host);
  push("Location", (metadata as { location?: unknown }).location);
  push("Status", (metadata as { status?: unknown }).status);
  push("UniProt", (metadata as { uniprotId?: unknown }).uniprotId);

  const encodedProteins = Array.isArray((metadata as { encodedProteins?: unknown[] }).encodedProteins)
    ? (metadata as { encodedProteins: unknown[] }).encodedProteins
    : [];
  if (encodedProteins.length > 0) {
    rows.push({ label: "Encoded proteins", value: String(encodedProteins.length) });
  }

  return rows.slice(0, 8);
}

function normalizeRelatedEntryMatchText(value: string | undefined | null) {
  return (value ?? "").trim().toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function getRelatedEntryPreviewTargetProtein(
  item: RegistryItem,
  active: { name: string; length: number; uniprotId?: string; sequenceAA?: string }
) {
  const metadata = item.metadata && typeof item.metadata === "object" ? item.metadata : {};
  const encodedProteins = Array.isArray((metadata as { encodedProteins?: unknown[] }).encodedProteins)
    ? ((metadata as { encodedProteins: Array<Record<string, unknown>> }).encodedProteins ?? [])
    : [];
  const activeName = normalizeRelatedEntryMatchText(active.name);
  const activeUniprot = normalizeRelatedEntryMatchText(active.uniprotId);
  const pickScore = (protein: Record<string, unknown>) => {
    const labels = [protein.name, protein.gene, protein.product]
      .map((value) => normalizeRelatedEntryMatchText(typeof value === "string" ? value : ""))
      .filter(Boolean);
    const uniprot = normalizeRelatedEntryMatchText(typeof protein.uniprotId === "string" ? protein.uniprotId : "");
    let score = 0;
    if (protein.isTarget === true) score += 200;
    if (activeUniprot && uniprot && activeUniprot === uniprot) score += 180;
    if (labels.some((label) => label === activeName)) score += 160;
    if (labels.some((label) => label.includes(activeName) || activeName.includes(label))) score += 100;
    return score;
  };

  const selectedProtein =
    [...encodedProteins].sort((left, right) => pickScore(right) - pickScore(left))[0] ?? null;
  const labels = [
    selectedProtein && typeof selectedProtein.name === "string" ? selectedProtein.name : "",
    selectedProtein && typeof selectedProtein.gene === "string" ? selectedProtein.gene : "",
    selectedProtein && typeof selectedProtein.product === "string" ? selectedProtein.product : "",
    item.name,
    active.name
  ]
    .map((value) => value.trim())
    .filter(Boolean);
  const aaLength =
    (selectedProtein && typeof selectedProtein.sequenceLength === "number" && Number.isFinite(selectedProtein.sequenceLength)
      ? selectedProtein.sequenceLength
      : null) ??
    ((selectedProtein && typeof selectedProtein.sequenceAA === "string"
      ? normalizeSequence(selectedProtein.sequenceAA).length
      : 0) ||
      active.length ||
      normalizeSequence(active.sequenceAA).length);
  const cleavageSite =
    (selectedProtein && typeof selectedProtein.cleavageSite === "string" ? selectedProtein.cleavageSite.trim() : "") ||
    (typeof (metadata as { cleavageSite?: unknown }).cleavageSite === "string"
      ? ((metadata as { cleavageSite?: string }).cleavageSite ?? "").trim()
      : "");
  const tagLocation =
    (selectedProtein && (selectedProtein.tagLocation === "N" || selectedProtein.tagLocation === "C")
      ? selectedProtein.tagLocation
      : null) ??
    (((metadata as { tagLocation?: unknown }).tagLocation === "N" ||
      (metadata as { tagLocation?: unknown }).tagLocation === "C")
      ? ((metadata as { tagLocation?: "N" | "C" }).tagLocation ?? null)
      : null);
  const uniprotId =
    (selectedProtein && typeof selectedProtein.uniprotId === "string" ? selectedProtein.uniprotId.trim() : "") ||
    (typeof (metadata as { uniprotId?: unknown }).uniprotId === "string"
      ? ((metadata as { uniprotId?: string }).uniprotId ?? "").trim()
      : "") ||
    (active.uniprotId ?? "").trim();

  return {
    labels: Array.from(new Set(labels)),
    aaLength: aaLength > 0 ? aaLength : null,
    expectedNtLength: aaLength > 0 ? aaLength * 3 : null,
    cleavageSite: cleavageSite || null,
    tagLocation,
    uniprotId: uniprotId || null
  };
}

function inferRelatedEntryOrfAnnotation(
  annotations: SeqVizPayload["annotations"],
  target: {
    labels: string[];
    aaLength: number | null;
    expectedNtLength: number | null;
    cleavageSite: string | null;
    tagLocation: "N" | "C" | null;
    uniprotId: string | null;
  }
) {
  if (annotations.length === 0) return null;
  const cdsLike = annotations.filter((annotation) => /\b(cds|gene|orf)\b/i.test(annotation.type ?? ""));
  if (cdsLike.length === 1) return cdsLike[0];
  const normalizedLabels = target.labels.map((label) => normalizeRelatedEntryMatchText(label)).filter(Boolean);
  const normalizedUniprot = normalizeRelatedEntryMatchText(target.uniprotId);
  const normalizedCleavageSite = normalizeRelatedEntryMatchText(target.cleavageSite);
  const cleavageAnnotation =
    normalizedCleavageSite.length > 0
      ? annotations.find((annotation) => {
          const normalizedName = normalizeRelatedEntryMatchText(annotation.name);
          const normalizedType = normalizeRelatedEntryMatchText(annotation.type ?? "");
          return normalizedName.includes(normalizedCleavageSite) || normalizedType.includes(normalizedCleavageSite);
        }) ?? null
      : null;
  const cleavageBoundary = cleavageAnnotation
    ? target.tagLocation === "C"
      ? cleavageAnnotation.start
      : cleavageAnnotation.end
    : null;
  let best: (typeof annotations)[number] | null = null;
  let bestScore = Number.NEGATIVE_INFINITY;
  for (const annotation of annotations) {
    const normalizedName = normalizeRelatedEntryMatchText(annotation.name);
    const normalizedType = normalizeRelatedEntryMatchText(annotation.type ?? "");
    const ntLength = Math.max(0, annotation.end - annotation.start);
    const aaLength = ntLength > 0 ? Math.round(ntLength / 3) : null;
    const canonicalName = canonicalProteinName(annotation.name);
    const isTagOnly = isTagOnlyProteinName(annotation.name);
    const isAfterCleavage =
      cleavageBoundary == null
        ? false
        : target.tagLocation === "C"
          ? annotation.end <= cleavageBoundary
          : annotation.start >= cleavageBoundary;
    let score = 0;
    if (/cds/.test(normalizedType)) score += 220;
    else if (/gene|orf/.test(normalizedType)) score += 120;
    if (normalizedUniprot && normalizedName.includes(normalizedUniprot)) score += 180;
    if (isTagOnly) {
      score -= cleavageBoundary == null ? 80 : 260;
    }
    if (cleavageBoundary != null) {
      if (isAfterCleavage && !isTagOnly) score += 240;
      if (!isAfterCleavage && isTagOnly) score -= 220;
      if (/cds/.test(normalizedType) && annotation.start <= cleavageBoundary && annotation.end >= cleavageBoundary) {
        score += 60;
      }
    }
    for (const label of normalizedLabels) {
      if (!label) continue;
      if (normalizedName === label) {
        score += 240;
        continue;
      }
      if (normalizedName.includes(label) || label.includes(normalizedName)) {
        score += 140;
      }
      const canonicalLabel = canonicalProteinName(label);
      if (canonicalLabel && canonicalName && canonicalName === canonicalLabel) {
        score += 220;
      } else if (canonicalLabel && canonicalName && (canonicalName.includes(canonicalLabel) || canonicalLabel.includes(canonicalName))) {
        score += 120;
      }
    }
    if (target.aaLength && aaLength) {
      const difference = Math.abs(target.aaLength - aaLength);
      if (difference <= 1) score += 150;
      else if (difference <= 5) score += 100;
      else if (difference <= 15) score += 65;
      else if (difference / target.aaLength <= 0.1) score += 40;
    }
    if (target.expectedNtLength && ntLength) {
      const difference = Math.abs(target.expectedNtLength - ntLength);
      if (difference <= 6) score += 120;
      else if (difference <= 24) score += 70;
    }
    if (score > bestScore) {
      best = annotation;
      bestScore = score;
    }
  }
  if (best && bestScore >= 120) return best;
  return cdsLike.sort((left, right) => right.end - right.start - (left.end - left.start))[0] ?? null;
}

function normalizeTrackItems(items: TrackItemInput[] | undefined, fallbackColor: string) {
  return (items ?? [])
    .map((item, index) => {
      const position =
        Number.isFinite(item.position)
          ? Number(item.position)
          : Number.isFinite(item.start) && Number.isFinite(item.end)
            ? (Number(item.start) + Number(item.end)) / 2
            : null;
      if (position === null) return null;
      const label = item.label ?? `Item ${index + 1}`;
      return {
        id: (item.id ?? slugify(label)) || `item-${index + 1}`,
        position,
        label,
        color: item.color ?? fallbackColor,
        description: item.description
      };
    })
    .filter(Boolean) as UniverseTrackItem[];
}

function normalizeTracks(
  rawTracks: TrackInput[] | undefined,
  loose: {
    keyResidues?: TrackItemInput[];
    mutations?: TrackItemInput[];
    crosslinks?: TrackItemInput[];
    interactions?: TrackItemInput[];
  }
) {
  if (rawTracks && rawTracks.length > 0) {
    return rawTracks.map((track, index) => {
      const label = track.label ?? `Track ${index + 1}`;
      const color = track.color ?? trackPalette[index % trackPalette.length];
      return {
        id: (track.id ?? slugify(label)) || `track-${index + 1}`,
        label,
        color,
        items: normalizeTrackItems(track.items, color)
      };
    });
  }

  const fallbackTracks = [
    { id: "key-residues", label: "Key residues", items: loose.keyResidues },
    { id: "mutations", label: "Mutations & Truncations", items: loose.mutations },
    { id: "crosslinks", label: "Crosslinks (XL-MS)", items: loose.crosslinks },
    { id: "interactions", label: "Interactions", items: loose.interactions }
  ].filter((track) => track.items && track.items.length > 0);

  return fallbackTracks.map((track, index) => {
    const color = trackPalette[index % trackPalette.length];
    return {
      id: track.id,
      label: track.label,
      color,
      items: normalizeTrackItems(track.items, color)
    };
  });
}

function normalizeConstructs(rawConstructs: ConstructInput[] | undefined) {
  return (rawConstructs ?? []).map((construct, index) => ({
    id:
      (construct.id ??
        slugify(construct.label ?? `construct-${index + 1}`)) ||
      `construct-${index + 1}`,
    label: construct.label ?? `Construct ${index + 1}`,
    range: construct.range ?? "—",
    system: construct.system ?? "—",
    status: construct.status ?? "—",
    color: construct.color ?? constructPalette[index % constructPalette.length]
  }));
}

function extractReferenceRegistryIds(metadata: RegistryItem["metadata"] | Record<string, unknown> | null | undefined) {
  if (!metadata || typeof metadata !== "object") return [];
  return Array.from(
    new Set(
      ["plasmidRefId", "expressionPlasmidRefId"]
        .map((field) => Number((metadata as Record<string, unknown>)[field]))
        .filter((value) => Number.isInteger(value) && value > 0)
    )
  );
}

function formatNumber(value: number, digits = 1) {
  if (!Number.isFinite(value)) return "";
  return value.toLocaleString(undefined, { maximumFractionDigits: digits });
}

function compactText(value: string | undefined, maxLength = 180) {
  const normalized = typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "";
  if (!normalized) return "";
  if (normalized.length <= maxLength) return normalized;
  return `${normalized.slice(0, Math.max(0, maxLength - 1)).trimEnd()}…`;
}

function clampHoverPreviewPosition(
  clientX: number,
  clientY: number,
  previewWidth: number,
  previewHeight: number,
  offset = 16
) {
  if (typeof window === "undefined") {
    return { x: clientX + offset, y: clientY + offset };
  }
  const padding = 12;
  const maxX = Math.max(padding, window.innerWidth - previewWidth - padding);
  const maxY = Math.max(padding, window.innerHeight - previewHeight - padding);
  return {
    x: Math.min(Math.max(clientX + offset, padding), maxX),
    y: Math.min(Math.max(clientY + offset, padding), maxY)
  };
}

function filterCuratedAf3UploadFiles(files: File[]) {
  const keptFiles: File[] = [];
  const keptRelativePaths: string[] = [];
  let skippedCount = 0;
  for (const file of files) {
    const relativePath = (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name;
    const normalized = relativePath.replace(/\\/g, "/");
    const baseName = normalized.split("/").pop() ?? normalized;
    if (baseName.startsWith(".")) {
      skippedCount += 1;
      continue;
    }
    if (curatedAf3RelevantFilePattern.test(baseName)) {
      keptFiles.push(file);
      keptRelativePaths.push(normalized);
    } else {
      skippedCount += 1;
    }
  }
  return { keptFiles, keptRelativePaths, skippedCount };
}

function pickPreferredStatValue(...values: Array<number | undefined>) {
  for (const value of values) {
    if (Number.isFinite(value) && Number(value) > 0) return Number(value);
  }
  return undefined;
}

function parsePx(value: string) {
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function measureMonospaceGlyphWidth(container: HTMLElement) {
  const probe = document.createElement("span");
  const computed = window.getComputedStyle(container);
  probe.textContent = "MMMMMMMMMM";
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  probe.style.whiteSpace = "pre";
  probe.style.fontFamily = computed.fontFamily;
  probe.style.fontSize = computed.fontSize;
  probe.style.fontWeight = computed.fontWeight;
  probe.style.letterSpacing = computed.letterSpacing;
  container.appendChild(probe);
  const width = probe.getBoundingClientRect().width / 10;
  container.removeChild(probe);
  return Number.isFinite(width) && width > 0 ? width : 7.6;
}

function buildStats(params: {
  length?: number;
  molecularWeightDa?: number;
  molarExtinctionCoeff?: number;
  concentrationUm?: number;
  concentrationMgMl?: number;
}, options: { fallback?: boolean; includeConcentration?: boolean } = {}): UniverseStat[] {
  const fallback = options.fallback ?? true;
  const includeConcentration = options.includeConcentration ?? true;
  const stats: UniverseStat[] = [];
  if (params.length) {
    stats.push({ label: "Length", value: `${params.length} aa` });
  }
  if (params.molecularWeightDa) {
    const kDa = params.molecularWeightDa / 1000;
    stats.push({ label: "MW", value: `${formatNumber(kDa, 1)} kDa` });
  }
  if (params.molarExtinctionCoeff) {
    stats.push({
      label: "ε",
      value: `${Math.round(params.molarExtinctionCoeff).toLocaleString()} M⁻¹ cm⁻¹`
    });
  }
  if (includeConcentration) {
    if (params.concentrationUm) {
      stats.push({ label: "Conc", value: `${formatNumber(params.concentrationUm, 1)} µM` });
    } else if (params.concentrationMgMl) {
      stats.push({ label: "Conc", value: `${formatNumber(params.concentrationMgMl, 2)} mg/mL` });
    }
  }
  return fallback ? (stats.length > 0 ? stats : fallbackStats) : stats;
}

function buildCleavageAwareInputStats(params: {
  preLength?: number;
  preMolecularWeightDa?: number;
  preMolarExtinctionCoeff?: number;
  postLength?: number;
  postMolecularWeightDa?: number;
  postMolarExtinctionCoeff?: number;
}, options: { forceCleavageSections?: boolean } = {}): UniverseStat[] {
  const stats: UniverseStat[] = [];
  const forceCleavageSections = options.forceCleavageSections ?? false;
  const hasPost = Boolean(
    forceCleavageSections ||
    (params.postLength && params.postLength > 0) ||
      (params.postMolecularWeightDa && params.postMolecularWeightDa > 0) ||
      (params.postMolarExtinctionCoeff && params.postMolarExtinctionCoeff > 0)
  );
  const preLengthLabel = hasPost ? "Length (Pre-cleavage)" : "Length";
  const preMwLabel = hasPost ? "MW (Pre-cleavage)" : "MW";
  const preExtLabel = hasPost ? "ε (Pre-cleavage)" : "ε";

  if (params.preLength) {
    stats.push({ label: preLengthLabel, value: `${params.preLength} aa` });
  }
  if (params.preMolecularWeightDa) {
    stats.push({ label: preMwLabel, value: `${formatNumber(params.preMolecularWeightDa / 1000, 1)} kDa` });
  }
  if (params.preMolarExtinctionCoeff) {
    stats.push({
      label: preExtLabel,
      value: `${Math.round(params.preMolarExtinctionCoeff).toLocaleString()} M⁻¹ cm⁻¹`
    });
  }

  if (hasPost) {
    if (params.postLength) {
      stats.push({ label: "Length (Post-cleavage)", value: `${params.postLength} aa` });
    }
    if (params.postMolecularWeightDa) {
      stats.push({ label: "MW (Post-cleavage)", value: `${formatNumber(params.postMolecularWeightDa / 1000, 1)} kDa` });
    }
    if (params.postMolarExtinctionCoeff) {
      stats.push({
        label: "ε (Post-cleavage)",
        value: `${Math.round(params.postMolarExtinctionCoeff).toLocaleString()} M⁻¹ cm⁻¹`
      });
    }
  }

  return stats;
}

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

function tokenizeProteinName(value: string) {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function isTagOnlyProteinName(value: string) {
  const tokens = tokenizeProteinName(value);
  if (tokens.length === 0) return true;
  const genericTokens = new Set(["protein", "prep", "preparation", "construct", "target", "insert", "fusion"]);
  return tokens.every((token) => {
    if (genericTokens.has(token)) return true;
    if (/^(?:n|c)?his\d*$/.test(token)) return true;
    return /^(?:mbp|gst|sumo|flag|strep|streptag|twinstrep|tev|myc|v5|avitag)$/.test(token);
  });
}

function resolveProteinDisplayName(options: {
  candidateName?: string | null;
  fallbackName?: string | null;
  uniprotName?: string | null;
}) {
  const candidateName = String(options.candidateName ?? "").trim();
  const fallbackName = String(options.fallbackName ?? "").trim();
  const uniprotName = String(options.uniprotName ?? "").trim();

  if (candidateName && !isTagOnlyProteinName(candidateName)) return candidateName;
  if (fallbackName && !isTagOnlyProteinName(fallbackName)) return fallbackName;
  if (uniprotName) return uniprotName;
  return candidateName || fallbackName || "Protein";
}

function isGenericSubunitName(value: string) {
  return /^subunit\s+\d+$/i.test(value.trim());
}

function scoreUniverseProteinForMerge(protein: UniverseProtein) {
  const trackItemCount = protein.tracks.reduce((count, track) => count + track.items.length, 0);
  return (
    (protein.canEdit === false ? 0 : 100) +
    protein.userInputStats.length * 5 +
    protein.constructs.length * 4 +
    trackItemCount * 2 +
    protein.domains.length +
    ((protein.uniprotId ?? "").trim() ? 20 : 0)
  );
}

function mergeUniverseStatsByLabel(groups: UniverseStat[][]) {
  const byLabel = new Map<string, UniverseStat>();
  groups.forEach((stats) => {
    stats.forEach((stat) => {
      if (!stat.label) return;
      if (!byLabel.has(stat.label)) {
        byLabel.set(stat.label, stat);
      }
    });
  });
  return Array.from(byLabel.values());
}

function mergeUniverseDomains(groups: UniverseDomain[][]) {
  const byKey = new Map<string, UniverseDomain>();
  groups.forEach((domains) => {
    domains.forEach((domain) => {
      const key = `${domain.name.toLowerCase()}|${domain.start}|${domain.end}`;
      if (!byKey.has(key)) byKey.set(key, domain);
    });
  });
  return Array.from(byKey.values()).sort((left, right) => left.start - right.start || left.end - right.end);
}

function mergeUniverseConstructs(groups: UniverseConstruct[][]) {
  const byKey = new Map<string, UniverseConstruct>();
  groups.forEach((constructs) => {
    constructs.forEach((construct) => {
      const key = construct.id || `${construct.label.toLowerCase()}|${construct.range.toLowerCase()}`;
      if (!byKey.has(key)) byKey.set(key, construct);
    });
  });
  return Array.from(byKey.values());
}

function mergeUniverseTracks(groups: UniverseTrack[][]) {
  const byTrackId = new Map<string, UniverseTrack>();
  groups.forEach((tracks) => {
    tracks.forEach((track) => {
      const existing = byTrackId.get(track.id);
      if (!existing) {
        byTrackId.set(track.id, {
          id: track.id,
          label: track.label,
          color: track.color,
          items: [...track.items]
        });
        return;
      }
      const byItemKey = new Map(
        existing.items.map((item) => [
          item.id || `${item.label.toLowerCase()}|${item.position}`,
          item
        ])
      );
      track.items.forEach((item) => {
        const key = item.id || `${item.label.toLowerCase()}|${item.position}`;
        if (!byItemKey.has(key)) byItemKey.set(key, item);
      });
      existing.items = Array.from(byItemKey.values()).sort((left, right) => left.position - right.position);
    });
  });
  return Array.from(byTrackId.values());
}

function consolidateUniverseProteins(catalog: UniverseProtein[]) {
  if (catalog.length <= 1) return catalog;

  const nameToUniProtKey = new Map<string, string>();
  catalog.forEach((protein) => {
    const normalizedUniProt = (protein.uniprotId ?? "").trim().toUpperCase();
    if (!normalizedUniProt) return;
    const canonicalName = canonicalProteinName(protein.name);
    if (!canonicalName) return;
    if (!nameToUniProtKey.has(canonicalName)) {
      nameToUniProtKey.set(canonicalName, `u:${normalizedUniProt}`);
    }
  });

  const grouped = new Map<string, UniverseProtein[]>();
  catalog.forEach((protein) => {
    const normalizedUniProt = (protein.uniprotId ?? "").trim().toUpperCase();
    const canonicalName = canonicalProteinName(protein.name);
    const key =
      normalizedUniProt
        ? `u:${normalizedUniProt}`
        : canonicalName && nameToUniProtKey.has(canonicalName)
          ? nameToUniProtKey.get(canonicalName)!
          : canonicalName
            ? `n:${canonicalName}`
            : `id:${protein.id}`;
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key)?.push(protein);
  });

  const consolidated: UniverseProtein[] = [];
  grouped.forEach((group) => {
    if (group.length === 1) {
      consolidated.push(group[0]);
      return;
    }
    const ranked = [...group].sort(
      (left, right) => scoreUniverseProteinForMerge(right) - scoreUniverseProteinForMerge(left)
    );
    const base = ranked[0];
    const uniprotSource = ranked.find((protein) => Boolean((protein.uniprotId ?? "").trim())) ?? null;
    const richestSummary = ranked
      .map((protein) => protein.summary)
      .sort((left, right) => (right.description?.length ?? 0) - (left.description?.length ?? 0))[0];

    const merged: UniverseProtein = {
      ...base,
      uniprotId: (base.uniprotId ?? "").trim() || (uniprotSource?.uniprotId ?? ""),
      sourceRegistryIds: Array.from(
        new Set(
          ranked.flatMap((protein) =>
            protein.sourceRegistryIds.length > 0 ? protein.sourceRegistryIds : [protein.registryId]
          )
        )
      ),
      relatedRegistryIds: Array.from(new Set(ranked.flatMap((protein) => protein.relatedRegistryIds ?? []))),
      referenceRegistryIds: Array.from(new Set(ranked.flatMap((protein) => protein.referenceRegistryIds ?? []))),
      sequenceAA: base.sequenceAA ?? uniprotSource?.sequenceAA,
      pdb: base.pdb ?? uniprotSource?.pdb,
      reference: base.reference ?? uniprotSource?.reference,
      canEdit: ranked.some((protein) => protein.canEdit !== false) ? true : base.canEdit,
      structures: mergeUniverseStructures(ranked.map((protein) => protein.structures)),
      domains: mergeUniverseDomains(ranked.map((protein) => protein.domains)),
      tracks: mergeUniverseTracks(ranked.map((protein) => protein.tracks)),
      constructs: mergeUniverseConstructs(ranked.map((protein) => protein.constructs)),
      preferredStats: mergeUniverseStatsByLabel(ranked.map((protein) => protein.preferredStats)),
      uniprotStats: mergeUniverseStatsByLabel(ranked.map((protein) => protein.uniprotStats)),
      userInputStats: mergeUniverseStatsByLabel(ranked.map((protein) => protein.userInputStats)),
      summary: richestSummary ?? base.summary
    };

    if (uniprotSource && !isGenericSubunitName(uniprotSource.name)) {
      merged.name = uniprotSource.name;
    }

    consolidated.push(merged);
  });

  return consolidated;
}

export default function Universe({
  registryItems = [],
  activeRegistryId,
  activeProteinId,
  currentUserId = null,
  onActiveRegistryIdChange,
  onActiveProteinIdChange,
  onOpenRegistry,
  onSaveRegistryMetadata
}: UniverseProps) {
  const universeRegistryItems = useMemo(
    () => registryItems.filter((item) => hasUniverseDisplayableRegistryData(item)),
    [registryItems]
  );
  const [uniprotDomains, setUniprotDomains] = useState<Record<string, DomainInput[]>>({});
  const [uniprotSummaries, setUniprotSummaries] = useState<Record<string, UniProtSummaryInput>>({});
  const uniprotRequested = useRef<Set<string>>(new Set());

  useEffect(() => {
    const ids = new Set<string>();
    universeRegistryItems.forEach((item) => {
      const meta = item.metadata ?? {};
      if (meta.uniprotId) ids.add(meta.uniprotId);
      if (Array.isArray(meta.complexMembers)) {
        meta.complexMembers.forEach((member) => {
          if (member?.uniprotId) ids.add(member.uniprotId);
        });
      }
      if (Array.isArray(meta.encodedProteins)) {
        meta.encodedProteins.forEach((protein) => {
          if (protein.uniprotId) ids.add(protein.uniprotId);
        });
      }
    });

    ids.forEach((rawId) => {
      const id = rawId.trim().toUpperCase();
      if (!id || uniprotRequested.current.has(id)) return;
      uniprotRequested.current.add(id);
      fetch(`/api/uniprot/${id}/domains`)
        .then(async (res) => {
          if (res.ok) return res.json();
          const fallback = await fetch(`https://rest.uniprot.org/uniprotkb/${id}.json`);
          if (!fallback.ok) return null;
          const payload = (await fallback.json()) as UniProtRecordPayload;
          return parseUniProtRecordPayload(payload);
        })
        .then((payload) => {
          if (!payload || !Array.isArray(payload.domains)) return;
          setUniprotDomains((prev) => ({ ...prev, [id]: payload.domains }));
          if (payload.summary && typeof payload.summary === "object") {
            setUniprotSummaries((prev) => ({ ...prev, [id]: payload.summary as UniProtSummaryInput }));
          }
        })
        .catch(() => {
          // ignore fetch failures; fallback to length-based domains
        });
    });
  }, [universeRegistryItems]);

  const proteins = useMemo<UniverseProtein[]>(() => {
    const catalog: UniverseProtein[] = [];

    universeRegistryItems.forEach((item) => {
      const meta = item.metadata ?? {};
      const structureMeta = meta as {
        pdb?: string;
        pdbId?: string;
        reference?: string;
        structureReference?: string;
      };
      if (item.kind === "Plasmid") {
        const encodedProteins = Array.isArray(meta.encodedProteins) ? meta.encodedProteins : [];
        const sharedDomains =
          Array.isArray(meta.domains) && meta.domains.length > 0 && encodedProteins.length === 1
            ? (meta.domains as DomainInput[])
            : undefined;
        const sharedTracks =
          Array.isArray(meta.tracks) && meta.tracks.length > 0 && encodedProteins.length === 1
            ? (meta.tracks as TrackInput[])
            : undefined;
        const sharedConstructs =
          Array.isArray(meta.constructs) && meta.constructs.length > 0 && encodedProteins.length === 1
            ? (meta.constructs as ConstructInput[])
            : undefined;
        const candidateProteins = encodedProteins
          .map((protein, proteinIndex) => ({ protein, proteinIndex }))
          .filter(({ protein }) => {
            const hasSequence = (protein.sequenceLength ?? protein.sequenceAA?.length ?? 0) > 0;
            const hasUniProt = Boolean((protein.uniprotId ?? meta.uniprotId ?? "").trim());
            return hasSequence || hasUniProt;
          });
        const targetProteins = candidateProteins.filter(({ protein }) => protein.isTarget === true);
        const filteredProteins = targetProteins.length > 0 ? targetProteins : candidateProteins;
        const allowPlasmidDefaultUniProt = filteredProteins.length <= 1;
        filteredProteins.forEach(({ protein, proteinIndex }) => {
          const proteinWithCleavage = protein as typeof protein & {
            cleavedSequence?: string;
            cleavedSequenceLength?: number;
            cleavedMolecularWeightDa?: number;
            cleavedMolarExtinctionCoeff?: number;
          };
          const inputLength = protein.sequenceLength ?? protein.sequenceAA?.length ?? 0;
          const uniprotId = (
            protein.uniprotId ??
            (allowPlasmidDefaultUniProt ? meta.uniprotId : "") ??
            ""
          )
            .trim()
            .toUpperCase();
          const uniprotSummary = uniprotSummaries[uniprotId];
          const preferredLength = pickPreferredStatValue(
            uniprotSummary?.lengthAa,
            proteinWithCleavage.cleavedSequenceLength,
            inputLength
          ) ?? inputLength;
          if (!preferredLength) return;
          const preferredMw = pickPreferredStatValue(
            uniprotSummary?.molecularWeightDa,
            proteinWithCleavage.cleavedMolecularWeightDa,
            protein.molecularWeightDa
          );
          const preferredExtinction = pickPreferredStatValue(
            proteinWithCleavage.cleavedMolarExtinctionCoeff,
            protein.molarExtinctionCoeff
          );
          const preferredSequence = normalizeSequence(
            proteinWithCleavage.cleavedSequence ?? protein.sequenceAA ?? uniprotSummary?.sequenceAA
          );
          const fetchedUniProtDomains = uniprotDomains[uniprotId];
          const domainSource = pickPreferredDomainSource(
            (protein as { domains?: DomainInput[] }).domains ?? sharedDomains,
            fetchedUniProtDomains,
            preferredLength
          );
          const hasUniProtDomainPayload = Boolean(uniprotId) && Object.prototype.hasOwnProperty.call(uniprotDomains, uniprotId);
          const allowLengthFallback = !(hasUniProtDomainPayload && (!domainSource || domainSource.length === 0));
          const domains = normalizeDomains(domainSource, preferredLength, { allowLengthFallback });
          const tracks = normalizeTracks(
            (protein as { tracks?: TrackInput[] }).tracks ?? sharedTracks,
            {
              keyResidues: (protein as { keyResidues?: TrackItemInput[] }).keyResidues ?? meta.keyResidues,
              mutations: (protein as { mutations?: TrackItemInput[] }).mutations ?? meta.mutations,
              crosslinks: (protein as { crosslinks?: TrackItemInput[] }).crosslinks ?? meta.crosslinks,
              interactions: (protein as { interactions?: TrackItemInput[] }).interactions ?? meta.interactions
            }
          );
          const constructs = normalizeConstructs(
            (protein as { constructs?: ConstructInput[] }).constructs ?? sharedConstructs
          );
          const preferredStats = buildStats({
            length: preferredLength,
            molecularWeightDa: preferredMw,
            molarExtinctionCoeff: preferredExtinction
          });
          const uniprotStats = buildStats({
            length: uniprotSummary?.lengthAa,
            molecularWeightDa: uniprotSummary?.molecularWeightDa
          }, { fallback: false, includeConcentration: false });
          const userInputStats = buildCleavageAwareInputStats({
            preLength: inputLength || preferredLength,
            preMolecularWeightDa: protein.molecularWeightDa,
            preMolarExtinctionCoeff: protein.molarExtinctionCoeff,
            postLength:
              proteinWithCleavage.cleavedSequenceLength ??
              (proteinWithCleavage.cleavedSequence ? proteinWithCleavage.cleavedSequence.length : undefined),
            postMolecularWeightDa: proteinWithCleavage.cleavedMolecularWeightDa,
            postMolarExtinctionCoeff: proteinWithCleavage.cleavedMolarExtinctionCoeff
          }, {
            forceCleavageSections: Boolean(
              proteinWithCleavage.cleavageSite ||
                proteinWithCleavage.cleavedSequence ||
                proteinWithCleavage.cleavedSequenceLength ||
                proteinWithCleavage.cleavedMolecularWeightDa ||
                proteinWithCleavage.cleavedMolarExtinctionCoeff
            )
          });
          const primaryLength = preferredLength > 0 ? preferredLength : inputLength;
          if (!primaryLength) return;
          const primarySequence = preferredSequence || normalizeSequence(protein.sequenceAA);
          const uniprotStatsWithFallback = uniprotStats;
          const proteinStructureMeta = protein as {
            pdb?: string;
            pdbId?: string;
          };
          const structures = buildStructureOptions({
            uniprotId,
            summary: uniprotSummary,
            manualPdbIds: [proteinStructureMeta.pdb, proteinStructureMeta.pdbId, structureMeta.pdb, structureMeta.pdbId]
          });
          catalog.push({
            id: `plasmid-${item.id}-${proteinIndex}`,
            registryId: item.id,
            sourceRegistryIds: [item.id],
            relatedRegistryIds: readRelatedRegistryIds((protein as { relatedRegistryIds?: unknown }).relatedRegistryIds),
            referenceRegistryIds: extractReferenceRegistryIds(meta),
            registryKind: item.kind,
            encodedProteinIndex: proteinIndex,
            canEdit: item.canEdit,
            name: resolveProteinDisplayName({
              candidateName: protein.name ?? protein.gene ?? protein.product,
              fallbackName: item.name,
              uniprotName: uniprotSummary?.proteinName
            }),
            subtitle: item.name,
            length: primaryLength,
            sequenceAA: primarySequence,
            uniprotId,
            pdb:
              (protein as { pdb?: string; pdbId?: string }).pdb ??
              (protein as { pdb?: string; pdbId?: string }).pdbId ??
              uniprotSummary?.preferredPdbId ??
              structureMeta.pdb ??
              structureMeta.pdbId,
            reference:
              (protein as { reference?: string; structureReference?: string }).reference ??
              (protein as { reference?: string; structureReference?: string }).structureReference ??
              structureMeta.reference ??
              structureMeta.structureReference,
            structures,
            domains,
            tracks,
            constructs,
            preferredStats,
            uniprotStats: uniprotStatsWithFallback,
            userInputStats,
            summary: {
              label: domains[0]?.name ?? "Overview",
              description: domains[0]?.description ?? "Derived from plasmid ORF metadata."
            }
          });
        });

        if (filteredProteins.length === 0) {
          const inputLength = meta.sequenceAA?.length ?? 0;
          const uniprotId = (meta.uniprotId ?? "").trim().toUpperCase();
          const uniprotSummary = uniprotSummaries[uniprotId];
          const preferredLength = pickPreferredStatValue(uniprotSummary?.lengthAa, inputLength) ?? inputLength;
          if (preferredLength > 0) {
            const fetchedUniProtDomains = uniprotDomains[uniprotId];
            const domainSource = pickPreferredDomainSource(
              meta.domains as DomainInput[] | undefined,
              fetchedUniProtDomains,
              preferredLength
            );
            const hasUniProtDomainPayload = Boolean(uniprotId) && Object.prototype.hasOwnProperty.call(uniprotDomains, uniprotId);
            const allowLengthFallback = !(hasUniProtDomainPayload && (!domainSource || domainSource.length === 0));
            const domains = normalizeDomains(domainSource, preferredLength, { allowLengthFallback });
            const tracks = normalizeTracks(meta.tracks as TrackInput[] | undefined, {
              keyResidues: meta.keyResidues,
              mutations: meta.mutations,
              crosslinks: meta.crosslinks,
              interactions: meta.interactions
            });
            const constructs = normalizeConstructs(meta.constructs as ConstructInput[] | undefined);
            const preferredStats = buildStats({
              length: preferredLength,
              molecularWeightDa: pickPreferredStatValue(uniprotSummary?.molecularWeightDa, meta.molecularWeightDa),
              molarExtinctionCoeff: meta.molarExtinctionCoeff
            });
            const uniprotStats = buildStats({
              length: uniprotSummary?.lengthAa,
              molecularWeightDa: uniprotSummary?.molecularWeightDa
            }, { fallback: false, includeConcentration: false });
            const metaWithCleavage = meta as typeof meta & {
              cleavageSite?: string;
              cleavedSequence?: string;
              cleavedSequenceLength?: number;
              cleavedMolecularWeightDa?: number;
              cleavedMolarExtinctionCoeff?: number;
            };
            const userInputStats = buildCleavageAwareInputStats({
              preLength: inputLength,
              preMolecularWeightDa: meta.molecularWeightDa,
              preMolarExtinctionCoeff: meta.molarExtinctionCoeff,
              postLength:
                metaWithCleavage.cleavedSequenceLength ??
                (metaWithCleavage.cleavedSequence ? metaWithCleavage.cleavedSequence.length : undefined),
              postMolecularWeightDa: metaWithCleavage.cleavedMolecularWeightDa,
              postMolarExtinctionCoeff: metaWithCleavage.cleavedMolarExtinctionCoeff
            }, {
              forceCleavageSections: Boolean(
                metaWithCleavage.cleavageSite ||
                  metaWithCleavage.cleavedSequence ||
                  metaWithCleavage.cleavedSequenceLength ||
                  metaWithCleavage.cleavedMolecularWeightDa ||
                  metaWithCleavage.cleavedMolarExtinctionCoeff
              )
            });
            const structures = buildStructureOptions({
              uniprotId,
              summary: uniprotSummary,
              manualPdbIds: [structureMeta.pdb, structureMeta.pdbId]
            });
            catalog.push({
              id: `plasmid-${item.id}`,
              registryId: item.id,
              sourceRegistryIds: [item.id],
              relatedRegistryIds: readRelatedRegistryIds(meta.relatedRegistryIds),
              referenceRegistryIds: extractReferenceRegistryIds(meta),
              registryKind: item.kind,
              canEdit: item.canEdit,
              name: resolveProteinDisplayName({
                candidateName: meta.insert ?? meta.proteinName,
                fallbackName: item.name,
                uniprotName: uniprotSummary?.proteinName
              }),
              subtitle: item.name,
              length: preferredLength,
              sequenceAA: normalizeSequence(meta.sequenceAA ?? uniprotSummary?.sequenceAA),
              uniprotId,
              pdb: uniprotSummary?.preferredPdbId ?? structureMeta.pdb ?? structureMeta.pdbId,
              reference: structureMeta.reference ?? structureMeta.structureReference,
              structures,
              domains,
              tracks,
              constructs,
              preferredStats,
              uniprotStats,
              userInputStats,
              summary: {
                label: domains[0]?.name ?? "Overview",
                description: domains[0]?.description ?? "Derived from plasmid metadata."
              }
            });
          }
        }
      }
      if (item.kind === "Protein preparation") {
        const inputLength = meta.sequenceAA?.length ?? 0;
        const sharedTracks = normalizeTracks(meta.tracks as TrackInput[] | undefined, {
          keyResidues: meta.keyResidues,
          mutations: meta.mutations,
          crosslinks: meta.crosslinks,
          interactions: meta.interactions
        });
        const sharedConstructs = normalizeConstructs(meta.constructs as ConstructInput[] | undefined);
        const concentrationInputStats = buildStats({
          concentrationUm: meta.concentrationUm,
          concentrationMgMl: meta.concentrationMgMl
        }, { fallback: false, includeConcentration: true });
        const metaWithCleavage = meta as typeof meta & {
          cleavageSite?: string;
          cleavedSequence?: string;
          cleavedSequenceLength?: number;
          cleavedMolecularWeightDa?: number;
          cleavedMolarExtinctionCoeff?: number;
        };
        const sharedUserInputStats = buildCleavageAwareInputStats({
          preLength: inputLength,
          preMolecularWeightDa: meta.molecularWeightDa,
          preMolarExtinctionCoeff: meta.molarExtinctionCoeff,
          postLength:
            metaWithCleavage.cleavedSequenceLength ??
            (metaWithCleavage.cleavedSequence ? metaWithCleavage.cleavedSequence.length : undefined),
          postMolecularWeightDa: metaWithCleavage.cleavedMolecularWeightDa,
          postMolarExtinctionCoeff: metaWithCleavage.cleavedMolarExtinctionCoeff
        }, {
          forceCleavageSections: Boolean(
            metaWithCleavage.cleavageSite ||
              metaWithCleavage.cleavedSequence ||
              metaWithCleavage.cleavedSequenceLength ||
              metaWithCleavage.cleavedMolecularWeightDa ||
              metaWithCleavage.cleavedMolarExtinctionCoeff
          )
        });
        const sharedDomainSource = meta.domains as DomainInput[] | undefined;
        const defaultUniProtId = (meta.uniprotId ?? "").trim().toUpperCase();
        const complexMembers = Array.isArray(meta.complexMembers)
          ? meta.complexMembers
              .map((member, index) => ({
                index,
                name: typeof member?.name === "string" ? member.name.trim() : "",
                uniprotId:
                  typeof member?.uniprotId === "string" ? member.uniprotId.trim().toUpperCase() : "",
                stoichiometry:
                  typeof member?.stoichiometry === "number" && Number.isFinite(member.stoichiometry)
                    ? member.stoichiometry
                    : null
              }))
              .filter((member) => member.name || member.uniprotId || member.stoichiometry != null)
          : [];

        const hasComplexMembers = complexMembers.length > 0;
        if (hasComplexMembers) {
          let complexEntriesAdded = 0;
          complexMembers.forEach((member) => {
            const memberUniProtId = member.uniprotId || defaultUniProtId;
            const uniprotSummary = uniprotSummaries[memberUniProtId];
            const preferredLength = pickPreferredStatValue(uniprotSummary?.lengthAa, inputLength) ?? inputLength;
            if (!preferredLength) return;
            const preferredMw = pickPreferredStatValue(uniprotSummary?.molecularWeightDa, meta.molecularWeightDa);
            const fetchedUniProtDomains = uniprotDomains[memberUniProtId];
            const domainSource = pickPreferredDomainSource(sharedDomainSource, fetchedUniProtDomains, preferredLength);
            const hasUniProtDomainPayload =
              Boolean(memberUniProtId) && Object.prototype.hasOwnProperty.call(uniprotDomains, memberUniProtId);
            const allowLengthFallback = !(hasUniProtDomainPayload && (!domainSource || domainSource.length === 0));
            const domains = normalizeDomains(domainSource, preferredLength, { allowLengthFallback });
            const preferredStats = buildStats({
              length: preferredLength,
              molecularWeightDa: preferredMw,
              molarExtinctionCoeff: meta.molarExtinctionCoeff,
              concentrationUm: meta.concentrationUm,
              concentrationMgMl: meta.concentrationMgMl
            });
            const uniprotStats = buildStats({
              length: uniprotSummary?.lengthAa,
              molecularWeightDa: uniprotSummary?.molecularWeightDa
            }, { fallback: false, includeConcentration: false });
            const memberLabel = member.name || `Subunit ${member.index + 1}`;
            const stoichiometryLabel = member.stoichiometry != null ? ` x${member.stoichiometry}` : "";
            const structures = buildStructureOptions({
              uniprotId: memberUniProtId,
              summary: uniprotSummary,
              manualPdbIds: [structureMeta.pdb, structureMeta.pdbId]
            });

            catalog.push({
              id: `protein-${item.id}-member-${member.index}`,
              registryId: item.id,
              sourceRegistryIds: [item.id],
              relatedRegistryIds: readRelatedRegistryIds(meta.relatedRegistryIds),
              referenceRegistryIds: extractReferenceRegistryIds(meta),
              registryKind: item.kind,
              canEdit: item.canEdit,
              name: memberLabel,
              subtitle: `${item.name}${stoichiometryLabel}`,
              length: preferredLength,
              sequenceAA: normalizeSequence(meta.sequenceAA ?? uniprotSummary?.sequenceAA),
              uniprotId: memberUniProtId,
              pdb: uniprotSummary?.preferredPdbId ?? structureMeta.pdb ?? structureMeta.pdbId,
              reference: structureMeta.reference ?? structureMeta.structureReference,
              structures,
              domains,
              tracks: sharedTracks,
              constructs: sharedConstructs,
              preferredStats,
              uniprotStats,
              userInputStats: [...sharedUserInputStats, ...concentrationInputStats],
              summary: {
                label: domains[0]?.name ?? "Overview",
                description: domains[0]?.description ?? "Derived from complex member metadata."
              }
            });
            complexEntriesAdded += 1;
          });
          if (complexEntriesAdded > 0) return;
        }

        const uniprotSummary = uniprotSummaries[defaultUniProtId];
        const preferredLength = pickPreferredStatValue(uniprotSummary?.lengthAa, inputLength) ?? inputLength;
        if (!preferredLength) return;
        const preferredMw = pickPreferredStatValue(uniprotSummary?.molecularWeightDa, meta.molecularWeightDa);
        const fetchedUniProtDomains = uniprotDomains[defaultUniProtId];
        const domainSource = pickPreferredDomainSource(sharedDomainSource, fetchedUniProtDomains, preferredLength);
        const hasUniProtDomainPayload =
          Boolean(defaultUniProtId) && Object.prototype.hasOwnProperty.call(uniprotDomains, defaultUniProtId);
        const allowLengthFallback = !(hasUniProtDomainPayload && (!domainSource || domainSource.length === 0));
        const domains = normalizeDomains(domainSource, preferredLength, { allowLengthFallback });
        const preferredStats = buildStats({
          length: preferredLength,
          molecularWeightDa: preferredMw,
          molarExtinctionCoeff: meta.molarExtinctionCoeff,
          concentrationUm: meta.concentrationUm,
          concentrationMgMl: meta.concentrationMgMl
        });
        const uniprotStats = buildStats({
          length: uniprotSummary?.lengthAa,
          molecularWeightDa: uniprotSummary?.molecularWeightDa
        }, { fallback: false, includeConcentration: false });
        const structures = buildStructureOptions({
          uniprotId: defaultUniProtId,
          summary: uniprotSummary,
          manualPdbIds: [structureMeta.pdb, structureMeta.pdbId]
        });
        catalog.push({
          id: `protein-${item.id}`,
          registryId: item.id,
          sourceRegistryIds: [item.id],
          relatedRegistryIds: readRelatedRegistryIds(meta.relatedRegistryIds),
          referenceRegistryIds: extractReferenceRegistryIds(meta),
          registryKind: item.kind,
          canEdit: item.canEdit,
          name: resolveProteinDisplayName({
            candidateName: meta.proteinName,
            fallbackName: item.name,
            uniprotName: uniprotSummary?.proteinName
          }),
          subtitle: item.name,
          length: preferredLength,
          sequenceAA: normalizeSequence(meta.sequenceAA ?? uniprotSummary?.sequenceAA),
          uniprotId: defaultUniProtId,
          pdb: uniprotSummary?.preferredPdbId ?? structureMeta.pdb ?? structureMeta.pdbId,
          reference: structureMeta.reference ?? structureMeta.structureReference,
          structures,
          domains,
          tracks: sharedTracks,
          constructs: sharedConstructs,
          preferredStats,
          uniprotStats,
          userInputStats: [...sharedUserInputStats, ...concentrationInputStats],
          summary: {
            label: domains[0]?.name ?? "Overview",
            description: domains[0]?.description ?? "Derived from registry protein sequence."
          }
        });
      }
    });

    return consolidateUniverseProteins(catalog);
  }, [universeRegistryItems, uniprotDomains, uniprotSummaries]);

  const [selectedDomainId, setSelectedDomainId] = useState("");
  const [isDomainFocusMode, setIsDomainFocusMode] = useState(false);
  const [trackVisibility, setTrackVisibility] = useState<Record<string, boolean>>({
    "key-residues": true,
    mutations: true,
    crosslinks: true,
    interactions: true
  });
  const [selectedStructureKey, setSelectedStructureKey] = useState("");
  const [molstarColorMode, setMolstarColorMode] = useState<MolstarColorMode>("alphafold");
  const [molstarExpanded, setMolstarExpanded] = useState(false);
  const [sequenceCharsPerRow, setSequenceCharsPerRow] = useState(120);
  const sequenceViewportRef = useRef<HTMLDivElement | null>(null);
  const sequenceTextColumnRef = useRef<HTMLSpanElement | null>(null);
  const structurePanelRef = useRef<HTMLDivElement | null>(null);
  const interactionsPanelRef = useRef<HTMLDivElement | null>(null);
  const [annotationModalMode, setAnnotationModalMode] = useState<AnnotationMode | null>(null);
  const [isDomainMapPanelOpen, setIsDomainMapPanelOpen] = useState(true);
  const [isStructurePanelOpen, setIsStructurePanelOpen] = useState(true);
  const [isInteractionsPanelOpen, setIsInteractionsPanelOpen] = useState(true);
  const [isDomainDetailsPanelOpen, setIsDomainDetailsPanelOpen] = useState(true);
  const [collapsedDetailSections, setCollapsedDetailSections] = useState<Record<string, boolean>>({});
  const [isConstructCoverageCollapsed, setIsConstructCoverageCollapsed] = useState(true);
  const [annotationSaveError, setAnnotationSaveError] = useState<string | null>(null);
  const [annotationSaveBusy, setAnnotationSaveBusy] = useState(false);
  const [domainNameInput, setDomainNameInput] = useState("");
  const [domainStartInput, setDomainStartInput] = useState("");
  const [domainEndInput, setDomainEndInput] = useState("");
  const [domainColorInput, setDomainColorInput] = useState("");
  const [domainDescriptionInput, setDomainDescriptionInput] = useState("");
  const [domainStatusInput, setDomainStatusInput] = useState("");
  const [trackTypeInput, setTrackTypeInput] = useState("key-residues");
  const [trackLabelInput, setTrackLabelInput] = useState("");
  const [trackPositionInput, setTrackPositionInput] = useState("");
  const [trackColorInput, setTrackColorInput] = useState("");
  const [trackDescriptionInput, setTrackDescriptionInput] = useState("");
  const [constructLabelInput, setConstructLabelInput] = useState("");
  const [constructRangeInput, setConstructRangeInput] = useState("");
  const [constructSystemInput, setConstructSystemInput] = useState("");
  const [constructStatusInput, setConstructStatusInput] = useState("");
  const [constructColorInput, setConstructColorInput] = useState("");
  const [relatedRegistrySelectionInput, setRelatedRegistrySelectionInput] = useState("");
  const [relatedEntryActionError, setRelatedEntryActionError] = useState<string | null>(null);
  const [relatedEntryActionBusyId, setRelatedEntryActionBusyId] = useState<number | null>(null);
  const relatedEntryPreviewCacheRef = useRef<Map<number, SeqVizPayload | null>>(new Map());
  const [relatedEntryPreviewId, setRelatedEntryPreviewId] = useState<number | null>(null);
  const [relatedEntryPreviewPayload, setRelatedEntryPreviewPayload] = useState<SeqVizPayload | null>(null);
  const [relatedEntryPreviewLoading, setRelatedEntryPreviewLoading] = useState(false);
  const [relatedEntryPreviewError, setRelatedEntryPreviewError] = useState<string | null>(null);
  const [relatedEntryPreviewMode, setRelatedEntryPreviewMode] = useState<RelatedEntryPreviewMode>("plasmid");
  const [predictomesResponse, setPredictomesResponse] = useState<PredictomesPartnersResponse | null>(null);
  const [predictomesLoading, setPredictomesLoading] = useState(false);
  const [predictomesError, setPredictomesError] = useState<string | null>(null);
  const [selectedPredictomesRowId, setSelectedPredictomesRowId] = useState<string | null>(null);
  const [predictomesArtifacts, setPredictomesArtifacts] = useState<PredictomesArtifactsResponse | null>(null);
  const [predictomesArtifactsLoading, setPredictomesArtifactsLoading] = useState(false);
  const [predictomesArtifactsError, setPredictomesArtifactsError] = useState<string | null>(null);
  const [selectedPredictomesModelId, setSelectedPredictomesModelId] = useState<string | null>(null);
  const [hoveredPredictomesPartnerId, setHoveredPredictomesPartnerId] = useState<string | null>(null);
  const [hoveredPredictomesPartnerPreviewPosition, setHoveredPredictomesPartnerPreviewPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);
  const [hoveredPredictomesModelRef, setHoveredPredictomesModelRef] = useState<{ rowId: string; modelId: string } | null>(null);
  const [hoveredPredictomesPreviewPosition, setHoveredPredictomesPreviewPosition] = useState<{ x: number; y: number } | null>(
    null
  );
  const [predictomesDisplayCount, setPredictomesDisplayCount] = useState<PredictomesDisplayCount>(10);
  const [predictomesSort, setPredictomesSort] = useState<{
    key: PredictomesSortKey;
    direction: PredictomesSortDirection;
  }>({ key: "rank", direction: "asc" });
  const [predictomesModelObjectUrl, setPredictomesModelObjectUrl] = useState<string | null>(null);
  const [predictomesModelLoading, setPredictomesModelLoading] = useState(false);
  const [predictomesModelError, setPredictomesModelError] = useState<string | null>(null);
  const [interactionPanelTab, setInteractionPanelTab] = useState<InteractionPanelTab>("predictomes");
  const [curatedSets, setCuratedSets] = useState<CuratedInteractionSet[]>([]);
  const [curatedLoading, setCuratedLoading] = useState(false);
  const [curatedError, setCuratedError] = useState<string | null>(null);
  const [selectedCuratedSetId, setSelectedCuratedSetId] = useState<number | null>(null);
  const [selectedCuratedModelId, setSelectedCuratedModelId] = useState<number | null>(null);
  const [curatedModelObjectUrl, setCuratedModelObjectUrl] = useState<string | null>(null);
  const [curatedPaeObjectUrls, setCuratedPaeObjectUrls] = useState<Record<number, string>>({});
  const [curatedModelLoading, setCuratedModelLoading] = useState(false);
  const [curatedModelError, setCuratedModelError] = useState<string | null>(null);
  const [hoveredCuratedModelId, setHoveredCuratedModelId] = useState<number | null>(null);
  const [hoveredCuratedPreviewPosition, setHoveredCuratedPreviewPosition] = useState<{ x: number; y: number } | null>(null);
  const [curatedUploadOpen, setCuratedUploadOpen] = useState(false);
  const [curatedUploadSourceType, setCuratedUploadSourceType] = useState<"folder" | "zip">("folder");
  const [curatedUploadFiles, setCuratedUploadFiles] = useState<File[]>([]);
  const [curatedUploadRelativePaths, setCuratedUploadRelativePaths] = useState<string[]>([]);
  const [curatedUploadSkippedCount, setCuratedUploadSkippedCount] = useState(0);
  const [curatedUploadLabel, setCuratedUploadLabel] = useState("");
  const [curatedUploadNotes, setCuratedUploadNotes] = useState("");
  const [curatedUploadBusy, setCuratedUploadBusy] = useState(false);
  const [curatedUploadError, setCuratedUploadError] = useState<string | null>(null);
  const [curatedUploadProgressPercent, setCuratedUploadProgressPercent] = useState<number | null>(null);
  const folderUploadInputRef = useRef<HTMLInputElement | null>(null);
  const zipUploadInputRef = useRef<HTMLInputElement | null>(null);

  const activeProtein = useMemo(() => {
    if (proteins.length === 0) return fallbackProtein;
    const fromProteinSelection =
      activeProteinId != null
        ? proteins.find((protein) => protein.id === activeProteinId) ?? null
        : null;
    if (fromProteinSelection) return fromProteinSelection;
    const fromRegistrySelection =
      activeRegistryId != null
        ? proteins.find((protein) =>
            protein.sourceRegistryIds.includes(activeRegistryId) || protein.registryId === activeRegistryId
          ) ?? null
        : null;
    if (fromRegistrySelection) return fromRegistrySelection;
    return fallbackProtein;
  }, [activeProteinId, activeRegistryId, proteins]);
  const hasActiveProteinSelection = activeProtein.registryId !== 0;
  const activeDomain =
    activeProtein?.domains.find((domain) => domain.id === selectedDomainId) ??
    activeProtein?.domains[0] ?? {
      id: "placeholder",
      name: "Domain",
      start: 1,
      end: 1,
      color: domainPalette[0],
      description: "No annotations available."
    };
  const focusedDomain = isDomainFocusMode ? activeDomain : null;
  const activeStructure =
    activeProtein.structures.find((structure) => structure.key === selectedStructureKey) ??
    pickDefaultStructure(activeProtein.structures);
  const activeStructureSource = useMemo<MolstarStructureSource | null>(
    () =>
      activeStructure
        ? ({ type: activeStructure.type, id: activeStructure.id } satisfies MolstarStructureSource)
        : null,
    [activeStructure?.id, activeStructure?.type]
  );
  const selectedPredictomesArtifacts = predictomesArtifacts;
  const hoveredPredictomesArtifacts =
    hoveredPredictomesModelRef && hoveredPredictomesModelRef.rowId === selectedPredictomesRowId ? predictomesArtifacts : null;
  const selectedPredictomesModel = useMemo(
    () =>
      selectedPredictomesModelId
        ? selectedPredictomesArtifacts?.models.find((model) => model.modelId === selectedPredictomesModelId) ?? null
        : null,
    [selectedPredictomesArtifacts?.models, selectedPredictomesModelId]
  );
  const hoveredPredictomesModel = useMemo(
    () =>
      hoveredPredictomesModelRef
        ? hoveredPredictomesArtifacts?.models.find((model) => model.modelId === hoveredPredictomesModelRef.modelId) ?? null
        : null,
    [hoveredPredictomesArtifacts?.models, hoveredPredictomesModelRef]
  );
  const selectedCuratedSet = useMemo(
    () => (selectedCuratedSetId != null ? curatedSets.find((set) => set.id === selectedCuratedSetId) ?? null : curatedSets[0] ?? null),
    [curatedSets, selectedCuratedSetId]
  );
  const selectedCuratedModel = useMemo(
    () =>
      selectedCuratedModelId != null
        ? selectedCuratedSet?.models.find((model) => model.id === selectedCuratedModelId) ?? null
        : null,
    [selectedCuratedModelId, selectedCuratedSet]
  );
  const hoveredCuratedModel = useMemo(
    () =>
      hoveredCuratedModelId != null
        ? selectedCuratedSet?.models.find((model) => model.id === hoveredCuratedModelId) ?? null
        : null,
    [hoveredCuratedModelId, selectedCuratedSet]
  );
  const effectiveStructureSource = useMemo<MolstarStructureSource | null>(() => {
    if (selectedCuratedModel && curatedModelObjectUrl) {
      return {
        type: "url",
        id: `curated:${selectedCuratedSet?.id ?? "set"}:${selectedCuratedModel.id}`,
        url: curatedModelObjectUrl,
        format: selectedCuratedModel.structureFormat
      };
    }
    if (selectedPredictomesModel?.modelUrl && predictomesModelObjectUrl) {
      return {
        type: "url",
        id: `predictomes:${selectedPredictomesArtifacts?.summaryId ?? selectedPredictomesModel.modelId}:${selectedPredictomesModel.modelId}`,
        url: predictomesModelObjectUrl,
        format: "pdb"
      };
    }
    return activeStructureSource;
  }, [
    curatedModelObjectUrl,
    selectedCuratedModel,
    selectedCuratedSet?.id,
    activeStructureSource,
    predictomesModelObjectUrl,
    selectedPredictomesArtifacts?.summaryId,
    selectedPredictomesModel?.modelId,
    selectedPredictomesModel?.modelUrl
  ]);

  const detailTracks = useMemo(() => {
    const existingById = new Map(activeProtein.tracks.map((track) => [track.id, track]));
    const baseTracks = defaultTrackDefinitions.map((base) => {
      const existing = existingById.get(base.id);
      if (!existing) return { ...base, items: [] };
      return {
        id: existing.id,
        label: existing.label || base.label,
        color: existing.color || base.color,
        items: existing.items ?? []
      };
    });
    const customTracks = activeProtein.tracks.filter(
      (track) => !defaultTrackDefinitions.some((base) => base.id === track.id)
    );
    return [...baseTracks, ...customTracks];
  }, [activeProtein.tracks]);
  const curatedInteractionTrack = useMemo(
    () => detailTracks.find((track) => track.id === "interactions") ?? null,
    [detailTracks]
  );
  const orderedDomains = useMemo(
    () => [...activeProtein.domains].sort((a, b) => a.start - b.start || a.end - b.end || a.name.localeCompare(b.name)),
    [activeProtein.domains]
  );
  const domainLaneLayout = useMemo(
    () =>
      buildDomainLaneLayout(
        orderedDomains.map((domain) => ({
          id: domain.id,
          name: domain.name,
          start: domain.start,
          end: domain.end
        }))
      ),
    [orderedDomains]
  );
  const domainById = useMemo(
    () => new Map(orderedDomains.map((domain) => [domain.id, domain])),
    [orderedDomains]
  );
  const trackOptions = useMemo(() => {
    const byId = new Map<string, { id: string; label: string; color: string }>();
    defaultTrackDefinitions.forEach((track) => byId.set(track.id, track));
    activeProtein.tracks.forEach((track) => {
      byId.set(track.id, {
        id: track.id,
        label: track.label,
        color: track.color
      });
    });
    return Array.from(byId.values());
  }, [activeProtein.tracks]);
  const activeRegistryItem = registryItems.find((item) => item.id === activeProtein.registryId) ?? null;
  const plasmidRegistryItems = useMemo(
    () => registryItems.filter((item) => item.kind === "Plasmid"),
    [registryItems]
  );
  const currentEditableRelatedRegistryIds = useMemo(() => {
    if (!activeRegistryItem?.metadata || typeof activeRegistryItem.metadata !== "object") return [];
    const metadata = activeRegistryItem.metadata;
    if (
      typeof activeProtein.encodedProteinIndex === "number" &&
      Array.isArray(metadata.encodedProteins) &&
      metadata.encodedProteins[activeProtein.encodedProteinIndex]
    ) {
      return readRelatedRegistryIds(
        (metadata.encodedProteins[activeProtein.encodedProteinIndex] as { relatedRegistryIds?: unknown }).relatedRegistryIds
      );
    }
    return readRelatedRegistryIds(metadata.relatedRegistryIds);
  }, [activeProtein.encodedProteinIndex, activeRegistryItem]);
  const relatedEntryMatches = useMemo(
    () =>
      buildRelatedEntryMatches(
        {
          registryId: activeProtein.registryId,
          sourceRegistryIds: activeProtein.sourceRegistryIds,
          relatedRegistryIds: activeProtein.relatedRegistryIds,
          referenceRegistryIds: activeProtein.referenceRegistryIds,
          name: activeProtein.name,
          uniprotId: (activeProtein.uniprotId ?? "").trim().toUpperCase()
        },
        plasmidRegistryItems
      ),
    [
      activeProtein.name,
      activeProtein.referenceRegistryIds,
      activeProtein.registryId,
      activeProtein.relatedRegistryIds,
      activeProtein.sourceRegistryIds,
      activeProtein.uniprotId,
      plasmidRegistryItems
    ]
  );
  const relatedEntryMatchById = useMemo(() => {
    const byId = new Map<number, (typeof relatedEntryMatches.relatedEntries)[number]>();
    [...relatedEntryMatches.relatedEntries, ...relatedEntryMatches.suggestedEntries].forEach((entry) => {
      byId.set(entry.item.id, entry);
    });
    return byId;
  }, [relatedEntryMatches.relatedEntries, relatedEntryMatches.suggestedEntries]);
  const plasmidRegistryItemById = useMemo(() => {
    const byId = new Map<number, RegistryItem>();
    plasmidRegistryItems.forEach((item) => {
      byId.set(item.id, item);
    });
    return byId;
  }, [plasmidRegistryItems]);
  const linkableRelatedEntryOptions = useMemo(
    () =>
      plasmidRegistryItems
        .filter((item) => item.id !== activeProtein.registryId && !activeProtein.sourceRegistryIds.includes(item.id))
        .sort((left, right) => {
          const leftScore = relatedEntryMatchById.get(left.id)?.score ?? 0;
          const rightScore = relatedEntryMatchById.get(right.id)?.score ?? 0;
          return rightScore - leftScore || left.name.localeCompare(right.name) || left.id - right.id;
        }),
    [activeProtein.registryId, activeProtein.sourceRegistryIds, plasmidRegistryItems, relatedEntryMatchById]
  );
  const unlinkedRelatedEntryOptions = useMemo(
    () =>
      linkableRelatedEntryOptions.filter((item) => !currentEditableRelatedRegistryIds.includes(item.id)),
    [currentEditableRelatedRegistryIds, linkableRelatedEntryOptions]
  );
  const scaleTicks = useMemo(() => {
    const length = activeProtein?.length || 1;
    const tickCount = Math.ceil(length / 100);
    return Array.from({ length: tickCount + 1 }, (_, i) => i * 100);
  }, [activeProtein?.length]);
  const relatedEntryPreviewMatch =
    relatedEntryPreviewId != null ? relatedEntryMatchById.get(relatedEntryPreviewId) ?? null : null;
  const relatedEntryPreviewItem =
    relatedEntryPreviewId != null ? plasmidRegistryItemById.get(relatedEntryPreviewId) ?? null : null;
  const relatedEntryPreviewMetadataRows = useMemo(
    () => (relatedEntryPreviewItem ? summarizeRelatedEntryMetadata(relatedEntryPreviewItem) : []),
    [relatedEntryPreviewItem]
  );
  const relatedEntryPreviewTargetProtein = useMemo(
    () =>
      relatedEntryPreviewItem
        ? getRelatedEntryPreviewTargetProtein(relatedEntryPreviewItem, {
            name: activeProtein.name,
            length: activeProtein.length,
            sequenceAA: activeProtein.sequenceAA,
            uniprotId: activeProtein.uniprotId
          })
        : null,
    [
      activeProtein.length,
      activeProtein.name,
      activeProtein.sequenceAA,
      activeProtein.uniprotId,
      relatedEntryPreviewItem
    ]
  );
  const relatedEntryPreviewOrfAnnotation = useMemo(
    () =>
      relatedEntryPreviewPayload && relatedEntryPreviewTargetProtein
        ? inferRelatedEntryOrfAnnotation(relatedEntryPreviewPayload.annotations, relatedEntryPreviewTargetProtein)
        : null,
    [relatedEntryPreviewPayload, relatedEntryPreviewTargetProtein]
  );
  const relatedEntryPreviewAnnotations = useMemo(() => {
    if (!relatedEntryPreviewPayload) return [];
    const highlightedId = relatedEntryPreviewOrfAnnotation?.id ?? null;
    return relatedEntryPreviewPayload.annotations.map((annotation) =>
      highlightedId && annotation.id === highlightedId
        ? {
            ...annotation,
            color: "#0dba76"
          }
        : annotation
    );
  }, [relatedEntryPreviewOrfAnnotation?.id, relatedEntryPreviewPayload]);
  const relatedEntryPreviewSelection = useMemo<SeqVizSelection | undefined>(() => {
    if (!relatedEntryPreviewPayload) return undefined;
    if (!relatedEntryPreviewOrfAnnotation) return undefined;
    const seqLength = relatedEntryPreviewPayload.seq.length;
    if (seqLength <= 0) return undefined;
    const start = Math.max(0, Math.min(seqLength - 1, relatedEntryPreviewOrfAnnotation.start));
    const end = Math.max(start + 1, Math.min(seqLength, relatedEntryPreviewOrfAnnotation.end));
    if (end <= start) return undefined;
    return { start, end };
  }, [relatedEntryPreviewOrfAnnotation, relatedEntryPreviewPayload]);
  const relatedEntryPreviewTargetLabel = relatedEntryPreviewOrfAnnotation?.name || activeProtein.name || "ORF";

  useEffect(() => {
    if (relatedEntryPreviewId == null) return;
    let cancelled = false;
    const cached = relatedEntryPreviewCacheRef.current.get(relatedEntryPreviewId);
    if (cached !== undefined) {
      setRelatedEntryPreviewPayload(cached);
      setRelatedEntryPreviewError(cached ? null : "No plasmid map attachment found (.gb/.gbk/.genbank/.ape/.dna).");
      setRelatedEntryPreviewLoading(false);
      return;
    }

    setRelatedEntryPreviewLoading(true);
    setRelatedEntryPreviewError(null);
    setRelatedEntryPreviewPayload(null);

    void (async () => {
      try {
        const attachments = await fetchRegistryAttachments(relatedEntryPreviewId);
        const selectedAttachment = getPlasmidMapAttachment(attachments);
        if (!selectedAttachment) {
          relatedEntryPreviewCacheRef.current.set(relatedEntryPreviewId, null);
          if (!cancelled) {
            setRelatedEntryPreviewPayload(null);
            setRelatedEntryPreviewError("No plasmid map attachment found (.gb/.gbk/.genbank/.ape/.dna).");
          }
          return;
        }
        const payload = await fetchRegistryAttachmentSeqviz(relatedEntryPreviewId, selectedAttachment.id);
        relatedEntryPreviewCacheRef.current.set(relatedEntryPreviewId, payload);
        if (!cancelled) {
          setRelatedEntryPreviewPayload(payload);
          setRelatedEntryPreviewError(null);
        }
      } catch (error) {
        if (!cancelled) {
          setRelatedEntryPreviewPayload(null);
          setRelatedEntryPreviewError(error instanceof Error ? error.message : "Unable to load plasmid map.");
        }
      } finally {
        if (!cancelled) {
          setRelatedEntryPreviewLoading(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [relatedEntryPreviewId]);

  useEffect(() => {
    if (relatedEntryPreviewId == null) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setRelatedEntryPreviewId(null);
      setRelatedEntryPreviewPayload(null);
      setRelatedEntryPreviewLoading(false);
      setRelatedEntryPreviewError(null);
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [relatedEntryPreviewId]);

  const closeAnnotationModal = () => {
    setAnnotationModalMode(null);
    setAnnotationSaveError(null);
    setAnnotationSaveBusy(false);
  };

  const closeRelatedEntryPreview = () => {
    setRelatedEntryPreviewId(null);
    setRelatedEntryPreviewPayload(null);
    setRelatedEntryPreviewLoading(false);
    setRelatedEntryPreviewError(null);
    setRelatedEntryPreviewMode("plasmid");
  };

  const openDomainModal = () => {
    setAnnotationModalMode("domain");
    setAnnotationSaveError(null);
    setDomainNameInput("");
    setDomainStartInput("");
    setDomainEndInput("");
    setDomainColorInput(domainPalette[activeProtein.domains.length % domainPalette.length]);
    setDomainDescriptionInput("");
    setDomainStatusInput("");
  };

  const openTrackModal = (trackId?: string) => {
    const defaultTrackId =
      trackId && trackOptions.some((option) => option.id === trackId)
        ? trackId
        : trackOptions[0]?.id ?? "key-residues";
    const track = trackOptions.find((option) => option.id === defaultTrackId);
    setAnnotationModalMode("track");
    setAnnotationSaveError(null);
    setTrackTypeInput(defaultTrackId);
    setTrackLabelInput("");
    setTrackPositionInput("");
    setTrackColorInput(track?.color ?? "");
    setTrackDescriptionInput("");
  };

  const openConstructModal = () => {
    setAnnotationModalMode("construct");
    setAnnotationSaveError(null);
    setConstructLabelInput("");
    setConstructRangeInput("");
    setConstructSystemInput("");
    setConstructStatusInput("");
    setConstructColorInput("");
  };

  const openRelatedModal = () => {
    setAnnotationModalMode("related");
    setAnnotationSaveError(null);
    setRelatedEntryActionError(null);
    setRelatedRegistrySelectionInput(String(unlinkedRelatedEntryOptions[0]?.id ?? ""));
  };

  const openRelatedEntryPreview = (entryId: number) => {
    setRelatedEntryPreviewId(entryId);
    setRelatedEntryPreviewPayload(null);
    setRelatedEntryPreviewLoading(true);
    setRelatedEntryPreviewError(null);
    setRelatedEntryPreviewMode("plasmid");
  };
  const prepareMetadataDraft = () => {
    if (!activeRegistryItem) {
      return { error: "Unable to locate the source registry item." as const };
    }
    const nextMetadata = { ...((activeRegistryItem.metadata ?? {}) as Record<string, unknown>) };
    const encodedIndex =
      typeof activeProtein.encodedProteinIndex === "number" ? activeProtein.encodedProteinIndex : null;
    let encodedProteinDraft: Record<string, unknown> | null = null;
    if (encodedIndex != null) {
      if (!Array.isArray(nextMetadata.encodedProteins)) {
        return { error: "Encoded protein metadata is missing on this plasmid." as const };
      }
      const encodedProteins = [...(nextMetadata.encodedProteins as Array<Record<string, unknown>>)];
      const currentProtein = encodedProteins[encodedIndex];
      if (!currentProtein || typeof currentProtein !== "object") {
        return { error: "Unable to locate the encoded protein metadata." as const };
      }
      encodedProteinDraft = { ...(currentProtein as Record<string, unknown>) };
      encodedProteins[encodedIndex] = encodedProteinDraft;
      nextMetadata.encodedProteins = encodedProteins;
    }
    const writeTargetField = (field: string, value: unknown) => {
      if (encodedProteinDraft) {
        encodedProteinDraft[field] = value;
      } else {
        nextMetadata[field] = value;
      }
    };
    const readTargetField = (field: string) =>
      encodedProteinDraft ? encodedProteinDraft[field] : nextMetadata[field];
    return { nextMetadata, writeTargetField, readTargetField };
  };

  const persistRelatedRegistryIds = async (nextIds: number[]) => {
    if (activeProtein.canEdit === false) {
      throw new Error("This registry item is read-only for your user.");
    }
    if (!onSaveRegistryMetadata) {
      throw new Error("Saving is unavailable in this view.");
    }
    const draft = prepareMetadataDraft();
    if ("error" in draft) {
      throw new Error(draft.error ?? "Unable to prepare metadata.");
    }
    draft.writeTargetField("relatedRegistryIds", Array.from(new Set(nextIds.filter((id) => id > 0))));
    await onSaveRegistryMetadata(activeProtein.registryId, draft.nextMetadata);
  };

  const handleLinkRelatedEntry = async (registryId: number) => {
    if (!Number.isInteger(registryId) || registryId <= 0) return;
    if (currentEditableRelatedRegistryIds.includes(registryId)) return;
    try {
      setRelatedEntryActionBusyId(registryId);
      setRelatedEntryActionError(null);
      await persistRelatedRegistryIds([...currentEditableRelatedRegistryIds, registryId]);
    } catch (error) {
      setRelatedEntryActionError(error instanceof Error ? error.message : "Unable to link related entry.");
    } finally {
      setRelatedEntryActionBusyId(null);
    }
  };

  const handleUnlinkRelatedEntry = async (registryId: number) => {
    if (!currentEditableRelatedRegistryIds.includes(registryId)) return;
    try {
      setRelatedEntryActionBusyId(registryId);
      setRelatedEntryActionError(null);
      await persistRelatedRegistryIds(currentEditableRelatedRegistryIds.filter((id) => id !== registryId));
    } catch (error) {
      setRelatedEntryActionError(error instanceof Error ? error.message : "Unable to remove related entry.");
    } finally {
      setRelatedEntryActionBusyId(null);
    }
  };

  const handleSaveAnnotation = async () => {
    if (!annotationModalMode) return;
    if (activeProtein.canEdit === false) {
      setAnnotationSaveError("This registry item is read-only for your user.");
      return;
    }
    if (!onSaveRegistryMetadata) {
      setAnnotationSaveError("Saving is unavailable in this view.");
      return;
    }

    try {
      setAnnotationSaveBusy(true);
      setAnnotationSaveError(null);
      if (annotationModalMode === "related") {
        const selectedId = Number(relatedRegistrySelectionInput);
        if (!Number.isInteger(selectedId) || selectedId <= 0) {
          setAnnotationSaveError("Choose a registry entry to link.");
          return;
        }
        await persistRelatedRegistryIds([...currentEditableRelatedRegistryIds, selectedId]);
        closeAnnotationModal();
        return;
      }
      const draft = prepareMetadataDraft();
      if ("error" in draft) {
        setAnnotationSaveError(draft.error ?? "Unable to prepare metadata.");
        return;
      }
      const { nextMetadata, writeTargetField, readTargetField } = draft;

      if (annotationModalMode === "domain") {
        const name = domainNameInput.trim();
        if (!name) {
          setAnnotationSaveError("Domain name is required.");
          return;
        }
        const start = Number(domainStartInput);
        const end = Number(domainEndInput);
        if (!Number.isFinite(start) || !Number.isFinite(end) || start < 1 || end < start) {
          setAnnotationSaveError("Use a valid start/end range.");
          return;
        }
        if (end > activeProtein.length) {
          setAnnotationSaveError(`Domain end must be <= ${activeProtein.length}.`);
          return;
        }

        let baseDomainsInput: DomainInput[] = [];
        const targetDomains = readTargetField("domains");
        if (Array.isArray(targetDomains)) {
          baseDomainsInput = targetDomains as DomainInput[];
        } else if (
          typeof activeProtein.encodedProteinIndex === "number" &&
          Array.isArray(nextMetadata.encodedProteins) &&
          nextMetadata.encodedProteins.length === 1 &&
          Array.isArray(nextMetadata.domains)
        ) {
          baseDomainsInput = nextMetadata.domains as DomainInput[];
        } else if (Array.isArray(nextMetadata.domains)) {
          baseDomainsInput = nextMetadata.domains as DomainInput[];
        } else {
          const fromUniProt = uniprotDomains[(activeProtein.uniprotId ?? "").trim().toUpperCase()];
          if (Array.isArray(fromUniProt)) baseDomainsInput = fromUniProt;
        }

        const normalizedBase = baseDomainsInput.length > 0 ? normalizeDomains(baseDomainsInput, activeProtein.length) : [];
        const nextId = uniqueSlugId(
          normalizedBase.map((domain) => domain.id),
          name,
          "domain"
        );
        const nextDomains: DomainInput[] = [
          ...normalizedBase.map((domain) => ({
            id: domain.id,
            name: domain.name,
            start: domain.start,
            end: domain.end,
            color: domain.color,
            description: domain.description
          })),
          {
            id: nextId,
            name,
            start: Math.floor(start),
            end: Math.floor(end),
            color: domainColorInput.trim() || domainPalette[normalizedBase.length % domainPalette.length],
            description: domainDescriptionInput.trim() || undefined,
            status: domainStatusInput.trim() || undefined
          }
        ];
        nextDomains.sort((a, b) => {
          const aStart = Number(a.start ?? 0);
          const bStart = Number(b.start ?? 0);
          const aEnd = Number(a.end ?? 0);
          const bEnd = Number(b.end ?? 0);
          return aStart - bStart || aEnd - bEnd || String(a.name ?? "").localeCompare(String(b.name ?? ""));
        });
        writeTargetField("domains", nextDomains);
      }

      if (annotationModalMode === "track") {
        const label = trackLabelInput.trim();
        if (!label) {
          setAnnotationSaveError("Track item label is required.");
          return;
        }
        const position = Number(trackPositionInput);
        if (!Number.isFinite(position) || position < 1 || position > activeProtein.length) {
          setAnnotationSaveError(`Track position must be between 1 and ${activeProtein.length}.`);
          return;
        }

        const baseTracks: TrackInput[] = activeProtein.tracks.map((track) => ({
          id: track.id,
          label: track.label,
          color: track.color,
          items: track.items.map((item) => ({
            id: item.id,
            position: item.position,
            label: item.label,
            color: item.color,
            description: item.description
          }))
        }));
        const option = trackOptions.find((item) => item.id === trackTypeInput);
        const trackIndex = baseTracks.findIndex((track) => track.id === trackTypeInput);
        if (trackIndex < 0) {
          baseTracks.push({
            id: trackTypeInput,
            label: option?.label ?? trackTypeInput,
            color: option?.color ?? trackPalette[baseTracks.length % trackPalette.length],
            items: []
          });
        }
        const resolvedTrackIndex = baseTracks.findIndex((track) => track.id === trackTypeInput);
        const targetTrack = baseTracks[resolvedTrackIndex];
        if (!targetTrack) {
          setAnnotationSaveError("Unable to resolve the selected track.");
          return;
        }
        const existingItemIds = (targetTrack.items ?? [])
          .map((item) => item.id ?? "")
          .filter(Boolean);
        const itemId = uniqueSlugId(existingItemIds, label, "item");
        const nextItems: TrackItemInput[] = [
          ...(targetTrack.items ?? []),
          {
            id: itemId,
            position: Math.floor(position),
            label,
            color: trackColorInput.trim() || targetTrack.color || option?.color,
            description: trackDescriptionInput.trim() || undefined
          }
        ];
        baseTracks[resolvedTrackIndex] = { ...targetTrack, items: nextItems };
        writeTargetField("tracks", baseTracks);
        setTrackVisibility((prev) => ({ ...prev, [trackTypeInput]: true }));
      }

      if (annotationModalMode === "construct") {
        const label = constructLabelInput.trim();
        if (!label) {
          setAnnotationSaveError("Construct label is required.");
          return;
        }
        const baseConstructs: ConstructInput[] = activeProtein.constructs.map((construct) => ({
          id: construct.id,
          label: construct.label,
          range: construct.range,
          system: construct.system,
          status: construct.status,
          color: construct.color
        }));
        const nextId = uniqueSlugId(
          baseConstructs.map((construct) => construct.id ?? "").filter(Boolean),
          label,
          "construct"
        );
        baseConstructs.push({
          id: nextId,
          label,
          range: constructRangeInput.trim() || undefined,
          system: constructSystemInput.trim() || undefined,
          status: constructStatusInput.trim() || undefined,
          color: constructColorInput.trim() || constructPalette[baseConstructs.length % constructPalette.length]
        });
        writeTargetField("constructs", baseConstructs);
      }

      await onSaveRegistryMetadata(activeProtein.registryId, nextMetadata);
      closeAnnotationModal();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save annotation.";
      setAnnotationSaveError(message);
    } finally {
      setAnnotationSaveBusy(false);
    }
  };

  const handleDeleteDomain = async (domainId: string) => {
    if (activeProtein.canEdit === false || !onSaveRegistryMetadata) return;
    const confirmed = window.confirm("Delete this region annotation?");
    if (!confirmed) return;
    try {
      const draft = prepareMetadataDraft();
      if ("error" in draft) {
        setAnnotationSaveError(draft.error ?? "Unable to prepare metadata.");
        return;
      }
      const { nextMetadata, writeTargetField } = draft;
      const nextDomains = activeProtein.domains
        .filter((domain) => domain.id !== domainId)
        .map((domain) => ({
          id: domain.id,
          name: domain.name,
          start: domain.start,
          end: domain.end,
          color: domain.color,
          description: domain.description,
          status: domain.status
        }));
      writeTargetField("domains", nextDomains);
      await onSaveRegistryMetadata(activeProtein.registryId, nextMetadata);
      if (selectedDomainId === domainId) {
        setSelectedDomainId(nextDomains[0]?.id ?? "");
        setIsDomainFocusMode(false);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to delete region.";
      setAnnotationSaveError(message);
    }
  };

  const handleDeleteTrackItem = async (trackId: string, itemId: string) => {
    if (activeProtein.canEdit === false || !onSaveRegistryMetadata) return;
    const confirmed = window.confirm("Delete this track item?");
    if (!confirmed) return;
    try {
      const draft = prepareMetadataDraft();
      if ("error" in draft) {
        setAnnotationSaveError(draft.error ?? "Unable to prepare metadata.");
        return;
      }
      const { nextMetadata, writeTargetField } = draft;
      const nextTracks: TrackInput[] = activeProtein.tracks
        .map((track) => ({
          id: track.id,
          label: track.label,
          color: track.color,
          items: track.items
            .filter((item) => !(track.id === trackId && item.id === itemId))
            .map((item) => ({
              id: item.id,
              position: item.position,
              label: item.label,
              color: item.color,
              description: item.description
            }))
        }))
        .filter((track) => (track.items?.length ?? 0) > 0);
      writeTargetField("tracks", nextTracks);
      await onSaveRegistryMetadata(activeProtein.registryId, nextMetadata);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to delete track item.";
      setAnnotationSaveError(message);
    }
  };

  const handleDeleteTrack = async (trackId: string) => {
    if (activeProtein.canEdit === false || !onSaveRegistryMetadata) return;
    const confirmed = window.confirm("Delete this track and all of its items?");
    if (!confirmed) return;
    try {
      const draft = prepareMetadataDraft();
      if ("error" in draft) {
        setAnnotationSaveError(draft.error ?? "Unable to prepare metadata.");
        return;
      }
      const { nextMetadata, writeTargetField } = draft;
      const nextTracks: TrackInput[] = activeProtein.tracks
        .filter((track) => track.id !== trackId)
        .map((track) => ({
          id: track.id,
          label: track.label,
          color: track.color,
          items: track.items.map((item) => ({
            id: item.id,
            position: item.position,
            label: item.label,
            color: item.color,
            description: item.description
          }))
        }));
      writeTargetField("tracks", nextTracks);
      await onSaveRegistryMetadata(activeProtein.registryId, nextMetadata);
      setTrackVisibility((prev) => ({ ...prev, [trackId]: false }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to delete track.";
      setAnnotationSaveError(message);
    }
  };

  const handleDeleteConstruct = async (constructId: string) => {
    if (activeProtein.canEdit === false || !onSaveRegistryMetadata) return;
    const confirmed = window.confirm("Delete this construct annotation?");
    if (!confirmed) return;
    try {
      const draft = prepareMetadataDraft();
      if ("error" in draft) {
        setAnnotationSaveError(draft.error ?? "Unable to prepare metadata.");
        return;
      }
      const { nextMetadata, writeTargetField } = draft;
      const nextConstructs: ConstructInput[] = activeProtein.constructs
        .filter((construct) => construct.id !== constructId)
        .map((construct) => ({
          id: construct.id,
          label: construct.label,
          range: construct.range,
          system: construct.system,
          status: construct.status,
          color: construct.color
        }));
      writeTargetField("constructs", nextConstructs);
      await onSaveRegistryMetadata(activeProtein.registryId, nextMetadata);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to delete construct.";
      setAnnotationSaveError(message);
    }
  };
  const sequenceRows = useMemo(() => {
    const sequence = normalizeSequence(activeProtein?.sequenceAA);
    if (!sequence) return [];
    const chunkLength = sequenceCharsPerRow;
    const rows: Array<{ start: number; segments: Array<{ text: string; highlighted: boolean }> }> = [];
    for (let offset = 0; offset < sequence.length; offset += chunkLength) {
      const chunk = sequence.slice(offset, offset + chunkLength);
      const rowStart = offset + 1;
      const segments: Array<{ text: string; highlighted: boolean }> = [];
      let cursor = 0;
      while (cursor < chunk.length) {
        const globalPos = rowStart + cursor;
        const highlighted = Boolean(
          focusedDomain && globalPos >= focusedDomain.start && globalPos <= focusedDomain.end
        );
        let next = cursor + 1;
        while (next < chunk.length) {
          const nextGlobalPos = rowStart + next;
          const nextHighlighted = Boolean(
            focusedDomain && nextGlobalPos >= focusedDomain.start && nextGlobalPos <= focusedDomain.end
          );
          if (nextHighlighted !== highlighted) break;
          next += 1;
        }
        segments.push({ text: chunk.slice(cursor, next), highlighted });
        cursor = next;
      }
      rows.push({ start: rowStart, segments });
    }
    return rows;
  }, [focusedDomain, activeProtein?.sequenceAA, sequenceCharsPerRow]);

  const toggleTrack = (trackId: string) => {
    setTrackVisibility((prev) => ({ ...prev, [trackId]: !prev[trackId] }));
  };

  const selectDomain = (domainId: string) => {
    if (domainId === selectedDomainId && isDomainFocusMode) {
      setIsDomainFocusMode(false);
      return;
    }
    setSelectedDomainId(domainId);
    setIsDomainFocusMode(true);
  };

  useEffect(() => {
    const refreshCharsPerRow = () => {
      const viewport = sequenceViewportRef.current;
      if (!viewport) return;
      const style = window.getComputedStyle(viewport);
      const horizontalPadding = parsePx(style.paddingLeft) + parsePx(style.paddingRight);
      const measuredColumnWidth = sequenceTextColumnRef.current?.getBoundingClientRect().width ?? 0;
      // Fallback: 56px index column + 12px grid gap + reserve for scrollbar/padding variability.
      const fallbackTextWidth = viewport.clientWidth - horizontalPadding - 56 - 12 - 16;
      const textWidthPx = Math.max(80, measuredColumnWidth || fallbackTextWidth);
      const glyphWidthPx = measureMonospaceGlyphWidth(viewport);
      // Keep extra safety margin so lines do not spill in tighter live/browser-specific layouts.
      const next = Math.max(20, Math.floor(textWidthPx / glyphWidthPx) - 3);
      setSequenceCharsPerRow((prev) => (prev === next ? prev : next));
    };
    const refreshAndClamp = () => {
      refreshCharsPerRow();
      const viewport = sequenceViewportRef.current;
      if (!viewport) return;
      if (viewport.scrollWidth > viewport.clientWidth + 1) {
        setSequenceCharsPerRow((prev) => Math.max(20, prev - 2));
      }
    };

    refreshAndClamp();
    const animationFrame = window.requestAnimationFrame(refreshAndClamp);
    const retryTimers = [0, 80, 180, 420, 1000, 1800].map((delayMs) => window.setTimeout(refreshAndClamp, delayMs));
    window.addEventListener("resize", refreshAndClamp);
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(refreshAndClamp) : null;
    if (observer && sequenceViewportRef.current) {
      observer.observe(sequenceViewportRef.current);
    }
    if (observer && sequenceTextColumnRef.current) {
      observer.observe(sequenceTextColumnRef.current);
    }
    const fontSet = typeof document !== "undefined" ? (document.fonts as FontFaceSet | undefined) : undefined;
    const onFontsLoaded = () => refreshAndClamp();
    fontSet?.addEventListener?.("loadingdone", onFontsLoaded);
    void fontSet?.ready.then(() => refreshAndClamp()).catch(() => {});

    return () => {
      window.cancelAnimationFrame(animationFrame);
      retryTimers.forEach((timer) => window.clearTimeout(timer));
      window.removeEventListener("resize", refreshAndClamp);
      observer?.disconnect();
      fontSet?.removeEventListener?.("loadingdone", onFontsLoaded);
    };
  }, [activeProtein.id, isDomainMapPanelOpen, isInteractionsPanelOpen, isStructurePanelOpen, molstarExpanded]);

  useEffect(() => {
    if (proteins.length === 0) return;
    if (!activeProtein.domains.find((domain) => domain.id === selectedDomainId)) {
      setSelectedDomainId(activeProtein.domains[0]?.id ?? "");
      setIsDomainFocusMode(false);
    }
  }, [activeProtein, proteins.length, selectedDomainId]);

  useEffect(() => {
    if (!onActiveRegistryIdChange || proteins.length === 0) return;
    if (activeRegistryId == null) return;
    if (
      proteins.some((protein) => protein.sourceRegistryIds.includes(activeRegistryId) || protein.registryId === activeRegistryId)
    ) {
      return;
    }
    onActiveRegistryIdChange(null);
  }, [activeRegistryId, onActiveRegistryIdChange, proteins]);

  useEffect(() => {
    if (!onActiveProteinIdChange || proteins.length === 0) return;
    if (activeProteinId == null) return;
    if (activeProteinId != null && proteins.some((protein) => protein.id === activeProteinId)) return;
    onActiveProteinIdChange(null);
  }, [activeProteinId, onActiveProteinIdChange, proteins]);

  useEffect(() => {
    const availableStructures = activeProtein.structures;
    if (availableStructures.length === 0) {
      if (selectedStructureKey) setSelectedStructureKey("");
      return;
    }
    if (availableStructures.some((structure) => structure.key === selectedStructureKey)) return;
    const preferredStructure = pickDefaultStructure(availableStructures);
    setSelectedStructureKey(preferredStructure?.key ?? "");
  }, [activeProtein.id, activeProtein.structures, selectedStructureKey]);

  useEffect(() => {
    if (annotationModalMode !== "track") return;
    if (trackColorInput.trim()) return;
    const option = trackOptions.find((item) => item.id === trackTypeInput);
    if (option?.color) {
      setTrackColorInput(option.color);
    }
  }, [annotationModalMode, trackTypeInput, trackOptions, trackColorInput]);

  useEffect(() => {
    const uniprotId = (activeProtein.uniprotId ?? "").trim().toUpperCase();
    if (!uniprotId) {
      setPredictomesResponse(null);
      setPredictomesError(null);
      setPredictomesLoading(false);
      setPredictomesDisplayCount(10);
      setSelectedPredictomesRowId(null);
      setHoveredPredictomesPartnerId(null);
      setHoveredPredictomesPartnerPreviewPosition(null);
      setPredictomesArtifacts(null);
      setPredictomesArtifactsError(null);
      setPredictomesArtifactsLoading(false);
      setSelectedPredictomesModelId(null);
      return;
    }
    let cancelled = false;
    setPredictomesLoading(true);
    setPredictomesError(null);
    setPredictomesResponse(null);
    void fetchPredictomesPartners(uniprotId, { limit: predictomesDisplayCount })
      .then((response) => {
        if (cancelled) return;
        setPredictomesResponse(response);
      })
      .catch((error) => {
        if (cancelled) return;
        setPredictomesResponse(null);
        setPredictomesError(error instanceof Error ? error.message : "Unable to load Predictomes partners.");
      })
      .finally(() => {
        if (!cancelled) {
          setPredictomesLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [activeProtein.uniprotId, predictomesDisplayCount]);

  useEffect(() => {
    setPredictomesDisplayCount(10);
    setSelectedPredictomesRowId(null);
    setHoveredPredictomesPartnerId(null);
    setHoveredPredictomesPartnerPreviewPosition(null);
    setHoveredPredictomesModelRef(null);
    setHoveredPredictomesPreviewPosition(null);
    setPredictomesArtifacts(null);
    setPredictomesArtifactsError(null);
    setPredictomesArtifactsLoading(false);
    setSelectedPredictomesModelId(null);
    setPredictomesModelLoading(false);
    setPredictomesModelError(null);
    setPredictomesModelObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
  }, [activeProtein.id]);

  useEffect(() => {
    if (!selectedPredictomesRowId) {
      setHoveredPredictomesModelRef(null);
      setHoveredPredictomesPreviewPosition(null);
      setPredictomesArtifacts(null);
      setPredictomesArtifactsError(null);
      setPredictomesArtifactsLoading(false);
      setSelectedPredictomesModelId(null);
      return;
    }
    let cancelled = false;
    setPredictomesArtifactsLoading(true);
    setPredictomesArtifactsError(null);
    void fetchPredictomesArtifacts(selectedPredictomesRowId)
      .then((response) => {
        if (cancelled) return;
        setPredictomesArtifacts(response);
        const defaultModel = response.models[0]?.modelId ?? null;
        setSelectedPredictomesModelId((current) =>
          current && response.models.some((model) => model.modelId === current) ? current : defaultModel
        );
      })
      .catch((error) => {
        if (cancelled) return;
        setPredictomesArtifacts(null);
        setPredictomesArtifactsError(error instanceof Error ? error.message : "Unable to load Predictomes artifacts.");
      })
      .finally(() => {
        if (!cancelled) setPredictomesArtifactsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPredictomesRowId]);

  useEffect(() => {
    if (!selectedPredictomesModel || !selectedPredictomesArtifacts?.summaryId || !selectedPredictomesModel.modelUrl) {
      setPredictomesModelLoading(false);
      setPredictomesModelError(null);
      setPredictomesModelObjectUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      return;
    }
    let cancelled = false;
    setPredictomesModelLoading(true);
    setPredictomesModelError(null);
    void fetchPredictomesModelPdb(selectedPredictomesArtifacts.summaryId, selectedPredictomesModel.modelId)
      .then((pdbText) => {
        if (cancelled) return;
        const blobUrl = URL.createObjectURL(new Blob([pdbText], { type: "chemical/x-pdb" }));
        setPredictomesModelObjectUrl((current) => {
          if (current) URL.revokeObjectURL(current);
          return blobUrl;
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setPredictomesModelObjectUrl((current) => {
          if (current) URL.revokeObjectURL(current);
          return null;
        });
        setPredictomesModelError(error instanceof Error ? error.message : "Unable to load Predictomes model.");
      })
      .finally(() => {
        if (!cancelled) {
          setPredictomesModelLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedPredictomesArtifacts?.summaryId, selectedPredictomesModel?.modelId, selectedPredictomesModel?.modelUrl]);

  useEffect(() => {
    if (!selectedPredictomesModelId) return;
    setIsInteractionsPanelOpen(true);
    structurePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedPredictomesModelId]);

  useEffect(() => {
    let cancelled = false;
    setCuratedLoading(true);
    setCuratedError(null);
    void fetchCuratedInteractions(activeProtein.registryId)
      .then((response) => {
        if (cancelled) return;
        setCuratedSets(response.sets);
        setSelectedCuratedSetId((current) =>
          current && response.sets.some((set) => set.id === current) ? current : response.sets[0]?.id ?? null
        );
      })
      .catch((error) => {
        if (cancelled) return;
        setCuratedSets([]);
        setSelectedCuratedSetId(null);
        setCuratedError(error instanceof Error ? error.message : "Unable to load curated interaction uploads.");
      })
      .finally(() => {
        if (!cancelled) setCuratedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [activeProtein.registryId]);

  useEffect(() => {
    setSelectedCuratedModelId(null);
    setHoveredCuratedModelId(null);
    setHoveredCuratedPreviewPosition(null);
    setCuratedPaeObjectUrls((current) => {
      Object.values(current).forEach((url) => URL.revokeObjectURL(url));
      return {};
    });
    setCuratedModelLoading(false);
    setCuratedModelError(null);
    setCuratedModelObjectUrl((current) => {
      if (current) URL.revokeObjectURL(current);
      return null;
    });
  }, [selectedCuratedSetId, activeProtein.id]);

  useEffect(() => {
    if (!selectedCuratedSet?.models.length) {
      setCuratedPaeObjectUrls((current) => {
        Object.values(current).forEach((url) => URL.revokeObjectURL(url));
        return {};
      });
      return;
    }
    let cancelled = false;
    setCuratedPaeObjectUrls((current) => {
      Object.values(current).forEach((url) => URL.revokeObjectURL(url));
      return {};
    });
    void Promise.all(
      selectedCuratedSet.models.map(async (model) => {
        try {
          const blob = await fetchCuratedInteractionModelPae(model.id);
          return [model.id, URL.createObjectURL(blob)] as const;
        } catch {
          return [model.id, ""] as const;
        }
      })
    ).then((entries) => {
      if (cancelled) {
        entries.forEach(([, url]) => {
          if (url) URL.revokeObjectURL(url);
        });
        return;
      }
      const next: Record<number, string> = {};
      entries.forEach(([modelId, url]) => {
        if (url) next[modelId] = url;
      });
      setCuratedPaeObjectUrls(next);
    });
    return () => {
      cancelled = true;
    };
  }, [selectedCuratedSet]);

  useEffect(() => {
    if (!selectedCuratedModel) {
      setCuratedModelLoading(false);
      setCuratedModelError(null);
      setCuratedModelObjectUrl((current) => {
        if (current) URL.revokeObjectURL(current);
        return null;
      });
      return;
    }
    let cancelled = false;
    setCuratedModelLoading(true);
    setCuratedModelError(null);
    void fetchCuratedInteractionModelStructure(selectedCuratedModel.id)
      .then((structureText) => {
        if (cancelled) return;
        const blobUrl = URL.createObjectURL(
          new Blob([structureText], {
            type: selectedCuratedModel.structureFormat === "mmcif" ? "chemical/x-mmcif" : "chemical/x-pdb"
          })
        );
        setCuratedModelObjectUrl((current) => {
          if (current) URL.revokeObjectURL(current);
          return blobUrl;
        });
      })
      .catch((error) => {
        if (cancelled) return;
        setCuratedModelObjectUrl((current) => {
          if (current) URL.revokeObjectURL(current);
          return null;
        });
        setCuratedModelError(error instanceof Error ? error.message : "Unable to load curated interaction model.");
      })
      .finally(() => {
        if (!cancelled) setCuratedModelLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedCuratedModel?.id, selectedCuratedModel?.structureFormat]);

  useEffect(() => {
    if (!selectedCuratedModelId) return;
    setIsInteractionsPanelOpen(true);
    structurePanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [selectedCuratedModelId]);

  useEffect(() => {
    const nextCollapsed: Record<string, boolean> = {};
    detailTracks.forEach((section) => {
      nextCollapsed[section.id] = true;
    });
    setCollapsedDetailSections(nextCollapsed);
    setIsConstructCoverageCollapsed(true);
  }, [activeProtein.id]);

  const predictomesPartners = predictomesResponse?.partners ?? [];
  const selectedPredictomesPartner =
    selectedPredictomesRowId != null
      ? predictomesPartners.find((partner) => partner.rowId === selectedPredictomesRowId) ?? null
      : null;
  const predictomesStableRankByRowId = useMemo(
    () => new Map(predictomesPartners.map((partner, index) => [partner.rowId, index + 1])),
    [predictomesPartners]
  );
  const sortedPredictomesPartners = useMemo(() => {
    const rows = [...predictomesPartners];
    const direction = predictomesSort.direction === "asc" ? 1 : -1;
    const readNumber = (value: number | null | undefined, fallback: number) =>
      typeof value === "number" && Number.isFinite(value) ? value : fallback;
    rows.sort((left, right) => {
      const leftArtifacts = selectedPredictomesRowId === left.rowId ? selectedPredictomesArtifacts : null;
      const rightArtifacts = selectedPredictomesRowId === right.rowId ? selectedPredictomesArtifacts : null;
      let compare = 0;
      switch (predictomesSort.key) {
        case "rank":
          compare =
            readNumber(predictomesStableRankByRowId.get(left.rowId), Number.POSITIVE_INFINITY) -
            readNumber(predictomesStableRankByRowId.get(right.rowId), Number.POSITIVE_INFINITY);
          break;
        case "partner":
          compare = left.partnerUniprotId.localeCompare(right.partnerUniprotId);
          break;
        case "spoc":
          compare =
            readNumber(left.spocScore ?? left.score, Number.NEGATIVE_INFINITY) -
            readNumber(right.spocScore ?? right.score, Number.NEGATIVE_INFINITY);
          break;
        case "fdr":
          compare = readNumber(left.fdrPercent, Number.POSITIVE_INFINITY) - readNumber(right.fdrPercent, Number.POSITIVE_INFINITY);
          break;
        case "models":
          compare =
            readNumber(leftArtifacts?.models.length, Number.NEGATIVE_INFINITY) -
            readNumber(rightArtifacts?.models.length, Number.NEGATIVE_INFINITY);
          break;
      }
      if (compare !== 0) return compare * direction;
      return left.partnerUniprotId.localeCompare(right.partnerUniprotId);
    });
    return rows;
  }, [
    predictomesPartners,
    predictomesSort.direction,
    predictomesSort.key,
    predictomesStableRankByRowId,
    selectedPredictomesArtifacts,
    selectedPredictomesRowId
  ]);
  const visiblePredictomesPartners = sortedPredictomesPartners;

  if (!hasActiveProteinSelection) {
    return (
      <aside className="registry universe-shell flex h-full min-h-0 w-full flex-col text-[var(--ink)]">
        <div className="notebook-splash">
          <div className="notebook-splash-icon" aria-hidden="true">
            <Database size={22} />
          </div>
          <h2>The Universe</h2>
          <p>
            Select a protein from the Universe workspace sidebar to inspect domains, structures, sequence, and related
            annotations.
          </p>
          <p className="notebook-splash-meta">
            {proteins.length === 0
              ? "No protein preparations with sequence or UniProt metadata are available yet."
              : `${proteins.length} ${proteins.length === 1 ? "protein is" : "proteins are"} available in the sidebar.`}
          </p>
        </div>
      </aside>
    );
  }

  const mapReferenceLength = activeProtein.length || 1;
  const mapResidueOffset = 0;
  const activeLeft = focusedDomain ? ((focusedDomain.start + mapResidueOffset) / mapReferenceLength) * 100 : 0;
  const activeWidth = focusedDomain ? ((focusedDomain.end - focusedDomain.start + 1) / mapReferenceLength) * 100 : 0;
  const mapDomains = orderedDomains;
  const mappedConstructs = activeProtein.constructs
    .map((construct) => {
      const parsedRange = parseConstructRange(construct.range, activeProtein.length || 1);
      if (!parsedRange) return null;
      return {
        ...construct,
        start: parsedRange.start,
        end: parsedRange.end
      };
    })
    .filter(Boolean) as Array<UniverseConstruct & { start: number; end: number }>;
  const molstarDomainColorRanges = mapDomains.map((domain) => ({
    start: domain.start,
    end: domain.end,
    color: domain.color
  }));
  const domainLaneCount = Math.max(domainLaneLayout.lanes.length, 1);
  const visibleTracks = activeProtein.tracks.filter((track) => trackVisibility[track.id] ?? true);

  const domainTopPx = 40;
  const domainHeightPx = 21;
  const domainLaneGapPx = 6;
  const domainBlockHeightPx = domainLaneCount * domainHeightPx + (domainLaneCount - 1) * domainLaneGapPx;
  const hasVisibleTracks = visibleTracks.length > 0;
  const tracksTopPx = domainTopPx + domainBlockHeightPx + (hasVisibleTracks ? 14 : 0);
  const tracksBottomPx = hasVisibleTracks ? tracksTopPx + visibleTracks.length * 24 : domainTopPx + domainBlockHeightPx;
  const hasConstructLanes = mappedConstructs.length > 0;
  const constructLaneHeightPx = 20;
  const constructLaneGapPx = 6;
  const constructsTopPx = tracksBottomPx + (hasConstructLanes ? 14 : 0);
  const constructsBlockHeightPx = hasConstructLanes
    ? mappedConstructs.length * constructLaneHeightPx + (mappedConstructs.length - 1) * constructLaneGapPx
    : 0;
  const activeDomainRowIndex = Math.max(
    0,
    focusedDomain ? (domainLaneLayout.laneIndexByDomainId[focusedDomain.id] ?? 0) : 0
  );
  const activeOverlayTopPx = domainTopPx + activeDomainRowIndex * (domainHeightPx + domainLaneGapPx);
  const activeOverlayHeightPx = domainHeightPx;
  const mapHeightPx = hasConstructLanes
    ? Math.max(176, constructsTopPx + constructsBlockHeightPx + 12)
    : hasVisibleTracks
      ? Math.max(176, tracksTopPx + visibleTracks.length * 24 + 12)
      : Math.max(176, domainTopPx + domainBlockHeightPx + 10);
  const userInputPreCleavageStats = activeProtein.userInputStats.filter((stat) => stat.label.includes("(Pre-cleavage)"));
  const userInputPostCleavageStats = activeProtein.userInputStats.filter((stat) => stat.label.includes("(Post-cleavage)"));
  const userInputOtherStats = activeProtein.userInputStats.filter(
    (stat) => !stat.label.includes("(Pre-cleavage)") && !stat.label.includes("(Post-cleavage)")
  );
  const hasUserInputCleavageSections = userInputPreCleavageStats.length > 0 || userInputPostCleavageStats.length > 0;
  const selectedInteractionModelKind = selectedCuratedModel ? "curated" : selectedPredictomesModel ? "predictomes" : null;
  const selectedInteractionModel = selectedCuratedModel ?? selectedPredictomesModel ?? null;
  const selectedInteractionPaeUrl =
    (selectedCuratedModel ? curatedPaeObjectUrls[selectedCuratedModel.id] : null) ??
    selectedPredictomesModel?.paeUrl ??
    null;
  const structureSourceLabel = selectedCuratedModel
    ? `Curated AF3 ${selectedCuratedModel.displayLabel}`
    : selectedPredictomesModel
      ? `Predictomes ${selectedPredictomesModel.modelId.toUpperCase()}`
      : formatStructureSourceLabel(activeStructure);
  const molstarViewerHeight = molstarExpanded ? "min(78vh, 920px)" : 380;
  const canEditActiveProtein = activeProtein.canEdit !== false && Boolean(onSaveRegistryMetadata);
  const showAlphaFoldConfidenceLine =
    effectiveStructureSource?.type === "alphafold" && molstarColorMode === "alphafold";
  const curatedInteractionItems = curatedInteractionTrack?.items ?? [];
  const displayedPredictomesPaeModel = hoveredPredictomesModel ?? selectedPredictomesModel;
  const displayedPredictomesPaePartner =
    hoveredPredictomesModelRef != null
      ? predictomesPartners.find((partner) => partner.rowId === hoveredPredictomesModelRef.rowId) ?? null
      : selectedPredictomesPartner;
  const hoveredPredictomesPartnerSummary =
    hoveredPredictomesPartnerId
      ? predictomesPartners.find((partner) => partner.partnerUniprotId === hoveredPredictomesPartnerId) ?? null
      : null;
  const activePredictomesUniProtId = (activeProtein.uniprotId ?? "").trim().toUpperCase();
  const isInteractionFocusMode = Boolean(selectedInteractionModel);
  const togglePredictomesSort = (key: PredictomesSortKey) => {
    setPredictomesSort((current) =>
      current.key === key
        ? { key, direction: current.direction === "asc" ? "desc" : "asc" }
        : { key, direction: key === "partner" ? "asc" : key === "models" ? "desc" : "asc" }
    );
  };
  const toggleDetailSection = (sectionId: string) => {
    setCollapsedDetailSections((current) => ({
      ...current,
      [sectionId]: !current[sectionId]
    }));
  };
  const scrollToInteractionsPanel = () => {
    interactionsPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const closeCuratedUploadModal = (force = false) => {
    if (curatedUploadBusy && !force) return;
    setCuratedUploadOpen(false);
    setCuratedUploadError(null);
    setCuratedUploadProgressPercent(null);
    setCuratedUploadFiles([]);
    setCuratedUploadRelativePaths([]);
    setCuratedUploadSkippedCount(0);
  };
  const openCuratedUploadModal = () => {
    setIsInteractionsPanelOpen(true);
    setCuratedUploadOpen(true);
    setCuratedUploadSourceType("folder");
    setCuratedUploadError(null);
    setCuratedUploadProgressPercent(null);
    setCuratedUploadFiles([]);
    setCuratedUploadRelativePaths([]);
    setCuratedUploadSkippedCount(0);
    setCuratedUploadLabel(activeProtein.name);
    setCuratedUploadNotes("");
  };
  const handleCuratedFilesSelected = (files: FileList | null, mode: "folder" | "zip") => {
    const fileList = Array.from(files ?? []);
    setCuratedUploadSourceType(mode);
    if (mode === "folder") {
      const filtered = filterCuratedAf3UploadFiles(fileList);
      setCuratedUploadFiles(filtered.keptFiles);
      setCuratedUploadRelativePaths(filtered.keptRelativePaths);
      setCuratedUploadSkippedCount(filtered.skippedCount);
    } else {
      setCuratedUploadFiles(fileList);
      setCuratedUploadRelativePaths(
        fileList.map((file) => (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name)
      );
      setCuratedUploadSkippedCount(0);
    }
    setCuratedUploadError(null);
  };
  const handleSelectCuratedModel = (modelId: number) => {
    setSelectedPredictomesModelId(null);
    setSelectedPredictomesRowId(null);
    setInteractionPanelTab("curated");
    setIsInteractionsPanelOpen(true);
    setSelectedCuratedModelId(modelId);
  };
  const handleSelectPredictomesModel = (rowId: string, modelId: string) => {
    setSelectedCuratedModelId(null);
    setSelectedPredictomesRowId(rowId);
    setSelectedPredictomesModelId(modelId);
    setInteractionPanelTab("predictomes");
    setIsInteractionsPanelOpen(true);
  };
  const handleSubmitCuratedUpload = async () => {
    if (curatedUploadBusy) return;
    if (curatedUploadFiles.length === 0) {
      setCuratedUploadError(curatedUploadSourceType === "zip" ? "Choose an AlphaFold 3 zip file." : "Choose an AlphaFold 3 folder.");
      return;
    }
    try {
      setCuratedUploadBusy(true);
      setCuratedUploadError(null);
      setCuratedUploadProgressPercent(null);
      const response = await uploadCuratedInteractionSet({
        targetRegistryId: activeProtein.registryId,
        sourceType: curatedUploadSourceType,
        files: curatedUploadFiles,
        relativePaths: curatedUploadRelativePaths,
        label: curatedUploadLabel,
        notes: curatedUploadNotes,
        onUploadProgress: (progress) => setCuratedUploadProgressPercent(progress.percent)
      });
      const curatedResponse = await fetchCuratedInteractions(activeProtein.registryId);
      setCuratedSets(curatedResponse.sets);
      setSelectedCuratedSetId(response.setId);
      setSelectedCuratedModelId(null);
      setInteractionPanelTab("curated");
      setCuratedUploadBusy(false);
      closeCuratedUploadModal(true);
      window.setTimeout(() => scrollToInteractionsPanel(), 40);
    } catch (error) {
      setCuratedUploadError(error instanceof Error ? error.message : "Unable to import curated AlphaFold 3 prediction.");
    } finally {
      setCuratedUploadBusy(false);
    }
  };

  return (
    <aside className="registry universe-shell flex h-full min-h-0 w-full flex-col text-[var(--ink)]">
      <div className="universe-layout grid gap-5 lg:grid-cols-[270px_minmax(0,1fr)]">
        <aside className="space-y-5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Protein</div>
            <div className="mt-1 text-sm font-medium">{activeProtein.name} ({activeProtein.length} aa)</div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              <span>Regions</span>
              <button
                className="text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={openDomainModal}
                disabled={!canEditActiveProtein}
                title={canEditActiveProtein ? "Add region annotation" : "Read-only registry item"}
              >
                Add
              </button>
            </div>
            <div
              className={`mt-3 space-y-2 ${orderedDomains.length > 5 ? "max-h-64 overflow-y-auto pr-1" : ""}`}
            >
              {orderedDomains.map((domain) => (
                <div key={domain.id} className="flex items-center gap-1">
                  <button
                    data-domain-id={domain.id}
                    data-domain-source="sidebar"
                    onClick={() => selectDomain(domain.id)}
                    className={`flex min-w-0 flex-1 items-center justify-between rounded-lg px-3 py-2 text-left text-xs ${
                      isDomainFocusMode && domain.id === activeDomain?.id
                        ? "bg-[var(--accent-light)] text-[var(--accent)]"
                        : "hover:bg-[var(--bg-alt)]"
                    }`}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <Circle size={8} fill="currentColor" />
                      <span className="block min-w-0 truncate">{domain.name}</span>
                    </span>
                    <span className="rounded-full bg-[var(--bg-alt)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      {domain.end - domain.start + 1}
                    </span>
                  </button>
                  {canEditActiveProtein ? (
                    <button
                      type="button"
                      className="rounded-md border border-[var(--border)] p-1 text-[var(--muted)] hover:text-red-600"
                      onClick={() => void handleDeleteDomain(domain.id)}
                      title="Delete region"
                    >
                      <Trash2 size={12} />
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              <span>Map Tracks</span>
              <button
                className="text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={() => openTrackModal()}
                disabled={!canEditActiveProtein}
                title={canEditActiveProtein ? "Add map track annotation" : "Read-only registry item"}
              >
                Add
              </button>
            </div>
            <div className="mt-3 space-y-2">
              {activeProtein.tracks.length === 0 ? (
                <div className="text-xs text-[var(--muted)]">No map tracks yet.</div>
              ) : (
                activeProtein.tracks.map((track) => (
                  <div key={track.id} className="flex items-center justify-between gap-2 text-xs text-[var(--ink)]">
                    <label className="flex min-w-0 flex-1 items-center gap-2">
                      <input
                        type="checkbox"
                        checked={trackVisibility[track.id] ?? true}
                        onChange={() => toggleTrack(track.id)}
                      />
                      <span className="truncate">{track.label}</span>
                    </label>
                    <span className="rounded-full bg-[var(--bg-alt)] px-2 py-0.5 text-[10px] text-[var(--muted)]">
                      {track.items.length}
                    </span>
                    {canEditActiveProtein ? (
                      <button
                        type="button"
                        className="rounded-md border border-[var(--border)] p-1 text-[var(--muted)] hover:text-red-600"
                        onClick={() => void handleDeleteTrack(track.id)}
                        title="Delete track"
                      >
                        <Trash2 size={12} />
                      </button>
                    ) : null}
                  </div>
                ))
              )}
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
              <span>Related Entries</span>
              <button
                className="text-[var(--accent)] disabled:cursor-not-allowed disabled:opacity-40"
                onClick={openRelatedModal}
                disabled={!canEditActiveProtein}
                title={canEditActiveProtein ? "Link related registry entry" : "Read-only registry item"}
              >
                Add
              </button>
            </div>
            <div className="mt-3 space-y-3">
              {relatedEntryMatches.relatedEntries.length === 0 ? (
                <div className="text-xs text-[var(--muted)]">No related entries linked or detected yet.</div>
              ) : (
                relatedEntryMatches.relatedEntries.map((entry) => {
                  const isEditableLink = currentEditableRelatedRegistryIds.includes(entry.item.id);
                  return (
                    <div key={entry.item.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] p-2">
                      <div className="flex items-start gap-2">
                        <button
                          type="button"
                          className="min-w-0 flex-1 rounded-md border border-transparent px-1 py-0.5 text-left transition hover:border-[var(--border)] hover:bg-[var(--panel)]"
                          onClick={() => openRelatedEntryPreview(entry.item.id)}
                          title="Preview related plasmid map"
                        >
                          <div className="truncate text-xs font-semibold text-[var(--ink)]">{entry.item.name}</div>
                          <div className="mt-1 flex flex-wrap items-center gap-2 text-[10px] text-[var(--muted)]">
                            <span className="rounded-full bg-[var(--panel)] px-2 py-0.5">{entry.item.kind}</span>
                            <span>{entry.reason}</span>
                            {entry.matchedName && entry.matchedName !== entry.item.name ? (
                              <span className="truncate">via {entry.matchedName}</span>
                            ) : null}
                          </div>
                        </button>
                        {isEditableLink ? (
                          <button
                            type="button"
                            className="rounded-md border border-[var(--border)] p-1 text-[var(--muted)] hover:text-red-600 disabled:opacity-50"
                            onClick={() => void handleUnlinkRelatedEntry(entry.item.id)}
                            disabled={relatedEntryActionBusyId === entry.item.id}
                            title="Remove manual link"
                          >
                            <Trash2 size={12} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })
              )}
              {relatedEntryMatches.suggestedEntries.length > 0 ? (
                <div className="space-y-2 rounded-lg border border-dashed border-[var(--border)] p-2">
                  <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">Suggestions</div>
                  {relatedEntryMatches.suggestedEntries.slice(0, 6).map((entry) => (
                    <div key={`suggested-${entry.item.id}`} className="flex items-center justify-between gap-2 text-xs">
                      <button
                        type="button"
                        className="min-w-0 flex-1 text-left disabled:cursor-default"
                        onClick={() => onActiveRegistryIdChange?.(entry.item.id)}
                        disabled={!onActiveRegistryIdChange}
                      >
                        <div className="truncate font-semibold text-[var(--ink)]">{entry.item.name}</div>
                        <div className="mt-0.5 text-[10px] text-[var(--muted)]">
                          {entry.item.kind} • {entry.reason}
                        </div>
                      </button>
                      {canEditActiveProtein ? (
                        <button
                          type="button"
                          className="rounded-full border border-[var(--border)] px-2 py-1 text-[10px] text-[var(--muted)] disabled:opacity-50"
                          onClick={() => void handleLinkRelatedEntry(entry.item.id)}
                          disabled={relatedEntryActionBusyId === entry.item.id}
                        >
                          Link
                        </button>
                      ) : null}
                    </div>
                  ))}
                </div>
              ) : null}
              {relatedEntryActionError ? (
                <div className="text-[10px] text-red-600">{relatedEntryActionError}</div>
              ) : null}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Interactions</div>
            <div className="mt-3 space-y-3">
              <div className="flex gap-2">
                <button
                  type="button"
                  className="rounded-full border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-1.5 text-xs font-medium text-[var(--ink)]"
                  onClick={openCuratedUploadModal}
                >
                  Curate
                </button>
                <button
                  type="button"
                  className="rounded-full border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-1.5 text-xs font-medium text-[var(--ink)]"
                  onClick={() => {
                    setIsInteractionsPanelOpen(true);
                    setInteractionPanelTab("predictomes");
                    scrollToInteractionsPanel();
                  }}
                >
                  Predictomes
                </button>
              </div>
              {curatedInteractionItems.length > 0 ? (
                <div className="space-y-2">
                  {curatedInteractionItems.map((item) => (
                    <div key={item.id} className="rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] p-2">
                      <div className="text-xs font-semibold text-[var(--ink)]">{item.label}</div>
                      <div className="mt-1 text-[10px] text-[var(--muted)]">
                        Residue {Math.round(item.position)}
                        {item.description ? ` • ${item.description}` : ""}
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-xs text-[var(--muted)]">
                  No curated residue-level interaction annotations yet. Pair predictions and curated AF3 uploads live in the interaction panel below.
                </div>
              )}
              {curatedSets.length > 0 ? (
                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] p-2 text-[10px] text-[var(--muted)]">
                  {curatedSets.length} curated upload{curatedSets.length === 1 ? "" : "s"} available for this protein.
                </div>
              ) : null}
            </div>
          </div>

          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Summary</div>
            <div className="mt-2 text-[10px] text-[var(--muted)]">Displayed values prefer UniProt, then computed cleaved, then input.</div>
            <div className="mt-3 space-y-3 text-xs text-[var(--muted)]">
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] p-2">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink)]">UniProt Summary</div>
                {activeProtein.uniprotStats.length > 0 ? (
                  <div className="space-y-1">
                    {activeProtein.uniprotStats.map((stat) => (
                      <div key={`uniprot-${stat.label}`} className="flex items-center justify-between">
                        <span>{stat.label}</span>
                        <span>{typeof stat.value === "number" ? stat.value.toLocaleString() : stat.value}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="text-[10px]">No UniProt summary data.</div>
                )}
              </div>
              <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] p-2">
                <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-[var(--ink)]">User Input Summary</div>
                {activeProtein.userInputStats.length > 0 ? (
                  <div className="space-y-2">
                    {hasUserInputCleavageSections ? (
                      <>
                        {userInputOtherStats.length > 0 ? (
                          <div className="space-y-1">
                            <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink)]">Other</div>
                            {userInputOtherStats.map((stat) => (
                              <div key={`input-other-${stat.label}`} className="flex items-center justify-between">
                                <span>{stat.label}</span>
                                <span>{typeof stat.value === "number" ? stat.value.toLocaleString() : stat.value}</span>
                              </div>
                            ))}
                          </div>
                        ) : null}

                        <div className="space-y-1 rounded-md border border-[var(--border)] bg-[var(--panel)] p-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink)]">Pre-cleavage</div>
                          {userInputPreCleavageStats.length > 0 ? (
                            userInputPreCleavageStats.map((stat) => (
                              <div key={`input-pre-${stat.label}`} className="flex items-center justify-between">
                                <span>{stat.label.replace(" (Pre-cleavage)", "")}</span>
                                <span>{typeof stat.value === "number" ? stat.value.toLocaleString() : stat.value}</span>
                              </div>
                            ))
                          ) : (
                            <div className="text-[10px]">No pre-cleavage values.</div>
                          )}
                        </div>

                        <div className="space-y-1 rounded-md border border-[var(--border)] bg-[var(--panel)] p-2">
                          <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ink)]">Post-cleavage</div>
                          {userInputPostCleavageStats.length > 0 ? (
                            userInputPostCleavageStats.map((stat) => (
                              <div key={`input-post-${stat.label}`} className="flex items-center justify-between">
                                <span>{stat.label.replace(" (Post-cleavage)", "")}</span>
                                <span>{typeof stat.value === "number" ? stat.value.toLocaleString() : stat.value}</span>
                              </div>
                            ))
                          ) : (
                            <div className="text-[10px]">No post-cleavage values.</div>
                          )}
                        </div>
                      </>
                    ) : (
                      userInputOtherStats.map((stat) => (
                        <div key={`input-${stat.label}`} className="flex items-center justify-between">
                          <span>{stat.label}</span>
                          <span>{typeof stat.value === "number" ? stat.value.toLocaleString() : stat.value}</span>
                        </div>
                      ))
                    )}
                  </div>
                ) : (
                  <div className="text-[10px]">No user-entered summary data.</div>
                )}
              </div>
            </div>
          </div>
        </aside>

        <section className="space-y-5">
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4">
            <div className="mb-3 flex items-center justify-between gap-3">
              <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Domain Architecture</div>
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-mid)] text-[var(--ink)]"
                onClick={() => setIsDomainMapPanelOpen((current) => !current)}
                title={isDomainMapPanelOpen ? "Collapse domain map" : "Expand domain map"}
                aria-label={isDomainMapPanelOpen ? "Collapse domain map" : "Expand domain map"}
              >
                <ChevronDown size={13} className={`transition-transform ${isDomainMapPanelOpen ? "" : "-rotate-90"}`} />
              </button>
            </div>
            {isDomainMapPanelOpen ? (
            <div className="relative w-full rounded-xl bg-[var(--bg-mid)] p-3" style={{ height: `${mapHeightPx}px` }}>
              <div className="absolute left-4 right-4 top-3 flex justify-between text-[10px] text-[var(--muted)]">
                {scaleTicks.map((tick) => (
                  <span key={tick}>{tick}</span>
                ))}
              </div>
              <div className="absolute left-4 right-4 top-8 h-[2px] bg-[var(--border)]" />

              {activeProtein.length && focusedDomain ? (
                <div
                  className="absolute rounded-lg border border-[var(--accent)]"
                  style={{
                    top: `${activeOverlayTopPx}px`,
                    left: `${activeLeft}%`,
                    width: `${activeWidth}%`,
                    height: `${activeOverlayHeightPx}px`,
                    backgroundColor: "var(--accent-light)",
                    opacity: 0.4
                  }}
                />
              ) : null}

              {domainLaneLayout.lanes.map((lane, laneIndex) =>
                lane.domains.map((domain, domainIndex) => {
                  const left = ((domain.start + mapResidueOffset) / mapReferenceLength) * 100;
                  const width = ((domain.end - domain.start + 1) / mapReferenceLength) * 100;
                  const showLabel = width >= 6;
                  const isActive = isDomainFocusMode && domain.id === activeDomain?.id;
                  const isDimmed = isDomainFocusMode && !isActive;
                  const fullDomain = domainById.get(domain.id);
                  return (
                    <button
                      key={domain.id}
                      data-domain-id={domain.id}
                      data-domain-source="map"
                      onClick={() => selectDomain(domain.id)}
                      className={`absolute flex items-center justify-center rounded-md px-2 text-[10px] font-semibold leading-tight overflow-hidden ${
                        isActive ? "ring-2 ring-[var(--accent)]" : "hover:ring-1 hover:ring-[var(--accent)]"
                      }`}
                      title={`${domain.name} (${domain.start}-${domain.end})`}
                      style={{
                        top: `${domainTopPx + laneIndex * (domainHeightPx + domainLaneGapPx)}px`,
                        left: `${left}%`,
                        width: `${width}%`,
                        height: `${domainHeightPx}px`,
                        minWidth: "10px",
                        backgroundColor: fullDomain?.color ?? domainPalette[0],
                        color: isDimmed ? "rgba(35, 35, 35, 0.76)" : "rgba(30, 30, 30, 0.92)",
                        border: isDimmed ? "1px solid rgba(90, 90, 90, 0.35)" : "1px solid rgba(28, 28, 28, 0.18)",
                        opacity: isDimmed ? 0.45 : 0.96,
                        filter: isDimmed ? "grayscale(1) saturate(0.2) brightness(1.08)" : "none",
                        zIndex: isDomainFocusMode ? (isActive ? 4000 : 1000 - laneIndex * 10 - domainIndex) : 1000 - laneIndex * 10 - domainIndex
                      }}
                    >
                      {showLabel ? <span className="block truncate">{domain.name}</span> : null}
                    </button>
                  );
                })
              )}

              {hasVisibleTracks ? (
                <div className="absolute left-4 right-4 space-y-2" style={{ top: `${tracksTopPx}px` }}>
                  {visibleTracks.map((track) => (
                    <div key={track.id} className="flex items-center gap-3 text-[10px] text-[var(--muted)]">
                      <span className="w-24 uppercase tracking-wide">{track.label}</span>
                      <div className="relative h-4 flex-1 rounded-full bg-[var(--panel)]">
                        {track.items.map((item) => {
                          const left = ((item.position + mapResidueOffset) / mapReferenceLength) * 100;
                          return (
                            <div
                              key={item.id}
                              className="absolute top-0 h-4 w-[2px]"
                              style={{ left: `${left}%`, backgroundColor: track.color }}
                              title={item.label}
                            />
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}

              {hasConstructLanes ? (
                <div className="absolute left-4 right-4 space-y-2" style={{ top: `${constructsTopPx}px` }}>
                  {mappedConstructs.map((construct) => {
                    const left = ((construct.start + mapResidueOffset) / mapReferenceLength) * 100;
                    const width = ((construct.end - construct.start + 1) / mapReferenceLength) * 100;
                    return (
                      <div
                        key={construct.id}
                        className="flex items-center gap-3 text-[10px] text-[var(--muted)]"
                        style={{ height: `${constructLaneHeightPx}px` }}
                      >
                        <span className="w-24 uppercase tracking-wide">Construct</span>
                        <div className="relative h-full flex-1 rounded-full bg-[var(--panel)]">
                          <div
                            className="absolute rounded-full border border-black/20"
                            style={{
                              top: 0,
                              left: `${left}%`,
                              width: `${Math.max(width, 1)}%`,
                              minWidth: "8px",
                              height: `${constructLaneHeightPx}px`,
                              backgroundColor: construct.color
                            }}
                            title={`${construct.label} (${construct.range})`}
                          />
                        </div>
                        <span className="w-20 truncate text-right">{construct.label}</span>
                      </div>
                    );
                  })}
                </div>
              ) : null}
            </div>
            ) : null}
          </div>

          <div ref={structurePanelRef} className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Structure Viewer</div>
                <div className="text-xs text-[var(--muted)]">
                  {activeProtein.length.toLocaleString()} aa | {structureSourceLabel}
                </div>
                {selectedCuratedModel ? (
                  <div className="text-xs text-[var(--muted)]">
                    Curated AF3 model <span className="font-semibold text-[var(--ink)]">{selectedCuratedModel.displayLabel}</span>
                    {selectedCuratedSet?.label ? ` • ${selectedCuratedSet.label}` : ""}
                  </div>
                ) : selectedPredictomesModel ? (
                  <div className="text-xs text-[var(--muted)]">
                    Predictomes pair model <span className="font-semibold text-[var(--ink)]">{selectedPredictomesModel.modelId}</span>
                    {selectedPredictomesArtifacts?.complexName ? ` • ${selectedPredictomesArtifacts.complexName}` : ""}
                  </div>
                ) : focusedDomain ? (
                  <div className="text-xs text-[var(--muted)]">
                    Focused domain <span className="font-semibold text-[var(--ink)]">{focusedDomain.name}</span> ({focusedDomain.start}–
                    {focusedDomain.end})
                  </div>
                ) : null}
              </div>
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-mid)] text-[var(--ink)]"
                onClick={() => setIsStructurePanelOpen((current) => !current)}
                title={isStructurePanelOpen ? "Collapse structure viewer" : "Expand structure viewer"}
                aria-label={isStructurePanelOpen ? "Collapse structure viewer" : "Expand structure viewer"}
              >
                <ChevronDown size={13} className={`transition-transform ${isStructurePanelOpen ? "" : "-rotate-90"}`} />
              </button>
            </div>
            {isStructurePanelOpen && selectedInteractionModel ? (
              <div className="mt-3 flex flex-wrap items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-2 text-[11px] text-[var(--muted)]">
                <span>
                  Pair model metrics:
                  {selectedInteractionModelKind === "predictomes" && "pdockq" in selectedInteractionModel && selectedInteractionModel.pdockq != null
                    ? ` pDockQ ${selectedInteractionModel.pdockq.toFixed(2)}`
                    : ""}
                  {"meanPlddt" in selectedInteractionModel && selectedInteractionModel.meanPlddt != null
                    ? ` • avg pLDDT ${selectedInteractionModel.meanPlddt.toFixed(1)}`
                    : "plddtAvg" in selectedInteractionModel && selectedInteractionModel.plddtAvg != null
                      ? ` • avg pLDDT ${selectedInteractionModel.plddtAvg.toFixed(1)}`
                      : ""}
                  {"meanPae" in selectedInteractionModel && selectedInteractionModel.meanPae != null
                    ? ` • avg PAE ${selectedInteractionModel.meanPae.toFixed(1)}`
                    : "paeAvg" in selectedInteractionModel && selectedInteractionModel.paeAvg != null
                      ? ` • avg PAE ${selectedInteractionModel.paeAvg.toFixed(1)}`
                      : ""}
                  {"ptm" in selectedInteractionModel && selectedInteractionModel.ptm != null
                    ? ` • pTM ${selectedInteractionModel.ptm.toFixed(2)}`
                    : ""}
                  {"iptm" in selectedInteractionModel && selectedInteractionModel.iptm != null
                    ? ` • ipTM ${selectedInteractionModel.iptm.toFixed(2)}`
                    : ""}
                </span>
                {selectedInteractionModelKind === "curated" && curatedModelLoading ? <span>Loading curated model…</span> : null}
                {selectedInteractionModelKind === "curated" && curatedModelError ? <span className="text-red-600">{curatedModelError}</span> : null}
                {selectedInteractionModelKind === "predictomes" && predictomesModelLoading ? <span>Loading pair model…</span> : null}
                {selectedInteractionModelKind === "predictomes" && predictomesModelError ? (
                  <span className="text-red-600">{predictomesModelError}</span>
                ) : null}
                <button
                  type="button"
                  className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[10px] text-[var(--ink)]"
                  onClick={() => {
                    setSelectedPredictomesModelId(null);
                    setSelectedCuratedModelId(null);
                  }}
                >
                  Return to monomer
                </button>
              </div>
            ) : null}

            {isStructurePanelOpen ? (
            <div className={`mt-4 grid gap-4 ${molstarExpanded ? "grid-cols-1" : "xl:grid-cols-[minmax(340px,1fr)_minmax(0,1.1fr)]"}`}>
              <div className="min-w-0">
                <div className="mb-2 flex items-center justify-between gap-2">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Mol* Structure Viewer
                  </div>
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    {activeProtein.structures.length > 0 ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          Source
                        </span>
                        <div className="relative">
                          <select
                            className="appearance-none rounded-lg border border-[var(--border)] bg-[var(--bg-mid)] py-1 pl-2 pr-7 text-[11px] text-[var(--ink)] outline-none hover:bg-[var(--panel)]"
                            value={activeStructure?.key ?? ""}
                            onChange={(event) => setSelectedStructureKey(event.target.value)}
                            title={activeStructure?.detail || structureSourceLabel}
                          >
                            {activeProtein.structures.map((structure) => (
                              <option key={structure.key} value={structure.key}>
                                {formatStructureSourceLabel(structure)}
                              </option>
                            ))}
                          </select>
                          <ChevronDown
                            size={13}
                            className="pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[var(--muted)]"
                          />
                        </div>
                      </div>
                    ) : null}
                    <div className="inline-flex items-center rounded-lg border border-[var(--border)] bg-[var(--bg-mid)] p-0.5 text-[11px]">
                      <button
                        type="button"
                        onClick={() => setMolstarColorMode("alphafold")}
                        className={`rounded-md px-2 py-1 ${
                          molstarColorMode === "alphafold"
                            ? "bg-[var(--panel)] text-[var(--ink)]"
                            : "text-[var(--muted)] hover:text-[var(--ink)]"
                        }`}
                      >
                        AlphaFold
                      </button>
                      <button
                        type="button"
                        onClick={() => setMolstarColorMode("domain-map")}
                        className={`rounded-md px-2 py-1 ${
                          molstarColorMode === "domain-map"
                            ? "bg-[var(--panel)] text-[var(--ink)]"
                            : "text-[var(--muted)] hover:text-[var(--ink)]"
                        }`}
                      >
                        Domain map
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => setMolstarExpanded((prev) => !prev)}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1 text-[11px] text-[var(--ink)] hover:bg-[var(--panel)]"
                      title={molstarExpanded ? "Return to split view" : "Expand viewer to fit window"}
                    >
                      {molstarExpanded ? <Minimize2 size={12} /> : <Maximize2 size={12} />}
                      <span>{molstarExpanded ? "Split" : "Fit window"}</span>
                    </button>
                  </div>
                </div>
                {showAlphaFoldConfidenceLine ? (
                  <div className="mb-2 flex flex-wrap items-center gap-2 rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1 text-[10px] text-[var(--muted)]">
                    <span className="font-semibold text-[var(--ink)]">AlphaFold confidence (pLDDT)</span>
                    <span className="rounded-full px-2 py-0.5 text-[var(--ink)]" style={{ backgroundColor: "#0053D6" }}>
                      Very high &gt;90
                    </span>
                    <span className="rounded-full px-2 py-0.5 text-[var(--ink)]" style={{ backgroundColor: "#65CBF3" }}>
                      Confident 70-90
                    </span>
                    <span className="rounded-full px-2 py-0.5 text-[var(--ink)]" style={{ backgroundColor: "#FFD43B" }}>
                      Low 50-70
                    </span>
                    <span className="rounded-full px-2 py-0.5 text-[var(--ink)]" style={{ backgroundColor: "#FF7D45" }}>
                      Very low &lt;50
                    </span>
                  </div>
                ) : null}
                <MolstarViewer
                  source={effectiveStructureSource}
                  highlightedRange={
                    selectedPredictomesModel
                      ? null
                      : focusedDomain
                        ? { start: focusedDomain.start, end: focusedDomain.end }
                        : null
                  }
                  highlightColor={activeDomain.color}
                  colorMode={molstarColorMode}
                  domainColorRanges={molstarDomainColorRanges}
                  viewerHeight={molstarViewerHeight}
                />
              </div>

              <div className="min-w-0">
                <div className="mb-2 flex items-center justify-between text-xs text-[var(--muted)]">
                  <span className="font-semibold uppercase tracking-wide">
                    {isInteractionFocusMode ? "Predicted alignment error" : "Sequence"}
                  </span>
                  <span>{isInteractionFocusMode ? "Selected pair model" : "Domain-highlighted"}</span>
                </div>
                {isInteractionFocusMode ? (
                  selectedInteractionPaeUrl ? (
                    <a
                      href={selectedInteractionPaeUrl}
                      target="_blank"
                      rel="noreferrer"
                      title="Open full-size PAE"
                      className="block rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] p-3"
                    >
                      <div className="mx-auto w-[75%]">
                        <img
                          src={selectedInteractionPaeUrl}
                          alt={`PAE plot for ${selectedInteractionModelKind === "curated" ? "curated AF3 model" : selectedPredictomesPartner?.partnerUniprotId ?? "Predictomes pair"}`}
                          className="w-full rounded-lg border border-[var(--border)] bg-white"
                        />
                      </div>
                    </a>
                  ) : (
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] p-4 text-xs text-[var(--muted)]">
                      No PAE plot is available for the selected pair model.
                    </div>
                  )
                ) : (
                  sequenceRows.length > 0 ? (
                    <div
                      ref={sequenceViewportRef}
                      className={`overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] p-3 font-mono text-[11px] leading-5 ${
                        molstarExpanded ? "max-h-[320px]" : "max-h-[380px]"
                      }`}
                    >
                      {sequenceRows.map((row, index) => (
                        <div key={row.start} className="grid grid-cols-[56px_minmax(0,1fr)] items-start gap-3">
                          <span className="select-none text-[10px] text-[var(--muted)]">{row.start.toLocaleString()}</span>
                          <span ref={index === 0 ? sequenceTextColumnRef : undefined} className="block min-w-0 overflow-hidden whitespace-pre">
                            {row.segments.map((segment, index) => (
                              <span
                                key={`${row.start}-${index}`}
                                style={
                                  segment.highlighted
                                    ? {
                                        backgroundColor: activeDomain.color,
                                        color: "rgba(20, 20, 20, 0.96)",
                                        borderRadius: 3
                                      }
                                    : undefined
                                }
                              >
                                {segment.text}
                              </span>
                            ))}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="mt-4 text-xs text-[var(--muted)]">
                      No amino-acid sequence is available on this registry item yet.
                    </div>
                  )
                )}
              </div>
            </div>
            ) : null}
          </div>

          <div ref={interactionsPanelRef} className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Interactions Workspace</div>
              </div>
              <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
                <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] p-1 text-xs">
                  <button
                    type="button"
                    className={`rounded-lg px-3 py-1.5 ${interactionPanelTab === "predictomes" ? "bg-[var(--panel)] text-[var(--ink)]" : "text-[var(--muted)]"}`}
                    onClick={() => setInteractionPanelTab("predictomes")}
                  >
                    Predictomes
                  </button>
                  <button
                    type="button"
                    className={`rounded-lg px-3 py-1.5 ${interactionPanelTab === "curated" ? "bg-[var(--panel)] text-[var(--ink)]" : "text-[var(--muted)]"}`}
                    onClick={() => setInteractionPanelTab("curated")}
                  >
                    Curated uploads
                  </button>
                </div>
                <button
                  type="button"
                  className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-mid)] text-[var(--ink)]"
                  onClick={() => setIsInteractionsPanelOpen((current) => !current)}
                  title={isInteractionsPanelOpen ? "Collapse interactions workspace" : "Expand interactions workspace"}
                  aria-label={isInteractionsPanelOpen ? "Collapse interactions workspace" : "Expand interactions workspace"}
                >
                  <ChevronDown size={13} className={`transition-transform ${isInteractionsPanelOpen ? "" : "-rotate-90"}`} />
                </button>
              </div>
            </div>

            {isInteractionsPanelOpen ? (
            interactionPanelTab === "predictomes" ? (
              <div className="mt-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">Predictomes</div>
                    <div className="text-xs text-[var(--muted)]">
                      Live pair predictions for {activePredictomesUniProtId || "the active protein"}.
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <label className="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-1.5 text-[11px] text-[var(--muted)]">
                      <span>Show</span>
                      <select
                        className="bg-transparent text-[var(--ink)] outline-none"
                        value={String(predictomesDisplayCount)}
                        onChange={(event) => {
                          const value = event.target.value;
                          setPredictomesDisplayCount(value === "all" ? "all" : (Number(value) as PredictomesDisplayCount));
                        }}
                      >
                        <option value="10">10</option>
                        <option value="25">25</option>
                        <option value="50">50</option>
                        <option value="all">All</option>
                      </select>
                    </label>
                    <div className="text-[11px] text-[var(--muted)]">
                      Showing {visiblePredictomesPartners.length}
                      {predictomesDisplayCount === "all" ? "" : "+"}
                    </div>
                    {selectedPredictomesArtifacts?.summaryUrl ? (
                      <a
                        href={selectedPredictomesArtifacts.summaryUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-1.5 text-[11px] text-[var(--ink)]"
                      >
                        Open Predictomes
                        <ExternalLink size={12} />
                      </a>
                    ) : null}
                  </div>
                </div>

                <div className="relative mt-4 overflow-hidden rounded-xl border border-[var(--border)]">
                  {predictomesLoading ? (
                    <div className="bg-[var(--bg-mid)] px-4 py-5 text-sm text-[var(--muted)]">Loading Predictomes partners…</div>
                  ) : predictomesError ? (
                    <div className="bg-[var(--bg-mid)] px-4 py-5 text-sm text-red-600">{predictomesError}</div>
                  ) : !activePredictomesUniProtId ? (
                    <div className="bg-[var(--bg-mid)] px-4 py-5 text-sm text-[var(--muted)]">Add a UniProt ID to query Predictomes.</div>
                  ) : predictomesPartners.length === 0 ? (
                    <div className="bg-[var(--bg-mid)] px-4 py-5 text-sm text-[var(--muted)]">
                      No Predictomes partners found for {activePredictomesUniProtId}.
                    </div>
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="min-w-full divide-y divide-[var(--border)] text-sm">
                        <thead className="bg-[var(--bg-mid)] text-left text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                          <tr>
                            {([
                              ["rank", "Rank"],
                              ["partner", "Partner"],
                              ["spoc", "spoc"],
                              ["fdr", "FDR %"],
                              ["models", "Models"]
                            ] as Array<[PredictomesSortKey, string]>).map(([key, label]) => (
                              <th key={key} className="px-4 py-3">
                                <button
                                  type="button"
                                  className="inline-flex items-center gap-1 text-left"
                                  onClick={() => togglePredictomesSort(key)}
                                >
                                  <span>{label}</span>
                                  <span className="text-[9px] text-[var(--muted)]">
                                    {predictomesSort.key === key ? (predictomesSort.direction === "asc" ? "▲" : "▼") : "↕"}
                                  </span>
                                </button>
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[var(--border)] bg-[var(--panel)]">
                          {visiblePredictomesPartners.map((partner) => {
                            const isSelected = selectedPredictomesRowId === partner.rowId;
                            const rowArtifacts = isSelected ? selectedPredictomesArtifacts : null;
                            const rowArtifactsLoading = isSelected ? predictomesArtifactsLoading : false;
                            const rowArtifactsError = isSelected ? predictomesArtifactsError : null;
                            const partnerSecondaryText = partner.partnerEntryName || partner.partnerProteinName || "";
                            return (
                              <tr
                                key={`${partner.rowId}-${partner.partnerUniprotId}`}
                                className={isSelected ? "bg-[var(--accent-light)]/40" : "hover:bg-[var(--bg-mid)]/70"}
                              >
                                <td className="px-4 py-2 align-middle font-medium text-[var(--ink)]">
                                  {predictomesStableRankByRowId.get(partner.rowId) ?? "—"}
                                </td>
                                <td className="px-4 py-2 align-middle">
                                  <button
                                    type="button"
                                    className="flex items-center gap-2 text-left"
                                    onClick={() =>
                                      setSelectedPredictomesRowId((current) => (current === partner.rowId ? null : partner.rowId))
                                    }
                                    onMouseEnter={() => setHoveredPredictomesPartnerId(partner.partnerUniprotId)}
                                    onMouseMove={(event) =>
                                      setHoveredPredictomesPartnerPreviewPosition(
                                        clampHoverPreviewPosition(event.clientX, event.clientY, 260, 180)
                                      )
                                    }
                                    onMouseLeave={() => {
                                      setHoveredPredictomesPartnerId((current) =>
                                        current === partner.partnerUniprotId ? null : current
                                      );
                                      setHoveredPredictomesPartnerPreviewPosition(null);
                                    }}
                                  >
                                    <div className="font-semibold text-[var(--ink)]">{partner.partnerUniprotId}</div>
                                    {partnerSecondaryText ? (
                                      <div className="max-w-[320px] truncate text-[10px] text-[var(--muted)]">{partnerSecondaryText}</div>
                                    ) : null}
                                  </button>
                                </td>
                                <td className="px-4 py-2 align-middle text-[var(--ink)]">
                                  {partner.spocScore != null ? partner.spocScore.toFixed(3) : partner.score != null ? partner.score.toFixed(3) : "—"}
                                </td>
                                <td className="px-4 py-2 align-middle text-[var(--ink)]">
                                  {partner.fdrPercent != null ? partner.fdrPercent.toFixed(2) : "—"}
                                </td>
                                <td className="px-4 py-2 align-middle">
                                  {rowArtifactsLoading ? (
                                    <span className="text-xs text-[var(--muted)]">Loading…</span>
                                  ) : rowArtifactsError ? (
                                    <span className="text-xs text-red-600">{rowArtifactsError}</span>
                                  ) : rowArtifacts?.models.length ? (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <div className="text-xs text-[var(--muted)]">
                                        Loaded {rowArtifacts.models.length} model{rowArtifacts.models.length === 1 ? "" : "s"}
                                      </div>
                                      <div className="flex flex-wrap gap-2">
                                        {rowArtifacts.models.map((model, modelIndex) => (
                                          <button
                                            key={`${partner.rowId}-${model.modelId}`}
                                            type="button"
                                            className={`rounded-full border px-2 py-1 text-[10px] ${
                                              isSelected && selectedPredictomesModelId === model.modelId
                                                ? "border-[var(--accent)] bg-[var(--panel)] text-[var(--ink)]"
                                                : "border-[var(--border)] bg-[var(--bg-mid)] text-[var(--muted)]"
                                            }`}
                                            onClick={() => handleSelectPredictomesModel(partner.rowId, model.modelId)}
                                            title={`Predictomes ${model.modelId.toUpperCase()}`}
                                            onMouseEnter={() => setHoveredPredictomesModelRef({ rowId: partner.rowId, modelId: model.modelId })}
                                            onMouseMove={(event) =>
                                              setHoveredPredictomesPreviewPosition(
                                                clampHoverPreviewPosition(event.clientX, event.clientY, 220, 220)
                                              )
                                            }
                                            onMouseLeave={() => {
                                              setHoveredPredictomesModelRef((current) =>
                                                current?.rowId === partner.rowId && current.modelId === model.modelId ? null : current
                                              );
                                              setHoveredPredictomesPreviewPosition(null);
                                            }}
                                          >
                                            {modelIndex + 1}
                                          </button>
                                        ))}
                                      </div>
                                    </div>
                                  ) : rowArtifacts ? (
                                    <span className="text-xs text-[var(--muted)]">No models</span>
                                  ) : (
                                    <button
                                      type="button"
                                      className="text-xs text-[var(--muted)] underline-offset-2 hover:text-[var(--ink)] hover:underline"
                                      onClick={() =>
                                        setSelectedPredictomesRowId((current) => (current === partner.rowId ? null : partner.rowId))
                                      }
                                    >
                                      Load models
                                    </button>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                  {hoveredPredictomesPartnerId && hoveredPredictomesPartnerPreviewPosition ? (
                    <div
                      className="pointer-events-none fixed z-[10020] w-[260px] rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3 shadow-2xl"
                      style={{
                        left: `${hoveredPredictomesPartnerPreviewPosition.x}px`,
                        top: `${hoveredPredictomesPartnerPreviewPosition.y}px`
                      }}
                    >
                      <div className="text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        {hoveredPredictomesPartnerId}
                      </div>
                      {hoveredPredictomesPartnerSummary?.partnerEntryName ? (
                        <div className="mt-1 text-[11px] font-medium text-[var(--ink)]">{hoveredPredictomesPartnerSummary.partnerEntryName}</div>
                      ) : null}
                      {hoveredPredictomesPartnerSummary?.partnerProteinName ? (
                        <div className="mt-1 text-[11px] text-[var(--ink)]">
                          {compactText(hoveredPredictomesPartnerSummary.partnerProteinName, 140)}
                        </div>
                      ) : null}
                      {hoveredPredictomesPartnerSummary?.partnerFunctionSummary ? (
                        <div className="mt-2 text-[10px] leading-4 text-[var(--muted)]">
                          {compactText(hoveredPredictomesPartnerSummary.partnerFunctionSummary, 220)}
                        </div>
                      ) : (
                        <div className="mt-2 text-[10px] leading-4 text-[var(--muted)]">UniProt summary unavailable.</div>
                      )}
                    </div>
                  ) : null}
                  {hoveredPredictomesModelRef && hoveredPredictomesModel?.paeUrl && hoveredPredictomesPreviewPosition ? (
                    <div
                      className="pointer-events-none fixed z-[10020] w-[220px] rounded-xl border border-[var(--border)] bg-[var(--panel)] px-2 pb-3 pt-2 shadow-2xl"
                      style={{
                        left: `${hoveredPredictomesPreviewPosition.x}px`,
                        top: `${hoveredPredictomesPreviewPosition.y}px`
                      }}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        <span>{displayedPredictomesPaePartner?.partnerUniprotId ?? "Predictomes"}</span>
                        <span>{hoveredPredictomesModel.modelId.toUpperCase()}</span>
                      </div>
                      <img
                        src={hoveredPredictomesModel.paeUrl}
                        alt={`PAE plot for ${displayedPredictomesPaePartner?.partnerUniprotId ?? "Predictomes pair"} ${hoveredPredictomesModel.modelId}`}
                        className="block w-full rounded-md border border-[var(--border)] bg-white"
                      />
                    </div>
                  ) : null}
                </div>
              </div>
            ) : (
              <div className="mt-4 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold">Curated AlphaFold 3 Uploads</div>
                    <div className="text-xs text-[var(--muted)]">
                      Strict AF3 folders or zip bundles stored against this protein and reusable in Mol*.
                    </div>
                  </div>
                  <button
                    type="button"
                    className="rounded-full border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-1.5 text-xs font-medium text-[var(--ink)]"
                    onClick={openCuratedUploadModal}
                  >
                    Import AF3 folder
                  </button>
                </div>

                {curatedLoading ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] px-4 py-5 text-sm text-[var(--muted)]">
                    Loading curated uploads…
                  </div>
                ) : curatedError ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] px-4 py-5 text-sm text-red-600">
                    {curatedError}
                  </div>
                ) : curatedSets.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] px-4 py-5 text-sm text-[var(--muted)]">
                    No curated AlphaFold 3 uploads yet. Use <span className="font-semibold text-[var(--ink)]">Curate</span> to import a strict AF3 folder or zip.
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap gap-2">
                      {curatedSets.map((set) => (
                        <button
                          key={set.id}
                          type="button"
                          className={`rounded-xl border px-3 py-2 text-left ${
                            selectedCuratedSet?.id === set.id
                              ? "border-[var(--accent)] bg-[var(--accent-light)]/50"
                              : "border-[var(--border)] bg-[var(--bg-mid)]"
                          }`}
                          onClick={() => {
                            setSelectedCuratedSetId(set.id);
                            setSelectedCuratedModelId(null);
                          }}
                        >
                          <div className="text-xs font-semibold text-[var(--ink)]">{set.label || set.jobName || set.sourceName}</div>
                          <div className="mt-1 text-[10px] text-[var(--muted)]">
                            {set.models.length} model{set.models.length === 1 ? "" : "s"} • {new Date(set.createdAt).toLocaleDateString()}
                          </div>
                        </button>
                      ))}
                    </div>

                    {selectedCuratedSet ? (
                      <div className="space-y-3">
                        <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] p-3 text-xs text-[var(--muted)]">
                          <div className="font-semibold text-[var(--ink)]">{selectedCuratedSet.label || selectedCuratedSet.jobName || selectedCuratedSet.sourceName}</div>
                          <div className="mt-1">
                            {selectedCuratedSet.chainNames.length > 0 ? `Chains ${selectedCuratedSet.chainNames.join(", ")}` : "Strict AlphaFold 3 import"}.
                            {selectedCuratedSet.createdBy.name ? ` Uploaded by ${selectedCuratedSet.createdBy.name}.` : ""}
                          </div>
                          {selectedCuratedSet.notes ? <div className="mt-2">{selectedCuratedSet.notes}</div> : null}
                        </div>

                        <div className="overflow-x-auto rounded-xl border border-[var(--border)]">
                          <table className="min-w-full divide-y divide-[var(--border)] text-sm">
                            <thead className="bg-[var(--bg-mid)] text-left text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                              <tr>
                                <th className="px-3 py-3">Rank</th>
                                <th className="px-3 py-3">Model</th>
                                <th className="px-3 py-3">Score</th>
                                <th className="px-3 py-3">pTM</th>
                                <th className="px-3 py-3">ipTM</th>
                                <th className="px-3 py-3">avg pLDDT</th>
                                <th className="px-3 py-3">avg PAE</th>
                                <th className="px-3 py-3">Disordered %</th>
                                <th className="px-3 py-3">Clash</th>
                                <th className="px-3 py-3">Recycles</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[var(--border)] bg-[var(--panel)]">
                              {selectedCuratedSet.models.map((model) => {
                                const isSelected = selectedCuratedModelId === model.id;
                                return (
                                  <tr key={model.id} className={isSelected ? "bg-[var(--accent-light)]/40" : "hover:bg-[var(--bg-mid)]/70"}>
                                    <td className="px-3 py-2 align-middle font-medium text-[var(--ink)]">{model.displayRank ?? model.displayLabel}</td>
                                    <td className="px-3 py-2 align-middle">
                                      <button
                                        type="button"
                                        className={`rounded-full border px-2 py-1 text-[10px] ${
                                          isSelected
                                            ? "border-[var(--accent)] bg-[var(--panel)] text-[var(--ink)]"
                                            : "border-[var(--border)] bg-[var(--bg-mid)] text-[var(--muted)]"
                                        }`}
                                        onClick={() => handleSelectCuratedModel(model.id)}
                                        onMouseEnter={() => setHoveredCuratedModelId(model.id)}
                                        onMouseMove={(event) =>
                                          setHoveredCuratedPreviewPosition({
                                            x: event.clientX + 16,
                                            y: event.clientY + 16
                                          })
                                        }
                                        onMouseLeave={() => {
                                          setHoveredCuratedModelId((current) => (current === model.id ? null : current));
                                          setHoveredCuratedPreviewPosition(null);
                                        }}
                                      >
                                        Model {model.displayLabel}
                                      </button>
                                    </td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">{model.rankingScore != null ? model.rankingScore.toFixed(3) : "—"}</td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">{model.ptm != null ? model.ptm.toFixed(2) : "—"}</td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">{model.iptm != null ? model.iptm.toFixed(2) : "—"}</td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">{model.meanPlddt != null ? model.meanPlddt.toFixed(1) : "—"}</td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">{model.meanPae != null ? model.meanPae.toFixed(1) : "—"}</td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">
                                      {model.fractionDisordered != null ? `${(model.fractionDisordered * 100).toFixed(0)}%` : "—"}
                                    </td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">{model.hasClash != null ? model.hasClash.toFixed(1) : "—"}</td>
                                    <td className="px-3 py-2 align-middle text-[var(--ink)]">{model.numRecycles != null ? model.numRecycles.toFixed(0) : "—"}</td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ) : null}
                  </>
                )}

                {hoveredCuratedModel && hoveredCuratedPreviewPosition ? (
                  <div
                    className="pointer-events-none fixed z-[10020] w-[220px] rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2 shadow-2xl"
                    style={{
                      left: `${hoveredCuratedPreviewPosition.x}px`,
                      top: `${hoveredCuratedPreviewPosition.y}px`
                    }}
                    >
                      <div className="mb-2 flex items-center justify-between gap-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                        <span>{selectedCuratedSet?.label || selectedCuratedSet?.sourceName || "Curated AF3"}</span>
                        <span>Model {hoveredCuratedModel.displayLabel}</span>
                      </div>
                      {curatedPaeObjectUrls[hoveredCuratedModel.id] ? (
                        <img
                          src={curatedPaeObjectUrls[hoveredCuratedModel.id]}
                          alt={`PAE plot for curated AF3 model ${hoveredCuratedModel.displayLabel}`}
                          className="w-full rounded-md border border-[var(--border)] bg-white"
                        />
                      ) : (
                        <div className="rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-4 text-center text-[10px] text-[var(--muted)]">
                          PAE unavailable
                        </div>
                      )}
                  </div>
                ) : null}
              </div>
            )
            ) : null}
          </div>

          <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5">
            <div className="flex items-center justify-between">
              <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Domain Details</div>
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: activeDomain.color }} />
                <div className="text-xs font-semibold text-[var(--ink)]">{activeDomain.name}</div>
                <div className="text-xs text-[var(--muted)]">
                  {activeDomain.start}–{activeDomain.end} | {(activeDomain.end - activeDomain.start + 1).toLocaleString()} aa
                </div>
              </div>
              {activeProtein.summary.status ? (
                <span className="rounded-full bg-[var(--accent-light)] px-3 py-1 text-xs font-semibold text-[var(--accent)]">
                  {activeProtein.summary.status}
                </span>
              ) : null}
              <button
                type="button"
                className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--bg-mid)] text-[var(--ink)]"
                onClick={() => setIsDomainDetailsPanelOpen((current) => !current)}
                title={isDomainDetailsPanelOpen ? "Collapse domain details" : "Expand domain details"}
                aria-label={isDomainDetailsPanelOpen ? "Collapse domain details" : "Expand domain details"}
              >
                <ChevronDown size={13} className={`transition-transform ${isDomainDetailsPanelOpen ? "" : "-rotate-90"}`} />
              </button>
            </div>
            {isDomainDetailsPanelOpen ? (
            <>
            <div className="mt-4 divide-y divide-[var(--border)] text-sm">
              {detailTracks.map((section) => (
                <div key={section.id} className="py-4">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      className="flex items-center gap-2 text-sm font-semibold"
                      onClick={() => toggleDetailSection(section.id)}
                    >
                      <ChevronDown size={14} className={`transition-transform ${collapsedDetailSections[section.id] ? "-rotate-90" : ""}`} />
                      {section.label}
                    </button>
                    <div className="flex items-center gap-2">
                      <button
                        className="flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-1 text-xs text-[var(--muted)]"
                        onClick={() => openTrackModal(section.id)}
                        disabled={!canEditActiveProtein}
                      >
                        <Plus size={12} /> Add
                      </button>
                    </div>
                  </div>
                  {collapsedDetailSections[section.id] ? null : section.items.length === 0 ? (
                    <div className="mt-2 text-xs text-[var(--muted)]">None in this region.</div>
                  ) : (
                    <div className="mt-2 space-y-2 text-xs">
                      {section.items.map((item) => (
                        <div key={item.id} className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-2">
                            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
                            <span className="font-semibold">{item.label}</span>
                            <span className="truncate text-[var(--muted)]">{item.description ?? "—"}</span>
                          </div>
                          {canEditActiveProtein ? (
                            <button
                              type="button"
                              className="rounded-md border border-[var(--border)] p-1 text-[var(--muted)] hover:text-red-600"
                              onClick={() => void handleDeleteTrackItem(section.id, item.id)}
                              title="Delete track item"
                            >
                              <Trash2 size={12} />
                            </button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}

              <div className="py-4">
                <div className="flex items-center justify-between">
                  <button
                    type="button"
                    className="flex items-center gap-2 text-sm font-semibold"
                    onClick={() => setIsConstructCoverageCollapsed((current) => !current)}
                  >
                    <ChevronDown size={14} className={`transition-transform ${isConstructCoverageCollapsed ? "-rotate-90" : ""}`} />
                    Construct Coverage
                  </button>
                  <button
                    className="flex items-center gap-1 rounded-full border border-[var(--border)] px-2 py-1 text-xs text-[var(--muted)]"
                    onClick={openConstructModal}
                    disabled={!canEditActiveProtein}
                  >
                    <Plus size={12} /> Add
                  </button>
                </div>
                {isConstructCoverageCollapsed ? null : (
                <div className="mt-3 space-y-3 text-xs">
                  {activeProtein.constructs.map((construct) => (
                    <div key={construct.id} className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <span className="h-2 w-2 rounded-full" style={{ backgroundColor: construct.color }} />
                        <span className="font-semibold">{construct.label}</span>
                        <span className="text-[var(--muted)]">{construct.range}</span>
                        <span className="text-[var(--muted)]">{construct.system}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="text-[var(--accent)]">{construct.status}</span>
                        {canEditActiveProtein ? (
                          <button
                            type="button"
                            className="rounded-md border border-[var(--border)] p-1 text-[var(--muted)] hover:text-red-600"
                            onClick={() => void handleDeleteConstruct(construct.id)}
                            title="Delete construct"
                          >
                            <Trash2 size={12} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  ))}
                </div>
                )}
              </div>
            </div>
            </>
            ) : null}
          </div>
        </section>
      </div>

      {curatedUploadOpen ? (
        <div
          className="fixed inset-0 z-[10040] flex items-center justify-center bg-black/45 px-4 py-6"
          role="dialog"
          aria-modal="true"
          aria-label="Import curated AlphaFold 3 prediction"
          onMouseDown={() => closeCuratedUploadModal()}
        >
          <div
            className="w-full max-w-2xl rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="text-lg font-semibold">Import Curated AlphaFold 3 Prediction</div>
                <div className="mt-1 text-sm text-[var(--muted)]">
                  Strict AF3 only: upload the folder or a zip containing <code>*_job_request.json</code>,{" "}
                  <code>*_summary_confidences_&lt;n&gt;.json</code>, <code>*_full_data_&lt;n&gt;.json</code>, and{" "}
                  <code>*_model_&lt;n&gt;.cif|pdb</code>.
                </div>
              </div>
              <button
                type="button"
                className="rounded-md border border-[var(--border)] px-3 py-1 text-xs text-[var(--muted)]"
                onClick={() => closeCuratedUploadModal()}
                disabled={curatedUploadBusy}
              >
                Close
              </button>
            </div>

            <div className="mt-4 grid gap-4 md:grid-cols-2">
              <label className="space-y-2 text-sm">
                <span className="font-medium text-[var(--ink)]">Label</span>
                <input
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-2 text-sm outline-none"
                  value={curatedUploadLabel}
                  onChange={(event) => setCuratedUploadLabel(event.target.value)}
                  placeholder="TTF1-CHD4 AF3"
                />
              </label>
              <label className="space-y-2 text-sm">
                <span className="font-medium text-[var(--ink)]">Target protein</span>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-2 text-sm text-[var(--muted)]">
                  {activeProtein.name} {activeProtein.uniprotId ? `(${activeProtein.uniprotId})` : ""}
                </div>
              </label>
            </div>

            <label className="mt-4 block space-y-2 text-sm">
              <span className="font-medium text-[var(--ink)]">Notes</span>
              <textarea
                className="min-h-[90px] w-full rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-2 text-sm outline-none"
                value={curatedUploadNotes}
                onChange={(event) => setCuratedUploadNotes(event.target.value)}
                placeholder="Optional notes about this AF3 run."
              />
            </label>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                type="button"
                className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                  curatedUploadSourceType === "folder"
                    ? "border-[var(--accent)] bg-[var(--accent-light)]/40 text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--bg-mid)] text-[var(--muted)]"
                }`}
                onClick={() => {
                  setCuratedUploadSourceType("folder");
                  folderUploadInputRef.current?.click();
                }}
              >
                Choose folder
              </button>
              <button
                type="button"
                className={`rounded-full border px-3 py-1.5 text-xs font-medium ${
                  curatedUploadSourceType === "zip"
                    ? "border-[var(--accent)] bg-[var(--accent-light)]/40 text-[var(--ink)]"
                    : "border-[var(--border)] bg-[var(--bg-mid)] text-[var(--muted)]"
                }`}
                onClick={() => {
                  setCuratedUploadSourceType("zip");
                  zipUploadInputRef.current?.click();
                }}
              >
                Choose zip
              </button>
            </div>

            <input
              ref={folderUploadInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(event) => handleCuratedFilesSelected(event.target.files, "folder")}
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            />
            <input
              ref={zipUploadInputRef}
              type="file"
              accept=".zip,application/zip"
              className="hidden"
              onChange={(event) => handleCuratedFilesSelected(event.target.files, "zip")}
            />

            <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] p-3 text-sm text-[var(--muted)]">
              {curatedUploadFiles.length > 0 ? (
                <>
                  <div className="font-medium text-[var(--ink)]">
                    {curatedUploadSourceType === "zip" ? curatedUploadFiles[0]?.name : `${curatedUploadFiles.length} files selected`}
                  </div>
                  <div className="mt-1 text-xs">
                    {curatedUploadSourceType === "zip"
                      ? "Zip will be unpacked and validated against strict AlphaFold 3 conventions."
                      : curatedUploadRelativePaths.slice(0, 3).join(" • ")}
                  </div>
                  {curatedUploadSourceType === "folder" && curatedUploadSkippedCount > 0 ? (
                    <div className="mt-2 text-xs">
                      Skipped {curatedUploadSkippedCount} non-essential files such as `msas/`, `templates/`, and hidden files.
                    </div>
                  ) : null}
                </>
              ) : (
                <div>Select a strict AF3 folder or zip to begin import.</div>
              )}
            </div>

            {curatedUploadProgressPercent != null ? (
              <div className="mt-3 text-xs text-[var(--muted)]">Upload progress: {curatedUploadProgressPercent}%</div>
            ) : null}
            {curatedUploadError ? <div className="mt-3 text-sm text-red-600">{curatedUploadError}</div> : null}

            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-full border border-[var(--border)] px-4 py-2 text-sm text-[var(--muted)]"
                onClick={() => closeCuratedUploadModal()}
                disabled={curatedUploadBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-full border border-[var(--accent)] bg-[var(--accent)] px-4 py-2 text-sm font-medium text-white disabled:opacity-60"
                onClick={() => void handleSubmitCuratedUpload()}
                disabled={curatedUploadBusy}
              >
                {curatedUploadBusy ? "Importing…" : "Import prediction"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {relatedEntryPreviewId != null && relatedEntryPreviewItem ? (
        <div
          className="fixed inset-0 z-[10050] grid place-items-center bg-black/55 px-4 py-6 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label={`Related plasmid preview for ${relatedEntryPreviewItem.name}`}
          onMouseDown={closeRelatedEntryPreview}
        >
          <div
            className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-[20px] border border-[var(--border)] bg-[var(--panel)] shadow-2xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="modal-header sticky top-0 z-10 bg-[var(--panel)]">
              <div className="min-w-0 flex-1">
                <h3 className="truncate">{relatedEntryPreviewItem.name}</h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-[var(--border)] px-3 text-xs font-medium"
                  onClick={() => {
                    onActiveRegistryIdChange?.(relatedEntryPreviewItem.id);
                    closeRelatedEntryPreview();
                  }}
                  disabled={!onActiveRegistryIdChange}
                >
                  <ExternalLink size={12} />
                  Open entry
                </button>
                <button
                  type="button"
                  className="inline-flex h-8 items-center rounded-md border border-[var(--border)] px-3 text-xs font-medium text-[var(--muted)]"
                  onClick={closeRelatedEntryPreview}
                >
                  Close
                </button>
              </div>
            </div>

            <div className="grid max-h-[calc(92vh-74px)] gap-4 overflow-y-auto p-5 lg:grid-cols-[minmax(0,1.75fr)_320px]">
              <div className="space-y-4">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                    <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--bg-alt)] p-1">
                      <button
                        type="button"
                        className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                          relatedEntryPreviewMode === "plasmid"
                            ? "bg-[var(--panel)] text-[var(--ink)]"
                            : "text-[var(--muted)]"
                        }`}
                        onClick={() => setRelatedEntryPreviewMode("plasmid")}
                      >
                        Plasmid view
                      </button>
                      <button
                        type="button"
                        className={`rounded-md px-3 py-1.5 text-xs font-medium ${
                          relatedEntryPreviewMode === "sequence"
                            ? "bg-[var(--panel)] text-[var(--ink)]"
                            : "text-[var(--muted)]"
                        }`}
                        onClick={() => setRelatedEntryPreviewMode("sequence")}
                      >
                        Sequence view
                      </button>
                    </div>
                    {relatedEntryPreviewOrfAnnotation ? (
                      <div className="rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-medium text-emerald-700">
                        Highlighted ORF: {relatedEntryPreviewOrfAnnotation.name || "Target ORF"}
                      </div>
                    ) : null}
                  </div>
                  {relatedEntryPreviewLoading ? (
                    <div className="flex h-[560px] items-center justify-center text-sm text-[var(--muted)]">
                      Loading plasmid map...
                    </div>
                  ) : relatedEntryPreviewError ? (
                    <div className="flex h-[560px] items-center justify-center text-center text-sm text-[var(--muted)]">
                      {relatedEntryPreviewError}
                    </div>
                  ) : relatedEntryPreviewPayload ? (
                    <div className="space-y-3">
                      {relatedEntryPreviewMode === "plasmid" ? (
                        <div className="relative rounded-lg border border-[var(--border)] bg-white">
                          <SeqViz
                            name=""
                            seq={relatedEntryPreviewPayload.seq}
                            annotations={relatedEntryPreviewAnnotations}
                            viewer="circular"
                            showComplement={false}
                            showIndex={true}
                            style={{ width: "100%", height: "560px" }}
                          />
                          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                            <div className="max-w-[40%] rounded-full border border-[var(--border)] bg-white/90 px-3 py-1 text-center text-[11px] font-medium text-[var(--ink)] shadow-sm backdrop-blur-[1px]">
                              <span className="block truncate">{relatedEntryPreviewItem.name}</span>
                            </div>
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-[var(--border)] bg-white">
                          <SeqViz
                            name=""
                            seq={relatedEntryPreviewPayload.seq}
                            annotations={relatedEntryPreviewAnnotations}
                            selection={relatedEntryPreviewSelection}
                            viewer="linear"
                            showComplement={true}
                            showIndex={true}
                            zoom={relatedEntryPreviewSelection ? { linear: 70 } : undefined}
                            style={{ width: "100%", height: "300px" }}
                          />
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="flex h-[560px] items-center justify-center text-sm text-[var(--muted)]">
                      No plasmid map available.
                    </div>
                  )}
                </div>

                {relatedEntryPreviewSelection ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-alt)] px-4 py-3 text-sm">
                    <span className="font-medium text-[var(--ink)]">ORF span</span>
                    <span className="ml-2 text-[var(--muted)]">
                      {relatedEntryPreviewSelection.start + 1}-{relatedEntryPreviewSelection.end} nt
                    </span>
                  </div>
                ) : null}
              </div>

              <div className="space-y-3">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-alt)] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Metadata</div>
                  <div className="mt-3 space-y-2">
                    {relatedEntryPreviewMetadataRows.length === 0 ? (
                      <div className="text-sm text-[var(--muted)]">No plasmid metadata available.</div>
                    ) : (
                      relatedEntryPreviewMetadataRows.map((row) => (
                        <div
                          key={`related-preview-metadata-${row.label}`}
                          className="flex items-start justify-between gap-3 text-sm"
                        >
                          <span className="text-[var(--muted)]">{row.label}</span>
                          <span className="min-w-0 text-right font-medium text-[var(--ink)]">{row.value}</span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-alt)] p-4">
                  <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Map summary</div>
                  <div className="mt-3 space-y-2 text-sm">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[var(--muted)]">Sequence length</span>
                      <span className="font-medium text-[var(--ink)]">
                        {relatedEntryPreviewPayload ? `${relatedEntryPreviewPayload.seq.length.toLocaleString()} bp` : "—"}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[var(--muted)]">Annotations</span>
                      <span className="font-medium text-[var(--ink)]">
                        {relatedEntryPreviewPayload ? relatedEntryPreviewPayload.annotations.length.toLocaleString() : "—"}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[var(--muted)]">Source</span>
                      <span className="font-medium capitalize text-[var(--ink)]">
                        {relatedEntryPreviewPayload?.source ?? "—"}
                      </span>
                    </div>
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-[var(--muted)]">Viewer</span>
                      <span className="font-medium capitalize text-[var(--ink)]">{relatedEntryPreviewMode}</span>
                    </div>
                  </div>
                </div>

                {relatedEntryPreviewOrfAnnotation ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-alt)] p-4 text-sm">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Target ORF</div>
                    <div className="mt-2 font-medium text-[var(--ink)]">{relatedEntryPreviewTargetLabel}</div>
                    <div className="mt-1 text-[var(--muted)]">
                      {(relatedEntryPreviewOrfAnnotation.type || "feature").toUpperCase()} •{" "}
                      {relatedEntryPreviewOrfAnnotation.start + 1}-{relatedEntryPreviewOrfAnnotation.end} nt
                    </div>
                  </div>
                ) : null}

                {relatedEntryPreviewMatch?.matchedName && relatedEntryPreviewMatch.matchedName !== relatedEntryPreviewItem.name ? (
                  <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-alt)] p-4 text-sm">
                    <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Matched via</div>
                    <div className="mt-2 font-medium text-[var(--ink)]">{relatedEntryPreviewMatch.matchedName}</div>
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {annotationModalMode ? (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/40 px-4 py-6"
          role="dialog"
          aria-modal="true"
          onMouseDown={() => {
            if (!annotationSaveBusy) closeAnnotationModal();
          }}
        >
          <div
            className="w-full max-w-xl rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-xl"
            onMouseDown={(event) => event.stopPropagation()}
          >
            <div className="mb-4 flex items-center justify-between">
              <div className="text-sm font-semibold">
                {annotationModalMode === "domain"
                  ? "Add Region"
                  : annotationModalMode === "track"
                    ? "Add Map Track Item"
                    : annotationModalMode === "construct"
                      ? "Add Construct"
                      : "Link Related Entry"}
              </div>
              <button
                type="button"
                className="rounded-md border border-[var(--border)] px-2 py-1 text-xs text-[var(--muted)]"
                onClick={closeAnnotationModal}
                disabled={annotationSaveBusy}
              >
                Close
              </button>
            </div>

            {annotationModalMode === "domain" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Name</div>
                  <input
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={domainNameInput}
                    onChange={(event) => setDomainNameInput(event.target.value)}
                    placeholder="Domain label"
                  />
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Color</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      className="h-8 w-10 rounded border border-[var(--border)] bg-transparent p-0"
                      value={colorForPicker(
                        domainColorInput,
                        domainPalette[activeProtein.domains.length % domainPalette.length]
                      )}
                      onChange={(event) => setDomainColorInput(event.target.value)}
                    />
                    <input
                      className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                      value={domainColorInput}
                      onChange={(event) => setDomainColorInput(event.target.value)}
                      placeholder="#E6C684"
                    />
                  </div>
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Start</div>
                  <input
                    type="number"
                    min={1}
                    max={activeProtein.length}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={domainStartInput}
                    onChange={(event) => setDomainStartInput(event.target.value)}
                  />
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">End</div>
                  <input
                    type="number"
                    min={1}
                    max={activeProtein.length}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={domainEndInput}
                    onChange={(event) => setDomainEndInput(event.target.value)}
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  <div className="mb-1 text-[var(--muted)]">Description (optional)</div>
                  <textarea
                    rows={2}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={domainDescriptionInput}
                    onChange={(event) => setDomainDescriptionInput(event.target.value)}
                    placeholder="Functional note"
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  <div className="mb-1 text-[var(--muted)]">Status (optional)</div>
                  <input
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={domainStatusInput}
                    onChange={(event) => setDomainStatusInput(event.target.value)}
                    placeholder="Resolved / Predicted"
                  />
                </label>
              </div>
            ) : null}

            {annotationModalMode === "track" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Track</div>
                  <select
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={trackTypeInput}
                    onChange={(event) => setTrackTypeInput(event.target.value)}
                  >
                    {trackOptions.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Color</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      className="h-8 w-10 rounded border border-[var(--border)] bg-transparent p-0"
                      value={colorForPicker(
                        trackColorInput,
                        trackOptions.find((item) => item.id === trackTypeInput)?.color ?? trackPalette[0]
                      )}
                      onChange={(event) => setTrackColorInput(event.target.value)}
                    />
                    <input
                      className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                      value={trackColorInput}
                      onChange={(event) => setTrackColorInput(event.target.value)}
                      placeholder="#7C3AED"
                    />
                  </div>
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Label</div>
                  <input
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={trackLabelInput}
                    onChange={(event) => setTrackLabelInput(event.target.value)}
                    placeholder="Residue note"
                  />
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Position</div>
                  <input
                    type="number"
                    min={1}
                    max={activeProtein.length}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={trackPositionInput}
                    onChange={(event) => setTrackPositionInput(event.target.value)}
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  <div className="mb-1 text-[var(--muted)]">Description (optional)</div>
                  <textarea
                    rows={2}
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={trackDescriptionInput}
                    onChange={(event) => setTrackDescriptionInput(event.target.value)}
                    placeholder="Context / experiment note"
                  />
                </label>
              </div>
            ) : null}

            {annotationModalMode === "construct" ? (
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Label</div>
                  <input
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={constructLabelInput}
                    onChange={(event) => setConstructLabelInput(event.target.value)}
                    placeholder="FL / truncation"
                  />
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Range (optional)</div>
                  <input
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={constructRangeInput}
                    onChange={(event) => setConstructRangeInput(event.target.value)}
                    placeholder="1-559"
                  />
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">System (optional)</div>
                  <input
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={constructSystemInput}
                    onChange={(event) => setConstructSystemInput(event.target.value)}
                    placeholder="Insect / E. coli"
                  />
                </label>
                <label className="text-xs">
                  <div className="mb-1 text-[var(--muted)]">Status (optional)</div>
                  <input
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={constructStatusInput}
                    onChange={(event) => setConstructStatusInput(event.target.value)}
                    placeholder="Active / Reduced"
                  />
                </label>
                <label className="text-xs sm:col-span-2">
                  <div className="mb-1 text-[var(--muted)]">Color</div>
                  <div className="flex items-center gap-2">
                    <input
                      type="color"
                      className="h-8 w-10 rounded border border-[var(--border)] bg-transparent p-0"
                      value={colorForPicker(
                        constructColorInput,
                        constructPalette[activeProtein.constructs.length % constructPalette.length]
                      )}
                      onChange={(event) => setConstructColorInput(event.target.value)}
                    />
                    <input
                      className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                      value={constructColorInput}
                      onChange={(event) => setConstructColorInput(event.target.value)}
                      placeholder="#34D399"
                    />
                  </div>
                </label>
              </div>
            ) : null}

            {annotationModalMode === "related" ? (
              <div className="space-y-3">
                <label className="block text-xs">
                  <div className="mb-1 text-[var(--muted)]">Registry entry</div>
                  <select
                    className="w-full rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-2 py-1.5 text-sm outline-none"
                    value={relatedRegistrySelectionInput}
                    onChange={(event) => setRelatedRegistrySelectionInput(event.target.value)}
                  >
                    <option value="">Select an entry</option>
                    {unlinkedRelatedEntryOptions.map((item) => {
                      const match = relatedEntryMatchById.get(item.id);
                      const suffix = match ? ` - ${match.reason}` : "";
                      return (
                        <option key={`related-option-${item.id}`} value={item.id}>
                          {item.name} ({item.kind}){suffix}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <div className="rounded-lg border border-[var(--border)] bg-[var(--bg-mid)] p-3 text-xs text-[var(--muted)]">
                  Strong matches are detected from shared UniProt IDs, exact normalized names, and names with at least
                  95% similarity. Weaker matches stay as suggestions until linked manually.
                </div>
                {relatedEntryMatches.suggestedEntries.length > 0 ? (
                  <div>
                    <div className="mb-2 text-[10px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                      Suggested entries
                    </div>
                    <div className="space-y-2">
                      {relatedEntryMatches.suggestedEntries.slice(0, 6).map((entry) => (
                        <div
                          key={`related-modal-suggestion-${entry.item.id}`}
                          className="rounded-md border border-[var(--border)] bg-[var(--bg-mid)] px-3 py-2 text-xs"
                        >
                          <div className="font-semibold text-[var(--ink)]">{entry.item.name}</div>
                          <div className="mt-1 text-[var(--muted)]">
                            {entry.item.kind} • {entry.reason}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {annotationSaveError ? (
              <div className="mt-3 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-xs text-red-700">
                {annotationSaveError}
              </div>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-md border border-[var(--border)] px-3 py-1.5 text-xs"
                onClick={closeAnnotationModal}
                disabled={annotationSaveBusy}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-md bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-60"
                onClick={handleSaveAnnotation}
                disabled={annotationSaveBusy}
              >
                {annotationSaveBusy ? "Saving..." : "Save"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

    </aside>
  );
}
