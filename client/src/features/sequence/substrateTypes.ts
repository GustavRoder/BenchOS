import type { SequenceConstruct } from "./constructTypes";

export type SequenceTopology = "linear" | "circular";
export type SequenceMoleculeType = "dsDNA" | "ssDNA" | "RNA" | "protein";
export type SequenceSubstrateType =
  | "plasmid"
  | "linear_dna"
  | "pcr_product"
  | "transcription_bubble"
  | "mismatch_bubble"
  | "replication_fork";

export type SequenceDraftSeed = {
  title: string;
  sequence: string;
  substrateType: SequenceSubstrateType;
  topology: SequenceTopology;
  moleculeType: SequenceMoleculeType;
  constructs?: SequenceConstruct[];
};

export const SEQUENCE_SUBSTRATE_OPTIONS: Array<{
  id: SequenceSubstrateType;
  label: string;
  description: string;
  topology: SequenceTopology;
  moleculeType: SequenceMoleculeType;
}> = [
  {
    id: "plasmid",
    label: "Plasmid",
    description: "Circular double-stranded DNA for vectors and cloned constructs.",
    topology: "circular",
    moleculeType: "dsDNA",
  },
  {
    id: "linear_dna",
    label: "Linear DNA",
    description: "Generic linear DNA substrate for fragments and templates.",
    topology: "linear",
    moleculeType: "dsDNA",
  },
  {
    id: "pcr_product",
    label: "PCR Product",
    description: "Linear double-stranded amplicon intended for downstream cloning or assays.",
    topology: "linear",
    moleculeType: "dsDNA",
  },
  {
    id: "transcription_bubble",
    label: "Transcription Bubble",
    description: "Template DNA with an RNA transcript hybridized through an open bubble region.",
    topology: "linear",
    moleculeType: "dsDNA",
  },
  {
    id: "mismatch_bubble",
    label: "Mismatch Bubble",
    description: "Custom top and bottom strands with a defined mismatch region and optional RNA.",
    topology: "linear",
    moleculeType: "dsDNA",
  },
  {
    id: "replication_fork",
    label: "Replication Fork",
    description: "Leading and lagging fork substrate with strand-specific primer context.",
    topology: "linear",
    moleculeType: "dsDNA",
  },
];

export function getSubstrateLabel(substrateType: SequenceSubstrateType) {
  return SEQUENCE_SUBSTRATE_OPTIONS.find((option) => option.id === substrateType)?.label ?? substrateType;
}

export function getRegistryKindForSubstrate(substrateType: SequenceSubstrateType) {
  switch (substrateType) {
    case "plasmid":
      return "Plasmid";
    case "linear_dna":
      return "Linear DNA";
    case "pcr_product":
      return "PCR Product";
    case "transcription_bubble":
      return "Transcription Bubble";
    case "mismatch_bubble":
      return "Mismatch Bubble";
    case "replication_fork":
      return "Replication Fork";
    default:
      return "Plasmid";
  }
}

export function inferSubstrateFromRegistry(kind: string | null | undefined) {
  const normalized = (kind ?? "").trim().toLowerCase();
  if (normalized === "plasmid" || normalized === "expression") {
    return {
      substrateType: "plasmid" as const,
      topology: "circular" as const,
      moleculeType: "dsDNA" as const,
    };
  }
  if (normalized === "linear dna") {
    return {
      substrateType: "linear_dna" as const,
      topology: "linear" as const,
      moleculeType: "dsDNA" as const,
    };
  }
  if (normalized === "pcr product") {
    return {
      substrateType: "pcr_product" as const,
      topology: "linear" as const,
      moleculeType: "dsDNA" as const,
    };
  }
  if (normalized === "transcription bubble") {
    return {
      substrateType: "transcription_bubble" as const,
      topology: "linear" as const,
      moleculeType: "dsDNA" as const,
    };
  }
  if (normalized === "mismatch bubble") {
    return {
      substrateType: "mismatch_bubble" as const,
      topology: "linear" as const,
      moleculeType: "dsDNA" as const,
    };
  }
  if (normalized === "replication fork") {
    return {
      substrateType: "replication_fork" as const,
      topology: "linear" as const,
      moleculeType: "dsDNA" as const,
    };
  }
  return {
    substrateType: "linear_dna" as const,
    topology: "linear" as const,
    moleculeType: "dsDNA" as const,
  };
}
