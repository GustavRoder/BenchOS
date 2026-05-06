import {
  ChevronDown,
  ChevronUp,
  Copy,
  Dna,
  FileText,
  FolderUp,
  Lock as LockIcon,
  Scissors,
  Save,
  Search,
  Target,
  WandSparkles,
  X,
} from "lucide-react";
import { createPortal } from "react-dom";
import { SeqViz } from "seqviz";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ChangeEvent as ReactChangeEvent, type ClipboardEvent as ReactClipboardEvent, type FormEvent as ReactFormEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";

import {
  fetchRegistryAttachments,
  fetchRegistryAttachmentSeqviz,
  type SeqVizPayload,
} from "../../api";
import WorkspaceSidebarChatAction from "../../components/WorkspaceSidebarChatAction";
import { useLocalWorkspaceSidebar } from "../../hooks/useLocalWorkspaceSidebar";
import type { SequenceWorkspaceController } from "../../hooks/useSequenceWorkspace";
import { useSidebarWidthCompact } from "../../hooks/useSidebarWidthCompact";
import type { Attachment, RegistryItem } from "../../types";
import {
  DEFAULT_DNA_PARAMS,
  formatAlignmentRows,
  needlemanWunsch,
  smithWaterman,
} from "./alignmentUtils";
import {
  analyzeCodonUsage,
  CODON_TABLES,
  optimizeCodons,
  type CodonUsageTable,
} from "./codonUtils";
import { digestSequence, findAllCutSites, getUniqueCutters, type CutSite } from "./digestUtils";
import { ENZYME_DATABASE, ENZYME_SETS, type RestrictionEnzyme } from "./enzymeDatabase";
import {
  designMutagenesis,
  type Mutation,
  type MutagenesisPrimer,
  type MutationType,
  type MutagenesisMethod,
} from "./mutagenesisUtils";
import { findORFs, translateRegion } from "./orfUtils";
import {
  DEFAULT_PRIMER_CONSTRAINTS,
  designPrimerPairs,
  designSequencingPrimers,
  calculateTm,
  type PrimerCandidate,
  type PrimerConstraints,
  type PrimerPairResult,
} from "./primerDesigner";
import { normalizeDnaSequence, reverseComplement } from "./primerUtils";
import { DESIGNED_PRIMER_COLORS } from "./sequenceAnalysisConstants";
import ConstructViewer, { type ConstructPrimerSelection } from "./ConstructViewer";
import {
  buildReplicationForkPrimerFromSelection,
  complementStrand,
  type SequenceConstruct,
} from "./constructTypes";
import {
  buildConstructSeed,
  createConstructForSubstrate,
  defaultSequenceForSubstrate,
  getConstructValidationIssues,
  isConstructSubstrateType,
} from "./sequenceState";
import {
  getSubstrateLabel,
  SEQUENCE_SUBSTRATE_OPTIONS,
  type SequenceMoleculeType,
  type SequenceSubstrateType,
  type SequenceTopology,
} from "./substrateTypes";
import { copyTextToClipboard } from "../tools/labToolUtils";

type SequenceViewProps = {
  registry: RegistryItem[];
  workspace: SequenceWorkspaceController;
  openRegistryRequest: { registryId: number; token: number } | null;
  createRequestToken: number;
  onPromoteToRegistry: (payload: {
    title: string;
    sequence: string;
    annotations: SeqVizPayload["annotations"];
    substrateType: SequenceSubstrateType;
    topology: SequenceTopology;
    moleculeType: SequenceMoleculeType;
    constructs: SequenceConstruct[];
  }) => Promise<Pick<RegistryItem, "id" | "name" | "kind">>;
  onSaveRegistryBacked: (payload: {
    registryId: number;
    title: string;
    sequence: string;
    annotations: SeqVizPayload["annotations"];
    substrateType: SequenceSubstrateType;
    topology: SequenceTopology;
    moleculeType: SequenceMoleculeType;
    constructs: SequenceConstruct[];
    sourceAttachmentId?: number | null;
    existing: Pick<RegistryItem, "description" | "isPublic" | "metadata">;
  }) => Promise<{
    item: RegistryItem;
    attachments: Attachment[];
    sourceAttachmentId: number | null;
  }>;
  onCreatePrimerRegistryItems: (
    primers: Array<{
      name: string;
      sequence: string;
      tm: number;
      gcPercent: number;
      type: string;
      comment?: string;
    }>,
    options?: {
      sourceRegistryId?: number | null;
    }
  ) => Promise<Array<{ id: number }>>;
  onOpenChat: () => void;
};

type SequenceInspectorSectionKey =
  | "inspector"
  | "features"
  | "attachments";

type SeqForgeFeatureDraft = {
  label: string;
  type: string;
  start: number;
  end: number;
  color: string;
  notes: string;
  codonTableName: string;
};

type DigestSiteSelection = {
  enzymeName: string;
  start: number;
  end: number;
  cutTop: number;
  cutBottom: number;
};

type DigestHighlight = {
  start: number;
  end: number;
  color?: string;
};

type DigestGelBand = {
  length: number;
  top: number;
  width: number;
  intensity: number;
};

type DigestGelLaneSpec = {
  id: string;
  label: string;
  bandLengths: number[];
  kind: "plasmid" | "enzyme" | "combined";
};

type DigestGelLane = DigestGelLaneSpec & {
  bands: DigestGelBand[];
};

const SEQFORGE_ANNOTATION_COLORS: Record<string, string> = {
  CDS: "#007aff",
  promoter: "#34c759",
  terminator: "#ff3b30",
  ori: "#ff9500",
  rep_origin: "#ff9500",
  resistance: "#af52de",
  tag: "#5ac8fa",
  misc_feature: "#8e8e93",
  regulatory: "#ffcc00",
  gene: "#007aff",
  primer_bind: "#5ac8fa",
  protein_bind: "#af52de",
  RBS: "#ffcc00",
  source: "#aeaeb2",
  misc_RNA: "#34c759",
  mRNA: "#34c759",
  sig_peptide: "#ff6482",
  transit_peptide: "#ff6482",
  mat_peptide: "#ff6482",
};

const SEQFORGE_ANNOTATION_TYPES = [
  "CDS",
  "promoter",
  "terminator",
  "ori",
  "tag",
  "resistance",
  "misc_feature",
  "regulatory",
  "gene",
  "rep_origin",
  "primer_bind",
  "protein_bind",
  "RBS",
  "source",
  "misc_RNA",
  "mRNA",
  "sig_peptide",
  "transit_peptide",
  "mat_peptide",
] as const;

const SEQVIZ_FALLBACK_COLORS = [
  "#9DEAED",
  "#8FDE8C",
  "#CFF283",
  "#8CDEBD",
  "#F0A3CE",
  "#F7C672",
  "#F07F7F",
  "#FAA887",
  "#F099F7",
  "#C59CFF",
  "#6B81FF",
  "#85A6FF",
] as const;

const FEATURE_CODON_TABLE_KEY = "benchosCodonTable";
const FEATURE_PRIMER_5_KEY = "benchosPrimer5";
const FEATURE_PRIMER_3_KEY = "benchosPrimer3";
const STOP_CODONS = new Set(["TAA", "TAG", "TGA"]);

const DEFAULT_OPEN_SECTIONS: Record<SequenceInspectorSectionKey, boolean> = {
  inspector: true,
  features: true,
  attachments: false,
};

type SequenceEditorSelection = {
  start: number;
  end: number;
};

type SequenceToolModal =
  | null
  | "primerDesign"
  | "primerFeature"
  | "digest"
  | "alignment"
  | "mutagenesis"
  | "crispr";

type CrisprPamPosition = "5prime" | "3prime";

type CrisprVariant = {
  id: string;
  name: string;
  pam: string;
  guideLength: number;
  pamPosition: CrisprPamPosition;
};

type CrisprGuideCandidate = {
  id: string;
  guide: string;
  pam: string;
  variantId: string;
  variantName: string;
  strand: 1 | -1;
  start: number;
  end: number;
  cutSite: number;
  gcPercent: number;
  score: number;
  warnings: string[];
};

const CRISPR_VARIANTS: readonly CrisprVariant[] = [
  { id: "spcas9", name: "SpCas9", pam: "NGG", guideLength: 20, pamPosition: "3prime" },
  { id: "spcas9-nag", name: "SpCas9 (NAG)", pam: "NAG", guideLength: 20, pamPosition: "3prime" },
  { id: "spcas9-ng", name: "SpCas9-NG", pam: "NGN", guideLength: 20, pamPosition: "3prime" },
  { id: "spry", name: "SpRY Cas9", pam: "NNN", guideLength: 20, pamPosition: "3prime" },
  { id: "sacas9", name: "SaCas9", pam: "NNGRRT", guideLength: 21, pamPosition: "3prime" },
  { id: "ascas12a", name: "AsCas12a", pam: "TTTV", guideLength: 21, pamPosition: "5prime" },
  { id: "lbcas12a", name: "LbCas12a", pam: "TTTV", guideLength: 21, pamPosition: "5prime" },
] as const;

const DIGEST_GROUP_LABELS = ["Unique cutters", "Dual cutters", "Blunt cutters", "5' overhang", "3' overhang"] as const;

const DEFAULT_DIGEST_GROUP_OPEN: Record<(typeof DIGEST_GROUP_LABELS)[number], boolean> = {
  "Unique cutters": true,
  "Dual cutters": false,
  "Blunt cutters": false,
  "5' overhang": false,
  "3' overhang": false,
};

const DIGEST_GEL_PERCENT_OPTIONS = [0.8, 1.0, 1.5, 2.0] as const;

const DIGEST_LADDERS = {
  "1kb_plus": { label: "1 kb Plus", bands: [12000, 10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 700, 500] },
  "100bp": { label: "100 bp Ladder", bands: [1500, 1200, 1000, 900, 800, 700, 600, 500, 400, 300, 200, 100] },
  "mixed": { label: "Mixed Range", bands: [10000, 8000, 6000, 5000, 4000, 3000, 2000, 1500, 1000, 750, 500, 250] },
} as const;

type DigestLadderId = keyof typeof DIGEST_LADDERS;

const IUPAC_BASES: Record<string, string[]> = {
  A: ["A"],
  C: ["C"],
  G: ["G"],
  T: ["T"],
  R: ["A", "G"],
  Y: ["C", "T"],
  S: ["G", "C"],
  W: ["A", "T"],
  K: ["G", "T"],
  M: ["A", "C"],
  B: ["C", "G", "T"],
  D: ["A", "G", "T"],
  H: ["A", "C", "T"],
  V: ["A", "C", "G"],
  N: ["A", "C", "G", "T"],
};

function normalizeRegistryKind(kind: string) {
  return kind.trim().toLowerCase();
}

function isSequenceRegistryCandidate(item: RegistryItem) {
  const kind = normalizeRegistryKind(item.kind);
  return (
    kind === "plasmid" ||
    kind === "expression" ||
    kind === "linear dna" ||
    kind === "pcr product" ||
    kind === "transcription bubble" ||
    kind === "mismatch bubble" ||
    kind === "replication fork"
  );
}

function isLikelySequenceAttachment(fileName: string) {
  const normalized = fileName.toLowerCase();
  return (
    normalized.endsWith(".dna") ||
    normalized.endsWith(".gb") ||
    normalized.endsWith(".gbk") ||
    normalized.endsWith(".genbank") ||
    normalized.endsWith(".ape") ||
    normalized.endsWith(".fa") ||
    normalized.endsWith(".fasta") ||
    normalized.endsWith(".fna") ||
    normalized.endsWith(".seq") ||
    normalized.endsWith(".txt")
  );
}

function formatRegistryMetadataValue(value: unknown): string | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const trimmed = value.trim();
    return trimmed ? trimmed : null;
  }
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.length ? `${value.length} item${value.length === 1 ? "" : "s"}` : null;
  if (typeof value === "object") return "Available";
  return null;
}

function SequenceInspectorSection({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: ReactNode;
  }) {
  return (
    <section className={`sequence-inspector-section${open ? " open" : ""}`}>
      <button className="sequence-inspector-toggle" type="button" onClick={onToggle} aria-expanded={open}>
        <span>{title}</span>
        <ChevronDown size={14} className="sequence-inspector-toggle-icon" />
      </button>
      {open ? <div className="sequence-inspector-body">{children}</div> : null}
    </section>
  );
}

function SequenceInspectorPane({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section className="sequence-inspector-section open sequence-inspector-section-fixed">
      <div className="sequence-inspector-title">{title}</div>
      <div className="sequence-inspector-body">{children}</div>
    </section>
  );
}

function formatPercent(value: number) {
  return `${(value * 100).toFixed(1)}%`;
}

function formatBasePairs(value: number) {
  return `${value.toLocaleString()} bp`;
}

function clampScore(value: number) {
  return Math.max(0, Math.min(100, value));
}

function computeGcPercent(sequence: string) {
  if (!sequence.length) return 0;
  let gcCount = 0;
  for (const base of sequence) {
    if (base === "G" || base === "C") gcCount += 1;
  }
  return (gcCount / sequence.length) * 100;
}

function basesPair(left: string, right: string) {
  const normalizedLeft = left.toUpperCase();
  const normalizedRight = right.toUpperCase();
  return (
    (normalizedLeft === "A" && normalizedRight === "T") ||
    (normalizedLeft === "T" && normalizedRight === "A") ||
    (normalizedLeft === "G" && normalizedRight === "C") ||
    (normalizedLeft === "C" && normalizedRight === "G")
  );
}

function matchesPamPattern(pam: string, pattern: string) {
  if (pam.length !== pattern.length) return false;
  const normalizedPam = pam.toUpperCase();
  const normalizedPattern = pattern.toUpperCase();
  for (let index = 0; index < normalizedPattern.length; index += 1) {
    const allowed = IUPAC_BASES[normalizedPattern[index]];
    if (!allowed?.includes(normalizedPam[index])) return false;
  }
  return true;
}

function scoreCrisprGuide(guide: string) {
  const gcPercent = computeGcPercent(guide);
  const warnings: string[] = [];
  let score = 72 - Math.abs(gcPercent - 50) * 1.35;

  if (guide.startsWith("G")) score += 4;
  if (/(AAAA|CCCC|GGGG)/.test(guide)) {
    score -= 10;
    warnings.push("Homopolymer run");
  }
  if (/TTTT/.test(guide)) {
    score -= 18;
    warnings.push("Contains TTTT");
  }
  if (gcPercent < 35) warnings.push("Low GC");
  if (gcPercent > 75) warnings.push("High GC");

  return {
    gcPercent,
    score: clampScore(Math.round(score)),
    warnings,
  };
}

function findCrisprGuides(
  sequence: string,
  options: { variant: CrisprVariant; guideLength?: number; offset?: number }
) {
  const normalized = normalizeDnaSequence(sequence);
  if (!normalized) return [];
  const guideLength = Math.max(17, Math.min(24, Math.floor(options.guideLength ?? options.variant.guideLength)));
  const offset = options.offset ?? 0;
  const pamPattern = options.variant.pam;
  const pamLength = pamPattern.length;
  const results: CrisprGuideCandidate[] = [];

  for (let index = 0; index < normalized.length; index += 1) {
    let plusGuideStart = 0;
    let plusGuideEnd = 0;
    let plusPamStart = 0;
    let plusPamEnd = 0;
    if (options.variant.pamPosition === "3prime") {
      plusGuideStart = index;
      plusGuideEnd = index + guideLength;
      plusPamStart = plusGuideEnd;
      plusPamEnd = plusPamStart + pamLength;
    } else {
      plusPamStart = index;
      plusPamEnd = index + pamLength;
      plusGuideStart = plusPamEnd;
      plusGuideEnd = plusGuideStart + guideLength;
    }

    if (plusGuideEnd <= normalized.length && plusPamEnd <= normalized.length) {
      const guide = normalized.slice(plusGuideStart, plusGuideEnd);
      const plusPam = normalized.slice(plusPamStart, plusPamEnd);
      if (guide.length === guideLength && matchesPamPattern(plusPam, pamPattern)) {
        const metrics = scoreCrisprGuide(guide);
        results.push({
          id: `crispr-plus-${options.variant.id}-${offset + plusGuideStart}`,
          guide,
          pam: plusPam,
          variantId: options.variant.id,
          variantName: options.variant.name,
          strand: 1,
          start: offset + plusGuideStart,
          end: offset + plusGuideEnd,
          cutSite:
            options.variant.pamPosition === "3prime"
              ? offset + plusGuideEnd - 3
              : offset + plusGuideStart + 18,
          gcPercent: metrics.gcPercent,
          score: metrics.score,
          warnings: metrics.warnings,
        });
      }
    }

    let minusGuideStart = 0;
    let minusGuideEnd = 0;
    let minusPamStart = 0;
    let minusPamEnd = 0;
    if (options.variant.pamPosition === "3prime") {
      minusPamStart = index;
      minusPamEnd = index + pamLength;
      minusGuideStart = minusPamEnd;
      minusGuideEnd = minusGuideStart + guideLength;
    } else {
      minusGuideStart = index;
      minusGuideEnd = index + guideLength;
      minusPamStart = minusGuideEnd;
      minusPamEnd = minusPamStart + pamLength;
    }

    if (minusGuideEnd <= normalized.length && minusPamEnd <= normalized.length) {
      const minusPam = reverseComplement(normalized.slice(minusPamStart, minusPamEnd));
      const minusGuideWindow = normalized.slice(minusGuideStart, minusGuideEnd);
      const guideOnReverse = reverseComplement(minusGuideWindow);
      if (guideOnReverse.length === guideLength && matchesPamPattern(minusPam, pamPattern)) {
        const metrics = scoreCrisprGuide(guideOnReverse);
        results.push({
          id: `crispr-minus-${options.variant.id}-${offset + minusGuideStart}`,
          guide: guideOnReverse,
          pam: minusPam,
          variantId: options.variant.id,
          variantName: options.variant.name,
          strand: -1,
          start: offset + minusGuideStart,
          end: offset + minusGuideEnd,
          cutSite:
            options.variant.pamPosition === "3prime"
              ? offset + minusGuideStart + 3
              : offset + minusGuideEnd - 18,
          gcPercent: metrics.gcPercent,
          score: metrics.score,
          warnings: metrics.warnings,
        });
      }
    }
  }

  return results
    .sort((left, right) =>
      right.score - left.score
      || Math.abs(50 - left.gcPercent) - Math.abs(50 - right.gcPercent)
      || left.start - right.start
    )
    .slice(0, 100);
}

function normalizeSelectionRange(start: number, end: number): SequenceEditorSelection {
  return {
    start: Math.max(0, Math.min(start, end)),
    end: Math.max(0, Math.max(start, end)),
  };
}

function applySequenceEditToAnnotations(
  annotations: SeqVizPayload["annotations"],
  selection: SequenceEditorSelection,
  insertedSequence: string,
): SeqVizPayload["annotations"] {
  const removedLength = Math.max(0, selection.end - selection.start);
  const insertedLength = insertedSequence.length;
  const delta = insertedLength - removedLength;
  return annotations
    .map((annotation) => {
      let start = annotation.start;
      let end = annotation.end;
      if (end <= selection.start) {
        return annotation;
      }
      if (start >= selection.end) {
        return {
          ...annotation,
          start: start + delta,
          end: end + delta,
        };
      }
      if (start >= selection.start && end <= selection.end) {
        return null;
      }
      if (start < selection.start && end > selection.end) {
        return {
          ...annotation,
          end: end + delta,
        };
      }
      if (start < selection.start && end > selection.start) {
        return {
          ...annotation,
          end: Math.max(selection.start, selection.start + insertedLength),
        };
      }
      if (start < selection.end && end > selection.end) {
        return {
          ...annotation,
          start: selection.start + insertedLength,
          end: end + delta,
        };
      }
      return annotation;
    })
    .filter((annotation): annotation is SeqVizPayload["annotations"][number] => annotation != null)
    .map((annotation, index) => {
      const nextStart = Math.max(0, Math.min(annotation.start, annotation.end - 1));
      const nextEnd = Math.max(nextStart + 1, annotation.end);
      return {
        ...annotation,
        start: nextStart,
        end: nextEnd,
        id:
          typeof annotation.id === "string" && annotation.id.trim()
            ? annotation.id.trim()
            : buildSequenceSeqVizAnnotationId(annotation, index),
      };
    });
}

function clampConstructIndex(value: number, max: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(max, Math.floor(value)));
}

function buildSequenceSeqVizAnnotationId(
  annotation: { name?: string; start?: number; end?: number; type?: string; direction?: number },
  index: number
) {
  const safeType =
    (annotation.type ?? "feature")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "feature";
  const safeName =
    (annotation.name ?? "item")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "item";
  const start = Number.isFinite(Number(annotation.start)) ? Math.floor(Number(annotation.start)) : 0;
  const end = Number.isFinite(Number(annotation.end)) ? Math.floor(Number(annotation.end)) : 0;
  const direction = annotation.direction === -1 ? "r" : annotation.direction === 1 ? "f" : "u";
  return `seqviz-${safeType}-${safeName}-${start}-${end}-${direction}-${index}`;
}

function getFeatureDirectionLabel(direction?: number) {
  if (direction === -1) return "reverse";
  if (direction === 1) return "forward";
  return "unspecified";
}

type SeqVizSelectionPayload = {
  start?: number;
  end?: number;
  name?: string;
  type?: string;
  annotation?: {
    id?: string;
    name?: string;
    start?: number;
    end?: number;
  };
};

function getSeqForgeAnnotationColor(type: string) {
  return SEQFORGE_ANNOTATION_COLORS[type] ?? SEQFORGE_ANNOTATION_COLORS.misc_feature;
}

function getSeqVizFallbackColor(index: number) {
  return SEQVIZ_FALLBACK_COLORS[index % SEQVIZ_FALLBACK_COLORS.length];
}

function getResolvedAnnotationColor(
  annotation: SeqVizPayload["annotations"][number],
  index: number,
) {
  return annotation.color || getSeqVizFallbackColor(index);
}

function collapseOverviewAnnotations(
  annotations: SeqVizPayload["annotations"],
  sequenceLength: number,
) {
  const normalized = annotations
    .map((annotation, index) => {
      const start = Math.max(0, Math.min(sequenceLength - 1, annotation.start));
      const end = Math.max(start + 1, Math.min(sequenceLength, annotation.end));
      return {
        annotation,
        index,
        start,
        end,
        length: end - start,
      };
    })
    .filter((entry) => entry.end > entry.start)
    .sort((left, right) => {
      if (right.length !== left.length) return right.length - left.length;
      if (left.start !== right.start) return left.start - right.start;
      return left.index - right.index;
    });

  const kept: typeof normalized = [];
  for (const candidate of normalized) {
    const containedByExisting = kept.some(
      (entry) => candidate.start >= entry.start && candidate.end <= entry.end
    );
    if (!containedByExisting) kept.push(candidate);
  }

  return kept.sort((left, right) => left.start - right.start).map((entry) => entry.annotation);
}

function parseFeatureNotesMetadata(notes: string | undefined) {
  const raw = (notes ?? "").trim();
  if (!raw) {
    return {
      codonTableName: CODON_TABLES[0].name,
      userNotes: "",
    };
  }
  const lines = raw.split(/\r?\n/);
  let codonTableName = CODON_TABLES[0].name;
  const userLines: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith(`${FEATURE_CODON_TABLE_KEY}=`)) {
      const value = trimmed.slice(FEATURE_CODON_TABLE_KEY.length + 1).trim();
      if (value) codonTableName = value;
      continue;
    }
    userLines.push(line);
  }
  return {
    codonTableName,
    userNotes: userLines.join("\n").trim(),
  };
}

function buildFeatureNotes(userNotes: string, codonTableName: string) {
  const lines = [`${FEATURE_CODON_TABLE_KEY}=${codonTableName}`];
  if (userNotes.trim()) lines.push(userNotes.trim());
  return lines.join("\n");
}

function parsePrimerNotesMetadata(notes: string | undefined) {
  const raw = (notes ?? "").trim();
  if (!raw) {
    return {
      primer5: "",
      primer3: "",
      userNotes: "",
    };
  }
  const lines = raw.split(/\r?\n/);
  let primer5 = "";
  let primer3 = "";
  const userLines: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed.startsWith(`${FEATURE_PRIMER_5_KEY}=`)) {
      primer5 = trimmed.slice(FEATURE_PRIMER_5_KEY.length + 1).trim();
      continue;
    }
    if (trimmed.startsWith(`${FEATURE_PRIMER_3_KEY}=`)) {
      primer3 = trimmed.slice(FEATURE_PRIMER_3_KEY.length + 1).trim();
      continue;
    }
    userLines.push(line);
  }
  return {
    primer5,
    primer3,
    userNotes: userLines.join("\n").trim(),
  };
}

function getPrimerAnnotationMetadata(annotation: SeqVizPayload["annotations"][number]) {
  const parsed = parsePrimerNotesMetadata(annotation.notes);
  if (annotation.primer5 != null || annotation.primer3 != null) {
    return {
      primer5: annotation.primer5 ?? "",
      primer3: annotation.primer3 ?? "",
      userNotes: (annotation.notes ?? "").trim(),
    };
  }
  return parsed;
}

function buildSeqForgeFeatureDraft(
  annotation: SeqVizPayload["annotations"][number] | null,
  sequenceLength: number,
  resolvedColor?: string,
  defaultRange?: { start: number; end: number } | null,
): SeqForgeFeatureDraft {
  if (annotation) {
    const parsedNotes = parseFeatureNotesMetadata(annotation.notes);
    return {
      label: annotation.name ?? "",
      type: annotation.type ?? "misc_feature",
      start: Math.max(1, annotation.start + 1),
      end: Math.max(1, annotation.end),
      color: resolvedColor || annotation.color || getSeqForgeAnnotationColor(annotation.type ?? "misc_feature"),
      notes: parsedNotes.userNotes,
      codonTableName: parsedNotes.codonTableName,
    };
  }
  if (defaultRange) {
    const start = Math.max(1, defaultRange.start + 1);
    const end = Math.max(start, defaultRange.end);
    return {
      label: "New Feature",
      type: "misc_feature",
      start,
      end,
      color: getSeqForgeAnnotationColor("misc_feature"),
      notes: "",
      codonTableName: CODON_TABLES[0].name,
    };
  }
  return {
    label: "New Feature",
    type: "misc_feature",
    start: 1,
    end: Math.max(1, Math.min(100, sequenceLength || 100)),
    color: getSeqForgeAnnotationColor("misc_feature"),
    notes: "",
    codonTableName: CODON_TABLES[0].name,
  };
}

function createSavedPrimerAnnotation(
  name: string,
  primer: PrimerCandidate,
  color: string,
  notes?: string,
): SeqVizPayload["annotations"][number] {
  return {
    id: `primer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    name,
    start: primer.start,
    end: primer.end,
    direction: primer.strand,
    color,
    type: "primer_bind",
    primerSequence: primer.sequence,
    primer5: "",
    primer3: "",
    notes,
  };
}

function toMutagenesisPrimerAnnotation(primer: MutagenesisPrimer): SeqVizPayload["annotations"][number] {
  return {
    id: `${primer.name}-${primer.start}-${primer.end}-${primer.strand}`,
    name: primer.name,
    start: primer.start,
    end: primer.end,
    direction: primer.strand,
    color: primer.color ?? DESIGNED_PRIMER_COLORS.mutagenesis,
    type: "primer_bind",
    primerSequence: primer.sequence,
    primer5: "",
    primer3: "",
    notes: primer.description,
  };
}

function sliceAnnotationsForWindow(
  annotations: SeqVizPayload["annotations"],
  windowStart: number,
  windowEnd: number,
): SeqVizPayload["annotations"] {
  return annotations.flatMap((annotation) => {
    const annotationStart = Math.max(0, annotation.start);
    const annotationEnd = Math.max(annotationStart + 1, annotation.end);
    if (annotationEnd <= windowStart || annotationStart >= windowEnd) return [];
    const start = Math.max(0, annotationStart - windowStart);
    const end = Math.max(start + 1, Math.min(windowEnd, annotationEnd) - windowStart);
    return [{
      ...annotation,
      start,
      end,
    }];
  });
}

function projectAnnotationToMutant(
  annotation: SeqVizPayload["annotations"][number],
  mutation: Mutation,
): SeqVizPayload["annotations"][number] | null {
  const annotationStart = Math.max(0, annotation.start);
  const annotationEnd = Math.max(annotationStart + 1, annotation.end);
  const mutationStart = mutation.position;
  const referenceMutationEnd = mutation.position + mutation.originalBases.length;
  const delta = mutation.newBases.length - mutation.originalBases.length;

  if (annotationEnd <= mutationStart) {
    return annotation;
  }
  if (annotationStart >= referenceMutationEnd) {
    return {
      ...annotation,
      start: annotationStart + delta,
      end: Math.max(annotationStart + delta + 1, annotationEnd + delta),
    };
  }
  return {
    ...annotation,
    start: annotationStart,
    end: Math.max(annotationStart + 1, annotationEnd + delta),
  };
}

function digestGroupLabel(enzyme: RestrictionEnzyme, cutCount: number) {
  if (cutCount === 1) return "Unique cutters";
  if (cutCount === 2) return "Dual cutters";
  if (enzyme.overhang === "blunt") return "Blunt cutters";
  return enzyme.overhang === "5prime" ? "5' overhang" : "3' overhang";
}

function mapDigestBandTop(length: number, maxLength: number, gelPercentage: number) {
  const safeLength = Math.max(length, 1);
  const safeMax = Math.max(maxLength, 1);
  const normalized = Math.min(1, safeLength / safeMax);
  const laneTop = 6;
  const laneBottom = 94;
  const gelStretch = 0.94 + gelPercentage * 0.04;
  return laneTop + (1 - normalized) * (laneBottom - laneTop) * gelStretch;
}

function buildDigestGelBands(
  lengths: number[],
  maxLength: number,
  gelPercentage: number,
  intensitySeed = 0.45,
): DigestGelBand[] {
  return [...lengths]
    .sort((left, right) => right - left)
    .map((length, index) => {
      const ratio = length / Math.max(maxLength, 1);
      return {
        length,
        top: mapDigestBandTop(length, maxLength, gelPercentage),
        width: 32 + Math.max(0, 58 - index * 4),
        intensity: Math.max(0.28, Math.min(1, intensitySeed + ratio * 0.5)),
      };
    });
}

function getSeqVizFeatureIdFromTarget(target: EventTarget | null) {
  if (!(target instanceof Element)) return null;
  const featureElement = target.closest(
    ".la-vz-annotation, .la-vz-circular-label, .la-vz-annotation-label, .la-vz-label-line"
  );
  if (!(featureElement instanceof Element)) return null;
  return (
    featureElement.getAttribute("id") ??
    featureElement.parentElement?.querySelector(".la-vz-circular-label[id]")?.getAttribute("id") ??
    null
  );
}

export default function SequenceView({
  registry,
  workspace,
  openRegistryRequest,
  createRequestToken,
  onPromoteToRegistry,
  onSaveRegistryBacked,
  onCreatePrimerRegistryItems,
  onOpenChat,
}: SequenceViewProps) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const linearSeqVizFrameRef = useRef<HTMLDivElement | null>(null);
  const linearOverviewTrackRef = useRef<HTMLDivElement | null>(null);
  const sequenceSetupInputRef = useRef<HTMLInputElement | null>(null);
  const primerMeasureRef = useRef<HTMLSpanElement | null>(null);
  const linearOverviewDragRef = useRef<{ pointerId: number; offsetRatio: number } | null>(null);
  const sequenceSelectionGestureRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    hadSelection: boolean;
    moved: boolean;
  } | null>(null);
  const sequenceSelectionClearPendingRef = useRef(false);
  const lastHandledCreateTokenRef = useRef(0);
  const lastHandledOpenTokenRef = useRef(0);
  const [query, setQuery] = useState("");
  const [openSections, setOpenSections] =
    useState<Record<SequenceInspectorSectionKey, boolean>>(DEFAULT_OPEN_SECTIONS);
  const [primerMode, setPrimerMode] = useState<"pcr" | "sequencing">("pcr");
  const [primerStatus, setPrimerStatus] = useState<string | null>(null);
  const [mutagenesisStatus, setMutagenesisStatus] = useState<string | null>(null);
  const [promoteBusy, setPromoteBusy] = useState(false);
  const [savePrimersBusy, setSavePrimersBusy] = useState(false);
  const [primerConstraints, setPrimerConstraints] = useState<PrimerConstraints>({
    ...DEFAULT_PRIMER_CONSTRAINTS,
    productSizeMin: 100,
    productSizeMax: 2000,
  });
  const [primerPairs, setPrimerPairs] = useState<PrimerPairResult[]>([]);
  const [sequencingPrimers, setSequencingPrimers] = useState<PrimerCandidate[]>([]);
  const [selectedPrimerPairIndexes, setSelectedPrimerPairIndexes] = useState<number[]>([]);
  const [selectedSequencingPrimerIndexes, setSelectedSequencingPrimerIndexes] = useState<number[]>([]);
  const [enzymeQuery, setEnzymeQuery] = useState("");
  const [selectedEnzymeNames, setSelectedEnzymeNames] = useState<string[]>([]);
  const [digestCircular, setDigestCircular] = useState(false);
  const [digestGelPercentage, setDigestGelPercentage] = useState<number>(1.0);
  const [digestLadderId, setDigestLadderId] = useState<DigestLadderId>("1kb_plus");
  const [digestGroupOpen, setDigestGroupOpen] =
    useState<Record<string, boolean>>(DEFAULT_DIGEST_GROUP_OPEN);
  const [orfMinLength, setOrfMinLength] = useState(100);
  const [orfIncludePartial, setOrfIncludePartial] = useState(false);
  const [codonTableName, setCodonTableName] = useState(CODON_TABLES[0].name);
  const [alignmentSequence, setAlignmentSequence] = useState("");
  const [mutationType, setMutationType] = useState<MutationType>("substitution");
  const [mutagenesisMethod, setMutagenesisMethod] = useState<MutagenesisMethod>("quikchange");
  const [mutationNewBases, setMutationNewBases] = useState("");
  const [saveBusy, setSaveBusy] = useState(false);
  const [primerOverlay5Prime, setPrimerOverlay5Prime] = useState("");
  const [primerOverlay3Prime, setPrimerOverlay3Prime] = useState("");
  const [primerCharWidth, setPrimerCharWidth] = useState(9.5);
  const [forkPrimerEditorOpen, setForkPrimerEditorOpen] = useState(false);
  const [constructPrimerSelection, setConstructPrimerSelection] = useState<ConstructPrimerSelection | null>(null);
  const [substrateChooserByTab, setSubstrateChooserByTab] = useState<Record<string, boolean>>({});
  const [activeConstructIndexByTab, setActiveConstructIndexByTab] = useState<Record<string, number>>({});
  const [selectedFeatureIdByTab, setSelectedFeatureIdByTab] = useState<Record<string, string | null>>({});
  const [featureCreateModeByTab, setFeatureCreateModeByTab] = useState<Record<string, boolean>>({});
  const [featureDraft, setFeatureDraft] = useState<SeqForgeFeatureDraft>(() =>
    buildSeqForgeFeatureDraft(null, 0),
  );
  const [plasmidViewModeByTab, setPlasmidViewModeByTab] = useState<Record<string, "plasmid" | "sequence">>({});
  const [workspaceSetupCollapsedByTab, setWorkspaceSetupCollapsedByTab] = useState<Record<string, boolean>>({});
  const [sequenceSelectionByTab, setSequenceSelectionByTab] = useState<Record<string, SequenceEditorSelection>>({});
  const [linearFocusSelectionByTab, setLinearFocusSelectionByTab] = useState<Record<string, SequenceEditorSelection | null>>({});
  const [sequenceViewerResetByTab, setSequenceViewerResetByTab] = useState<Record<string, number>>({});
  const [sequenceContextMenu, setSequenceContextMenu] = useState<{ x: number; y: number } | null>(null);
  const [sequenceContextSelectionByTab, setSequenceContextSelectionByTab] = useState<Record<string, SequenceEditorSelection | null>>({});
  const [openToolModal, setOpenToolModal] = useState<SequenceToolModal>(null);
  const [mutagenesisSelectionByTab, setMutagenesisSelectionByTab] = useState<Record<string, SequenceEditorSelection | null>>({});
  const [alignmentSelectionByTab, setAlignmentSelectionByTab] = useState<Record<string, SequenceEditorSelection | null>>({});
  const [crisprSelectionByTab, setCrisprSelectionByTab] = useState<Record<string, SequenceEditorSelection | null>>({});
  const [previewedMutagenesisPrimersByTab, setPreviewedMutagenesisPrimersByTab] = useState<Record<string, SeqVizPayload["annotations"]>>({});
  const [digestAnchorSelectionByTab, setDigestAnchorSelectionByTab] = useState<Record<string, DigestSiteSelection | null>>({});
  const [digestHighlightsByTab, setDigestHighlightsByTab] = useState<Record<string, DigestHighlight[]>>({});
  const [linearViewportByTab, setLinearViewportByTab] = useState<Record<string, SequenceEditorSelection | null>>({});
  const [linearViewportSpanByTab, setLinearViewportSpanByTab] = useState<Record<string, number>>({});
  const [crisprVariantId, setCrisprVariantId] = useState<string>(CRISPR_VARIANTS[0].id);
  const [crisprGuideLength, setCrisprGuideLength] = useState(CRISPR_VARIANTS[0].guideLength);
  const [selectedCrisprGuideId, setSelectedCrisprGuideId] = useState<string | null>(null);
  const [crisprStatus, setCrisprStatus] = useState<string | null>(null);
  const {
    sidebarCollapsed,
    sidebarWidth,
    layoutStyle,
    resizerTitle,
    handleResizePointerDown,
    toggleSidebarCollapsed,
  } = useLocalWorkspaceSidebar({
    storageKey: "labbook.sequenceSidebar",
    defaultWidth: 300,
    minWidth: 220,
    maxWidth: 420,
  });
  useEffect(() => {
    if (typeof document === "undefined") return;
    document.documentElement.style.setProperty("--sequence-topbar-offset", `${sidebarCollapsed ? 0 : sidebarWidth + 12}px`);
    return () => {
      document.documentElement.style.removeProperty("--sequence-topbar-offset");
    };
  }, [sidebarCollapsed, sidebarWidth]);
  const sidebarToolbarCompact = useSidebarWidthCompact(sidebarRef, 290);

  const registryCandidates = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return registry
      .filter(isSequenceRegistryCandidate)
      .filter((item) => {
        if (!normalizedQuery) return true;
        return `${item.name} ${item.kind} ${item.description ?? ""}`.toLowerCase().includes(normalizedQuery);
      })
      .sort((left, right) => left.name.localeCompare(right.name));
  }, [query, registry]);

  useEffect(() => {
    if (!createRequestToken) return;
    if (lastHandledCreateTokenRef.current === createRequestToken) return;
    lastHandledCreateTokenRef.current = createRequestToken;
    workspace.createDraft({
      title: "",
      sequence: "",
      substrateType: "plasmid",
      topology: "circular",
      moleculeType: "dsDNA",
      constructs: [],
    });
  }, [createRequestToken, workspace]);

  useEffect(() => {
    if (!openRegistryRequest) return;
    if (lastHandledOpenTokenRef.current === openRegistryRequest.token) return;
    lastHandledOpenTokenRef.current = openRegistryRequest.token;
    const item = registry.find((entry) => entry.id === openRegistryRequest.registryId);
    if (!item || !isSequenceRegistryCandidate(item)) return;
    workspace.openRegistryItem(item);
  }, [openRegistryRequest, registry, workspace.openRegistryItem]);

  useEffect(() => {
    if (!workspace.activeTab) return;
    setOpenSections(DEFAULT_OPEN_SECTIONS);
    setPrimerStatus(null);
    setPrimerPairs([]);
    setSequencingPrimers([]);
    setSelectedPrimerPairIndexes([]);
    setSelectedSequencingPrimerIndexes([]);
    setAlignmentSequence("");
    setSelectedEnzymeNames([]);
    setDigestCircular(workspace.activeTab.topology === "circular");
    setDigestGelPercentage(1.0);
    setDigestLadderId("1kb_plus");
    setDigestGroupOpen(DEFAULT_DIGEST_GROUP_OPEN);
    setMutationNewBases("");
    setForkPrimerEditorOpen(false);
    setSelectedCrisprGuideId(null);
    setCrisprStatus(null);
  }, [workspace.activeTabKey]);

  useEffect(() => {
    if (!workspace.activeTabKey || !workspace.activeTab || workspace.activeTab.source !== "draft") return;
    setSubstrateChooserByTab((current) =>
      workspace.activeTabKey && current[workspace.activeTabKey] == null
        ? { ...current, [workspace.activeTabKey]: true }
        : current
    );
  }, [workspace.activeTab, workspace.activeTabKey]);

  useEffect(() => {
    if (!workspace.activeTab || workspace.activeTab.substrateType !== "plasmid") return;
    setPlasmidViewModeByTab((current) =>
      current[workspace.activeTab!.key] ? current : { ...current, [workspace.activeTab!.key]: "plasmid" }
    );
  }, [workspace.activeTab]);

  useEffect(() => {
    setSequenceContextMenu(null);
  }, [workspace.activeTab?.key]);

  useEffect(() => {
    if (!workspace.activeTab || workspace.activeTab.source !== "registry" || !workspace.activeTab.registryId) return;
    if (!workspace.activeTab.loading) return;
    const tab = workspace.activeTab;
    const item = registry.find((entry) => entry.id === tab.registryId);
    if (!item) {
      workspace.setTabError(tab.key, "Registry item not found.");
      return;
    }
    let cancelled = false;
    const load = async () => {
      try {
        const attachments = await fetchRegistryAttachments(item.id);
        const prioritized = [...attachments].sort((left, right) => {
          const leftPriority = isLikelySequenceAttachment(left.fileName) ? 0 : 1;
          const rightPriority = isLikelySequenceAttachment(right.fileName) ? 0 : 1;
          return leftPriority - rightPriority || left.fileName.localeCompare(right.fileName);
        });

        let payload = null;
        let sourceAttachmentId: number | null = null;
        for (const attachment of prioritized) {
          try {
            payload = await fetchRegistryAttachmentSeqviz(item.id, attachment.id);
            sourceAttachmentId = attachment.id;
            break;
          } catch {
            // Try the next attachment until a supported sequence file parses.
          }
        }

        if (cancelled) return;
        workspace.applyRegistryPayload(item, payload, attachments, sourceAttachmentId);
        if (!payload) {
          workspace.setTabError(tab.key, "No parseable sequence attachment found for this registry item yet.");
        }
      } catch (error) {
        if (cancelled) return;
        workspace.setTabError(tab.key, error instanceof Error ? error.message : "Unable to load sequence data.");
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [
    registry,
    workspace.activeTab,
    workspace.applyRegistryPayload,
    workspace.setTabError,
  ]);

  const activeTab = workspace.activeTab;
  const isReadOnly = !activeTab || activeTab.isLocked || !activeTab.canEdit;
  const normalizedSequence = useMemo(
    () => normalizeDnaSequence(activeTab?.sequence ?? ""),
    [activeTab?.sequence]
  );
  const isConstructSubstrate = activeTab ? isConstructSubstrateType(activeTab.substrateType) : false;
  const plasmidViewMode = activeTab
    ? plasmidViewModeByTab[activeTab.key] ?? (activeTab.topology === "circular" ? "plasmid" : "sequence")
    : "plasmid";
  const workspaceSetupCollapsed = activeTab ? workspaceSetupCollapsedByTab[activeTab.key] ?? false : false;
  const shouldShowSequenceSeqViz = Boolean(activeTab && !isConstructSubstrate);
  const shouldShowCircularMap =
    shouldShowSequenceSeqViz && plasmidViewMode === "plasmid" && activeTab?.topology === "circular";
  const shouldShowLinearMap =
    shouldShowSequenceSeqViz && plasmidViewMode === "plasmid" && activeTab?.topology !== "circular";
  const shouldShowLinearView =
    shouldShowSequenceSeqViz && (plasmidViewMode === "sequence" || shouldShowLinearMap);
  const activeSequenceSelection = activeTab
    ? sequenceSelectionByTab[activeTab.key] ?? { start: 0, end: 0 }
    : { start: 0, end: 0 };
  const linearFocusSelection = activeTab ? linearFocusSelectionByTab[activeTab.key] ?? null : null;
  const sequenceViewerResetToken = activeTab ? sequenceViewerResetByTab[activeTab.key] ?? 0 : 0;
  const contextMenuSelection = activeTab ? sequenceContextSelectionByTab[activeTab.key] ?? null : null;

  useLayoutEffect(() => {
    const input = sequenceSetupInputRef.current;
    if (!input || !activeTab || workspaceSetupCollapsed) return;
    if (activeSequenceSelection.end <= activeSequenceSelection.start) return;
    const sequenceLength = activeTab.sequence.length;
    const start = Math.min(activeSequenceSelection.start, sequenceLength);
    const end = Math.min(activeSequenceSelection.end, sequenceLength);
    if (end <= start) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(start, end, "forward");
  }, [
    activeSequenceSelection.end,
    activeSequenceSelection.start,
    activeTab?.key,
    activeTab?.sequence.length,
    workspaceSetupCollapsed,
  ]);
  const mutagenesisSelection = activeTab ? mutagenesisSelectionByTab[activeTab.key] ?? null : null;
  const alignmentSelection = activeTab ? alignmentSelectionByTab[activeTab.key] ?? null : null;
  const crisprSelection = activeTab ? crisprSelectionByTab[activeTab.key] ?? null : null;
  const effectiveContextSelection =
    sequenceContextMenu && contextMenuSelection
      ? contextMenuSelection
      : activeSequenceSelection;
  const mutagenesisSelectionLength =
    mutagenesisSelection != null ? Math.max(0, mutagenesisSelection.end - mutagenesisSelection.start) : 0;
  const alignmentSelectionLength =
    alignmentSelection != null ? Math.max(0, alignmentSelection.end - alignmentSelection.start) : 0;
  const resolvedAlignmentMode: "global" | "local" = alignmentSelectionLength > 0 ? "local" : "global";
  const crisprSelectionLength =
    crisprSelection != null ? Math.max(0, crisprSelection.end - crisprSelection.start) : 0;
  const selectedConstructIndex = activeTab
    ? clampConstructIndex(
        activeConstructIndexByTab[activeTab.key] ?? 0,
        Math.max(0, activeTab.constructs.length - 1),
      )
    : 0;
  const primaryConstruct = activeTab?.constructs[selectedConstructIndex] ?? null;
  const showSubstrateChooser = activeTab ? substrateChooserByTab[activeTab.key] ?? false : false;
  const [topbarSlot, setTopbarSlot] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (typeof document === "undefined") return;
    let cancelled = false;
    const resolveSlot = () => {
      if (cancelled) return;
      const slot = document.getElementById("sequence-topbar-slot");
      if (slot) {
        setTopbarSlot(slot);
        return;
      }
      window.requestAnimationFrame(resolveSlot);
    };
    resolveSlot();
    return () => {
      cancelled = true;
    };
  }, []);
  const selectedCrisprVariant = useMemo(
    () => CRISPR_VARIANTS.find((variant) => variant.id === crisprVariantId) ?? CRISPR_VARIANTS[0],
    [crisprVariantId]
  );
  useEffect(() => {
    setCrisprGuideLength(selectedCrisprVariant.guideLength);
    setSelectedCrisprGuideId(null);
    setCrisprStatus(null);
  }, [selectedCrisprVariant]);

  const selectedCodonTable = useMemo<CodonUsageTable>(
    () => CODON_TABLES.find((table) => table.name === codonTableName) ?? CODON_TABLES[0],
    [codonTableName]
  );
  const selectionStats = useMemo(() => {
    if (!activeTab || activeSequenceSelection.end <= activeSequenceSelection.start) return null;
    const selectedBases = activeTab.sequence.slice(activeSequenceSelection.start, activeSequenceSelection.end);
    return {
      start: activeSequenceSelection.start + 1,
      end: activeSequenceSelection.end,
      length: activeSequenceSelection.end - activeSequenceSelection.start,
      tm: calculateTm(selectedBases),
    };
  }, [activeSequenceSelection.end, activeSequenceSelection.start, activeTab]);

  const digestHits = useMemo(
    () =>
      openToolModal === "digest" && normalizedSequence
        ? findAllCutSites(normalizedSequence, selectedEnzymeNames)
        : [],
    [normalizedSequence, openToolModal, selectedEnzymeNames]
  );
  const digestSelectedEnzymes = useMemo(
    () => ENZYME_DATABASE.filter((enzyme) => selectedEnzymeNames.includes(enzyme.name)),
    [selectedEnzymeNames]
  );
  const digestSummary = useMemo(
    () =>
      openToolModal === "digest" && normalizedSequence && selectedEnzymeNames.length > 0
        ? digestSequence(
            normalizedSequence,
            digestSelectedEnzymes,
            digestCircular
          )
        : null,
    [digestCircular, digestSelectedEnzymes, normalizedSequence, openToolModal, selectedEnzymeNames]
  );
  const uniqueCutters = useMemo(
    () => (normalizedSequence ? getUniqueCutters(normalizedSequence, 1) : []),
    [normalizedSequence]
  );
  const uniqueCutterHits = useMemo(
    () =>
      normalizedSequence
        ? findAllCutSites(
            normalizedSequence,
            uniqueCutters.map((enzyme) => enzyme.name)
          )
        : [],
    [normalizedSequence, uniqueCutters]
  );
  const seqVizEnzymes = useMemo(
    () =>
      (openToolModal === "digest" && selectedEnzymeNames.length
        ? ENZYME_DATABASE.filter((enzyme) => selectedEnzymeNames.includes(enzyme.name))
        : uniqueCutters
      ).map((enzyme) => ({
        name: enzyme.name,
        rseq: enzyme.sequence,
        fcut: enzyme.cutTop,
        rcut: enzyme.cutBottom,
        color: "#f59e0b",
      })),
    [openToolModal, selectedEnzymeNames, uniqueCutters]
  );
  const digestSiteEntries = useMemo(
    () =>
      normalizedSequence
        ? findAllCutSites(
            normalizedSequence,
            seqVizEnzymes.map((enzyme) => enzyme.name)
          ).flatMap(({ enzyme, sites }) =>
            sites.map((site) => ({
              enzymeName: enzyme.name,
              start: site.position,
              end: site.position + enzyme.sequence.length,
              cutTop: site.cutPositionTop,
              cutBottom: site.cutPositionBottom,
            }))
          )
        : [],
    [normalizedSequence, seqVizEnzymes]
  );
  const digestProductHighlights = activeTab ? digestHighlightsByTab[activeTab.key] ?? [] : [];
  const digestGroups = useMemo(() => {
    if (!normalizedSequence) return [];
    const allHits = findAllCutSites(normalizedSequence);
    const groups = new Map<string, Array<{ enzyme: RestrictionEnzyme; cutCount: number }>>();
    allHits.forEach(({ enzyme, sites }) => {
      const label = digestGroupLabel(enzyme, sites.length);
      const existing = groups.get(label) ?? [];
      existing.push({ enzyme, cutCount: sites.length });
      groups.set(label, existing);
    });
    return DIGEST_GROUP_LABELS
      .map((label) => ({
        label,
        enzymes: (groups.get(label) ?? []).sort((left, right) => left.enzyme.name.localeCompare(right.enzyme.name)),
      }))
      .filter((group) => group.enzymes.length > 0);
  }, [normalizedSequence]);
  const digestGelLaneSpecs = useMemo<DigestGelLaneSpec[]>(() => {
    if (!normalizedSequence) return [];

    const plasmidBandLength = Math.max(1, Math.round(normalizedSequence.length * 0.55));
    const lanes: DigestGelLaneSpec[] = [
      {
        id: "plasmid",
        label: activeTab?.substrateType === "plasmid" ? "Plasmid" : "Sequence",
        bandLengths: [plasmidBandLength],
        kind: "plasmid",
      },
    ];

    digestSelectedEnzymes.forEach((enzyme) => {
      const summary = digestSequence(normalizedSequence, [enzyme], digestCircular);
      lanes.push({
        id: `enzyme-${enzyme.name}`,
        label: enzyme.name,
        bandLengths: summary.fragments.map((fragment) => fragment.length),
        kind: "enzyme",
      });
    });

    if (selectedEnzymeNames.length > 1 && digestSummary) {
      lanes.push({
        id: "combined",
        label: "Combined",
        bandLengths: digestSummary.fragments.map((fragment) => fragment.length),
        kind: "combined",
      });
    }

    return lanes;
  }, [activeTab?.substrateType, digestCircular, digestSelectedEnzymes, digestSummary, normalizedSequence, selectedEnzymeNames]);
  const digestGelMaxLength = useMemo(() => {
    const ladderBands = DIGEST_LADDERS[digestLadderId].bands;
    const laneBands = digestGelLaneSpecs.flatMap((lane) => lane.bandLengths);
    return Math.max(normalizedSequence.length, ...laneBands, ...ladderBands, 1);
  }, [digestGelLaneSpecs, digestLadderId, normalizedSequence.length]);
  const digestGelLanes = useMemo<DigestGelLane[]>(
    () =>
      digestGelLaneSpecs.map((lane) => ({
        ...lane,
        bands: buildDigestGelBands(
          lane.bandLengths,
          digestGelMaxLength,
          digestGelPercentage,
          lane.kind === "plasmid" ? 0.9 : lane.kind === "combined" ? 0.42 : 0.48
        ),
      })),
    [digestGelLaneSpecs, digestGelMaxLength, digestGelPercentage]
  );
  const digestLaneGridColumns = useMemo(() => {
    return "repeat(auto-fit, 96px)";
  }, []);
  const digestLadderBands = useMemo(() => {
    const bands = DIGEST_LADDERS[digestLadderId].bands;
    return bands.map((length, index) => ({
      length,
      top: mapDigestBandTop(length, digestGelMaxLength, digestGelPercentage),
      width: 32 + Math.max(0, 24 - index),
      intensity: 0.72,
    }));
  }, [digestGelMaxLength, digestGelPercentage, digestLadderId]);
  const orfs = useMemo(
    () =>
      openToolModal === "digest" && normalizedSequence
        ? findORFs(normalizedSequence, { minLength: orfMinLength, includePartial: orfIncludePartial }).slice(0, 12)
        : [],
    [normalizedSequence, openToolModal, orfIncludePartial, orfMinLength]
  );
  const codonOptimization = useMemo(
    () => (openToolModal === "alignment" && normalizedSequence ? optimizeCodons(normalizedSequence, selectedCodonTable) : null),
    [normalizedSequence, openToolModal, selectedCodonTable]
  );
  const codonUsage = useMemo(
    () => (openToolModal === "alignment" && normalizedSequence ? analyzeCodonUsage(normalizedSequence, selectedCodonTable).slice(0, 12) : []),
    [normalizedSequence, openToolModal, selectedCodonTable]
  );
  const editableAnnotations = useMemo(
    () =>
      (activeTab?.annotations ?? []).map((annotation, index) => ({
        ...annotation,
        color: getResolvedAnnotationColor(annotation, index),
        id:
          typeof annotation.id === "string" && annotation.id.trim()
            ? annotation.id.trim()
            : buildSequenceSeqVizAnnotationId(annotation, index),
      })),
    [activeTab?.annotations]
  );
  const normalizedAlignmentSequence = useMemo(
    () => normalizeDnaSequence(alignmentSequence),
    [alignmentSequence]
  );
  const alignmentTarget = useMemo(() => {
    if (!normalizedSequence) {
      return { sequence: "", offset: 0 };
    }
    if (!alignmentSelection || alignmentSelection.end <= alignmentSelection.start) {
      return { sequence: normalizedSequence, offset: 0 };
    }
    const start = Math.max(0, Math.min(normalizedSequence.length - 1, alignmentSelection.start));
    const end = Math.max(start + 1, Math.min(normalizedSequence.length, alignmentSelection.end));
    return {
      sequence: normalizedSequence.slice(start, end),
      offset: start,
    };
  }, [alignmentSelection, normalizedSequence]);
  const alignmentResult = useMemo(() => {
    if (openToolModal !== "alignment" || !alignmentTarget.sequence || !normalizedAlignmentSequence) return null;
    return resolvedAlignmentMode === "global"
      ? needlemanWunsch(alignmentTarget.sequence, normalizedAlignmentSequence, DEFAULT_DNA_PARAMS)
      : smithWaterman(alignmentTarget.sequence, normalizedAlignmentSequence, DEFAULT_DNA_PARAMS);
  }, [alignmentTarget.sequence, normalizedAlignmentSequence, openToolModal, resolvedAlignmentMode]);
  const alignmentPreview = useMemo(() => {
    if (!alignmentResult || !normalizedSequence) return null;
    const alignedSpan = alignmentResult.alignedSeq1.replace(/-/g, "").length;
    const querySpan = alignmentResult.alignedSeq2.replace(/-/g, "").length;
    const span = Math.max(1, Math.max(alignedSpan, querySpan));
    const start = Math.max(
      0,
      Math.min(normalizedSequence.length - 1, alignmentTarget.offset + alignmentResult.startSeq1)
    );
    const end = Math.max(start + 1, Math.min(normalizedSequence.length, start + span));
    const flank = 40;
    const previewStart = Math.max(0, start - flank);
    const previewEnd = Math.min(normalizedSequence.length, end + flank);
    return {
      sequence: normalizedSequence.slice(previewStart, previewEnd),
      annotations: [
        ...sliceAnnotationsForWindow(editableAnnotations, previewStart, previewEnd),
        {
          id: "alignment-hit",
          name: "Alignment",
          start: start - previewStart,
          end: end - previewStart,
          direction: 1 as const,
          color: "#5ac8fa",
          type: "misc_feature",
          notes: `Identity ${(alignmentResult.identity * 100).toFixed(1)}% • Score ${alignmentResult.score}`,
        },
      ] satisfies SeqVizPayload["annotations"],
      summary: {
        start,
        end,
      },
    };
  }, [alignmentResult, alignmentTarget.offset, editableAnnotations, normalizedSequence]);
  const formattedAlignmentRows = useMemo(
    () => (alignmentResult ? formatAlignmentRows(alignmentResult, 100) : []),
    [alignmentResult]
  );
  const alignmentReferenceLabel = useMemo(() => {
    const title = activeTab?.title.trim();
    return title && title.length > 0 ? title : "Reference";
  }, [activeTab?.title]);
  const crisprSearchTarget = useMemo(() => {
    if (!normalizedSequence) {
      return { sequence: "", offset: 0, usesSelection: false };
    }
    if (!crisprSelection || crisprSelection.end <= crisprSelection.start) {
      return { sequence: normalizedSequence, offset: 0, usesSelection: false };
    }
    const start = Math.max(0, Math.min(normalizedSequence.length - 1, crisprSelection.start));
    const end = Math.max(start + 1, Math.min(normalizedSequence.length, crisprSelection.end));
    return {
      sequence: normalizedSequence.slice(start, end),
      offset: start,
      usesSelection: true,
    };
  }, [crisprSelection, normalizedSequence]);
  const crisprGuides = useMemo(
    () =>
      openToolModal === "crispr" && crisprSearchTarget.sequence
        ? findCrisprGuides(crisprSearchTarget.sequence, {
            guideLength: crisprGuideLength,
            variant: selectedCrisprVariant,
            offset: crisprSearchTarget.offset,
          })
        : [],
    [crisprGuideLength, crisprSearchTarget, openToolModal, selectedCrisprVariant]
  );
  const selectedCrisprGuide = useMemo(
    () => crisprGuides.find((guide) => guide.id === selectedCrisprGuideId) ?? crisprGuides[0] ?? null,
    [crisprGuides, selectedCrisprGuideId]
  );
  const crisprPreview = useMemo(() => {
    if (!normalizedSequence || !selectedCrisprGuide) return null;
    const guideLength = Math.max(1, selectedCrisprGuide.end - selectedCrisprGuide.start);
    const flank = Math.max(63, guideLength * 3 - 7);
    const guideMidpoint = selectedCrisprGuide.start + guideLength / 2;
    const previewStart = Math.max(0, Math.floor(guideMidpoint - flank));
    const previewEnd = Math.min(normalizedSequence.length, Math.ceil(guideMidpoint + flank));
    return {
      sequence: normalizedSequence.slice(previewStart, previewEnd),
      annotations: [
        ...sliceAnnotationsForWindow(editableAnnotations, previewStart, previewEnd),
        {
          id: "crispr-guide",
          name: `${selectedCrisprGuide.strand === 1 ? "Sense" : "Antisense"} guide`,
          start: selectedCrisprGuide.start - previewStart,
          end: selectedCrisprGuide.end - previewStart,
          direction: selectedCrisprGuide.strand,
          color: "#ef4444",
          type: "misc_feature",
          notes: `PAM ${selectedCrisprGuide.pam} • score ${selectedCrisprGuide.score}`,
        },
      ] satisfies SeqVizPayload["annotations"],
    };
  }, [editableAnnotations, normalizedSequence, selectedCrisprGuide]);
  useEffect(() => {
    if (!crisprGuides.length) {
      setSelectedCrisprGuideId(null);
      return;
    }
    setSelectedCrisprGuideId((current) =>
      current && crisprGuides.some((guide) => guide.id === current) ? current : crisprGuides[0].id
    );
  }, [crisprGuides]);
  const normalizedMutationNewBases = useMemo(
    () => normalizeDnaSequence(mutationNewBases),
    [mutationNewBases]
  );
  const mutagenesisSelectionRange = useMemo(() => {
    if (!mutagenesisSelection || !normalizedSequence) return null;
    const start = Math.max(0, Math.min(normalizedSequence.length, mutagenesisSelection.start));
    const end = Math.max(start, Math.min(normalizedSequence.length, mutagenesisSelection.end));
    return { start, end };
  }, [mutagenesisSelection, normalizedSequence]);
  const mutagenesisOriginalBases = useMemo(() => {
    if (!mutagenesisSelectionRange || !normalizedSequence || mutationType === "insertion") return "";
    return normalizedSequence.slice(mutagenesisSelectionRange.start, mutagenesisSelectionRange.end);
  }, [mutagenesisSelectionRange, mutationType, normalizedSequence]);
  const effectiveMutationType = useMemo<MutationType | null>(() => {
    if (!mutagenesisSelectionRange) return null;
    if (mutagenesisSelectionRange.end <= mutagenesisSelectionRange.start) {
      return "insertion";
    }
    return mutationType;
  }, [mutagenesisSelectionRange, mutationType]);
  const mutagenesisSelectionSummary = useMemo(() => {
    if (!mutagenesisSelectionRange) return "No selection";
    if (mutagenesisSelectionRange.end > mutagenesisSelectionRange.start) {
      return `Selection ${mutagenesisSelectionRange.start + 1}-${mutagenesisSelectionRange.end}`;
    }
    return `Base ${mutagenesisSelectionRange.start + 1}`;
  }, [mutagenesisSelectionRange]);
  const mutagenesisResult = useMemo(() => {
    if (
      openToolModal !== "mutagenesis" ||
      !activeTab ||
      !normalizedSequence ||
      !mutagenesisSelectionRange ||
      !effectiveMutationType
    ) {
      return null;
    }
    if (effectiveMutationType !== "deletion" && !normalizedMutationNewBases) {
      return null;
    }
    try {
      return designMutagenesis(
        normalizedSequence,
        activeTab.title.trim() || "sequence",
        {
          type: effectiveMutationType,
          position: mutagenesisSelectionRange.start,
          originalBases: mutagenesisOriginalBases,
          newBases: normalizedMutationNewBases,
        },
        mutagenesisMethod
      );
    } catch {
      return null;
    }
  }, [
    activeTab,
    mutagenesisMethod,
    mutagenesisOriginalBases,
    mutagenesisSelectionRange,
    normalizedSequence,
    normalizedMutationNewBases,
    openToolModal,
    effectiveMutationType,
  ]);
  const mutagenesisPreview = useMemo(() => {
    if (!activeTab || !normalizedSequence || !mutagenesisSelectionRange) return null;
    const position = mutagenesisSelectionRange.start;
    const selectionEnd = mutagenesisSelectionRange.end;
    const leftFlank = 50;
    const rightFlank = 50;
    const referenceStart = Math.max(0, position - leftFlank);
    const referenceEnd = Math.min(
      normalizedSequence.length,
      Math.max(selectionEnd, position + 1) + rightFlank
    );
    const mutation: Mutation | null = effectiveMutationType
      ? {
          type: effectiveMutationType,
          position,
          originalBases: mutagenesisOriginalBases,
          newBases: normalizedMutationNewBases,
        }
      : null;
    const referenceAnnotations: SeqVizPayload["annotations"] = [
      ...sliceAnnotationsForWindow(editableAnnotations, referenceStart, referenceEnd),
      {
        id: "mutagenesis-reference-selection",
        name: selectionEnd > position ? "Selected region" : "Insertion site",
        start: Math.max(0, position - referenceStart),
        end: Math.max(
          Math.max(0, position - referenceStart) + 1,
          Math.min(referenceEnd, Math.max(selectionEnd, position + 1)) - referenceStart
        ),
        color: "#ff3b30",
        direction: 1,
        type: "misc_feature",
      },
    ];

    if (mutagenesisResult) {
      mutagenesisResult.primers.forEach((primer, index) => {
        if (primer.end <= referenceStart || primer.start >= referenceEnd) return;
        const start = Math.max(0, primer.start - referenceStart);
        const end = Math.max(start + 1, Math.min(referenceEnd, primer.end) - referenceStart);
        referenceAnnotations.push({
          id: `mutagenesis-reference-primer-${index}`,
          name: primer.name,
          start,
          end,
          direction: primer.strand,
          color: primer.color ?? DESIGNED_PRIMER_COLORS.mutagenesis,
          type: "primer_bind",
          primerSequence: primer.sequence,
        });
      });
    }

    if (!mutagenesisResult || !effectiveMutationType) {
      return {
        referenceSequence: normalizedSequence.slice(referenceStart, referenceEnd),
        referenceAnnotations,
        referenceRange: {
          start: referenceStart + 1,
          end: referenceEnd,
        },
        mutantSequence: null,
        mutantRange: null as { start: number; end: number } | null,
        mutantAnnotations: [] as SeqVizPayload["annotations"],
      };
    }

    const mutantSelectionSpan =
      effectiveMutationType === "deletion" ? 1 : Math.max(1, normalizedMutationNewBases.length);
    const mutantStart = Math.max(0, position - leftFlank);
    const mutantEnd = Math.min(
      mutagenesisResult.mutantSequence.length,
      position + mutantSelectionSpan + rightFlank
    );
    const mutantAnnotations: SeqVizPayload["annotations"] = [
      ...(
        mutation
          ? sliceAnnotationsForWindow(
              editableAnnotations
                .map((annotation) => projectAnnotationToMutant(annotation, mutation))
                .filter((annotation): annotation is NonNullable<typeof annotation> => annotation != null),
              mutantStart,
              mutantEnd
            )
          : []
      ),
      {
        id: "mutagenesis-mutant-selection",
        name:
          effectiveMutationType === "insertion"
            ? "Inserted"
            : effectiveMutationType === "deletion"
              ? "Deletion junction"
              : "Mutated region",
        start: Math.max(0, position - mutantStart),
        end: Math.max(
          Math.max(0, position - mutantStart) + 1,
          position - mutantStart + mutantSelectionSpan
        ),
        color: "#ff3b30",
        direction: 1,
        type: "misc_feature",
      },
    ];

    return {
      referenceSequence: normalizedSequence.slice(referenceStart, referenceEnd),
      referenceAnnotations,
      referenceRange: {
        start: referenceStart + 1,
        end: referenceEnd,
      },
      mutantSequence: mutagenesisResult.mutantSequence.slice(mutantStart, mutantEnd),
      mutantRange: {
        start: mutantStart + 1,
        end: mutantEnd,
      },
      mutantAnnotations,
    };
  }, [
    activeTab,
    mutagenesisResult,
    mutagenesisSelectionRange,
    mutagenesisOriginalBases,
    editableAnnotations,
    normalizedMutationNewBases.length,
    normalizedMutationNewBases,
    normalizedSequence,
    effectiveMutationType,
  ]);

  const renderSelectionStatsPopup = () => {
    const hasSelection = Boolean(selectionStats);
    const selectionLabel = hasSelection ? `${selectionStats!.start}-${selectionStats!.end}` : "None";
    const selectionLengthLabel = hasSelection ? `${selectionStats!.length} bp` : "0 bp";
    const selectionTmLabel = hasSelection ? `${selectionStats!.tm.toFixed(1)} C` : "Tm n/a";
    return (
      <div className="sequence-selection-callout">
        <div className="sequence-selection-callout-line">
          <span className="sequence-selection-callout-label">Selection</span>
          <span className="sequence-selection-callout-stat">
            <strong>
              {selectionLabel}
            </strong>
          </span>
          <span className="sequence-selection-callout-separator">•</span>
          <span className="sequence-selection-callout-stat">{selectionLengthLabel}</span>
          <span className="sequence-selection-callout-separator">•</span>
          <span className="sequence-selection-callout-stat">{selectionTmLabel}</span>
        </div>
        <div className="sequence-selection-callout-actions">
          <button
            type="button"
            className="ghost small"
            onClick={() => handleCreatePrimerFromSelection(1)}
            disabled={!hasSelection || isReadOnly}
          >
            Forward primer
          </button>
          <button
            type="button"
            className="ghost small"
            onClick={() => handleCreatePrimerFromSelection(-1)}
            disabled={!hasSelection || isReadOnly}
          >
            Reverse primer
          </button>
          <button
            type="button"
            className="ghost small"
            onClick={toggleCreateFeatureForm}
            disabled={!hasSelection || isReadOnly}
          >
            Define feature
          </button>
        </div>
      </div>
    );
  };

  const overlayAnnotations = useMemo(() => {
    const overlays: SeqVizPayload["annotations"] = [];
    if (mutagenesisResult) {
      mutagenesisResult.primers.forEach((primer) => {
        overlays.push(toMutagenesisPrimerAnnotation(primer));
      });
    }
    if (activeTab) {
      overlays.push(...(previewedMutagenesisPrimersByTab[activeTab.key] ?? []));
    }
    return overlays;
  }, [activeTab, mutagenesisResult, previewedMutagenesisPrimersByTab]);
  const displayAnnotations = useMemo(
    () => [
      ...editableAnnotations,
      ...overlayAnnotations.map((annotation, index) => ({
        ...annotation,
        id:
          typeof annotation.id === "string" && annotation.id.trim()
            ? annotation.id.trim()
            : buildSequenceSeqVizAnnotationId(annotation, editableAnnotations.length + index),
      })),
    ],
    [editableAnnotations, overlayAnnotations]
  );
  const selectedFeature = useMemo(() => {
    if (!activeTab) return null;
    const selectedId = selectedFeatureIdByTab[activeTab.key] ?? null;
    if (!selectedId) return null;
    return editableAnnotations.find((annotation) => annotation.id === selectedId) ?? null;
  }, [activeTab, editableAnnotations, selectedFeatureIdByTab]);
  const selectedFeatureSelection = useMemo(() => {
    if (!selectedFeature || !activeTab?.sequence.length) return undefined;
    const start = Math.max(0, Math.min(activeTab.sequence.length - 1, selectedFeature.start));
    const end = Math.max(start + 1, Math.min(activeTab.sequence.length, selectedFeature.end));
    if (end <= start) return undefined;
    return { start, end };
  }, [activeTab?.sequence.length, selectedFeature]);

  useLayoutEffect(() => {
    if (openToolModal !== "primerFeature" || !selectedFeature?.primerSequence) return;
    const measure = () => {
      const probe = primerMeasureRef.current;
      if (!probe) return;
      const width = probe.getBoundingClientRect().width;
      const count = Number(probe.dataset.count || "12");
      if (!width || !count) return;
      const nextWidth = width / count;
      setPrimerCharWidth((current) => (Math.abs(current - nextWidth) < 0.05 ? current : nextWidth));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [openToolModal, selectedFeature?.id, selectedFeature?.primerSequence, primerOverlay5Prime, primerOverlay3Prime]);

  const createPrimerCandidateFromSelection = (strand: 1 | -1): PrimerCandidate | null => {
    if (!activeTab || activeSequenceSelection.end <= activeSequenceSelection.start) return null;
    const start = activeSequenceSelection.start;
    const end = activeSequenceSelection.end;
    const selectedBases = activeTab.sequence.slice(start, end);
    const primerSequence = strand === 1 ? selectedBases : reverseComplement(selectedBases);
    if (!primerSequence) return null;
    return {
      sequence: primerSequence,
      start,
      end,
      strand,
      tm: calculateTm(primerSequence),
      gc: computeGcPercent(primerSequence) / 100,
      hairpinDG: 0,
      dimerDG: 0,
      score: 0,
      penalties: [],
    };
  };

  const handleCreatePrimerFromSelection = (strand: 1 | -1) => {
    if (!activeTab || isReadOnly) return;
    const primer = createPrimerCandidateFromSelection(strand);
    if (!primer) return;
    const titleRoot = activeTab.title.trim() || "Sequence";
    const primerAnnotation: SeqVizPayload["annotations"][number] = {
      id: `primer-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      name: strand === 1 ? `${titleRoot} FWD` : `${titleRoot} REV`,
      start: primer.start,
      end: primer.end,
      direction: primer.strand,
      color: strand === 1 ? DESIGNED_PRIMER_COLORS.forward : DESIGNED_PRIMER_COLORS.reverse,
      type: "primer_bind",
      primerSequence: primer.sequence,
      primer5: "",
      primer3: "",
    };
    workspace.updateActiveAnnotations([...editableAnnotations, primerAnnotation]);
    selectFeatureId(primerAnnotation.id ?? null);
    setFeatureCreateModeByTab((current) => ({ ...current, [activeTab.key]: false }));
  };

  const handlePrimerFeatureDoubleClick = (annotation: SeqVizPayload["annotations"][number]) => {
    if (!activeTab || !annotation.primerSequence) return;
    selectFeatureId(annotation.id ?? null);
    setFeatureCreateModeByTab((current) => ({ ...current, [activeTab.key]: false }));
    const parsed = getPrimerAnnotationMetadata(annotation);
    setPrimerOverlay5Prime(parsed.primer5);
    setPrimerOverlay3Prime(parsed.primer3);
    setOpenToolModal("primerFeature");
  };

  const closePrimerOverlay = () => {
    setOpenToolModal(null);
    setPrimerOverlay5Prime("");
    setPrimerOverlay3Prime("");
  };

  const applyPrimerOverlay = () => {
    if (!activeTab || !selectedFeature?.id || isReadOnly || selectedFeature.type !== "primer_bind") {
      return;
    }
    const parsed = getPrimerAnnotationMetadata(selectedFeature);
    const primerSequence = selectedFeature.primerSequence ?? "";
    const bindingSequence = primerSequence.slice(
      parsed.primer5.length,
      Math.max(parsed.primer5.length, primerSequence.length - parsed.primer3.length)
    );
    const liveSequence = `${primerOverlay5Prime}${bindingSequence}${primerOverlay3Prime}`;
    const nextNotes = parsed.userNotes.trim();
    const nextAnnotations = editableAnnotations.map((annotation) =>
      annotation.id === selectedFeature.id
        ? {
            ...annotation,
            primerSequence: liveSequence,
            primer5: primerOverlay5Prime,
            primer3: primerOverlay3Prime,
            notes: nextNotes || undefined,
          }
        : annotation
    );
    workspace.updateActiveAnnotations(nextAnnotations);
    workspace.updateActiveTitle(activeTab.title);
    selectFeatureId(selectedFeature.id ?? null);
    setPrimerStatus("Primer updated.");
    closePrimerOverlay();
  };

  const circularSeqVizSelection = useMemo(() => {
    if (selectedFeatureSelection) return selectedFeatureSelection;
    if (activeSequenceSelection.end > activeSequenceSelection.start) return activeSequenceSelection;
    return undefined;
  }, [activeSequenceSelection, selectedFeatureSelection]);
  const linearSeqVizSelection = useMemo(() => {
    if (sequenceContextMenu && contextMenuSelection) {
      return contextMenuSelection;
    }
    if (linearFocusSelection) {
      return linearFocusSelection;
    }
    if (activeSequenceSelection.end > activeSequenceSelection.start) {
      return activeSequenceSelection;
    }
    if (selectedFeatureSelection) {
      return selectedFeatureSelection;
    }
    return undefined;
  }, [activeSequenceSelection, contextMenuSelection, linearFocusSelection, selectedFeatureSelection, sequenceContextMenu]);

  const filteredEnzymes = useMemo(() => {
    const normalizedQuery = enzymeQuery.trim().toLowerCase();
    return ENZYME_DATABASE.filter((enzyme) => (normalizedQuery ? enzyme.name.toLowerCase().includes(normalizedQuery) : enzyme.isCommon)).slice(0, 18);
  }, [enzymeQuery]);
  const substrateOptionMap = useMemo(
    () => new Map(SEQUENCE_SUBSTRATE_OPTIONS.map((option) => [option.id, option])),
    []
  );

  const constructValidation = useMemo(
    () =>
      activeTab
        ? activeTab.constructs.map((construct) => ({
            construct,
            issues: getConstructValidationIssues(construct, normalizedSequence),
          }))
        : [],
    [activeTab, normalizedSequence]
  );
  const activeConstructIssues = primaryConstruct
    ? constructValidation.find((entry) => entry.construct.id === primaryConstruct.id)?.issues ?? []
    : [];
  const hasConstructValidationErrors = constructValidation.some((entry) => entry.issues.length > 0);
  const selectedEditableFeatureCount = editableAnnotations.filter((annotation) => annotation.type !== "source").length;
  const constructInspectorFeatures = useMemo(() => {
    if (!primaryConstruct || primaryConstruct.type !== "replication_fork") return [];
    return [
      {
        id: `${primaryConstruct.id}-leading`,
        name: "Leading strand",
        description: `${primaryConstruct.topStrand.length} nt`,
        color: primaryConstruct.leadingColor ?? "#0b6bcb",
      },
      {
        id: `${primaryConstruct.id}-lagging`,
        name: "Lagging strand",
        description: `${primaryConstruct.bottomStrand.length} nt`,
        color: primaryConstruct.laggingColor ?? "#253b80",
      },
      ...primaryConstruct.primers.map((primer, index) => ({
        id: `${primaryConstruct.id}-primer-${index}`,
        name: `${primer.isRNA ? "RNA" : "DNA"} primer ${index + 1}`,
        description: `${primer.strand} • ${primer.sequence.length} nt`,
        color:
          primer.color ??
          (primer.isRNA ? "#c2410c" : primer.strand === "leading" ? primaryConstruct.leadingColor ?? "#0b6bcb" : primaryConstruct.laggingColor ?? "#253b80"),
      })),
    ];
  }, [primaryConstruct]);
  const displayedFeatureCount =
    primaryConstruct?.type === "replication_fork" ? constructInspectorFeatures.length : selectedEditableFeatureCount;
  const showCreateFeatureForm = activeTab ? featureCreateModeByTab[activeTab.key] ?? false : false;
  const linearOverviewAnnotations = useMemo(
    () => (activeTab?.sequence.length ? collapseOverviewAnnotations(editableAnnotations, activeTab.sequence.length) : []),
    [activeTab?.sequence.length, editableAnnotations]
  );
  const linearOverviewViewport = activeTab ? linearViewportByTab[activeTab.key] ?? null : null;
  const linearOverviewViewportSpan = activeTab ? linearViewportSpanByTab[activeTab.key] ?? null : null;
  const seqVizTranslations = useMemo(
    () =>
      editableAnnotations
        .filter((annotation) => (annotation.type ?? "").toUpperCase() === "CDS")
        .map((annotation) => {
          const direction = annotation.direction === -1 ? -1 : 1;
          const sequenceLength = activeTab?.sequence.length ?? 0;
          let start = Math.max(0, annotation.start);
          let end = Math.max(annotation.start + 1, annotation.end);

          if (direction === 1 && end + 3 <= sequenceLength) {
            const adjacentCodon = activeTab?.sequence.slice(end, end + 3).toUpperCase() ?? "";
            if (STOP_CODONS.has(adjacentCodon)) {
              end += 3;
            }
          }

          if (direction === -1 && start - 3 >= 0) {
            const adjacentCodon = reverseComplement(activeTab?.sequence.slice(start - 3, start) ?? "").toUpperCase();
            if (STOP_CODONS.has(adjacentCodon)) {
              start -= 3;
            }
          }

          return {
            name: annotation.name ?? "",
            start,
            end,
            direction,
            color: "#b1dd8c",
          };
        }),
    [activeTab?.sequence, editableAnnotations]
  );

  useEffect(() => {
    if (!activeTab) return;
    setActiveConstructIndexByTab((current) => {
      const nextIndex = clampConstructIndex(
        current[activeTab.key] ?? 0,
        Math.max(0, activeTab.constructs.length - 1),
      );
      if (current[activeTab.key] === nextIndex) return current;
      return { ...current, [activeTab.key]: nextIndex };
    });
  }, [activeTab, activeTab?.constructs.length]);

  useEffect(() => {
    if (!activeTab) return;
    setSelectedFeatureIdByTab((current) => {
      const selectedId = current[activeTab.key] ?? null;
      if (selectedId == null) return current;
      if (editableAnnotations.some((annotation) => annotation.id === selectedId)) {
        return current;
      }
      return { ...current, [activeTab.key]: null };
    });
  }, [activeTab, editableAnnotations]);

  useEffect(() => {
    if (!activeTab || plasmidViewMode !== "sequence") return;
    if (!selectedFeatureSelection) return;
    if (activeSequenceSelection.end > activeSequenceSelection.start) return;
    setLinearFocusSelectionByTab((current) => ({
      ...current,
      [activeTab.key]: selectedFeatureSelection,
    }));
  }, [
    activeSequenceSelection.end,
    activeSequenceSelection.start,
    activeTab,
    plasmidViewMode,
    selectedFeatureSelection,
  ]);

  useEffect(() => {
    if (openToolModal !== "mutagenesis") return;
    if (mutagenesisSelectionLength === 0 && mutationType !== "insertion") {
      setMutationType("insertion");
    }
  }, [mutationType, mutagenesisSelectionLength, openToolModal]);

  useEffect(() => {
    if (!activeTab || plasmidViewMode !== "sequence") return;
    const frame = linearSeqVizFrameRef.current;
    const scroller = frame?.querySelector(".la-vz-linear-scroller");
    if (!(scroller instanceof HTMLElement)) return;

    const updateViewport = (recalculateSpan: boolean) => {
      const sequenceLength = Math.max(1, activeTab.sequence.length || 1);
      const scrollHeight = Math.max(scroller.scrollHeight, 1);
      const clientHeight = Math.max(scroller.clientHeight, 1);
      const maxScrollTop = Math.max(scrollHeight - clientHeight, 1);
      const measuredSpan = Math.max(
        1,
        Math.min(
          sequenceLength,
          Math.round((clientHeight / scrollHeight) * sequenceLength)
        )
      );
      const viewportSpan =
        recalculateSpan || !linearViewportSpanByTab[activeTab.key]
          ? measuredSpan
          : Math.max(1, Math.min(sequenceLength, linearViewportSpanByTab[activeTab.key]));
      const startRatio = Math.max(0, Math.min(1, scroller.scrollTop / maxScrollTop));
      const maxStart = Math.max(0, sequenceLength - viewportSpan);
      const start = Math.max(0, Math.min(maxStart, Math.round(startRatio * maxStart)));
      const end = Math.max(start + 1, Math.min(sequenceLength, start + viewportSpan));
      if (recalculateSpan || !linearViewportSpanByTab[activeTab.key]) {
        setLinearViewportSpanByTab((current) => {
          if (current[activeTab.key] === viewportSpan) return current;
          return { ...current, [activeTab.key]: viewportSpan };
        });
      }
      setLinearViewportByTab((current) => {
        const prev = current[activeTab.key];
        if (prev && prev.start === start && prev.end === end) return current;
        return { ...current, [activeTab.key]: { start, end } };
      });
    };

    const handleScroll = () => updateViewport(false);
    const handleResize = () => updateViewport(true);

    updateViewport(true);
    scroller.addEventListener("scroll", handleScroll, { passive: true });
    window.addEventListener("resize", handleResize);
    return () => {
      scroller.removeEventListener("scroll", handleScroll);
      window.removeEventListener("resize", handleResize);
    };
  }, [
    activeTab,
    plasmidViewMode,
    activeTab?.sequence.length,
    linearFocusSelection,
    linearViewportSpanByTab,
    selectedFeatureSelection,
    workspaceSetupCollapsed,
  ]);

  useEffect(() => {
    const selectedRange =
      showCreateFeatureForm && activeSequenceSelection.end > activeSequenceSelection.start
        ? activeSequenceSelection
        : showCreateFeatureForm
          ? selectedFeatureSelection ?? null
          : null;
    setFeatureDraft(
      buildSeqForgeFeatureDraft(
        showCreateFeatureForm ? null : selectedFeature,
        activeTab?.sequence.length ?? 0,
        showCreateFeatureForm || !selectedFeature
          ? undefined
          : editableAnnotations.find((annotation) => annotation.id === selectedFeature.id)?.color,
        selectedRange,
      ),
    );
  }, [
    activeSequenceSelection,
    activeTab?.key,
    activeTab?.sequence.length,
    editableAnnotations,
    selectedFeature,
    selectedFeatureSelection,
    showCreateFeatureForm,
  ]);

  const selectConstructIndex = (index: number) => {
    if (!activeTab) return;
    setActiveConstructIndexByTab((current) => ({
      ...current,
      [activeTab.key]: index,
    }));
  };

  const selectFeatureId = (featureId: string | null) => {
    if (!activeTab) return;
    setSelectedFeatureIdByTab((current) => ({
      ...current,
      [activeTab.key]: featureId,
    }));
  };

  const handleSeekToFeature = (featureId: string | null) => {
    if (!activeTab || !featureId) return;
    const feature = editableAnnotations.find((annotation) => annotation.id === featureId);
    if (!feature) return;
    const sequenceLength = Math.max(1, activeTab.sequence.length || 1);
    const start = Math.max(0, Math.min(sequenceLength - 1, feature.start));
    const end = Math.max(start + 1, Math.min(sequenceLength, feature.end));
    selectFeatureId(featureId);
    setFeatureCreateModeByTab((current) => ({ ...current, [activeTab.key]: false }));
    setSequenceSelectionByTab((current) => ({
      ...current,
      [activeTab.key]: { start: 0, end: 0 },
    }));
    setLinearFocusSelectionByTab((current) => ({
      ...current,
      [activeTab.key]: { start, end },
    }));
  };

  const scrollLinearViewportToRange = (start: number, end: number) => {
    if (!activeTab) return;
    const frame = linearSeqVizFrameRef.current;
    const scroller = frame?.querySelector(".la-vz-linear-scroller");
    if (!(scroller instanceof HTMLElement)) return;
    const sequenceLength = Math.max(1, activeTab.sequence.length || 1);
    const normalizedStart = Math.max(0, Math.min(sequenceLength - 1, start));
    const normalizedEnd = Math.max(normalizedStart + 1, Math.min(sequenceLength, end));
    const scrollHeight = Math.max(scroller.scrollHeight, 1);
    const clientHeight = Math.max(scroller.clientHeight, 1);
    const maxScrollTop = Math.max(scrollHeight - clientHeight, 0);
    const viewportBases = Math.max(1, normalizedEnd - normalizedStart);
    const maxStart = Math.max(0, sequenceLength - viewportBases);
    const clampedStart = Math.max(0, Math.min(maxStart, normalizedStart));
    const startRatio = maxStart > 0 ? clampedStart / maxStart : 0;
    scroller.scrollTop = startRatio * maxScrollTop;
  };

  const handleLinearOverviewPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activeTab || !linearOverviewViewport) return;
    const track = linearOverviewTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pointerRatio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const viewportStartRatio = linearOverviewViewport.start / Math.max(1, activeTab.sequence.length);
    const viewportWidthRatio = Math.max(
      (linearOverviewViewportSpan ?? linearOverviewViewport.end - linearOverviewViewport.start) / Math.max(1, activeTab.sequence.length),
      1 / Math.max(1, activeTab.sequence.length)
    );
    const target = event.target;
    const draggingWindow = target instanceof Element && target.closest(".sequence-linear-overview-window");
    const offsetRatio = draggingWindow ? pointerRatio - viewportStartRatio : viewportWidthRatio / 2;
    linearOverviewDragRef.current = { pointerId: event.pointerId, offsetRatio };
    event.currentTarget.setPointerCapture(event.pointerId);
    event.preventDefault();

    const nextStartRatio = Math.max(0, Math.min(1 - viewportWidthRatio, pointerRatio - offsetRatio));
    const nextStart = Math.round(nextStartRatio * Math.max(1, activeTab.sequence.length));
    const nextEnd = Math.min(
      Math.max(1, activeTab.sequence.length),
      nextStart + Math.max(1, linearOverviewViewportSpan ?? linearOverviewViewport.end - linearOverviewViewport.start)
    );
    scrollLinearViewportToRange(nextStart, nextEnd);
  };

  const handleLinearOverviewPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!activeTab || !linearOverviewViewport) return;
    const dragState = linearOverviewDragRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    const track = linearOverviewTrackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pointerRatio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const viewportWidthRatio = Math.max(
      (linearOverviewViewportSpan ?? linearOverviewViewport.end - linearOverviewViewport.start) / Math.max(1, activeTab.sequence.length),
      1 / Math.max(1, activeTab.sequence.length)
    );
    const nextStartRatio = Math.max(0, Math.min(1 - viewportWidthRatio, pointerRatio - dragState.offsetRatio));
    const nextStart = Math.round(nextStartRatio * Math.max(1, activeTab.sequence.length));
    const nextEnd = Math.min(
      Math.max(1, activeTab.sequence.length),
      nextStart + Math.max(1, linearOverviewViewportSpan ?? linearOverviewViewport.end - linearOverviewViewport.start)
    );
    scrollLinearViewportToRange(nextStart, nextEnd);
  };

  const handleLinearOverviewPointerEnd = (event: ReactPointerEvent<HTMLDivElement>) => {
    const dragState = linearOverviewDragRef.current;
    if (!dragState || dragState.pointerId !== event.pointerId) return;
    linearOverviewDragRef.current = null;
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };

  const toggleCreateFeatureForm = () => {
    if (!activeTab) return;
    setFeatureCreateModeByTab((current) => {
      const next = !(current[activeTab.key] ?? false);
      if (next) {
        const selectedRange =
          activeSequenceSelection.end > activeSequenceSelection.start
            ? activeSequenceSelection
            : selectedFeatureSelection ?? null;
        setFeatureDraft(
          buildSeqForgeFeatureDraft(
            null,
            activeTab.sequence.length,
            undefined,
            selectedRange
          )
        );
      }
      return {
        ...current,
        [activeTab.key]: next,
      };
    });
  };

  const handleFeatureDraftChange = <K extends keyof SeqForgeFeatureDraft>(
    key: K,
    value: SeqForgeFeatureDraft[K],
  ) => {
    setFeatureDraft((current) => ({ ...current, [key]: value }));
  };

  const applyFeaturePositionPreview = (nextStartInput: number, nextEndInput: number) => {
    if (!activeTab || showCreateFeatureForm || !selectedFeature?.id || isReadOnly) return;
    const sequenceLength = Math.max(1, activeTab.sequence.length || 1);
    const start = Math.max(0, Math.min(sequenceLength - 1, Math.floor(nextStartInput) - 1));
    const end = Math.max(start + 1, Math.min(sequenceLength, Math.floor(nextEndInput)));
    workspace.updateActiveAnnotations(
      editableAnnotations.map((annotation) =>
        annotation.id === selectedFeature.id
          ? {
              ...annotation,
              start,
              end,
            }
          : annotation
      )
    );
  };

  const applyFeatureColorPreview = (nextColor: string) => {
    if (!activeTab || showCreateFeatureForm || !selectedFeature?.id || isReadOnly) return;
    workspace.updateActiveAnnotations(
      editableAnnotations.map((annotation) =>
        annotation.id === selectedFeature.id
          ? {
              ...annotation,
              color: nextColor,
            }
          : annotation
      )
    );
  };

  const handleFeatureTypeChange = (nextType: string) => {
    setFeatureDraft((current) => ({
      ...current,
      type: nextType,
      color:
        current.color === getSeqForgeAnnotationColor(current.type)
          ? getSeqForgeAnnotationColor(nextType)
          : current.color,
    }));
  };

  const handleSaveFeature = () => {
    if (!activeTab || isReadOnly) return;
    const sequenceLength = Math.max(1, activeTab.sequence.length || 1);
    const start = Math.max(0, Math.min(sequenceLength - 1, Math.floor(featureDraft.start) - 1));
    const end = Math.max(start + 1, Math.min(sequenceLength, Math.floor(featureDraft.end)));
    const nextFeature: SeqVizPayload["annotations"][number] = {
      id:
        showCreateFeatureForm || !selectedFeature?.id
          ? `feature-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
          : selectedFeature.id,
      name: featureDraft.label.trim() || "New Feature",
      type: featureDraft.type,
      start,
      end,
      direction: selectedFeature?.direction === -1 ? -1 : 1,
      color: featureDraft.color,
      notes: buildFeatureNotes(featureDraft.notes, featureDraft.codonTableName),
      primerSequence: selectedFeature?.type === "primer_bind" ? selectedFeature.primerSequence : undefined,
    };
    const nextAnnotations = showCreateFeatureForm
      ? [...editableAnnotations, nextFeature]
      : editableAnnotations.map((annotation) => (annotation.id === selectedFeature?.id ? nextFeature : annotation));
    workspace.updateActiveAnnotations(nextAnnotations);
    selectFeatureId(nextFeature.id ?? null);
    setFeatureCreateModeByTab((current) => ({ ...current, [activeTab.key]: false }));
  };

  const handleDeleteFeature = () => {
    if (!activeTab || !selectedFeature?.id || isReadOnly) return;
    workspace.updateActiveAnnotations(editableAnnotations.filter((annotation) => annotation.id !== selectedFeature.id));
    selectFeatureId(null);
  };

  const handleSequenceSelectionChange = (start: number, end: number) => {
    if (!activeTab) return;
    setSequenceSelectionByTab((current) => ({
      ...current,
      [activeTab.key]: normalizeSelectionRange(start, end),
    }));
    setLinearFocusSelectionByTab((current) => ({
      ...current,
      [activeTab.key]: null,
    }));
  };

  const placeSequenceInputCaret = (position: number) => {
    window.requestAnimationFrame(() => {
      const input = sequenceSetupInputRef.current;
      if (!input) return;
      input.setSelectionRange(position, position, "forward");
    });
  };

  const restoreTextControlSelection = (
    element: HTMLInputElement | HTMLTextAreaElement,
    start: number,
    end = start,
  ) => {
    window.requestAnimationFrame(() => {
      if (!document.contains(element)) return;
      element.setSelectionRange(start, end, "forward");
    });
  };

  const getNormalizedSelection = (
    element: HTMLInputElement | HTMLTextAreaElement,
    normalize: (value: string) => string,
  ) => {
    const rawValue = element.value;
    const rawStart = element.selectionStart ?? rawValue.length;
    const rawEnd = element.selectionEnd ?? rawStart;
    return {
      value: normalize(rawValue),
      start: normalize(rawValue.slice(0, rawStart)).length,
      end: normalize(rawValue.slice(0, rawEnd)).length,
    };
  };

  const handleSetupSequenceBeforeInput = (event: ReactFormEvent<HTMLInputElement>) => {
    const data = (event.nativeEvent as InputEvent).data;
    if (!data) return;
    if (normalizeDnaSequence(data) !== data.toUpperCase()) {
      event.preventDefault();
    }
  };

  const handleSetupSequenceChange = (event: ReactChangeEvent<HTMLInputElement>) => {
    if (!activeTab || isReadOnly) return;
    const input = event.currentTarget;
    const rawValue = input.value;
    const normalizedValue = normalizeDnaSequence(rawValue);
    const rawCaret = input.selectionStart ?? rawValue.length;
    const normalizedCaret = normalizeDnaSequence(rawValue.slice(0, rawCaret)).length;
    workspace.updateActiveSequence(normalizedValue);
    handleSequenceSelectionChange(normalizedCaret, normalizedCaret);
    placeSequenceInputCaret(normalizedCaret);
  };

  const handleSetupSequencePaste = (event: ReactClipboardEvent<HTMLInputElement>) => {
    if (!activeTab || isReadOnly) return;
    const pastedSequence = normalizeDnaSequence(event.clipboardData.getData("text"));
    event.preventDefault();
    const input = event.currentTarget;
    const start = input.selectionStart ?? activeTab.sequence.length;
    const end = input.selectionEnd ?? start;
    const nextSequence = `${activeTab.sequence.slice(0, start)}${pastedSequence}${activeTab.sequence.slice(end)}`;
    const nextCaret = start + pastedSequence.length;
    workspace.updateActiveSequence(nextSequence);
    handleSequenceSelectionChange(nextCaret, nextCaret);
    placeSequenceInputCaret(nextCaret);
  };

  const handleSequenceFramePointerDownCapture = (event: ReactPointerEvent<HTMLElement>) => {
    handleSequenceContextPointerDownCapture(event);
    if (!activeTab || event.button !== 0) return;
    sequenceSelectionClearPendingRef.current = activeSequenceSelection.end > activeSequenceSelection.start;
    sequenceSelectionGestureRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      hadSelection: activeSequenceSelection.end > activeSequenceSelection.start,
      moved: false,
    };
  };

  const handleSequenceFramePointerMoveCapture = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = sequenceSelectionGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.moved) return;
    const deltaX = Math.abs(event.clientX - gesture.startX);
    const deltaY = Math.abs(event.clientY - gesture.startY);
    if (deltaX >= 4 || deltaY >= 4) {
      gesture.moved = true;
      sequenceSelectionClearPendingRef.current = false;
    }
  };

  const handleSequenceFramePointerUpCapture = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = sequenceSelectionGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    sequenceSelectionGestureRef.current = null;
  };

  const handleSequenceFramePointerCancelCapture = (event: ReactPointerEvent<HTMLElement>) => {
    const gesture = sequenceSelectionGestureRef.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    sequenceSelectionGestureRef.current = null;
    sequenceSelectionClearPendingRef.current = false;
  };

  const handleSequenceFrameClickCapture = (event: ReactMouseEvent<HTMLElement>) => {
    if (!activeTab || !sequenceSelectionClearPendingRef.current) return;
    sequenceSelectionClearPendingRef.current = false;
    sequenceSelectionGestureRef.current = null;
    event.preventDefault();
    event.stopPropagation();
    handleSequenceSelectionChange(0, 0);
  };

  const handleSequenceContextPointerDownCapture = (event: ReactPointerEvent<HTMLElement>) => {
    if (!activeTab || event.button !== 2) return;
    setSequenceContextSelectionByTab((current) => ({
      ...current,
      [activeTab.key]:
        activeSequenceSelection.end > activeSequenceSelection.start
          ? activeSequenceSelection
          : selectedFeatureSelection ?? activeSequenceSelection,
    }));
  };

  const handleSequenceContextMenu = (event: ReactMouseEvent<HTMLElement>) => {
    if (!activeTab) return;
    event.preventDefault();
    setSequenceContextSelectionByTab((current) => ({
      ...current,
      [activeTab.key]:
        current[activeTab.key] ??
        (activeSequenceSelection.end > activeSequenceSelection.start
          ? activeSequenceSelection
          : selectedFeatureSelection ?? activeSequenceSelection),
    }));
    setSequenceContextMenu({ x: event.clientX, y: event.clientY });
  };

  const handleInsertBases = () => {
    if (!activeTab || isReadOnly) return;
    const bases = window.prompt("Bases to insert (DNA only):", "");
    if (bases == null) return;
    const normalizedInsert = normalizeDnaSequence(bases);
    if (!normalizedInsert) return;
    const selection = effectiveContextSelection;
    const confirmInsert = window.confirm(
      `Insert ${normalizedInsert.length} base${normalizedInsert.length === 1 ? "" : "s"} at position ${selection.start + 1}?`
    );
    if (!confirmInsert) return;
    const nextSequence =
      activeTab.sequence.slice(0, selection.start) +
      normalizedInsert +
      activeTab.sequence.slice(selection.start);
    const nextAnnotations = applySequenceEditToAnnotations(
      editableAnnotations,
      { start: selection.start, end: selection.start },
      normalizedInsert
    );
    workspace.updateActiveAnnotations(nextAnnotations);
    workspace.updateActiveSequence(nextSequence);
    handleSequenceSelectionChange(selection.start, selection.start + normalizedInsert.length);
    setSequenceContextMenu(null);
    setSequenceContextSelectionByTab((current) => ({ ...current, [activeTab.key]: null }));
  };

  const handleInsertBasesAtSelectionEdge = (edge: "before" | "after") => {
    if (!activeTab || isReadOnly) return;
    const bases = window.prompt(`Bases to insert ${edge} selection (DNA only):`, "");
    if (bases == null) return;
    const normalizedInsert = normalizeDnaSequence(bases);
    if (!normalizedInsert) return;
    const selection = effectiveContextSelection;
    const anchor = edge === "before" ? selection.start : selection.end;
    const confirmInsert = window.confirm(
      `Insert ${normalizedInsert.length} base${normalizedInsert.length === 1 ? "" : "s"} at position ${anchor + 1}?`
    );
    if (!confirmInsert) return;
    const nextSequence =
      activeTab.sequence.slice(0, anchor) +
      normalizedInsert +
      activeTab.sequence.slice(anchor);
    const nextAnnotations = applySequenceEditToAnnotations(
      editableAnnotations,
      { start: anchor, end: anchor },
      normalizedInsert
    );
    workspace.updateActiveAnnotations(nextAnnotations);
    workspace.updateActiveSequence(nextSequence);
    handleSequenceSelectionChange(anchor, anchor + normalizedInsert.length);
    setSequenceContextMenu(null);
    setSequenceContextSelectionByTab((current) => ({ ...current, [activeTab.key]: null }));
  };

  const handleReplaceSelectedBases = () => {
    if (!activeTab || isReadOnly) return;
    const selection = effectiveContextSelection;
    if (selection.end <= selection.start) {
      window.alert("Select one or more bases before replacing.");
      return;
    }
    const currentBases = activeTab.sequence.slice(selection.start, selection.end);
    const bases = window.prompt("Replacement bases (DNA only):", currentBases);
    if (bases == null) return;
    const normalizedInsert = normalizeDnaSequence(bases);
    const confirmReplace = window.confirm(
      `Replace ${selection.end - selection.start} base${selection.end - selection.start === 1 ? "" : "s"} with ${normalizedInsert.length} base${normalizedInsert.length === 1 ? "" : "s"}?`
    );
    if (!confirmReplace) return;
    const nextSequence =
      activeTab.sequence.slice(0, selection.start) +
      normalizedInsert +
      activeTab.sequence.slice(selection.end);
    const nextAnnotations = applySequenceEditToAnnotations(editableAnnotations, selection, normalizedInsert);
    workspace.updateActiveAnnotations(nextAnnotations);
    workspace.updateActiveSequence(nextSequence);
    handleSequenceSelectionChange(selection.start, selection.start + normalizedInsert.length);
    setSequenceContextMenu(null);
    setSequenceContextSelectionByTab((current) => ({ ...current, [activeTab.key]: null }));
  };

  const handleDeleteBases = () => {
    if (!activeTab || isReadOnly) return;
    const selection = effectiveContextSelection;
    if (selection.end <= selection.start) {
      window.alert("Select one or more bases before deleting.");
      return;
    }
    const confirmDelete = window.confirm(
      `Delete ${selection.end - selection.start} selected base${selection.end - selection.start === 1 ? "" : "s"}?`
    );
    if (!confirmDelete) return;
    const nextSequence =
      activeTab.sequence.slice(0, selection.start) +
      activeTab.sequence.slice(selection.end);
    const nextAnnotations = applySequenceEditToAnnotations(editableAnnotations, selection, "");
    workspace.updateActiveAnnotations(nextAnnotations);
    workspace.updateActiveSequence(nextSequence);
    handleSequenceSelectionChange(selection.start, selection.start);
    setSequenceContextMenu(null);
    setSequenceContextSelectionByTab((current) => ({ ...current, [activeTab.key]: null }));
  };

  const openToolWithSelection = (tool: Exclude<SequenceToolModal, null>, selection: SequenceEditorSelection) => {
    if (!activeTab) return;
    if (tool === "primerDesign" && selection.end > selection.start) {
      workspace.updateActivePrimerTarget("start", selection.start + 1);
      workspace.updateActivePrimerTarget("end", selection.end);
    }
    if (tool === "mutagenesis") {
      setMutagenesisSelectionByTab((current) => ({
        ...current,
        [activeTab.key]: selection,
      }));
      setMutagenesisStatus(null);
      setMutationNewBases("");
      setMutationType(selection.end > selection.start ? "substitution" : "insertion");
    }
    if (tool === "alignment") {
      setAlignmentSelectionByTab((current) => ({
        ...current,
        [activeTab.key]: selection.end > selection.start ? selection : null,
      }));
    }
    if (tool === "crispr") {
      setCrisprSelectionByTab((current) => ({
        ...current,
        [activeTab.key]: selection.end > selection.start ? selection : null,
      }));
      setSelectedCrisprGuideId(null);
    }
    setOpenToolModal(tool);
    setSequenceContextMenu(null);
    setSequenceContextSelectionByTab((current) => ({ ...current, [activeTab.key]: null }));
  };

  const openSelectionTool = (tool: Exclude<SequenceToolModal, null>) => {
    openToolWithSelection(tool, effectiveContextSelection);
  };

  const updatePrimaryConstruct = (nextConstruct: SequenceConstruct, options?: { sequence?: string }) => {
    if (!activeTab) return;
    const nextConstructs = activeTab.constructs.map((construct, index) =>
      index === selectedConstructIndex ? nextConstruct : construct
    );
    workspace.updateActiveConstructs(nextConstructs, options);
  };

  const handleAddPrimerFromConstructSelection = (isRNA: boolean) => {
    if (!activeTab || !primaryConstruct || primaryConstruct.type !== "replication_fork" || !constructPrimerSelection || isReadOnly) {
      return;
    }
    const primer = buildReplicationForkPrimerFromSelection(constructPrimerSelection, isRNA);
    if (!primer.sequence) return;
    const primerColor = isRNA
      ? "#c2410c"
      : constructPrimerSelection.strand === "leading"
        ? primaryConstruct.leadingColor ?? "#0b6bcb"
        : primaryConstruct.laggingColor ?? "#253b80";
    updatePrimaryConstruct({
      ...primaryConstruct,
      primers: [
        ...primaryConstruct.primers,
        { ...primer, color: primerColor },
      ],
    });
    setForkPrimerEditorOpen(true);
    setConstructPrimerSelection(null);
    window.getSelection()?.removeAllRanges();
  };

  const handleFlipReplicationFork = () => {
    if (!primaryConstruct || primaryConstruct.type !== "replication_fork" || isReadOnly) return;
    const nextConstruct = {
      ...primaryConstruct,
      topStrand: primaryConstruct.bottomStrand,
      bottomStrand: primaryConstruct.topStrand,
      leadingColor: primaryConstruct.laggingColor,
      laggingColor: primaryConstruct.leadingColor,
      primers: primaryConstruct.primers.map((primer) => ({
        ...primer,
        strand: (primer.strand === "leading" ? "lagging" : "leading") as "leading" | "lagging",
      })),
    };
    updatePrimaryConstruct(nextConstruct, { sequence: nextConstruct.topStrand });
  };

  const handleInspectorSubstrateChange = (nextId: SequenceSubstrateType) => {
    const option = substrateOptionMap.get(nextId);
    if (!option) return;
    handleSelectSubstrate(option);
  };

  const resolveDigestSelection = (selection: SeqVizSelectionPayload): DigestSiteSelection | null => {
    const selectedName = selection.name?.trim() ?? "";
    const start = Number.isFinite(selection.start) ? Number(selection.start) : null;
    const end = Number.isFinite(selection.end) ? Number(selection.end) : null;
    if (!selectedName || start == null || end == null) return null;
    const exact = digestSiteEntries.find(
      (entry) => entry.enzymeName === selectedName && entry.start === start && entry.end === end
    );
    if (exact) return exact;
    return digestSiteEntries.find((entry) => entry.enzymeName === selectedName && entry.start === start) ?? null;
  };

  const setDigestProductSelection = (selectedSite: DigestSiteSelection) => {
    if (!activeTab) return;
    setDigestAnchorSelectionByTab((current) => {
      const anchor = current[activeTab.key] ?? null;
      if (!anchor) {
        return { ...current, [activeTab.key]: selectedSite };
      }
      if (
        anchor.enzymeName === selectedSite.enzymeName &&
        anchor.start === selectedSite.start &&
        anchor.end === selectedSite.end
      ) {
        setDigestHighlightsByTab((highlightCurrent) => ({ ...highlightCurrent, [activeTab.key]: [] }));
        return { ...current, [activeTab.key]: null };
      }
      const leftCut = Math.min(anchor.cutTop, selectedSite.cutTop);
      const rightCut = Math.max(anchor.cutTop, selectedSite.cutTop);
      const nextHighlights: DigestHighlight[] =
        activeTab.substrateType === "plasmid" && rightCut < leftCut
          ? [
              { start: leftCut, end: activeTab.sequence.length, color: "#f59e0b" },
              { start: 0, end: rightCut, color: "#f59e0b" },
            ]
          : [{ start: leftCut, end: rightCut, color: "#f59e0b" }];
      setDigestHighlightsByTab((highlightCurrent) => ({ ...highlightCurrent, [activeTab.key]: nextHighlights }));
      return { ...current, [activeTab.key]: null };
    });
  };

  const handleSeqVizFeatureClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!activeTab) return;
    const featureId = getSeqVizFeatureIdFromTarget(event.target);
    if (!featureId) {
      setSelectedFeatureIdByTab((current) => ({ ...current, [activeTab.key]: null }));
      return;
    }
    const feature = editableAnnotations.find((annotation) => annotation.id === featureId) ?? null;
    setSelectedFeatureIdByTab((current) => ({ ...current, [activeTab.key]: feature?.id ?? null }));
    setFeatureCreateModeByTab((current) => ({ ...current, [activeTab.key]: false }));
  };

  const handleSeqVizFeatureDoubleClick = (event: ReactMouseEvent<HTMLDivElement>) => {
    if (!activeTab) return;
    const featureId = getSeqVizFeatureIdFromTarget(event.target);
    if (!featureId) return;
    const feature = editableAnnotations.find((annotation) => annotation.id === featureId) ?? null;
    if (!feature) return;
    setSelectedFeatureIdByTab((current) => ({ ...current, [activeTab.key]: feature.id ?? null }));
    setFeatureCreateModeByTab((current) => ({ ...current, [activeTab.key]: false }));
    if ((feature.type ?? "").toLowerCase() === "primer_bind") {
      handlePrimerFeatureDoubleClick(feature);
    }
  };

  const handleSeqVizSelection = (selection: SeqVizSelectionPayload) => {
    if (!activeTab) return;
    if ((selection.type ?? "").toUpperCase() === "ENZYME") {
      const digestSelection = resolveDigestSelection(selection);
      if (digestSelection) {
        setDigestProductSelection(digestSelection);
        setSelectedFeatureIdByTab((current) => ({ ...current, [activeTab.key]: null }));
        return;
      }
    }
    const start = Number.isFinite(selection.start) ? Number(selection.start) : null;
    const end = Number.isFinite(selection.end) ? Number(selection.end) : null;
    const hasValidRange = start != null && end != null && end > start;
    const selectedAnnotation =
      (selection.annotation?.id
        ? editableAnnotations.find((annotation) => annotation.id === selection.annotation?.id)
        : null) ??
      editableAnnotations.find((annotation) => {
        const nameMatch = (selection.annotation?.name ?? selection.name ?? "").trim();
        return (
          annotation.start === start &&
          annotation.end === end &&
          (!nameMatch || (annotation.name ?? "").trim() === nameMatch)
        );
      }) ??
      null;
    if (hasValidRange) {
      handleSequenceSelectionChange(start, end);
    }
    if (selectedAnnotation) {
      setSelectedFeatureIdByTab((current) => ({ ...current, [activeTab.key]: selectedAnnotation.id ?? null }));
      setFeatureCreateModeByTab((current) => ({ ...current, [activeTab.key]: false }));
      if (plasmidViewMode === "sequence") {
        setLinearFocusSelectionByTab((current) => ({
          ...current,
          [activeTab.key]: {
            start: selectedAnnotation.start,
            end: selectedAnnotation.end,
          },
        }));
      }
      return;
    }
    if ((selection.type ?? "").toUpperCase() === "SEQ") {
      setSelectedFeatureIdByTab((current) => ({ ...current, [activeTab.key]: null }));
    }
  };

  const handleSelectSubstrate = (option: (typeof SEQUENCE_SUBSTRATE_OPTIONS)[number]) => {
    if (!activeTab) return;
    const existingSequence = normalizeDnaSequence(activeTab.sequence);
    const baseSequence =
      option.id === "replication_fork"
        ? existingSequence
        : existingSequence || defaultSequenceForSubstrate(option.id);
    const constructs = buildConstructSeed(option.id, baseSequence);
    workspace.updateActiveSequence(baseSequence);
    workspace.updateActiveSubstrate({
      substrateType: option.id,
      topology: option.topology,
      moleculeType: option.moleculeType,
      constructs,
    });
    setActiveConstructIndexByTab((current) => ({ ...current, [activeTab.key]: 0 }));
    setSubstrateChooserByTab((current) => ({ ...current, [activeTab.key]: false }));
  };

  const handleAddConstruct = () => {
    if (!activeTab || !isConstructSubstrate) return;
    const nextConstruct = createConstructForSubstrate(activeTab.substrateType, normalizedSequence);
    if (!nextConstruct) return;
    const nextConstructs = [...activeTab.constructs, nextConstruct];
    workspace.updateActiveConstructs(nextConstructs);
    setActiveConstructIndexByTab((current) => ({
      ...current,
      [activeTab.key]: nextConstructs.length - 1,
    }));
  };

  const handleRemoveConstruct = () => {
    if (!activeTab || !primaryConstruct || activeTab.constructs.length <= 1) return;
    const nextConstructs = activeTab.constructs.filter((construct) => construct.id !== primaryConstruct.id);
    workspace.updateActiveConstructs(nextConstructs);
    setActiveConstructIndexByTab((current) => ({
      ...current,
      [activeTab.key]: Math.max(0, selectedConstructIndex - 1),
    }));
  };

  const runPrimerDesigner = () => {
    if (!activeTab) return;
    if (!normalizedSequence) {
      setPrimerStatus("Enter or load a DNA sequence before running primer design.");
      return;
    }
    try {
      setPrimerStatus(null);
      if (primerMode === "sequencing") {
        const designed = designSequencingPrimers(normalizedSequence, 700, primerConstraints);
        setSequencingPrimers(designed);
        setPrimerPairs([]);
        setSelectedSequencingPrimerIndexes(designed.length ? [0] : []);
        setSelectedPrimerPairIndexes([]);
        setPrimerStatus(`Generated ${designed.length} sequencing primer suggestion${designed.length === 1 ? "" : "s"}.`);
        return;
      }
      if (activeTab.primerTargetStart == null || activeTab.primerTargetEnd == null) {
        throw new Error("Set a target start and end for PCR primer design.");
      }
      const targetStart = Math.max(0, activeTab.primerTargetStart - 1);
      const targetEnd = Math.min(normalizedSequence.length, activeTab.primerTargetEnd);
      if (targetEnd <= targetStart) {
        throw new Error("Target end must be greater than target start.");
      }
      const designed = designPrimerPairs(normalizedSequence, targetStart, targetEnd, primerConstraints);
      setPrimerPairs(designed);
      setSequencingPrimers([]);
      setSelectedPrimerPairIndexes(designed.length ? [0] : []);
      setSelectedSequencingPrimerIndexes([]);
      setPrimerStatus(
        designed.length
          ? `Generated ${designed.length} PCR primer pair candidate${designed.length === 1 ? "" : "s"}.`
          : "No PCR primer pairs met the current constraints."
      );
    } catch (error) {
      setPrimerPairs([]);
      setSequencingPrimers([]);
      setSelectedPrimerPairIndexes([]);
      setSelectedSequencingPrimerIndexes([]);
      setPrimerStatus(error instanceof Error ? error.message : "Unable to run primer design.");
    }
  };

  const togglePrimerPairSelection = (index: number) => {
    setSelectedPrimerPairIndexes((current) =>
      current.includes(index) ? current.filter((value) => value !== index) : [...current, index].sort((left, right) => left - right)
    );
  };

  const toggleSequencingPrimerSelection = (index: number) => {
    setSelectedSequencingPrimerIndexes((current) =>
      current.includes(index) ? current.filter((value) => value !== index) : [...current, index].sort((left, right) => left - right)
    );
  };

  const handleSavePrimersToRegistry = async () => {
    if (!activeTab) return;
    const titleRoot = activeTab.title.trim() || "Sequence";
    const selectedPrimerSpecs =
      primerMode === "pcr"
        ? selectedPrimerPairIndexes
            .map((pairIndex) => {
              const pair = primerPairs[pairIndex];
              if (!pair) return [];
              return [
                {
                  registryItem: {
                    name: `${titleRoot} Pair ${pairIndex + 1} FWD`,
                    sequence: pair.forward.sequence,
                    tm: pair.forward.tm,
                    gcPercent: pair.forward.gc * 100,
                    type: "PCR forward",
                    comment: `Designed from BenchOS sequence workspace. Pair ${pairIndex + 1}, product ${pair.productSize} bp.`,
                  },
                  annotation: createSavedPrimerAnnotation(
                    `${titleRoot} Pair ${pairIndex + 1} FWD`,
                    pair.forward,
                    DESIGNED_PRIMER_COLORS.forward,
                    `PCR forward primer. Pair ${pairIndex + 1}, product ${pair.productSize} bp.`
                  ),
                },
                {
                  registryItem: {
                    name: `${titleRoot} Pair ${pairIndex + 1} REV`,
                    sequence: pair.reverse.sequence,
                    tm: pair.reverse.tm,
                    gcPercent: pair.reverse.gc * 100,
                    type: "PCR reverse",
                    comment: `Designed from BenchOS sequence workspace. Pair ${pairIndex + 1}, product ${pair.productSize} bp.`,
                  },
                  annotation: createSavedPrimerAnnotation(
                    `${titleRoot} Pair ${pairIndex + 1} REV`,
                    pair.reverse,
                    DESIGNED_PRIMER_COLORS.reverse,
                    `PCR reverse primer. Pair ${pairIndex + 1}, product ${pair.productSize} bp.`
                  ),
                },
              ];
            })
            .flat()
        : selectedSequencingPrimerIndexes
            .map((primerIndex) => {
              const primer = sequencingPrimers[primerIndex];
              if (!primer) return null;
              return {
                registryItem: {
                  name: `${titleRoot} Seq ${primerIndex + 1}`,
                  sequence: primer.sequence,
                  tm: primer.tm,
                  gcPercent: primer.gc * 100,
                  type: "Sequencing",
                  comment: `Designed from BenchOS sequence workspace at ${primer.start + 1}-${primer.end}.`,
                },
                annotation: createSavedPrimerAnnotation(
                  `${titleRoot} Seq ${primerIndex + 1}`,
                  primer,
                  DESIGNED_PRIMER_COLORS.sequencing,
                  `Sequencing primer at ${primer.start + 1}-${primer.end}.`
                ),
              };
            })
            .filter((value): value is NonNullable<typeof value> => value != null);
    if (!selectedPrimerSpecs.length) {
      setPrimerStatus("Select or generate a primer result before saving to the registry.");
      return;
    }
    setSavePrimersBusy(true);
    try {
      await onCreatePrimerRegistryItems(selectedPrimerSpecs.map((spec) => spec.registryItem), {
        sourceRegistryId: activeTab?.registryId ?? null,
      });
      workspace.updateActiveAnnotations([...editableAnnotations, ...selectedPrimerSpecs.map((spec) => spec.annotation)]);
      setPrimerStatus(
        `Saved ${selectedPrimerSpecs.length} primer${selectedPrimerSpecs.length === 1 ? "" : "s"} to the registry and map.`
      );
    } catch (error) {
      setPrimerStatus(error instanceof Error ? error.message : "Unable to save primers to the registry.");
    } finally {
      setSavePrimersBusy(false);
    }
  };

  const handleCopyMutagenesisPrimer = async (primer: MutagenesisPrimer) => {
    try {
      await copyTextToClipboard(primer.sequence);
      setMutagenesisStatus(`${primer.name} copied to the clipboard.`);
    } catch (error) {
      setMutagenesisStatus(error instanceof Error ? error.message : "Unable to copy primer sequence.");
    }
  };

  const handleSaveMutagenesisPrimerToRegistry = async (primer: MutagenesisPrimer) => {
    if (!activeTab) return;
    const suggestedName = primer.name.trim() || `${activeTab.title.trim() || "Sequence"} mutagenesis primer`;
    const confirmedName = window.prompt("Confirm registry primer name:", suggestedName);
    if (confirmedName == null) return;
    const name = confirmedName.trim();
    if (!name) {
      setMutagenesisStatus("Enter a primer name to save it to the registry.");
      return;
    }
    setSavePrimersBusy(true);
    try {
      await onCreatePrimerRegistryItems([
        {
          name,
          sequence: primer.sequence,
          tm: primer.tmFull,
          gcPercent: computeGcPercent(primer.sequence),
          type: "Mutagenesis",
          comment: `${primer.description}. Designed from BenchOS sequence workspace at ${primer.start + 1}-${primer.end}.`,
        },
      ], {
        sourceRegistryId: activeTab.registryId,
      });
      setMutagenesisStatus(`Saved ${name} to the registry.`);
    } catch (error) {
      setMutagenesisStatus(error instanceof Error ? error.message : "Unable to save primer to the registry.");
    } finally {
      setSavePrimersBusy(false);
    }
  };

  const handleCopyCrisprGuide = async (guide: CrisprGuideCandidate) => {
    try {
      await copyTextToClipboard(guide.guide);
      setCrisprStatus(`Copied ${guide.variantName} guide ${guide.start + 1}-${guide.end}.`);
    } catch (error) {
      setCrisprStatus(error instanceof Error ? error.message : "Unable to copy guide sequence.");
    }
  };

  const handleSaveCrisprGuideToRegistry = async (guide: CrisprGuideCandidate) => {
    if (!activeTab) return;
    try {
      setCrisprStatus(null);
      await onCreatePrimerRegistryItems([
        {
          name: `${activeTab.title.trim() || "Sequence"} ${guide.variantName} guide ${guide.start + 1}`,
          sequence: guide.guide,
          tm: calculateTm(guide.guide),
          gcPercent: guide.gcPercent,
          type: "crispr_guide",
          comment: `${guide.variantName} guide RNA candidate • PAM ${guide.pam} (5' - 3') • ${guide.strand === 1 ? "+" : "-"} strand • cut site ${guide.cutSite + 1}.`,
        },
      ], {
        sourceRegistryId: activeTab.source === "registry" ? activeTab.registryId ?? null : null,
      });
      setCrisprStatus(`Saved ${guide.variantName} guide ${guide.start + 1}-${guide.end} to the registry.`);
    } catch (error) {
      setCrisprStatus(error instanceof Error ? error.message : "Unable to save CRISPR guide to the registry.");
    }
  };

  const handleSaveMutagenesisPrimersToRegistry = async () => {
    if (!activeTab || !mutagenesisResult) {
      setMutagenesisStatus("Design a mutagenesis strategy before importing primers.");
      return;
    }
    const selectedPrimers = mutagenesisResult.primers.map((primer) => ({
      name: primer.name,
      sequence: primer.sequence,
      tm: primer.tmFull,
      gcPercent: computeGcPercent(primer.sequence),
      type: "Mutagenesis",
      comment: `${primer.description}. Designed from BenchOS sequence workspace at ${primer.start + 1}-${primer.end}.`,
    }));
    setSavePrimersBusy(true);
    try {
      await onCreatePrimerRegistryItems(selectedPrimers, {
        sourceRegistryId: activeTab.registryId,
      });
      setMutagenesisStatus(`Imported ${selectedPrimers.length} mutagenesis primer${selectedPrimers.length === 1 ? "" : "s"} to the registry.`);
    } catch (error) {
      setMutagenesisStatus(error instanceof Error ? error.message : "Unable to import mutagenesis primers to the registry.");
    } finally {
      setSavePrimersBusy(false);
    }
  };

  const handleSaveMutagenesisPrimersInNotebook = () => {
    if (!activeTab || !mutagenesisResult || isReadOnly) {
      setMutagenesisStatus("Design a mutagenesis strategy before saving primers into the notebook.");
      return;
    }
    const nextAnnotations = [
      ...editableAnnotations,
      ...mutagenesisResult.primers.map((primer, index) => ({
        ...toMutagenesisPrimerAnnotation(primer),
        id: `mutagenesis-primer-${Date.now()}-${index}-${Math.random().toString(36).slice(2, 7)}`,
      })),
    ];
    workspace.updateActiveAnnotations(nextAnnotations);
    setPreviewedMutagenesisPrimersByTab((current) => ({ ...current, [activeTab.key]: [] }));
    setMutagenesisStatus(`Saved ${mutagenesisResult.primers.length} mutagenesis primer${mutagenesisResult.primers.length === 1 ? "" : "s"} into the notebook.`);
  };

  const handlePreviewMutagenesisPrimers = () => {
    if (!activeTab || !mutagenesisResult) {
      setMutagenesisStatus("Design a mutagenesis strategy before previewing primers.");
      return;
    }
    setPreviewedMutagenesisPrimersByTab((current) => ({
      ...current,
      [activeTab.key]: mutagenesisResult.primers.map(toMutagenesisPrimerAnnotation),
    }));
    setPlasmidViewModeByTab((current) => ({ ...current, [activeTab.key]: "sequence" }));
    const focusStart = Math.max(0, Math.min(activeTab.sequence.length - 1, mutagenesisResult.primers[0]?.start ?? 0));
    const focusEnd = Math.max(focusStart + 1, Math.min(activeTab.sequence.length, mutagenesisResult.primers.at(-1)?.end ?? focusStart + 1));
    setLinearFocusSelectionByTab((current) => ({ ...current, [activeTab.key]: { start: focusStart, end: focusEnd } }));
    setOpenToolModal(null);
    setMutagenesisStatus(null);
  };

  const handlePromoteToRegistry = async () => {
    if (!activeTab) return;
    if (!normalizedSequence) {
      setPrimerStatus("Add a DNA sequence before creating a registry-backed record.");
      return;
    }
    setPromoteBusy(true);
    try {
      const created = await onPromoteToRegistry({
        title: activeTab.title,
        sequence: normalizedSequence,
        annotations: activeTab.annotations,
        substrateType: activeTab.substrateType,
        topology: activeTab.topology,
        moleculeType: activeTab.moleculeType,
        constructs: activeTab.constructs,
      });
      workspace.openRegistryItem({
        id: created.id,
        name: created.name,
        kind: created.kind,
        canEdit: true,
        metadata: null,
      });
    } catch (error) {
      setPrimerStatus(error instanceof Error ? error.message : "Unable to create registry-backed sequence.");
    } finally {
      setPromoteBusy(false);
    }
  };

  const handleSave = async () => {
    if (!activeTab) return;
    if (activeTab.source === "draft") {
      await handlePromoteToRegistry();
      return;
    }
    if (!activeTab.dirty) {
      setPrimerStatus("No changes to save.");
      return;
    }
    if (!activeTab.registryId) return;
    setSaveBusy(true);
    setPrimerStatus("Saving sequence...");
    try {
      const existingRegistryItem = registry.find((item) => item.id === activeTab.registryId) ?? null;
      const result = await onSaveRegistryBacked({
        registryId: activeTab.registryId,
        title: activeTab.title,
        sequence: normalizedSequence,
        annotations: activeTab.annotations,
        substrateType: activeTab.substrateType,
        topology: activeTab.topology,
        moleculeType: activeTab.moleculeType,
        constructs: activeTab.constructs,
        sourceAttachmentId: activeTab.sourceAttachmentId,
        existing: {
          description: existingRegistryItem?.description ?? null,
          isPublic: existingRegistryItem?.isPublic ?? false,
          metadata: existingRegistryItem?.metadata ?? activeTab.registryMetadata ?? null,
        },
      });
      workspace.markActiveSaved({
        title: result.item.name,
        registryKind: result.item.kind,
        registryMetadata: result.item.metadata ?? null,
        attachments: result.attachments,
        sourceAttachmentId: result.sourceAttachmentId,
      });
      setPrimerStatus("Sequence saved.");
    } catch (error) {
      setPrimerStatus(error instanceof Error ? error.message : "Unable to save sequence.");
    } finally {
      setSaveBusy(false);
    }
  };

  const toggleSection = (key: SequenceInspectorSectionKey) => {
    setOpenSections((current) => ({ ...current, [key]: !current[key] }));
  };

  return (
    <section className="sequence-page content-page">
      <div
        className={`sequence-page-shell local-workspace-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
        style={{ ...layoutStyle, ["--sequence-topbar-height" as string]: "44px" }}
      >
        <aside ref={sidebarRef} className="sidebar workspace-sidebar-shell sequence-sidebar-panel local-workspace-sidebar">
          <div className="sidebar-header minimal">
            <div className="sidebar-heading">
              <h2>SeqForge</h2>
            </div>
          </div>
          <div className="sidebar-toolbar">
            <label className="sidebar-search-input">
              <Search size={14} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search plasmids or vectors"
              />
            </label>
          </div>
          <div className="workspace-sidebar-content">
            <div className="sequence-sidebar-note">
              <strong>Registry + drafts</strong>
              <span>Registry-backed plasmids and local drafts can coexist here, so sequence work can move between exploration and saved records.</span>
            </div>
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <span>Open Tabs</span>
              </div>
              <div className="sidebar-list tree sequence-sidebar-list">
                {workspace.tabs.length === 0 ? <div className="empty">No sequence documents open yet.</div> : null}
                {workspace.tabs.map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    className={`entry-row sequence-sidebar-item${tab.key === workspace.activeTabKey ? " active" : ""}`}
                    onClick={() => workspace.activateTab(tab.key)}
                  >
                    <div className="sequence-sidebar-item-main">
                      <span className="sequence-sidebar-item-icon">
                        <Dna size={13} />
                      </span>
                      <div className="sequence-sidebar-item-copy">
                        <span className="entry-title">{tab.title}</span>
                        <span className="entry-date">
                          {tab.source === "registry"
                            ? `${tab.registryKind ?? "Registry"} #${tab.registryId}`
                            : getSubstrateLabel(tab.substrateType)}
                        </span>
                      </div>
                      <span className="sequence-sidebar-item-state">
                        {tab.isLocked ? <LockIcon size={12} /> : tab.dirty ? "*" : null}
                      </span>
                    </div>
                  </button>
                ))}
              </div>
            </div>
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <span>Registry Sources</span>
              </div>
              <div className="sidebar-list tree sequence-sidebar-list">
                {registryCandidates.length === 0 ? (
                  <div className="empty">No registry plasmids or expression constructs available.</div>
                ) : null}
                {registryCandidates.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="entry-row sequence-sidebar-item"
                    onClick={() => workspace.openRegistryItem(item)}
                  >
                    <div className="sequence-sidebar-item-main">
                      <span className="sequence-sidebar-item-icon">
                        <Dna size={13} />
                      </span>
                      <div className="sequence-sidebar-item-copy">
                        <span className="entry-title">{item.name}</span>
                        <span className="entry-date">
                          {item.kind} #{item.id}
                        </span>
                      </div>
                    </div>
                  </button>
                ))}
              </div>
            </div>
          </div>
          <WorkspaceSidebarChatAction compact={sidebarToolbarCompact} onOpen={onOpenChat} />
        </aside>

        <button
          className="local-workspace-resizer"
          type="button"
          aria-label="Resize sequence sidebar"
          title={resizerTitle}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={toggleSidebarCollapsed}
        />

        <div className={`sequence-main-panel local-workspace-main${workspace.inspectorOpen ? "" : " inspector-collapsed"}`}>
          {activeTab ? (
            <>
              {topbarSlot
                ? createPortal(
                    <div className="sequence-topbar-controls">
                      {shouldShowSequenceSeqViz ? (
                        <div className="sequence-header-toggle-group">
                          <span className="sequence-header-toggle-label">View:</span>
                          <button
                            type="button"
                            className={`sequence-primer-mode-button sequence-topbar-button${plasmidViewMode === "plasmid" ? " active" : ""}`}
                            onClick={() => setPlasmidViewModeByTab((current) => ({ ...current, [activeTab.key]: "plasmid" }))}
                          >
                            Map
                          </button>
                          <button
                            type="button"
                            className={`sequence-primer-mode-button sequence-topbar-button${plasmidViewMode === "sequence" ? " active" : ""}`}
                            onClick={() => setPlasmidViewModeByTab((current) => ({ ...current, [activeTab.key]: "sequence" }))}
                          >
                            Sequence
                          </button>
                        </div>
                      ) : null}
                      <div className="sequence-topbar-tool-row">
                        <button
                          type="button"
                          className="ghost small sequence-topbar-button"
                          onClick={() => openToolWithSelection("primerDesign", activeSequenceSelection)}
                        >
                          Primers
                        </button>
                        <button
                          type="button"
                          className="ghost small sequence-topbar-button"
                          onClick={() => openToolWithSelection("mutagenesis", activeSequenceSelection)}
                        >
                          Mutate
                        </button>
                        <button
                          type="button"
                          className="ghost small sequence-topbar-button"
                          onClick={() => openToolWithSelection("alignment", activeSequenceSelection)}
                        >
                          Alignment
                        </button>
                        <button
                          type="button"
                          className="ghost small sequence-topbar-button"
                          onClick={() => openToolWithSelection("digest", activeSequenceSelection)}
                        >
                          <Scissors size={14} />
                          <span>Digest</span>
                        </button>
                        <button
                          type="button"
                          className="ghost small sequence-topbar-button"
                          onClick={() => openToolWithSelection("crispr", activeSequenceSelection)}
                        >
                          <Target size={14} />
                          <span>CRISPR</span>
                        </button>
                      </div>
                      <button
                        type="button"
                        className="sequence-icon-button ghost small"
                        aria-label="Change substrate"
                        title="Change substrate"
                        onClick={() => setSubstrateChooserByTab((current) => ({ ...current, [activeTab.key]: true }))}
                      >
                        <Dna size={14} />
                      </button>
                      <span className={`sequence-save-state${activeTab.dirty ? " dirty" : ""}`}>
                        {activeTab.dirty ? "Unsaved changes" : "Saved"}
                      </span>
                      {primerStatus ? (
                        <span
                          className={`sequence-topbar-status${/unable|failed|error/i.test(primerStatus) ? " error" : ""}`}
                          title={primerStatus}
                        >
                          {primerStatus}
                        </span>
                      ) : null}
                      <button
                        className="primary small sequence-save-button sequence-topbar-button"
                        type="button"
                        onClick={() => void handleSave()}
                        aria-label={
                          activeTab.source === "draft"
                            ? promoteBusy
                              ? "Creating registry entry"
                              : "Create registry entry"
                            : saveBusy
                              ? "Saving sequence"
                              : "Save sequence"
                        }
                        title={
                          activeTab.source === "draft"
                            ? promoteBusy
                              ? "Creating registry entry"
                              : "Create registry entry"
                            : saveBusy
                              ? "Saving sequence"
                              : "Save sequence"
                        }
                        disabled={saveBusy || promoteBusy}
                      >
                        {activeTab.source === "draft" ? <FolderUp size={14} /> : <Save size={14} />}
                      </button>
                    </div>,
                    topbarSlot
                  )
                : null}
              <div className="sequence-tab-strip notebook-workspace-tabs">
                <div className="sequence-tab-list">
                  {workspace.tabs.map((tab) => (
                    <div
                      key={`sequence-tab-${tab.key}`}
                      className="sequence-tab-item notebook-tab-item group"
                      role="button"
                      tabIndex={0}
                      title={tab.title}
                      onClick={() => workspace.activateTab(tab.key)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") workspace.activateTab(tab.key);
                      }}
                    >
                      <span className={`notebook-tab-label${tab.key === workspace.activeTabKey ? " active" : ""}`}>{tab.title}</span>
                      <span className={`notebook-tab-indicator${tab.key === workspace.activeTabKey ? " active" : ""}`} />
                      <button
                        type="button"
                        className="sequence-tab-close notebook-tab-close"
                        onClick={(event) => {
                          event.stopPropagation();
                          workspace.closeTab(tab.key);
                        }}
                        aria-label={`Close ${tab.title}`}
                      >
                        <X size={12} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
              <div className={`sequence-main-grid${workspaceSetupCollapsed ? " setup-collapsed" : ""}`}>
                <div className="sequence-view-stack">
                  {activeTab && !isConstructSubstrate ? (
                    <section className={`sequence-view-card sequence-setup-card${workspaceSetupCollapsed ? " is-collapsed" : ""}`}>
                      <div className="sequence-view-card-header sequence-setup-header">
                        <div>
                          <h3>Sequence Setup</h3>
                          <p>{getSubstrateLabel(activeTab.substrateType)} · {activeTab.topology} · {activeTab.moleculeType}</p>
                        </div>
                        <button
                          type="button"
                          className="ghost icon sequence-setup-collapse-button"
                          onClick={() =>
                            setWorkspaceSetupCollapsedByTab((current) => ({
                              ...current,
                              [activeTab.key]: !workspaceSetupCollapsed,
                            }))
                          }
                          aria-expanded={!workspaceSetupCollapsed}
                          aria-label={workspaceSetupCollapsed ? "Expand sequence setup" : "Collapse sequence setup"}
                          title={workspaceSetupCollapsed ? "Expand sequence setup" : "Collapse sequence setup"}
                        >
                          {workspaceSetupCollapsed ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
                        </button>
                      </div>
                      {!workspaceSetupCollapsed ? (
                        <div className="sequence-view-card-body sequence-setup-body">
                          <label className="sequence-seqforge-field sequence-setup-field">
                            <span>Name</span>
                            <input
                              className="sequence-setup-input"
                              type="text"
                              value={activeTab.title}
                              onChange={(event) => workspace.updateActiveTitle(event.target.value)}
                              placeholder={`Untitled ${getSubstrateLabel(activeTab.substrateType).toLowerCase()}`}
                              disabled={isReadOnly}
                            />
                          </label>
                          <label className="sequence-seqforge-field sequence-setup-sequence-field">
                            <span>Sequence</span>
                            <input
                              ref={sequenceSetupInputRef}
                              className="sequence-setup-input sequence-setup-sequence-input"
                              type="text"
                              value={activeTab.sequence}
                              onBeforeInput={handleSetupSequenceBeforeInput}
                              onChange={handleSetupSequenceChange}
                              onPaste={handleSetupSequencePaste}
                              placeholder="Paste or type DNA sequence"
                              pattern="[ACGTRYSWKMBDHVNacgtryswkmbdhvn]*"
                              spellCheck={false}
                              disabled={isReadOnly}
                            />
                          </label>
                        </div>
                      ) : null}
                    </section>
                  ) : null}
                  {isConstructSubstrate && primaryConstruct ? (
                    <section className="sequence-view-card">
                      <div className="sequence-view-card-header">
                        <div>
                          <h3>Construct Editor</h3>
                        </div>
                      </div>
                      <div className="sequence-view-card-body sequence-construct-editor-card">
                        <div className="sequence-construct-editor-toolbar">
                          <div className="sequence-construct-chip-list">
                            {activeTab.constructs.map((construct, index) => (
                              <button
                                key={construct.id}
                                type="button"
                                className={`sequence-construct-chip${index === selectedConstructIndex ? " active" : ""}`}
                                onClick={() => selectConstructIndex(index)}
                              >
                                <span>{construct.label || `Construct ${index + 1}`}</span>
                                {constructValidation[index]?.issues.length ? (
                                  <strong>{constructValidation[index]?.issues.length}</strong>
                                ) : null}
                              </button>
                            ))}
                          </div>
                          <div className="sequence-construct-toolbar-actions">
                            {primaryConstruct.type === "replication_fork" ? (
                              <button type="button" className="ghost small" onClick={handleFlipReplicationFork} disabled={isReadOnly}>
                                Flip
                              </button>
                            ) : null}
                            <button type="button" className="ghost small" onClick={handleAddConstruct} disabled={isReadOnly}>
                              Add construct
                            </button>
                            <button
                              type="button"
                              className="ghost small"
                              onClick={handleRemoveConstruct}
                              disabled={isReadOnly || activeTab.constructs.length <= 1}
                            >
                              Remove selected
                            </button>
                          </div>
                        </div>
                        {activeConstructIssues.length ? (
                          <div className="status">
                            {activeConstructIssues.join(" ")}
                          </div>
                        ) : null}
                        <div className="sequence-construct-editor-grid">
                          <label className="field sequence-field-span-2">
                            <span>Name</span>
                            <input
                              value={primaryConstruct.label}
                              onChange={(event) => {
                                const nextName = event.target.value;
                                updatePrimaryConstruct({ ...primaryConstruct, label: nextName });
                                if (primaryConstruct.type === "replication_fork") {
                                  workspace.updateActiveTitle(nextName);
                                }
                              }}
                              placeholder="Untitled construct"
                              disabled={isReadOnly}
                            />
                          </label>

                          {primaryConstruct.type === "transcription_bubble" ? (
                            <>
                              <label className="field">
                                <span>Bubble start</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={primaryConstruct.bubble.start + 1}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      bubble: {
                                        start: clampConstructIndex(Number(event.target.value) - 1, Math.max(0, normalizedSequence.length - 1)),
                                        end: primaryConstruct.bubble.end,
                                      },
                                    })
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field">
                                <span>Bubble end</span>
                                <input
                                  type="number"
                                  min={Math.max(2, primaryConstruct.bubble.start + 2)}
                                  value={primaryConstruct.bubble.end}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      bubble: {
                                        start: primaryConstruct.bubble.start,
                                        end: Math.max(
                                          primaryConstruct.bubble.start + 1,
                                          clampConstructIndex(Number(event.target.value), normalizedSequence.length || primaryConstruct.bubble.start + 1)
                                        ),
                                      },
                                    })
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field">
                                <span>Template strand</span>
                                <select
                                  value={String(primaryConstruct.templateStrand)}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      templateStrand: event.target.value === "1" ? 1 : -1,
                                    })
                                  }
                                  disabled={isReadOnly}
                                >
                                  <option value="-1">Bottom strand</option>
                                  <option value="1">Top strand</option>
                                </select>
                              </label>
                              <label className="field">
                                <span>Direction</span>
                                <select
                                  value={String(primaryConstruct.direction)}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      direction: event.target.value === "-1" ? -1 : 1,
                                    })
                                  }
                                  disabled={isReadOnly}
                                >
                                  <option value="1">Forward</option>
                                  <option value="-1">Reverse</option>
                                </select>
                              </label>
                              <label className="field sequence-field-span-2">
                                <span>RNA transcript</span>
                                <input
                                  value={primaryConstruct.rnaSequence}
                                  onChange={(event) => {
                                    const next = getNormalizedSelection(event.currentTarget, (value) =>
                                      value.toUpperCase().replace(/[^AUGCRYSWKMBDHVN]/g, "")
                                    );
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      rnaSequence: next.value,
                                    });
                                    restoreTextControlSelection(event.currentTarget, next.start, next.end);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field">
                                <span>RNA start in bubble</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={Math.max(0, primaryConstruct.bubble.end - primaryConstruct.bubble.start)}
                                  value={primaryConstruct.rnaStartInBubble}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      rnaStartInBubble: Math.max(
                                        0,
                                        Math.min(
                                          primaryConstruct.bubble.end - primaryConstruct.bubble.start,
                                          Number(event.target.value) || 0
                                        )
                                      ),
                                    })
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                            </>
                          ) : null}

                          {primaryConstruct.type === "mismatch_bubble" ? (
                            <>
                              <label className="field">
                                <span>Bubble start</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={primaryConstruct.bubble.start + 1}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      bubble: {
                                        start: clampConstructIndex(Number(event.target.value) - 1, Math.max(0, normalizedSequence.length - 1)),
                                        end: primaryConstruct.bubble.end,
                                      },
                                    })
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field">
                                <span>Bubble end</span>
                                <input
                                  type="number"
                                  min={Math.max(2, primaryConstruct.bubble.start + 2)}
                                  value={primaryConstruct.bubble.end}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      bubble: {
                                        start: primaryConstruct.bubble.start,
                                        end: Math.max(
                                          primaryConstruct.bubble.start + 1,
                                          clampConstructIndex(Number(event.target.value), normalizedSequence.length || primaryConstruct.bubble.start + 1)
                                        ),
                                      },
                                    })
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field sequence-field-span-2">
                                <span>Top override</span>
                                <textarea
                                  className="sequence-inline-textarea compact sequence-construct-strand-textarea"
                                  value={primaryConstruct.topStrandOverride ?? ""}
                                  onChange={(event) => {
                                    const next = getNormalizedSelection(event.currentTarget, normalizeDnaSequence);
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      topStrandOverride: next.value || undefined,
                                    });
                                    restoreTextControlSelection(event.currentTarget, next.start, next.end);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field sequence-field-span-2">
                                <span>Bottom override</span>
                                <textarea
                                  className="sequence-inline-textarea compact sequence-construct-strand-textarea"
                                  value={primaryConstruct.bottomStrandOverride ?? ""}
                                  onChange={(event) => {
                                    const next = getNormalizedSelection(event.currentTarget, normalizeDnaSequence);
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      bottomStrandOverride: next.value || undefined,
                                    });
                                    restoreTextControlSelection(event.currentTarget, next.start, next.end);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field sequence-field-span-2">
                                <span>RNA sequence</span>
                                <input
                                  value={primaryConstruct.rnaSequence ?? ""}
                                  onChange={(event) => {
                                    const next = getNormalizedSelection(event.currentTarget, (value) =>
                                      value.toUpperCase().replace(/[^AUGCRYSWKMBDHVN]/g, "")
                                    );
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      rnaSequence: next.value || undefined,
                                    });
                                    restoreTextControlSelection(event.currentTarget, next.start, next.end);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field">
                                <span>RNA start in bubble</span>
                                <input
                                  type="number"
                                  min={0}
                                  max={Math.max(0, primaryConstruct.bubble.end - primaryConstruct.bubble.start)}
                                  value={primaryConstruct.rnaStartInBubble ?? 0}
                                  onChange={(event) =>
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      rnaStartInBubble: Math.max(
                                        0,
                                        Math.min(
                                          primaryConstruct.bubble.end - primaryConstruct.bubble.start,
                                          Number(event.target.value) || 0
                                        )
                                      ),
                                    })
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                            </>
                          ) : null}

                          {primaryConstruct.type === "replication_fork" ? (
                            <>
                              <div className="sequence-construct-primer-toggle-row sequence-field-span-2">
                                <span className="sequence-construct-primer-summary">
                                  {primaryConstruct.primers.length
                                    ? `${primaryConstruct.primers.length} primer${primaryConstruct.primers.length === 1 ? "" : "s"} configured`
                                    : "No primers configured"}
                                </span>
                                <button
                                  type="button"
                                  className="ghost small"
                                  onClick={() => setForkPrimerEditorOpen((current) => !current)}
                                  disabled={isReadOnly}
                                >
                                  {forkPrimerEditorOpen ? "Hide primers" : "Optional primers"}
                                </button>
                              </div>
                              {forkPrimerEditorOpen ? (
                                <div className="sequence-construct-primer-editor">
                                  {primaryConstruct.primers.map((primer, index) => (
                                    <div key={`fork-primer-${index}`} className="sequence-construct-primer-edit-row">
                                      <input
                                        value={primer.sequence}
                                        onChange={(event) => {
                                          const next = getNormalizedSelection(event.currentTarget, (value) =>
                                            value.toUpperCase().replace(/[^AUGCTRYSWKMBDHVN]/g, "")
                                          );
                                          updatePrimaryConstruct({
                                            ...primaryConstruct,
                                            primers: primaryConstruct.primers.map((entry, entryIndex) =>
                                            entryIndex === index
                                                ? {
                                                    ...entry,
                                                    sequence: next.value,
                                                  }
                                                : entry
                                            ),
                                          });
                                          restoreTextControlSelection(event.currentTarget, next.start, next.end);
                                        }}
                                        disabled={isReadOnly}
                                      />
                                      <select
                                        value={primer.strand}
                                        onChange={(event) =>
                                          updatePrimaryConstruct({
                                            ...primaryConstruct,
                                            primers: primaryConstruct.primers.map((entry, entryIndex) =>
                                              entryIndex === index
                                                ? { ...entry, strand: event.target.value as "leading" | "lagging" }
                                                : entry
                                            ),
                                          })
                                        }
                                        disabled={isReadOnly}
                                      >
                                        <option value="leading">Leading</option>
                                        <option value="lagging">Lagging</option>
                                      </select>
                                      <input
                                        type="color"
                                        value={
                                          primer.color ??
                                          (primer.isRNA
                                            ? "#c2410c"
                                            : primer.strand === "leading"
                                              ? primaryConstruct.leadingColor ?? "#0b6bcb"
                                              : primaryConstruct.laggingColor ?? "#253b80")
                                        }
                                        onChange={(event) =>
                                          updatePrimaryConstruct({
                                            ...primaryConstruct,
                                            primers: primaryConstruct.primers.map((entry, entryIndex) =>
                                              entryIndex === index
                                                ? { ...entry, color: event.target.value }
                                                : entry
                                            ),
                                          })
                                        }
                                        disabled={isReadOnly}
                                        aria-label={`Primer ${index + 1} color`}
                                      />
                                      <label className="sequence-inline-check">
                                        <input
                                          type="checkbox"
                                          checked={primer.isRNA}
                                          onChange={(event) =>
                                            updatePrimaryConstruct({
                                              ...primaryConstruct,
                                              primers: primaryConstruct.primers.map((entry, entryIndex) =>
                                                entryIndex === index
                                                  ? { ...entry, isRNA: event.target.checked }
                                                  : entry
                                              ),
                                            })
                                          }
                                          disabled={isReadOnly}
                                        />
                                        <span>RNA</span>
                                      </label>
                                      <button
                                        type="button"
                                        className="ghost small sequence-primer-remove-button"
                                        onClick={() =>
                                          updatePrimaryConstruct({
                                            ...primaryConstruct,
                                            primers: primaryConstruct.primers.filter((_, entryIndex) => entryIndex !== index),
                                          })
                                        }
                                        disabled={isReadOnly}
                                      >
                                        Remove
                                      </button>
                                    </div>
                                  ))}
                                  <button
                                    type="button"
                                    className="ghost small sequence-add-primer-button"
                                    onClick={() =>
                                      updatePrimaryConstruct({
                                        ...primaryConstruct,
                                        primers: [
                                          ...primaryConstruct.primers,
                                          { sequence: "", strand: "leading", isRNA: true, color: "#c2410c" },
                                        ],
                                      })
                                    }
                                    disabled={isReadOnly}
                                  >
                                    Add primer
                                  </button>
                                </div>
                              ) : null}
                              <label className="field sequence-field-span-2">
                                <span className="sequence-field-label-row">
                                  <span>Leading strand</span>
                                  <span className="sequence-field-label-row-actions">
                                    <input
                                      type="color"
                                      value={primaryConstruct.leadingColor ?? "#0b6bcb"}
                                      onChange={(event) =>
                                        updatePrimaryConstruct({
                                          ...primaryConstruct,
                                          leadingColor: event.target.value,
                                        })
                                      }
                                      disabled={isReadOnly}
                                      aria-label="Leading strand color"
                                    />
                                  </span>
                                </span>
                                <textarea
                                  className="sequence-inline-textarea compact sequence-construct-strand-textarea"
                                  value={primaryConstruct.topStrand}
                                  onChange={(event) => {
                                    const next = getNormalizedSelection(event.currentTarget, normalizeDnaSequence);
                                    updatePrimaryConstruct(
                                      {
                                        ...primaryConstruct,
                                        topStrand: next.value,
                                      },
                                      { sequence: next.value }
                                    );
                                    restoreTextControlSelection(event.currentTarget, next.start, next.end);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="field sequence-field-span-2">
                                <span className="sequence-field-label-row">
                                  <span>Lagging strand</span>
                                  <span className="sequence-field-label-row-actions">
                                    <input
                                      type="color"
                                      value={primaryConstruct.laggingColor ?? "#253b80"}
                                      onChange={(event) =>
                                        updatePrimaryConstruct({
                                          ...primaryConstruct,
                                          laggingColor: event.target.value,
                                        })
                                      }
                                      disabled={isReadOnly}
                                      aria-label="Lagging strand color"
                                    />
                                    <button
                                      type="button"
                                      className="ghost small"
                                      onClick={() =>
                                        updatePrimaryConstruct({
                                          ...primaryConstruct,
                                          bottomStrand: reverseComplement(primaryConstruct.topStrand),
                                        })
                                      }
                                      disabled={isReadOnly || !primaryConstruct.topStrand}
                                    >
                                      Add complement
                                    </button>
                                  </span>
                                </span>
                                <textarea
                                  className="sequence-inline-textarea compact sequence-construct-strand-textarea"
                                  value={primaryConstruct.bottomStrand}
                                  onChange={(event) => {
                                    const next = getNormalizedSelection(event.currentTarget, normalizeDnaSequence);
                                    updatePrimaryConstruct({
                                      ...primaryConstruct,
                                      bottomStrand: next.value,
                                    });
                                    restoreTextControlSelection(event.currentTarget, next.start, next.end);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                            </>
                  ) : null}
                </div>
              </div>
                    </section>
                  ) : null}

                  {shouldShowCircularMap ? (
                    <section className="sequence-view-card sequence-view-card-fill">
                      <div className="sequence-view-card-body">
                        {activeTab.loading ? (
                          <div className="empty">Loading sequence preview...</div>
                        ) : activeTab.sequence && plasmidViewMode === "plasmid" ? (
                            <div
                            className="sequence-seqviz-frame"
                            onClickCapture={handleSequenceFrameClickCapture}
                            onClick={handleSeqVizFeatureClick}
                            onDoubleClick={handleSeqVizFeatureDoubleClick}
                            onPointerDownCapture={handleSequenceFramePointerDownCapture}
                            onPointerMoveCapture={handleSequenceFramePointerMoveCapture}
                            onPointerUpCapture={handleSequenceFramePointerUpCapture}
                            onPointerCancelCapture={handleSequenceFramePointerCancelCapture}
                            onContextMenu={handleSequenceContextMenu}
                          >
                            <SeqViz
                              key={`circular-${activeTab.key}-${sequenceViewerResetToken}`}
                              name={activeTab.title}
                              seq={activeTab.sequence}
                              seqType="dna"
                              annotations={displayAnnotations}
                              enzymes={seqVizEnzymes}
                              highlights={digestProductHighlights}
                              selection={circularSeqVizSelection}
                              onSelection={handleSeqVizSelection}
                              viewer="circular"
                              showComplement={false}
                              showIndex={true}
                              style={{ width: "100%", height: "100%" }}
                            />
                          </div>
                        ) : activeTab.sequence ? (
                          <div
                            ref={linearSeqVizFrameRef}
                            className="sequence-seqviz-frame linear"
                            onClickCapture={handleSequenceFrameClickCapture}
                            onClick={handleSeqVizFeatureClick}
                            onDoubleClick={handleSeqVizFeatureDoubleClick}
                            onPointerDownCapture={handleSequenceFramePointerDownCapture}
                            onPointerMoveCapture={handleSequenceFramePointerMoveCapture}
                            onPointerUpCapture={handleSequenceFramePointerUpCapture}
                            onPointerCancelCapture={handleSequenceFramePointerCancelCapture}
                            onContextMenu={handleSequenceContextMenu}
                          >
                            <div className="sequence-selection-callout-slot">{renderSelectionStatsPopup()}</div>
                            <div className="sequence-seqviz-viewer">
                              <SeqViz
                                key={`linear-${plasmidViewMode}-${activeTab.key}-${sequenceViewerResetToken}`}
                                name={activeTab.title}
                                seq={activeTab.sequence}
                                seqType="dna"
                                annotations={displayAnnotations}
                                enzymes={seqVizEnzymes}
                                highlights={digestProductHighlights}
                                translations={seqVizTranslations.length ? seqVizTranslations : undefined}
                                selection={linearSeqVizSelection}
                                onSelection={handleSeqVizSelection}
                                viewer="linear"
                                showComplement={true}
                                showIndex={true}
                                zoom={{ linear: 68 }}
                                style={{ width: "100%", height: "100%" }}
                              />
                            </div>
                            {activeTab.substrateType === "plasmid" && linearOverviewAnnotations.length ? (
                              <div className="sequence-linear-overview" aria-label="Linear sequence overview">
                                <div
                                  ref={linearOverviewTrackRef}
                                  className="sequence-linear-overview-track"
                                  onPointerDown={handleLinearOverviewPointerDown}
                                  onPointerMove={handleLinearOverviewPointerMove}
                                  onPointerUp={handleLinearOverviewPointerEnd}
                                  onPointerCancel={handleLinearOverviewPointerEnd}
                                >
                                  {linearOverviewViewport ? (
                                    <div
                                      className="sequence-linear-overview-window"
                                      style={{
                                        left: `${(linearOverviewViewport.start / Math.max(1, activeTab.sequence.length)) * 100}%`,
                                        width: `${Math.max(
                                          ((linearOverviewViewport.end - linearOverviewViewport.start) /
                                            Math.max(1, activeTab.sequence.length)) *
                                            100,
                                          1
                                        )}%`,
                                      }}
                                    />
                                  ) : null}
                                  {linearOverviewAnnotations.map((annotation) => {
                                    const sequenceLength = Math.max(1, activeTab.sequence.length);
                                    const left = (Math.max(0, annotation.start) / sequenceLength) * 100;
                                    const width = Math.max(((Math.max(annotation.end, annotation.start + 1) - annotation.start) / sequenceLength) * 100, 0.8);
                                    const isActive = annotation.id === selectedFeature?.id;
                                    return (
                                      <button
                                        key={`overview-${annotation.id}`}
                                        type="button"
                                        className={`sequence-linear-overview-feature${isActive ? " active" : ""}`}
                                        style={{
                                          left: `${left}%`,
                                          width: `${width}%`,
                                          background: annotation.color ?? getResolvedAnnotationColor(annotation, 0),
                                        }}
                                        title={`${annotation.name || annotation.type || "Feature"} • ${annotation.start + 1}-${annotation.end}`}
                                        aria-label={`Seek to ${annotation.name || annotation.type || "feature"}`}
                                        onClick={() => handleSeekToFeature(annotation.id ?? null)}
                                      />
                                    );
                                  })}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <div className="empty">No circular map available yet.</div>
                        )}
                      </div>
                    </section>
                  ) : null}

                  {shouldShowLinearView && !shouldShowCircularMap ? (
                    <section className="sequence-view-card sequence-view-card-fill">
                      <div className="sequence-view-card-body">
                        {activeTab.sequence ? (
                          <div
                            className="sequence-seqviz-frame linear"
                            onClickCapture={handleSequenceFrameClickCapture}
                            onClick={handleSeqVizFeatureClick}
                            onDoubleClick={handleSeqVizFeatureDoubleClick}
                            onPointerDownCapture={handleSequenceFramePointerDownCapture}
                            onPointerMoveCapture={handleSequenceFramePointerMoveCapture}
                            onPointerUpCapture={handleSequenceFramePointerUpCapture}
                            onPointerCancelCapture={handleSequenceFramePointerCancelCapture}
                            onContextMenu={handleSequenceContextMenu}
                          >
                            <div className="sequence-selection-callout-slot">{renderSelectionStatsPopup()}</div>
                            <div className="sequence-seqviz-viewer">
                              <SeqViz
                                key={`linear-${plasmidViewMode}-${activeTab.key}-${sequenceViewerResetToken}`}
                                name={activeTab.title}
                                seq={activeTab.sequence}
                                seqType="dna"
                                annotations={displayAnnotations}
                                enzymes={seqVizEnzymes}
                                highlights={digestProductHighlights}
                                translations={seqVizTranslations.length ? seqVizTranslations : undefined}
                                selection={linearSeqVizSelection}
                                onSelection={handleSeqVizSelection}
                                viewer="linear"
                                showComplement={!shouldShowLinearMap}
                                showIndex={true}
                                style={{ width: "100%", height: "100%" }}
                              />
                            </div>
                            {activeTab.substrateType === "plasmid" && linearOverviewAnnotations.length ? (
                              <div className="sequence-linear-overview" aria-label="Linear sequence overview">
                                <div
                                  ref={linearOverviewTrackRef}
                                  className="sequence-linear-overview-track"
                                  onPointerDown={handleLinearOverviewPointerDown}
                                  onPointerMove={handleLinearOverviewPointerMove}
                                  onPointerUp={handleLinearOverviewPointerEnd}
                                  onPointerCancel={handleLinearOverviewPointerEnd}
                                >
                                  {linearOverviewViewport ? (
                                    <div
                                      className="sequence-linear-overview-window"
                                      style={{
                                        left: `${(linearOverviewViewport.start / Math.max(1, activeTab.sequence.length)) * 100}%`,
                                        width: `${Math.max(
                                          ((linearOverviewViewport.end - linearOverviewViewport.start) /
                                            Math.max(1, activeTab.sequence.length)) *
                                            100,
                                          1
                                        )}%`,
                                      }}
                                    />
                                  ) : null}
                                  {linearOverviewAnnotations.map((annotation) => {
                                    const sequenceLength = Math.max(1, activeTab.sequence.length);
                                    const left = (Math.max(0, annotation.start) / sequenceLength) * 100;
                                    const width = Math.max(((Math.max(annotation.end, annotation.start + 1) - annotation.start) / sequenceLength) * 100, 0.8);
                                    const isActive = annotation.id === selectedFeature?.id;
                                    return (
                                      <button
                                        key={`overview-${annotation.id}`}
                                        type="button"
                                        className={`sequence-linear-overview-feature${isActive ? " active" : ""}`}
                                        style={{
                                          left: `${left}%`,
                                          width: `${width}%`,
                                          background: annotation.color ?? getResolvedAnnotationColor(annotation, 0),
                                        }}
                                        title={`${annotation.name || annotation.type || "Feature"} • ${annotation.start + 1}-${annotation.end}`}
                                        aria-label={`Seek to ${annotation.name || annotation.type || "feature"}`}
                                        onClick={() => handleSeekToFeature(annotation.id ?? null)}
                                      />
                                    );
                                  })}
                                </div>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <div className="empty">No linear sequence available yet.</div>
                        )}
                      </div>
                    </section>
                  ) : null}

                  {isConstructSubstrate ? (
                    <section className="sequence-view-card">
                      <div className="sequence-view-card-header">
                        <div>
                          <h3>Construct View</h3>
                        </div>
                      </div>
                      <div className="sequence-view-card-body">
                        {primaryConstruct ? (
                          <div className="sequence-construct-frame">
                            <ConstructViewer
                              construct={primaryConstruct}
                              sequence={activeTab.sequence}
                              onPrimerSelection={setConstructPrimerSelection}
                            />
                            {constructPrimerSelection && primaryConstruct.type === "replication_fork" ? (
                              <div
                                className="sequence-construct-selection-popup"
                                style={{
                                  left: constructPrimerSelection.clientX + 10,
                                  top: constructPrimerSelection.clientY + 10,
                                }}
                              >
                                <button type="button" className="ghost small" onClick={() => handleAddPrimerFromConstructSelection(false)}>
                                  DNA primer
                                </button>
                                <button type="button" className="ghost small" onClick={() => handleAddPrimerFromConstructSelection(true)}>
                                  RNA primer
                                </button>
                              </div>
                            ) : null}
                          </div>
                        ) : (
                          <div className="empty">No construct definition is attached to this substrate yet.</div>
                        )}
                      </div>
                    </section>
                  ) : null}
                </div>

                {workspace.inspectorOpen ? (
                <aside className="sequence-inspector">
                  {activeTab.error ? <div className="status">{activeTab.error}</div> : null}
                  <SequenceInspectorPane title="Inspector">
                    <div className="sequence-seqforge-inspector">
                      <div className="sequence-seqforge-pane">
                        {showCreateFeatureForm ? (
                          <div className="sequence-seqforge-form">
                            <div className="sequence-seqforge-pane-title">New Feature</div>
                            <label className="sequence-seqforge-field">
                              <span>Label</span>
                              <input
                                type="text"
                                value={featureDraft.label}
                                onChange={(event) => handleFeatureDraftChange("label", event.target.value)}
                                disabled={isReadOnly}
                              />
                            </label>
                            <label className="sequence-seqforge-field">
                              <span>Type</span>
                              <select
                                value={featureDraft.type}
                                onChange={(event) => handleFeatureTypeChange(event.target.value)}
                                disabled={isReadOnly}
                              >
                                {SEQFORGE_ANNOTATION_TYPES.map((type) => (
                                  <option key={type} value={type}>
                                    {type}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="sequence-seqforge-grid-2">
                              <label className="sequence-seqforge-field">
                                <span>Start</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={featureDraft.start}
                                  onChange={(event) =>
                                    handleFeatureDraftChange("start", Math.max(1, Number(event.target.value) || 1))
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="sequence-seqforge-field">
                                <span>End</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={featureDraft.end}
                                  onChange={(event) =>
                                    handleFeatureDraftChange("end", Math.max(1, Number(event.target.value) || 1))
                                  }
                                  disabled={isReadOnly}
                                />
                              </label>
                            </div>
                            <label className="sequence-seqforge-field">
                              <span>Color</span>
                              <div className="sequence-seqforge-color-row">
                                <input
                                  type="color"
                                  value={featureDraft.color}
                                  onChange={(event) => handleFeatureDraftChange("color", event.target.value)}
                                  disabled={isReadOnly}
                                />
                                <strong>{featureDraft.color}</strong>
                              </div>
                            </label>
                            <label className="sequence-seqforge-field">
                              <span>Notes</span>
                              <textarea
                                rows={2}
                                value={featureDraft.notes}
                                onChange={(event) => handleFeatureDraftChange("notes", event.target.value)}
                                disabled={isReadOnly}
                              />
                            </label>
                            {featureDraft.type === "CDS" ? (
                              <label className="sequence-seqforge-field">
                                <span>Codon optimization</span>
                                <select
                                  value={featureDraft.codonTableName}
                                  onChange={(event) => handleFeatureDraftChange("codonTableName", event.target.value)}
                                  disabled={isReadOnly}
                                >
                                  {CODON_TABLES.map((table) => (
                                    <option key={table.name} value={table.name}>
                                      {table.name}
                                    </option>
                                  ))}
                                </select>
                              </label>
                            ) : null}
                            <div className="sequence-seqforge-action-row">
                              <button type="button" onClick={handleSaveFeature} disabled={isReadOnly || !activeTab.sequence}>
                                Create
                              </button>
                              <button type="button" className="ghost small" onClick={toggleCreateFeatureForm}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : selectedFeature ? (
                          <div className="sequence-seqforge-form">
                            <div className="sequence-seqforge-pane-title">Edit Feature</div>
                            <label className="sequence-seqforge-field">
                              <span>Label</span>
                              <input
                                type="text"
                                value={featureDraft.label}
                                onChange={(event) => handleFeatureDraftChange("label", event.target.value)}
                                disabled={isReadOnly}
                              />
                            </label>
                            <label className="sequence-seqforge-field">
                              <span>Type</span>
                              <select
                                value={featureDraft.type}
                                onChange={(event) => handleFeatureTypeChange(event.target.value)}
                                disabled={isReadOnly}
                              >
                                {SEQFORGE_ANNOTATION_TYPES.map((type) => (
                                  <option key={type} value={type}>
                                    {type}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <div className="sequence-seqforge-grid-2">
                              <label className="sequence-seqforge-field">
                                <span>Start</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={featureDraft.start}
                                  onChange={(event) => {
                                    const nextStart = Math.max(1, Number(event.target.value) || 1);
                                    handleFeatureDraftChange("start", nextStart);
                                    applyFeaturePositionPreview(nextStart, featureDraft.end);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                              <label className="sequence-seqforge-field">
                                <span>End</span>
                                <input
                                  type="number"
                                  min={1}
                                  value={featureDraft.end}
                                  onChange={(event) => {
                                    const nextEnd = Math.max(1, Number(event.target.value) || 1);
                                    handleFeatureDraftChange("end", nextEnd);
                                    applyFeaturePositionPreview(featureDraft.start, nextEnd);
                                  }}
                                  disabled={isReadOnly}
                                />
                              </label>
                            </div>
                            <label className="sequence-seqforge-field">
                              <span>Color</span>
                              <div className="sequence-seqforge-color-row">
                                <input
                                  type="color"
                                  value={featureDraft.color}
                                  onChange={(event) => {
                                    handleFeatureDraftChange("color", event.target.value);
                                    applyFeatureColorPreview(event.target.value);
                                  }}
                                  disabled={isReadOnly}
                                />
                                <strong>{featureDraft.color}</strong>
                              </div>
                            </label>
                            <label className="sequence-seqforge-field">
                              <span>Notes</span>
                              <textarea
                                rows={2}
                                value={featureDraft.notes}
                                onChange={(event) => handleFeatureDraftChange("notes", event.target.value)}
                                disabled={isReadOnly}
                              />
                            </label>
                            {featureDraft.type === "CDS" ? (
                              <>
                                <label className="sequence-seqforge-field">
                                  <span>Codon optimization</span>
                                  <select
                                    value={featureDraft.codonTableName}
                                    onChange={(event) => handleFeatureDraftChange("codonTableName", event.target.value)}
                                    disabled={isReadOnly}
                                  >
                                    {CODON_TABLES.map((table) => (
                                      <option key={table.name} value={table.name}>
                                        {table.name}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </>
                            ) : null}
                            <div className="sequence-seqforge-action-row">
                              <button type="button" onClick={handleSaveFeature} disabled={isReadOnly || !activeTab.sequence}>
                                Save
                              </button>
                              <button type="button" className="ghost small" onClick={handleDeleteFeature} disabled={isReadOnly}>
                                Delete
                              </button>
                              <button type="button" className="ghost small" onClick={() => selectFeatureId(null)}>
                                Cancel
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="sequence-seqforge-info">
                            <div className="sequence-seqforge-pane-title">Sequence Info</div>
                            <div className="sequence-seqforge-info-row">
                              <span>Name</span>
                              <strong>{activeTab.title.trim() || "Untitled sequence"}</strong>
                            </div>
                            <div className="sequence-seqforge-info-row">
                              <span>Length</span>
                              <strong>{formatBasePairs(activeTab.sequence.length)}</strong>
                            </div>
                            <div className="sequence-seqforge-info-row">
                              <span>Topology</span>
                              <strong>{activeTab.topology}</strong>
                            </div>
                            <div className="sequence-seqforge-info-row">
                              <span>Type</span>
                              <strong>{activeTab.moleculeType}</strong>
                            </div>
                            <div className="sequence-seqforge-info-row">
                              <span>GC Content</span>
                              <strong>{computeGcPercent(normalizedSequence).toFixed(1)}%</strong>
                            </div>
                            <div className="sequence-seqforge-info-row">
                              <span>Features</span>
                              <strong>{displayedFeatureCount}</strong>
                            </div>
                            {isConstructSubstrate ? (
                              <div className="sequence-seqforge-info-row">
                                <span>Substrate</span>
                                <strong>{getSubstrateLabel(activeTab.substrateType)}</strong>
                              </div>
                            ) : null}
                          </div>
                        )}
                      </div>

                      {primaryConstruct?.type === "replication_fork" ? (
                        <>
                          <div className="sequence-seqforge-feature-header">
                            <span>Construct Features</span>
                          </div>
                          <div className="sequence-seqforge-feature-list">
                            {constructInspectorFeatures.map((feature) => (
                              <div key={feature.id} className="sequence-seqforge-feature-row construct">
                                <span className="sequence-seqforge-feature-color" style={{ backgroundColor: feature.color }} />
                                <span className="sequence-seqforge-feature-copy">
                                  <strong>{feature.name}</strong>
                                  <span>{feature.description}</span>
                                </span>
                              </div>
                            ))}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="sequence-seqforge-feature-header">
                            <span>Features</span>
                            <button
                              type="button"
                              className="link-button"
                              onClick={toggleCreateFeatureForm}
                              disabled={isReadOnly || !activeTab.sequence}
                            >
                              {showCreateFeatureForm ? "Cancel" : "+ Add"}
                            </button>
                          </div>

                          <div className="sequence-seqforge-feature-list">
                            {editableAnnotations.filter((annotation) => annotation.type !== "source").length === 0 ? (
                              <div className="sequence-seqforge-empty">No features.</div>
                            ) : (
                              editableAnnotations
                                .filter((annotation) => annotation.type !== "source")
                                .sort((left, right) => left.start - right.start || left.end - right.end)
                                .map((annotation) => (
                                  <button
                                    key={annotation.id}
                                    type="button"
                                    className={`sequence-seqforge-feature-row${annotation.id === selectedFeature?.id ? " active" : ""}`}
                                    onClick={() => handleSeekToFeature(annotation.id ?? null)}
                                    onDoubleClick={() => {
                                      handleSeekToFeature(annotation.id ?? null);
                                      if ((annotation.type ?? "").toLowerCase() === "primer_bind") {
                                        handlePrimerFeatureDoubleClick(annotation);
                                      }
                                    }}
                                  >
                                    <span
                                      className="sequence-seqforge-feature-color"
                                      style={{ backgroundColor: annotation.color || getSeqForgeAnnotationColor(annotation.type ?? "misc_feature") }}
                                    />
                                    <span className="sequence-seqforge-feature-copy">
                                      <strong>{annotation.name || "Feature"}</strong>
                                      <span>
                                        {annotation.type || "feature"} · {annotation.start + 1}..{annotation.end} ·{" "}
                                        {annotation.direction === -1 ? "←" : "→"}
                                      </span>
                                    </span>
                                  </button>
                                ))
                            )}
                          </div>
                        </>
                      )}

                      {activeConstructIssues.length ? (
                        <div className="status">
                          {activeConstructIssues.join(" ")}
                        </div>
                      ) : null}
                    </div>
                  </SequenceInspectorPane>
                </aside>
                ) : null}
              </div>
              {sequenceContextMenu && activeTab ? (
                <div
                  className="context-menu sequence-selection-context-menu"
                  style={{ left: sequenceContextMenu.x, top: sequenceContextMenu.y, position: "fixed" }}
                  onMouseLeave={() => {
                    setSequenceContextMenu(null);
                    setSequenceContextSelectionByTab((current) =>
                      activeTab ? { ...current, [activeTab.key]: null } : current
                    );
                  }}
                >
                  <div className="context-menu-header">
                    <strong>Sequence tools</strong>
                    <span>
                      {effectiveContextSelection.end > effectiveContextSelection.start
                        ? `${effectiveContextSelection.start + 1}-${effectiveContextSelection.end}`
                        : `Position ${effectiveContextSelection.start + 1}`}
                    </span>
                  </div>
                  <button type="button" className="context-menu-item" onClick={handleInsertBases}>
                    Insert bases
                  </button>
                  <button
                    type="button"
                    className="context-menu-item"
                    onClick={handleReplaceSelectedBases}
                    disabled={effectiveContextSelection.end <= effectiveContextSelection.start}
                  >
                    Replace selected bases
                  </button>
                  <button
                    type="button"
                    className="context-menu-item"
                    onClick={handleDeleteBases}
                    disabled={effectiveContextSelection.end <= effectiveContextSelection.start}
                  >
                    Delete selected bases
                  </button>
                  <button type="button" className="context-menu-item" onClick={() => openSelectionTool("primerDesign")}>
                    Create primers
                  </button>
                  <button type="button" className="context-menu-item" onClick={() => openSelectionTool("mutagenesis")}>
                    Mutagenesis
                  </button>
                  <button type="button" className="context-menu-item" onClick={() => openSelectionTool("alignment")}>
                    Alignment
                  </button>
                  <button type="button" className="context-menu-item" onClick={() => openSelectionTool("digest")}>
                    Restriction digest
                  </button>
                  <button type="button" className="context-menu-item" onClick={() => openSelectionTool("crispr")}>
                    CRISPR
                  </button>
                </div>
              ) : null}

              {openToolModal && activeTab ? (
                <div
                  className="modal-backdrop"
                  onClick={() => {
                    if (openToolModal === "primerFeature") {
                      closePrimerOverlay();
                    } else {
                      setOpenToolModal(null);
                    }
                  }}
                >
                  <div
                    className={`modal sequence-tool-modal${openToolModal === "alignment" ? " alignment" : ""}${openToolModal === "digest" ? " digest" : ""}${openToolModal === "primerFeature" ? " primer-feature" : ""}${openToolModal === "mutagenesis" ? " mutagenesis" : ""}${openToolModal === "crispr" ? " crispr" : ""}`}
                    onClick={(event) => event.stopPropagation()}
                  >
                    {openToolModal !== "primerFeature" ? (
                      <div className="modal-header">
                        <div>
                          {openToolModal === "alignment" || openToolModal === "mutagenesis" || openToolModal === "crispr" ? (
                            <h3 className="sequence-tool-title-line">
                              <span>
                                {openToolModal === "alignment"
                                  ? "Alignment"
                                  : openToolModal === "mutagenesis"
                                    ? "Mutagenesis"
                                    : "CRISPR Guide Finder"}
                              </span>
                              <span className="sequence-tool-title-detail">
                                {openToolModal === "alignment"
                                  ? alignmentSelectionLength > 0
                                    ? `Selection ${alignmentSelection!.start + 1}-${alignmentSelection!.end} • ${resolvedAlignmentMode} alignment`
                                    : "Using the active sequence document • global alignment"
                                  : openToolModal === "mutagenesis"
                                    ? mutagenesisSelectionSummary
                                    : crisprSelectionLength > 0
                                      ? `Selection ${crisprSelection!.start + 1}-${crisprSelection!.end} • ${formatBasePairs(crisprSelectionLength)}`
                                      : "Using the active sequence document"}
                              </span>
                            </h3>
                          ) : (
                            <>
                              <h3>
                                {openToolModal === "primerDesign"
                                  ? "Primer Design"
                                  : openToolModal === "digest"
                                    ? "Restriction Digest"
                                    : "Mutagenesis"}
                              </h3>
                              {openToolModal !== "digest" && openToolModal !== "primerDesign" ? (
                                <p>
                                  {activeSequenceSelection.end > activeSequenceSelection.start
                                    ? `Selection ${activeSequenceSelection.start + 1}-${activeSequenceSelection.end}`
                                    : "Using the active sequence document"}
                                </p>
                              ) : null}
                            </>
                          )}
                        </div>
                        <button
                          type="button"
                          className={openToolModal === "primerDesign" || openToolModal === "alignment" || openToolModal === "mutagenesis" || openToolModal === "crispr" || openToolModal === "digest" ? "sequence-icon-button ghost small" : "ghost small"}
                          onClick={() => setOpenToolModal(null)}
                          aria-label="Close modal"
                          title="Close"
                        >
                          <X size={14} />
                          {openToolModal === "primerDesign" || openToolModal === "alignment" || openToolModal === "mutagenesis" || openToolModal === "crispr" || openToolModal === "digest" ? null : <span>Close</span>}
                        </button>
                      </div>
                    ) : null}
                    <div className={`sequence-tool-modal-body${openToolModal === "mutagenesis" ? " mutagenesis" : ""}${openToolModal === "crispr" ? " crispr" : ""}${openToolModal === "digest" ? " digest" : ""}`}>
                      {openToolModal === "primerDesign" ? (
                        <>
                          <div className="sequence-primer-mode-row">
                            <button
                              type="button"
                              className={`sequence-primer-mode-button${primerMode === "pcr" ? " active" : ""}`}
                              onClick={() => setPrimerMode("pcr")}
                            >
                              PCR
                            </button>
                            <button
                              type="button"
                              className={`sequence-primer-mode-button${primerMode === "sequencing" ? " active" : ""}`}
                              onClick={() => setPrimerMode("sequencing")}
                            >
                              Sequencing
                            </button>
                          </div>
                          {primerMode === "pcr" ? (
                            <div className="sequence-primer-input-grid">
                              <label className="field">
                                <span>Target start</span>
                                <input type="number" min={1} value={activeTab.primerTargetStart ?? ""} onChange={(event) => workspace.updateActivePrimerTarget("start", event.target.value ? Number(event.target.value) : null)} />
                              </label>
                              <label className="field">
                                <span>Target end</span>
                                <input type="number" min={1} value={activeTab.primerTargetEnd ?? ""} onChange={(event) => workspace.updateActivePrimerTarget("end", event.target.value ? Number(event.target.value) : null)} />
                              </label>
                            </div>
                          ) : null}
                          <div className="sequence-primer-input-grid">
                            <label className="field"><span>Tm min</span><input type="number" value={primerConstraints.tmMin} onChange={(event) => setPrimerConstraints((current) => ({ ...current, tmMin: Number(event.target.value) || 0 }))} /></label>
                            <label className="field"><span>Tm max</span><input type="number" value={primerConstraints.tmMax} onChange={(event) => setPrimerConstraints((current) => ({ ...current, tmMax: Number(event.target.value) || 0 }))} /></label>
                            <label className="field"><span>Length min</span><input type="number" value={primerConstraints.lengthMin} onChange={(event) => setPrimerConstraints((current) => ({ ...current, lengthMin: Number(event.target.value) || 0 }))} /></label>
                            <label className="field"><span>Length max</span><input type="number" value={primerConstraints.lengthMax} onChange={(event) => setPrimerConstraints((current) => ({ ...current, lengthMax: Number(event.target.value) || 0 }))} /></label>
                          </div>
                          <label className="sequence-inline-check">
                            <input type="checkbox" checked={primerConstraints.require3GC} onChange={(event) => setPrimerConstraints((current) => ({ ...current, require3GC: event.target.checked }))} />
                            <span>Require 3' GC clamp</span>
                          </label>
                          <div className="sequence-panel-actions">
                            <button className="primary sequence-primer-run-button" type="button" onClick={runPrimerDesigner}>
                              <WandSparkles size={14} />
                              <span>Run primer design</span>
                            </button>
                            <button className="ghost small sequence-lock-button" type="button" onClick={() => void handleSavePrimersToRegistry()} disabled={savePrimersBusy}>
                              <Save size={13} />
                              <span>{savePrimersBusy ? "Saving..." : "Save selected primers"}</span>
                            </button>
                          </div>
                          {primerStatus ? <div className="status">{primerStatus}</div> : null}
                          {primerMode === "pcr" ? (
                            primerPairs.length ? (
                              <div className="sequence-primer-results">
                                {primerPairs.map((pair, index) => (
                                  <button
                                    key={`modal-pair-${index}`}
                                    type="button"
                                    className={`sequence-primer-card sequence-select-card${selectedPrimerPairIndexes.includes(index) ? " active" : ""}`}
                                    onClick={() => togglePrimerPairSelection(index)}
                                    aria-pressed={selectedPrimerPairIndexes.includes(index)}
                                  >
                                    <strong>Pair {index + 1}</strong>
                                    <span>Score {pair.score.toFixed(1)} • Product {pair.productSize} bp • ΔTm {pair.tmDiff.toFixed(1)} C</span>
                                    <code>FWD: {pair.forward.sequence}</code>
                                    <code>REV: {pair.reverse.sequence}</code>
                                  </button>
                                ))}
                              </div>
                            ) : <div className="empty">Run the tool to generate PCR primer pairs.</div>
                          ) : sequencingPrimers.length ? (
                            <div className="sequence-primer-results">
                              {sequencingPrimers.map((primer, index) => (
                                <button
                                  key={`modal-seq-${index}`}
                                  type="button"
                                  className={`sequence-primer-card sequence-select-card${selectedSequencingPrimerIndexes.includes(index) ? " active" : ""}`}
                                  onClick={() => toggleSequencingPrimerSelection(index)}
                                  aria-pressed={selectedSequencingPrimerIndexes.includes(index)}
                                >
                                  <strong>Sequencing primer {index + 1}</strong>
                                  <span>Position {primer.start + 1}-{primer.end} • Tm {primer.tm.toFixed(1)} C</span>
                                  <code>{primer.sequence}</code>
                                </button>
                              ))}
                            </div>
                          ) : <div className="empty">Run the tool to generate sequencing primers.</div>}
                        </>
                      ) : null}

                      {openToolModal === "primerFeature" && selectedFeature?.type === "primer_bind" ? (() => {
                        const parsedNotes = getPrimerAnnotationMetadata(selectedFeature);
                        const storedSequence = selectedFeature.primerSequence ?? "";
                        const bindingSequence = storedSequence.slice(
                          parsedNotes.primer5.length,
                          Math.max(parsedNotes.primer5.length, storedSequence.length - parsedNotes.primer3.length)
                        );
                        const liveSequence = `${primerOverlay5Prime}${bindingSequence}${primerOverlay3Prime}`;
                        const liveTm = calculateTm(bindingSequence || selectedFeature.primerSequence || "");
                        const liveFullTm = calculateTm(liveSequence || selectedFeature.primerSequence || "");
                        const contextStart = Math.max(0, selectedFeature.start - 50);
                        const contextEnd = Math.min(activeTab.sequence.length, selectedFeature.end + 50);
                        const templateContext = activeTab.sequence.slice(contextStart, contextEnd).toUpperCase();
                        const complementContext = complementStrand(templateContext);
                        const bindStartRel = Math.max(0, selectedFeature.start - contextStart);
                        const bindEndRel = Math.max(bindStartRel + 1, Math.min(templateContext.length, selectedFeature.end - contextStart));
                        const primerOffsetBases = Math.max(0, bindStartRel - primerOverlay5Prime.length);
                        const primerDisplay = liveSequence;
                        const primerContainerBases = Math.max(templateContext.length, primerOffsetBases + primerDisplay.length);
                        const primerOffsetPx = primerOffsetBases * primerCharWidth;
                        const primerReferenceSequence =
                          selectedFeature.direction === -1 ? complementContext : templateContext;
                        const tailVerticalOffsetPx = selectedFeature.direction === -1 ? -18 : 18;
                        const headerTm = liveFullTm;
                        const isPrimerModified = liveSequence !== storedSequence;

                        return (
                          <div className="sequence-primer-overlay">
                            <span
                              ref={primerMeasureRef}
                              className="sequence-primer-overlay-measure"
                              aria-hidden="true"
                              data-count="12"
                            >
                              AAAAAAAAAAAA
                            </span>
                            <div className="sequence-primer-overlay-header">
                              <div className="sequence-primer-overlay-header-line">
                                <div className="sequence-primer-overlay-title-group">
                                  <div className="sequence-primer-overlay-title">{selectedFeature.name || "Primer"}</div>
                                  {isPrimerModified ? <span className="sequence-primer-overlay-modified">(modified)</span> : null}
                                </div>
                                <div className="sequence-primer-overlay-meta">
                                  <span className="sequence-primer-overlay-orientation">{selectedFeature.direction === -1 ? "3' ← 5'" : "5' → 3'"}</span>{" "}
                                  <span className="sequence-primer-overlay-tm">Tm {headerTm.toFixed(1)}°C</span>
                                  <span className="sequence-primer-overlay-len">{liveSequence.length} nt</span>
                                </div>
                              </div>
                              <button type="button" className="sequence-icon-button" onClick={closePrimerOverlay} aria-label="Close primer overlay" title="Close primer overlay">
                                <X size={14} />
                              </button>
                            </div>
                            <div className="sequence-primer-overlay-preview">
                              {selectedFeature.direction === -1 ? (
                                <div className="sequence-primer-overlay-row sequence-primer-overlay-primer-row sequence-primer-overlay-primer-row-top">
                                  <span className="sequence-primer-overlay-row-label">Primer</span>
                                  <span
                                    className="sequence-primer-overlay-sequence sequence-primer-overlay-primer-line"
                                    style={{ position: "relative", width: `${primerContainerBases * primerCharWidth}px`, minHeight: "22px" }}
                                  >
                                    {Array.from(primerDisplay).map((base, index) => {
                                      const isTail = index < primerOverlay5Prime.length || index >= primerDisplay.length - primerOverlay3Prime.length;
                                      const isBinding = !isTail;
                                      const absoluteIndex = primerOffsetBases + index;
                                      const matchesReference = base === (primerReferenceSequence[absoluteIndex] ?? "");
                                      return (
                                        <span
                                          key={`primer-base-${index}-${base}`}
                                          className={isBinding ? "sequence-primer-overlay-bind" : "sequence-primer-overlay-tail"}
                                          style={{
                                            position: "absolute",
                                            left: `${primerOffsetPx + index * primerCharWidth}px`,
                                            top: isTail && !matchesReference ? `${tailVerticalOffsetPx}px` : "0px",
                                            width: `${primerCharWidth}px`,
                                            textAlign: "center",
                                            display: "inline-block",
                                          }}
                                        >
                                          {base}
                                        </span>
                                      );
                                    })}
                                  </span>
                                </div>
                              ) : null}
                              <div className="sequence-primer-overlay-row sequence-primer-overlay-template">
                                <span className="sequence-primer-overlay-row-label">5'</span>
                                <span className="sequence-primer-overlay-sequence">
                                  {templateContext.slice(0, bindStartRel)}
                                  <span className="sequence-primer-overlay-bind">{templateContext.slice(bindStartRel, bindEndRel)}</span>
                                  {templateContext.slice(bindEndRel)}
                                </span>
                              </div>
                              <div className="sequence-primer-overlay-row sequence-primer-overlay-antisense">
                                <span className="sequence-primer-overlay-row-label">3'</span>
                                <span className="sequence-primer-overlay-sequence">
                                  {complementContext.slice(0, bindStartRel)}
                                  <span className="sequence-primer-overlay-bind">{complementContext.slice(bindStartRel, bindEndRel)}</span>
                                  {complementContext.slice(bindEndRel)}
                                </span>
                              </div>
                              {selectedFeature.direction !== -1 ? (
                                <div className="sequence-primer-overlay-row sequence-primer-overlay-primer-row">
                                  <span className="sequence-primer-overlay-row-label">Primer</span>
                                  <span
                                    className="sequence-primer-overlay-sequence sequence-primer-overlay-primer-line"
                                    style={{ position: "relative", width: `${primerContainerBases * primerCharWidth}px`, minHeight: "22px" }}
                                  >
                                    {Array.from(primerDisplay).map((base, index) => {
                                      const isTail = index < primerOverlay5Prime.length || index >= primerDisplay.length - primerOverlay3Prime.length;
                                      const isBinding = !isTail;
                                      const absoluteIndex = primerOffsetBases + index;
                                      const matchesReference = base === (primerReferenceSequence[absoluteIndex] ?? "");
                                      return (
                                        <span
                                          key={`primer-base-${index}-${base}`}
                                          className={isBinding ? "sequence-primer-overlay-bind" : "sequence-primer-overlay-tail"}
                                          style={{
                                            position: "absolute",
                                            left: `${primerOffsetPx + index * primerCharWidth}px`,
                                            top: isTail && !matchesReference ? `${tailVerticalOffsetPx}px` : "0px",
                                            width: `${primerCharWidth}px`,
                                            textAlign: "center",
                                            display: "inline-block",
                                          }}
                                        >
                                          {base}
                                        </span>
                                      );
                                    })}
                                  </span>
                                </div>
                              ) : null}
                            </div>
                            <div className="sequence-primer-overlay-controls">
                              <div className="sequence-primer-overlay-fields">
                                <label className="sequence-seqforge-field">
                                  <span>Add to 5' end</span>
                                  <input
                                    type="text"
                                    value={primerOverlay5Prime}
                                    onChange={(event) => setPrimerOverlay5Prime(event.target.value.toUpperCase().replace(/[^ATGCN]/g, ""))}
                                    placeholder="e.g. GAATTC"
                                    onKeyDown={(event) => event.stopPropagation()}
                                  />
                                </label>
                                <label className="sequence-seqforge-field">
                                  <span>Add to 3' end</span>
                                  <input
                                    type="text"
                                    value={primerOverlay3Prime}
                                    onChange={(event) => setPrimerOverlay3Prime(event.target.value.toUpperCase().replace(/[^ATGCN]/g, ""))}
                                    placeholder="e.g. ATCG"
                                    onKeyDown={(event) => event.stopPropagation()}
                                  />
                                </label>
                              </div>
                              <div className="sequence-primer-overlay-actions">
                                <button type="button" className="ghost small" onClick={closePrimerOverlay}>
                                  Cancel
                                </button>
                                <button type="button" className="primary" onClick={applyPrimerOverlay} disabled={isReadOnly}>
                                  Apply
                                </button>
                              </div>
                            </div>
                          </div>
                        );
                      })() : null}

                      {openToolModal === "digest" ? (
                        <>
                          <div className="sequence-digest-layout">
                            <div className="sequence-digest-sidebar">
                              <label className="sidebar-search-input sequence-compact-search">
                                <Search size={14} />
                                <input type="search" value={enzymeQuery} onChange={(event) => setEnzymeQuery(event.target.value)} placeholder="Find enzyme" />
                              </label>
                              <div className="sequence-tag-row sequence-digest-tag-grid">
                                {Object.entries(ENZYME_SETS).map(([label, names]) => (
                                  <button key={`modal-enzyme-set-${label}`} type="button" className="sequence-chip-button" onClick={() => setSelectedEnzymeNames(names.slice(0, 8))}>
                                    {label}
                                  </button>
                                ))}
                                <button type="button" className="sequence-chip-button" onClick={() => setSelectedEnzymeNames([])}>
                                  Clear
                                </button>
                              </div>
                              <label className="sequence-inline-check">
                                <input type="checkbox" checked={digestCircular} onChange={(event) => setDigestCircular(event.target.checked)} />
                                <span>Treat as circular</span>
                              </label>
                              <div className="sequence-digest-controls-grid">
                                <label className="field sequence-digest-control">
                                  <span>Gel %</span>
                                  <select value={String(digestGelPercentage)} onChange={(event) => setDigestGelPercentage(Number(event.target.value) || 1)}>
                                    {DIGEST_GEL_PERCENT_OPTIONS.map((option) => (
                                      <option key={`digest-gel-${option}`} value={option}>
                                        {option.toFixed(1)}%
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="field sequence-digest-control">
                                  <span>Ladder</span>
                                  <select value={digestLadderId} onChange={(event) => setDigestLadderId(event.target.value as DigestLadderId)}>
                                    {Object.entries(DIGEST_LADDERS).map(([id, ladder]) => (
                                      <option key={`digest-ladder-${id}`} value={id}>
                                        {ladder.label}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </div>
                              <div className="sequence-digest-groups">
                                {digestGroups.map((group) => (
                                  <div key={`digest-group-${group.label}`} className="sequence-digest-group">
                                    <button
                                      type="button"
                                      className={`sequence-digest-group-title${digestGroupOpen[group.label] !== false ? " open" : ""}`}
                                      onClick={() => setDigestGroupOpen((current) => ({ ...current, [group.label]: !(current[group.label] !== false) }))}
                                    >
                                      <span>{group.label}</span>
                                      <strong>{group.enzymes.length}</strong>
                                      <ChevronDown size={14} className="sequence-digest-group-icon" />
                                    </button>
                                    {digestGroupOpen[group.label] !== false ? (
                                      <div className="sequence-digest-group-list">
                                        {group.enzymes
                                          .filter(({ enzyme }) => !enzymeQuery.trim() || enzyme.name.toLowerCase().includes(enzymeQuery.trim().toLowerCase()))
                                          .map(({ enzyme, cutCount }) => {
                                            const selected = selectedEnzymeNames.includes(enzyme.name);
                                            return (
                                              <button
                                                key={`modal-enzyme-${enzyme.name}`}
                                                type="button"
                                                className={`sequence-digest-enzyme-row${selected ? " active" : ""}`}
                                                onClick={() =>
                                                  setSelectedEnzymeNames((current) =>
                                                    selected ? current.filter((name) => name !== enzyme.name) : [...new Set([...current, enzyme.name])]
                                                  )
                                                }
                                              >
                                                <span>{enzyme.name}</span>
                                                <strong>{cutCount}x</strong>
                                              </button>
                                            );
                                          })}
                                      </div>
                                    ) : null}
                                  </div>
                                ))}
                              </div>
                            </div>
                            <div className="sequence-digest-gel-panel">
                              <div className="sequence-digest-gel">
                                <div className="sequence-digest-gel-lane-wrapper ladder">
                                  <div className="sequence-digest-gel-lane-header">
                                    <span className="sequence-digest-gel-lane-header-spacer" aria-hidden="true" />
                                    <strong>Ladder</strong>
                                  </div>
                                  <div className="sequence-digest-ladder-frame">
                                    <div className="sequence-digest-ladder-labels">
                                      {digestLadderBands.map((fragment, index) => (
                                      <div
                                        key={`ladder-label-${index}-${fragment.length}`}
                                        className="sequence-digest-ladder-label"
                                        style={{ top: `${fragment.top}%` }}
                                      >
                                        {fragment.length >= 1000 ? `${(fragment.length / 1000).toFixed(fragment.length >= 10000 ? 0 : 1)} kb` : `${fragment.length} bp`}
                                      </div>
                                      ))}
                                    </div>
                                    <div className="sequence-digest-gel-lane ladder">
                                      {digestLadderBands.map((fragment, index) => (
                                        <div
                                          key={`ladder-band-${index}-${fragment.length}`}
                                          className="sequence-digest-gel-band"
                                          style={{
                                            top: `${fragment.top}%`,
                                            width: `${fragment.width}%`,
                                            opacity: fragment.intensity,
                                          }}
                                          title={`${fragment.length} bp ladder band`}
                                        />
                                      ))}
                                    </div>
                                  </div>
                                </div>
                                <div className="sequence-digest-gel-samples" style={{ gridTemplateColumns: digestLaneGridColumns }}>
                                  {digestGelLanes.map((lane) => (
                                    <div key={lane.id} className="sequence-digest-gel-lane-wrapper">
                                      <div className="sequence-digest-gel-lane-header">
                                        <span className="sequence-digest-gel-lane-header-spacer" aria-hidden="true" />
                                        <strong>{lane.label}</strong>
                                      </div>
                                      <div className="sequence-digest-gel-lane-shell">
                                        <div className="sequence-digest-gel-lane-spacer" />
                                        <div className={`sequence-digest-gel-lane${lane.kind === "plasmid" ? " plasmid" : ""}`}>
                                          {lane.bands.map((fragment, index) => (
                                            <div
                                              key={`${lane.id}-band-${index}-${fragment.length}`}
                                              className="sequence-digest-gel-band"
                                              style={{
                                                top: `${fragment.top}%`,
                                                width: `${fragment.width}%`,
                                                opacity: fragment.intensity,
                                              }}
                                              title={`${fragment.length} bp ${lane.label.toLowerCase()} band`}
                                            >
                                              <span className="sequence-digest-gel-band-label">
                                                {fragment.length >= 1000
                                                  ? `${(fragment.length / 1000).toFixed(fragment.length >= 10000 ? 0 : 1)} kb`
                                                  : `${fragment.length} bp`}
                                              </span>
                                            </div>
                                          ))}
                                        </div>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            </div>
                          </div>
                        </>
                      ) : null}

                      {openToolModal === "alignment" ? (
                        <>
                          <label className="field">
                            <span className="sequence-tool-label-row">
                              <span>Query sequence</span>
                              <span className="sequence-tool-inline-copy">
                                {alignmentSelectionLength > 0
                                  ? `Aligning against ${alignmentSelectionLength} selected bp`
                                  : `Aligning against ${normalizedSequence.length} bp`}
                              </span>
                            </span>
                            <textarea
                              className="sequence-inline-textarea"
                              value={alignmentSequence}
                              onChange={(event) => setAlignmentSequence(event.target.value)}
                              placeholder={
                                alignmentSelectionLength > 0
                                  ? "Paste the sequence to align against the selected region"
                                  : "Paste the sequence to align against the current document"
                              }
                            />
                          </label>
                          {alignmentResult && alignmentPreview ? (
                            <div className="sequence-primer-results">
                              <div className="sequence-primer-card">
                                <strong>Aligned Region</strong>
                                <span>
                                  {alignmentPreview.summary.start + 1}-{alignmentPreview.summary.end} • Identity {(alignmentResult.identity * 100).toFixed(1)}% • Score {alignmentResult.score}
                                </span>
                                <div className="sequence-seqviz-frame linear">
                                  <SeqViz
                                    name="Alignment preview"
                                    seq={alignmentPreview.sequence}
                                    seqType="dna"
                                    annotations={alignmentPreview.annotations}
                                    viewer="linear"
                                    showComplement={false}
                                    showIndex={true}
                                    style={{ width: "100%", height: 120 }}
                                  />
                                </div>
                              </div>
                              <div className="sequence-alignment-block" role="table" aria-label="Sequence alignment">
                                {formattedAlignmentRows.map((row, index) => (
                                  <div key={`alignment-row-${index}`} className="sequence-alignment-row" role="rowgroup">
                                    <div className="sequence-alignment-line" role="row">
                                      <span className="sequence-alignment-label">{alignmentReferenceLabel}</span>
                                      <span className="sequence-alignment-pos">{row.seq1Start ?? ""}</span>
                                      <code className="sequence-alignment-seq">{row.seq1}</code>
                                      <span className="sequence-alignment-pos end">{row.seq1End ?? ""}</span>
                                    </div>
                                    <div className="sequence-alignment-line markup" role="row">
                                      <span className="sequence-alignment-label" />
                                      <span className="sequence-alignment-pos" />
                                      <code className="sequence-alignment-seq">{row.markup}</code>
                                      <span className="sequence-alignment-pos end" />
                                    </div>
                                    <div className="sequence-alignment-line" role="row">
                                      <span className="sequence-alignment-label">Query</span>
                                      <span className="sequence-alignment-pos">{row.seq2Start ?? ""}</span>
                                      <code className="sequence-alignment-seq">{row.seq2}</code>
                                      <span className="sequence-alignment-pos end">{row.seq2End ?? ""}</span>
                                    </div>
                                  </div>
                                ))}
                              </div>
                            </div>
                          ) : <div className="empty">Paste a second sequence to align it.</div>}
                        </>
                      ) : null}

                      {openToolModal === "crispr" ? (
                        <>
                          <div className="sequence-crispr-toolbar">
                            <label className="field sequence-crispr-toolbar-group">
                              <span>CRISPR variant</span>
                              <select value={crisprVariantId} onChange={(event) => setCrisprVariantId(event.target.value)}>
                                {CRISPR_VARIANTS.map((variant) => (
                                  <option key={variant.id} value={variant.id}>
                                    {variant.name} • PAM {variant.pam} (5' - 3')
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className="field sequence-crispr-toolbar-group">
                              <span>Guide length</span>
                              <input
                                type="number"
                                min={17}
                                max={24}
                                value={crisprGuideLength}
                                onChange={(event) => setCrisprGuideLength(Math.max(17, Math.min(24, Number(event.target.value) || 20)))}
                              />
                            </label>
                            <div className="sequence-crispr-toolbar-group sequence-crispr-toolbar-copy">
                              <span>Search scope</span>
                              <strong>
                                {crisprSearchTarget.usesSelection
                                  ? `Selection ${crisprSelection!.start + 1}-${crisprSelection!.end}`
                                  : `${formatBasePairs(normalizedSequence.length)} full sequence`}
                              </strong>
                            </div>
                          </div>
                          {selectedCrisprGuide && crisprPreview ? (
                            <>
                              <div className="sequence-crispr-layout">
                                <div className="sequence-primer-card sequence-crispr-preview-card">
                                  <div className="sequence-crispr-preview-header">
                                    <strong>Selected guide</strong>
                                    <span>
                                      {selectedCrisprGuide.variantName} • {selectedCrisprGuide.strand === 1 ? "+" : "-"} strand • {selectedCrisprGuide.start + 1}-{selectedCrisprGuide.end} • PAM {selectedCrisprGuide.pam} (5' - 3')
                                    </span>
                                  </div>
                                  <div className="sequence-seqviz-frame linear sequence-crispr-preview-frame">
                                    <SeqViz
                                      name="CRISPR guide preview"
                                      seq={crisprPreview.sequence}
                                      seqType="dna"
                                      annotations={crisprPreview.annotations}
                                      viewer="linear"
                                      showComplement={false}
                                      showIndex={true}
                                      style={{ width: "100%", height: 86 }}
                                    />
                                  </div>
                                </div>
                                <div className="sequence-crispr-table">
                                  <div className="sequence-crispr-table-header">
                                    <span>Rank</span>
                                    <span>Score</span>
                                    <span>Guide</span>
                                    <span>Strand</span>
                                    <span>Coordinates</span>
                                    <span>PAM</span>
                                    <span>GC</span>
                                    <span>Cut</span>
                                    <span>Notes</span>
                                    <span>Actions</span>
                                  </div>
                                  <div className="sequence-crispr-guide-list">
                                    {crisprGuides.map((guide, index) => (
                                      <div
                                        key={guide.id}
                                        className={`sequence-crispr-guide-row${guide.id === selectedCrisprGuide.id ? " active" : ""}`}
                                        role="button"
                                        tabIndex={0}
                                        onClick={() => setSelectedCrisprGuideId(guide.id)}
                                        onKeyDown={(event) => {
                                          if (event.key === "Enter" || event.key === " ") {
                                            event.preventDefault();
                                            setSelectedCrisprGuideId(guide.id);
                                          }
                                        }}
                                      >
                                        <strong>#{index + 1}</strong>
                                        <strong className="sequence-crispr-score-cell">{guide.score}</strong>
                                        <code>{guide.guide}</code>
                                        <span>{guide.strand === 1 ? "+" : "-"}</span>
                                        <span>{guide.start + 1}-{guide.end}</span>
                                        <span>{guide.pam}</span>
                                        <span>{guide.gcPercent.toFixed(1)}%</span>
                                        <span>{guide.cutSite + 1}</span>
                                        <span>{guide.warnings.join(", ") || "Preferred"}</span>
                                        <span className="sequence-crispr-row-actions">
                                          <button
                                            type="button"
                                            className="ghost small sequence-icon-button"
                                            onClick={(event) => {
                                              event.stopPropagation();
                                              void handleCopyCrisprGuide(guide);
                                            }}
                                            aria-label={`Copy guide ${index + 1}`}
                                            title="Copy guide"
                                          >
                                            <Copy size={14} />
                                          </button>
                                          <button
                                            type="button"
                                            className="ghost small sequence-icon-button"
                                            onClick={(event) => {
                                              event.stopPropagation();
                                              void handleSaveCrisprGuideToRegistry(guide);
                                            }}
                                            aria-label={`Export guide ${index + 1} to registry`}
                                            title="Export to registry"
                                          >
                                            <FolderUp size={14} />
                                          </button>
                                        </span>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              </div>
                              {crisprStatus ? <div className="status">{crisprStatus}</div> : null}
                            </>
                          ) : (
                            <div className="empty">
                              {crisprSearchTarget.sequence
                                ? "No candidate guides found for the selected CRISPR variant in this region."
                                : "Open a sequence document to search for CRISPR guides."}
                            </div>
                          )}
                        </>
                      ) : null}

                      {openToolModal === "mutagenesis" ? (
                        <>
                          <div className="sequence-mutagenesis-toolbar">
                            <label className="field sequence-mutagenesis-toolbar-group">
                              <span>Method</span>
                              <select value={mutagenesisMethod} onChange={(event) => setMutagenesisMethod(event.target.value as MutagenesisMethod)}>
                                <option value="quikchange">QuikChange</option>
                                <option value="q5_sdm">Q5 SDM</option>
                                <option value="overlap_extension">Overlap extension</option>
                              </select>
                            </label>
                            <div className="field sequence-mutagenesis-toolbar-group">
                              <span>Mutagenesis</span>
                              {mutagenesisSelectionLength > 0 ? (
                                <div className="sequence-primer-mode-row sequence-mutagenesis-mode-row compact">
                                  <button
                                    type="button"
                                    className={`sequence-primer-mode-button${mutationType === "substitution" ? " active" : ""}`}
                                    onClick={() => setMutationType("substitution")}
                                  >
                                    Replace
                                  </button>
                                  <button
                                    type="button"
                                    className={`sequence-primer-mode-button${mutationType === "insertion" ? " active" : ""}`}
                                    onClick={() => setMutationType("insertion")}
                                  >
                                    Insert
                                  </button>
                                  <button
                                    type="button"
                                    className={`sequence-primer-mode-button${mutationType === "deletion" ? " active" : ""}`}
                                    onClick={() => setMutationType("deletion")}
                                  >
                                    Delete
                                  </button>
                                </div>
                              ) : (
                                <div className="sequence-primer-mode-row sequence-mutagenesis-mode-row compact single">
                                  <button type="button" className="sequence-primer-mode-button active" disabled>
                                    Insert
                                  </button>
                                </div>
                              )}
                            </div>
                            {effectiveMutationType !== "deletion" ? (
                              <label className="field sequence-mutagenesis-toolbar-group sequence-mutagenesis-bases-group">
                                <span>New bases</span>
                                <input
                                  value={mutationNewBases}
                                  onChange={(event) => setMutationNewBases(event.target.value.toUpperCase().replace(/[^ATGC]/g, ""))}
                                  inputMode="text"
                                  spellCheck={false}
                                  autoCapitalize="characters"
                                  pattern="[ATGCatgc]*"
                                  placeholder={
                                    effectiveMutationType === "insertion"
                                      ? "A, T, G, C only"
                                      : "A, T, G, C only"
                                  }
                                />
                              </label>
                            ) : null}
                          </div>
                          {mutagenesisPreview ? (
                            <div className="sequence-primer-results">
                              <div className="sequence-mutagenesis-preview-stack">
                                <div className="sequence-primer-card sequence-mutagenesis-preview-card">
                                  <div className="sequence-mutagenesis-preview-heading">
                                    <strong>Before</strong>
                                    <span>
                                      {mutagenesisPreview.referenceRange.start}-{mutagenesisPreview.referenceRange.end}
                                    </span>
                                  </div>
                                  <div className="sequence-seqviz-frame linear">
                                    <SeqViz
                                      name="Before"
                                      seq={mutagenesisPreview.referenceSequence}
                                      seqType="dna"
                                      annotations={mutagenesisPreview.referenceAnnotations}
                                      viewer="linear"
                                      showComplement={false}
                                      showIndex={false}
                                      style={{ width: "100%", height: 140 }}
                                    />
                                  </div>
                                </div>
                                <div className="sequence-primer-card sequence-mutagenesis-preview-card">
                                  <div className="sequence-mutagenesis-preview-heading">
                                    <strong>After</strong>
                                    <span>
                                      {mutagenesisPreview.mutantRange
                                        ? `${mutagenesisPreview.mutantRange.start}-${mutagenesisPreview.mutantRange.end}`
                                        : "Pending"}
                                    </span>
                                  </div>
                                  {mutagenesisPreview.mutantSequence ? (
                                    <div className="sequence-seqviz-frame linear">
                                      <SeqViz
                                        name="After"
                                        seq={mutagenesisPreview.mutantSequence}
                                        seqType="dna"
                                        annotations={mutagenesisPreview.mutantAnnotations}
                                        viewer="linear"
                                        showComplement={false}
                                        showIndex={false}
                                        style={{ width: "100%", height: 140 }}
                                      />
                                    </div>
                                  ) : (
                                    <div className="empty">Enter new bases to preview the desired mutation.</div>
                                  )}
                                </div>
                              </div>
                              {mutagenesisResult
                                ? mutagenesisResult.primers.map((primer) => (
                                    <div key={`modal-mut-${primer.name}`} className="sequence-primer-card">
                                      <strong>{primer.name}</strong>
                                      <span>{primer.description} • Tm {primer.tmFull.toFixed(1)} C • {primer.sequence.length} nt</span>
                                      <code>{primer.sequence}</code>
                                      <div className="sequence-panel-actions">
                                        <button type="button" className="ghost small" onClick={() => void handleCopyMutagenesisPrimer(primer)}>
                                          Copy text
                                        </button>
                                        <button
                                          type="button"
                                          className="ghost small"
                                          onClick={() => void handleSaveMutagenesisPrimerToRegistry(primer)}
                                          disabled={savePrimersBusy}
                                        >
                                          Send to registry
                                        </button>
                                      </div>
                                    </div>
                                  ))
                                : null}
                              {mutagenesisStatus ? <div className="status">{mutagenesisStatus}</div> : null}
                            </div>
                          ) : <div className="empty">Select a region or insertion site to design mutagenesis primers.</div>}
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : null}

              {activeTab && showSubstrateChooser ? (
                <div
                  className="modal-backdrop"
                  onClick={() =>
                    setSubstrateChooserByTab((current) => ({ ...current, [activeTab.key]: false }))
                  }
                >
                  <div className="modal sequence-tool-modal" onClick={(event) => event.stopPropagation()}>
                    <div className="modal-header">
                      <div>
                        <h3>Change Substrate</h3>
                        <p>Select the active sequence substrate for this workspace document.</p>
                      </div>
                      <button
                        type="button"
                        className="ghost small"
                        onClick={() =>
                          setSubstrateChooserByTab((current) => ({ ...current, [activeTab.key]: false }))
                        }
                      >
                        <X size={14} />
                        <span>Close</span>
                      </button>
                    </div>
                    <div className="sequence-tool-modal-body">
                      <div className="sequence-create-option-grid">
                        {SEQUENCE_SUBSTRATE_OPTIONS.map((option) => (
                          <button
                            key={option.id}
                            type="button"
                            className={`sequence-create-option${activeTab.substrateType === option.id ? " active" : ""}`}
                            onClick={() => handleSelectSubstrate(option)}
                          >
                            <strong>{option.label}</strong>
                            <span>{option.description}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : (
            <div className="sequence-empty-state">
              <FileText size={22} />
              <strong>No sequence documents open</strong>
              <p>Open a plasmid from the registry sidebar or create a new local draft sequence.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
