import {
  Attachment,
  AuditLog,
  CryoContainer,
  CryoGridCollectionRun,
  CryoGridStatus,
  CryoTrackerOverview,
  Entry,
  EntryImportJobStatus,
  EntryAppendPayload,
  EntryDraft,
  EntryVersion,
  NotebookFolder,
  PageUsageSummary,
  Paper,
  RegistryItem,
  Share,
  SignupRequest,
  StorageOverview,
  StorageLayoutPreset,
  Template,
  ToolUsageSummary,
  User,
  Widget,
} from "./types";
import type { ClientProfile } from "./profile";

const inferredDefaultBaseUrl =
  typeof window !== "undefined"
    ? window.location.origin
    : "http://localhost:4000";
const rawBaseUrl =
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ??
  inferredDefaultBaseUrl;
const baseUrl = rawBaseUrl.replace(/\/$/, "");

export function getApiBaseUrl() {
  return baseUrl;
}

export function toApiUrl(path: string) {
  if (/^https?:\/\//i.test(path)) return path;
  if (!path) return baseUrl;
  const normalized = path.startsWith("/") ? path : `/${path}`;
  return `${baseUrl}${normalized}`;
}

export function getAuthToken() {
  return localStorage.getItem("labbook_token");
}

export function setAuthToken(token: string | null) {
  if (token) {
    localStorage.setItem("labbook_token", token);
  } else {
    localStorage.removeItem("labbook_token");
  }
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(toApiUrl(path), {
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    ...options,
  });
  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) {
        message =
          typeof data.error === "string"
            ? data.error
            : JSON.stringify(data.error);
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

async function requestBlob(path: string): Promise<Blob> {
  const token = getAuthToken();
  const res = await fetch(toApiUrl(path), {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) {
        message =
          typeof data.error === "string"
            ? data.error
            : JSON.stringify(data.error);
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  return res.blob();
}

async function requestText(path: string): Promise<string> {
  const token = getAuthToken();
  const res = await fetch(toApiUrl(path), {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) {
        message =
          typeof data.error === "string"
            ? data.error
            : JSON.stringify(data.error);
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  return res.text();
}

async function requestForm<T>(path: string, formData: FormData): Promise<T> {
  const token = getAuthToken();
  const res = await fetch(toApiUrl(path), {
    method: "POST",
    body: formData,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  if (!res.ok) {
    let message = `Request failed: ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) {
        message =
          typeof data.error === "string"
            ? data.error
            : JSON.stringify(data.error);
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

async function requestFormWithUploadProgress<T>(
  path: string,
  formData: FormData,
  options?: {
    onUploadProgress?: (progress: {
      loaded: number;
      total: number | null;
      percent: number | null;
    }) => void;
  },
): Promise<T> {
  const token = getAuthToken();
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", toApiUrl(path));
    if (token) {
      xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    }

    xhr.upload.onprogress = (event) => {
      if (!options?.onUploadProgress) return;
      const total =
        event.lengthComputable && Number.isFinite(event.total)
          ? event.total
          : null;
      const percent =
        total && total > 0
          ? Math.min(100, Math.round((event.loaded / total) * 100))
          : null;
      options.onUploadProgress({ loaded: event.loaded, total, percent });
    };

    xhr.onerror = () => reject(new Error("Network error"));
    xhr.onabort = () => reject(new Error("Request aborted"));
    xhr.onload = () => {
      const raw = xhr.responseText || "";
      if (xhr.status < 200 || xhr.status >= 300) {
        let message = `Request failed: ${xhr.status}`;
        try {
          const data = JSON.parse(raw);
          if (data?.error) {
            message =
              typeof data.error === "string"
                ? data.error
                : JSON.stringify(data.error);
          }
        } catch {
          // ignore parse errors
        }
        reject(new Error(message));
        return;
      }
      try {
        resolve(JSON.parse(raw) as T);
      } catch {
        reject(new Error("Request returned invalid JSON."));
      }
    };

    xhr.send(formData);
  });
}

export type EntryFilters = {
  q?: string;
  project?: string;
  tag?: string;
  from?: string;
  to?: string;
};

export type ToolPreview = {
  fileName: string;
  mimeType: string;
  dataUrl: string;
};

export type PredictomesPartnerMatch = {
  registryId: number;
  name: string;
  kind: string;
};

export type PredictomesPartner = {
  rowId: string;
  partnerProteinId: number | null;
  rank: number | null;
  partnerUniprotId: string;
  partnerEntryName: string | null;
  partnerProteinName: string | null;
  partnerFunctionSummary: string | null;
  spocScore: number | null;
  fdrPercent: number | null;
  score: number | null;
  sourceDataset: string | null;
  evidence: string | null;
  metadata: Record<string, unknown> | null;
  hasLocalMatch: boolean;
  matches: PredictomesPartnerMatch[];
};

export type PredictomesPartnersResponse = {
  ok: true;
  uniprotId: string;
  partners: PredictomesPartner[];
};

export type PredictomesArtifactModel = {
  modelId: string;
  modelIndex: number;
  numContacts: number | null;
  pdockq: number | null;
  plddtAvg: number | null;
  paeAvg: number | null;
  paeUrl: string | null;
  modelUrl: string | null;
  downloadUrl: string | null;
};

export type PredictomesArtifactsResponse = {
  ok: true;
  summaryId: string;
  complexName: string | null;
  spocScore: number | null;
  avgNModels: number | null;
  maxIptm: number | null;
  summaryUrl: string;
  models: PredictomesArtifactModel[];
};

export type CuratedInteractionModel = {
  id: number;
  modelKey: string;
  modelIndex: number;
  displayRank: number | null;
  displayLabel: string;
  structureFormat: "pdb" | "mmcif";
  rankingScore: number | null;
  ptm: number | null;
  iptm: number | null;
  meanPlddt: number | null;
  meanPae: number | null;
  fractionDisordered: number | null;
  hasClash: number | null;
  numRecycles: number | null;
  metadata: Record<string, unknown> | null;
  structureUrl: string;
  paeUrl: string;
};

export type CuratedInteractionSet = {
  id: number;
  targetRegistryId: number;
  targetUniProtId: string | null;
  label: string | null;
  notes: string | null;
  sourceName: string;
  sourceType: "folder" | "zip";
  createdAt: string;
  updatedAt: string;
  createdBy: {
    id: number;
    name: string | null;
  };
  jobName: string | null;
  chainNames: string[];
  chainCount: number | null;
  sequenceCount: number | null;
  models: CuratedInteractionModel[];
};

export type CuratedInteractionsResponse = {
  ok: true;
  targetRegistryId: number;
  sets: CuratedInteractionSet[];
};

export type UploadCuratedInteractionSetInput = {
  targetRegistryId: number;
  sourceType: "folder" | "zip";
  files: File[];
  relativePaths?: string[];
  label?: string;
  notes?: string;
  onUploadProgress?: (progress: {
    loaded: number;
    total: number | null;
    percent: number | null;
  }) => void;
};

export type BigBacAssemblerResult = {
  inputs: {
    vectorType: "a" | "b" | "c" | "d" | "e";
    vectorLabel: string;
    vectorConcentrationNgPerUl: number;
    insertCount: number;
  };
  vector: {
    label: string;
    sequenceLengthBp: number;
    amountNg: number;
    referenceLengthBp: number;
    volumeUl: number;
  };
  inserts: Array<{
    index: number;
    name: string;
    sourceKind: "sequence" | "accession";
    sourceLabel: string;
    accession: string | null;
    recordName: string | null;
    description: string | null;
    concentrationNgPerUl: number;
    sequenceLengthBp: number;
    massNg: number;
    volumeUl: number;
    sequence: string;
  }>;
  reaction: {
    totalSampleVolumeUl: number;
    reactionVolumeUl: 10 | 20;
    bufferVolumeUl: 5 | 10;
    waterVolumeUl: number;
  };
  assembly: {
    sequence: string;
    lengthBp: number;
  };
  notes: string[];
};

export type PlasmidCreatorResult = {
  inputs: {
    backboneId: "438-A" | "438-B" | "438-C" | "1-B" | "1-C" | "1-O";
    backboneLabel: string;
    inputType: "accession" | "sequence";
  };
  source: {
    kind: "sequence" | "accession";
    accession: string | null;
    recordName: string | null;
    description: string | null;
    sequenceLengthBp: number;
    sourceLabel: string;
    sequence: string;
  };
  backbone: {
    id: "438-A" | "438-B" | "438-C" | "1-B" | "1-C" | "1-O";
    label: string;
    frontLengthBp: number;
    backLengthBp: number;
  };
  plasmid: {
    sequence: string;
    lengthBp: number;
  };
  notes: string[];
};

export type PcrCalculatorResult = {
  inputs: {
    templateType: "plasmid" | "cdna";
    plasmidConcentrationNgPerUl: number | null;
    masterMixReactions: number;
  };
  dilution: {
    targetConcentrationNgPerUl: 100;
    finalDilutionVolumeUl: 10;
    plasmidVolumeUl: number;
    waterVolumeUl: number;
  } | null;
  singleReaction: {
    totalVolumeUl: number;
    components: {
      bufferUl: number;
      dntpMixUl: number;
      primerOneUl: number;
      primerTwoUl: number;
      templateUl: number;
      polymeraseUl: number;
      dmsoUl: number;
      waterUl: number;
    };
  };
  masterMix: {
    reactionCount: number;
    multiplier: number;
    volumePerReactionUl: number;
    includesTemplate: boolean;
    excludesPrimers: boolean;
    primerOnePerReactionUl: number;
    primerTwoPerReactionUl: number;
    components: {
      bufferUl: number;
      dntpMixUl: number;
      templateUl: number;
      polymeraseUl: number;
      dmsoUl: number;
      waterUl: number;
    };
  } | null;
  notes: string[];
};

export type BufferCalculatorResult = {
  bufferName: string;
  finalVolume: {
    value: number;
    unit: "L" | "mL" | "µL";
    volumeMl: number;
  };
  components: Array<{
    stockName: string;
    stockConcentration: number;
    stockUnit: "mM" | "M" | "%" | "X" | "µM" | "mg/mL";
    finalConcentration: number;
    finalUnit: "mM" | "M" | "%" | "X" | "µM" | "mg/mL";
    volumeMl: number;
    volumeDisplay: string;
  }>;
  waterVolumeMl: number;
  waterVolumeDisplay: string | null;
  recipeLines: string[];
  recipeText: string;
  notes: string[];
};

export type ProteinParametersToolResult = {
  mode: "api";
  input: {
    includePurification: boolean;
  };
  sequence_length: number;
  molecular_weight_da: number;
  isoelectric_point: number;
  extinction_coefficient: number;
  extinction_coefficient_reduced: number;
  absorbance_0_1_percent: number;
  absorbance_0_1_percent_reduced: number;
  detected_tags: string[];
  purification?: {
    affinity_column: string | null;
    ion_exchange: string;
    concentrator_mwco: string;
    size_exclusion_column: string;
    notes: string[];
  };
};

export type A280CalculatorResult = {
  input: {
    a280: number;
    dilutionFactor: number;
    pathLength: number;
    epsilon: number;
    molecularWeightDa: number;
  };
  uM: number | null;
  mgMl: number | null;
};

export type GraFixSimulationResult = {
  mode: "api";
  inputs: {
    molecularWeightsKDa: number[];
    rotorId: "sw60-ti" | "sw55-ti" | "sw41-ti" | "sw40-ti" | "tls-55";
    rotorLabel: string;
    rotorSpeedRpm: number;
    runTimeHours: number;
    gradientStartPercent: number;
    gradientEndPercent: number;
    gradientLengthCm: number;
    densitySampleCount: number;
  };
  rotor: {
    id: "sw60-ti" | "sw55-ti" | "sw41-ti" | "sw40-ti" | "tls-55";
    label: string;
    description: string;
    min_radius_cm: number;
    max_radius_cm: number;
    max_rpm: number;
  };
  finalDistancesCm: Array<{
    molecularWeightKDa: number;
    finalDistanceCm: number;
  }>;
  notes: string[];
  plotPath: string | null;
  plotMimeType: string | null;
  resultPath: string | null;
  plotPreview: ToolPreview | null;
};

export type ChromatogramToolResult = {
  mode: "api";
  sourceFile: string;
  resolvedSourceFile?: string;
  outputDir: string;
  manifestPath: string;
  warnings?: string[];
  availableTracks: Array<{
    id: string;
    kind: string;
    unit?: string | null;
  }>;
  defaultPrimaryTrackIds: string[];
  defaultSecondaryTrackId?: string | null;
  defaultTertiaryTrackId?: string | null;
  options: {
    extract: "none" | "csv" | "xlsx" | "both";
    plotFormat:
      | "none"
      | "svg"
      | "svgz"
      | "tif"
      | "tiff"
      | "jpg"
      | "jpeg"
      | "png"
      | "ps"
      | "eps"
      | "raw"
      | "rgba"
      | "pdf"
      | "pgf";
    dpi: number;
    xmin?: number;
    xmax?: number;
    inject?: number;
    reduce?: number;
    autozero: boolean;
    palette: "benchos" | "soft" | "mono";
    lineWidth: number;
    fontScale: number;
    selectedTracks: string[];
    par1: string;
    par2?: string;
    showPoints: boolean;
    noFractions: boolean;
  };
  outputs: Array<{
    path: string;
    name: string;
    sizeBytes: number;
    mimeType: string;
    kind: string;
  }>;
  plotPreview: ToolPreview | null;
};

export type ChromatogramToolInspectionResult = {
  mode: "api";
  sourceFile: string;
  resolvedSourceFile?: string;
  warnings?: string[];
  availableTracks: Array<{
    id: string;
    kind: string;
    unit?: string | null;
  }>;
  defaultPrimaryTrackIds: string[];
  defaultSecondaryTrackId?: string | null;
  defaultTertiaryTrackId?: string | null;
};

export type PrimerDesignerPrimerRow = {
  name: string;
  sequence: string;
  primerType: string;
  direction: string;
  index: number;
  length: number;
  tm: number;
  gcPercent: number;
  coreSequence?: string;
  tailSequence?: string;
  sequencingNumber?: number;
  fragmentNumber?: number;
};

export type PrimerDesignerToolResult = {
  mode: "api";
  input: {
    inputType: "accession" | "sequence";
    indexNumber: number;
    initials: string;
    generateFragments: boolean;
  };
  source: {
    kind: "accession" | "sequence";
    accession?: string | null;
    geneName: string;
    recordName?: string | null;
    description?: string;
    sequenceLengthBp: number;
  };
  restrictionSites: Array<{
    enzyme: string;
    present: boolean;
  }>;
  primerSets: {
    lic: PrimerDesignerPrimerRow[];
    sequencing: PrimerDesignerPrimerRow[];
    gibson: PrimerDesignerPrimerRow[];
  };
  summary: {
    totalPrimers: number;
    licPrimerCount: number;
    sequencingPrimerCount: number;
    gibsonPrimerCount: number;
    fragmentCount: number;
  };
  warnings?: string[];
  notes: string[];
  tsvContent: string;
  tsvPath: string | null;
  resultPath: string | null;
};

export type ChatMessage = {
  role: "user" | "assistant";
  content: string;
  ui?: ChatMessageUi | null;
};

export type ChatMessageActionUi = {
  id: string;
  label: string;
  value: string;
  variant?: "primary" | "secondary" | "danger";
};

export type ChatMessageArtifactUi = {
  id: string;
  kind: "image" | "file";
  path: string;
  label: string;
  mimeType?: string | null;
};

export type ChatMessagePendingUi = {
  spinnerName?: string;
  ariaLabel?: string;
};

export type ChatMessageUi = {
  actions?: ChatMessageActionUi[];
  artifacts?: ChatMessageArtifactUi[];
  pending?: ChatMessagePendingUi | null;
};

export type ChatHistoryResponse = {
  messages: ChatMessage[];
  conversationId?: number;
};

export type ChatConversationSummary = {
  id: number;
  title: string;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessagePreview: string | null;
};

export type ChatContextTracker = {
  backend?: string;
  model?: string | null;
  modelTier?: string | null;
  sessionId?: string | null;
  cliPath?: string | null;
  enforcedCliOnly?: boolean;
  diagnostics?: unknown;
  promptChars?: number;
  messageCount?: number;
  contextUsedChars?: number;
  contextBudgetChars?: number;
  contextRemainingChars?: number;
  contextRemainingPercent?: number;
  updatedAt?: string;
};

type ChatStreamChunk =
  | { type: "delta"; delta: string }
  | {
      type: "done";
      message: ChatMessage;
      contextTracker?: ChatContextTracker;
      conversationId?: number;
    }
  | { type: "error"; error: string };

export type AgentSandboxFileEntry = {
  name: string;
  path: string;
  type: "file" | "directory";
  sizeBytes: number;
  modifiedAt: string;
};

export type AgentWorkspaceListing = {
  path: string;
  entries: AgentSandboxFileEntry[];
};

export type AgentWorkspaceFile = {
  path: string;
  sizeBytes: number;
  modifiedAt: string;
  content: string;
};

export type AgentSkillValidationIssue = {
  level: "error" | "warning";
  message: string;
};

export type AgentSkillValidationReport = {
  ok: boolean;
  issues: AgentSkillValidationIssue[];
};

export type AgentSkillSummary = {
  scope: "user" | "shared";
  name: string;
  description: string;
  contentMd: string;
  relativePath: string;
  source: string | null;
  version: string | null;
  baseEnabled: boolean;
  effectiveEnabled: boolean;
  userOverride: boolean | null;
  editable: boolean;
  validation: AgentSkillValidationReport;
  shareRequestStatus: "none" | "pending" | "approved" | "rejected";
  shareRequestId: number | null;
  createdAt?: string | null;
  updatedAt?: string | null;
};

export type AgentSkillShareRequestSummary = {
  id: number;
  skillName: string;
  relativePath: string;
  submittedDescription: string;
  submittedContentMd: string;
  note: string | null;
  status: "pending" | "approved" | "rejected";
  requestingUserId: number;
  requesterName: string | null;
  requesterEmail: string | null;
  reviewedByUserId: number | null;
  reviewedByName: string | null;
  reviewedByEmail: string | null;
  reviewedAt: string | null;
  decisionNote: string | null;
  createdAt: string;
  updatedAt: string;
};

export type AgentSharedSkillVersionSummary = {
  id: number;
  skillName: string;
  versionLabel: string;
  description: string;
  relativePath: string;
  contentMd: string;
  source: string | null;
  archivedBy: number | null;
  createdAt: string;
};

export type AgentSkillCatalog = {
  skills: AgentSkillSummary[];
  shareRequests: AgentSkillShareRequestSummary[];
};

export type AgentSharedSkillContent = {
  relativePath: string;
  contentMd: string;
  sizeBytes: number;
  modifiedAt: string;
};

export type ThemeState = {
  themeId: string;
  customTheme: Record<string, string> | null;
};

export type RegistryTableColumnPreference = {
  order: string[];
  hidden: string[];
  widths: Record<string, number>;
};

export type RegistryTablePreferencesState = Record<
  string,
  RegistryTableColumnPreference
>;

export type HomeUpgrade = {
  date: string;
  title: string;
  detail: string;
  bullets?: string[];
};

export type HomeUpgradesResponse = {
  generatedOn: string;
  items: HomeUpgrade[];
};

export type EquipmentCalendarItem = {
  id: string;
  name: string;
  location: string;
  manufacturer: string;
  sortOrder: number;
  isAvailable: boolean;
  unavailableReason: string;
  createdAt: string;
  createdByUserId?: number;
};

export type EquipmentCalendarBooking = {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  equipmentIds: string[];
  notes: string;
  createdAt: string;
  updatedAt: string;
  seriesId?: string;
  bookedByUserId?: number;
  bookedByName?: string;
  createdByUserId?: number;
  updatedByUserId?: number;
};

export type EquipmentCalendarStore = {
  equipment: EquipmentCalendarItem[];
  bookings: EquipmentCalendarBooking[];
};

export type EquipmentCalendarAdminUndoAction =
  | {
      type: "create_equipment";
      equipment: EquipmentCalendarItem;
      createdAt: string;
    }
  | {
      type: "update_equipment";
      before: EquipmentCalendarItem;
      after: EquipmentCalendarItem;
      createdAt: string;
    }
  | {
      type: "delete_equipment";
      equipment: EquipmentCalendarItem;
      deletedBookings: EquipmentCalendarBooking[];
      createdAt: string;
    };

export type EquipmentCalendarPendingFeedbackResponse = {
  booking: EquipmentCalendarBooking | null;
};

export type SeqVizPayload = {
  ok: true;
  source: "snapgene" | "genbank";
  name: string;
  seq: string;
  type: "dna" | "rna" | "aa" | "unknown";
  annotations: Array<{
    id?: string;
    name: string;
    start: number;
    end: number;
    direction?: number;
    color?: string;
    type?: string;
    primerSequence?: string;
    primer5?: string;
    primer3?: string;
    notes?: string;
  }>;
};

export type SnapGenePrimerSuggestion = {
  name: string;
  primerType?: string;
  primerSequence: string;
  primerLength: number;
  primerGcContent: number;
  primerTm: number;
  primerMw: number;
  start?: number;
  end?: number;
  direction?: number;
};

export type ParseRegistrySnapgeneResponse = {
  ok: true;
  sequence?: string;
  encodedProteins?: unknown[];
  targetProteins?: unknown[];
  targetProteinCount?: number;
  primaryTarget?: {
    name?: string;
    gene?: string;
    product?: string;
    sequenceAA?: string;
    sequenceLength?: number;
  } | null;
  suggestions?: {
    name?: string;
    insert?: string;
    sequenceAA?: string;
  };
  primerSuggestions?: SnapGenePrimerSuggestion[];
};

export function sendChat(
  messages: ChatMessage[],
  options?: { conversationId?: number | null },
) {
  return request<{ message: ChatMessage; contextTracker?: ChatContextTracker }>(
    "/api/chat",
    {
      method: "POST",
      body: JSON.stringify({
        messages,
        ...(options?.conversationId
          ? { conversationId: options.conversationId }
          : {}),
      }),
    },
  );
}

export async function sendChatStream(
  messages: ChatMessage[],
  handlers?: {
    conversationId?: number | null;
    onDelta?: (delta: string) => void;
    signal?: AbortSignal;
  },
) {
  const token = getAuthToken();
  let res: Response;
  try {
    res = await fetch(toApiUrl("/api/chat/stream"), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({
        messages,
        ...(handlers?.conversationId
          ? { conversationId: handlers.conversationId }
          : {}),
      }),
      signal: handlers?.signal,
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw error;
    }
    throw new Error("Unable to reach the chat stream endpoint. Check that the BenchOS server is running and that the browser is connected to the correct host.");
  }
  if (!res.ok || !res.body) {
    let message = `Request failed: ${res.status}`;
    try {
      const data = await res.json();
      if (data?.error) {
        message =
          typeof data.error === "string"
            ? data.error
            : JSON.stringify(data.error);
      }
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finalMessage: ChatMessage | null = null;
  let finalTracker: ChatContextTracker | undefined;

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let chunk: ChatStreamChunk;
      try {
        chunk = JSON.parse(trimmed) as ChatStreamChunk;
      } catch {
        continue;
      }
      if (chunk.type === "delta" && typeof chunk.delta === "string") {
        handlers?.onDelta?.(chunk.delta);
      } else if (chunk.type === "done") {
        finalMessage = chunk.message;
        finalTracker = chunk.contextTracker;
      } else if (chunk.type === "error") {
        throw new Error(chunk.error || "Chat request failed.");
      }
    }
  }

  if (buffer.trim()) {
    try {
      const chunk = JSON.parse(buffer.trim()) as ChatStreamChunk;
      if (chunk.type === "done") {
        finalMessage = chunk.message;
        finalTracker = chunk.contextTracker;
      } else if (chunk.type === "error") {
        throw new Error(chunk.error || "Chat request failed.");
      }
    } catch {
      // ignore trailing parse errors
    }
  }

  if (!finalMessage) {
    throw new Error("Chat stream ended without a final message.");
  }
  return { message: finalMessage, contextTracker: finalTracker };
}

export function fetchChatConversations() {
  return request<{ conversations: ChatConversationSummary[] }>(
    "/api/chat/conversations",
  );
}

export function createChatConversation(title?: string) {
  return request<{ conversation: ChatConversationSummary }>(
    "/api/chat/conversations",
    {
      method: "POST",
      body: JSON.stringify(title ? { title } : {}),
    },
  );
}

export function updateChatConversation(conversationId: number, title: string) {
  return request<{ conversation: ChatConversationSummary }>(
    `/api/chat/conversations/${conversationId}`,
    {
      method: "PATCH",
      body: JSON.stringify({ title }),
    },
  );
}

export function deleteChatConversation(conversationId: number) {
  return request<{ ok: true; deletedCount: number; conversationId: number }>(
    `/api/chat/conversations/${conversationId}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchChatHistory(limit = 200, conversationId?: number | null) {
  const params = new URLSearchParams();
  params.set("limit", String(limit));
  if (conversationId) params.set("conversationId", String(conversationId));
  return request<ChatHistoryResponse>(`/api/chat/history?${params.toString()}`);
}

export function clearChatHistory(conversationId?: number | null) {
  return request<{ ok: true; deletedCount: number }>("/api/chat/history", {
    method: "DELETE",
    body: JSON.stringify(conversationId ? { conversationId } : {}),
  });
}

export function provisionAgent() {
  return request<{ ok: true; running: boolean; containerName: string }>(
    "/api/agent/provision",
    {
      method: "POST",
    },
  );
}

export async function fetchAgentSkills(): Promise<AgentSkillCatalog> {
  const catalog =
    await request<Partial<AgentSkillCatalog>>("/api/agent/skills");
  return {
    skills: Array.isArray(catalog?.skills) ? catalog.skills : [],
    shareRequests: Array.isArray(catalog?.shareRequests)
      ? catalog.shareRequests
      : [],
  };
}

export function createUserSkill(payload: {
  name: string;
  description: string;
  relativePath?: string;
  contentMd?: string;
}) {
  return request<{ skill: AgentSkillSummary }>("/api/agent/skills/user", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateUserSkill(payload: {
  name: string;
  description: string;
  relativePath?: string;
  contentMd?: string;
}) {
  return request<{ skill: AgentSkillSummary }>("/api/agent/skills/user", {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function validateUserSkill(payload: {
  name: string;
  description: string;
  relativePath?: string;
  contentMd?: string;
}) {
  return request<{ validation: AgentSkillValidationReport }>(
    "/api/agent/skills/user/validate",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteUserSkill(relativePath: string) {
  const params = new URLSearchParams();
  params.set("relativePath", relativePath);
  return request<{ ok: true; relativePath: string }>(
    `/api/agent/skills/user?${params.toString()}`,
    {
      method: "DELETE",
    },
  );
}

export function upsertSharedSkill(payload: {
  name: string;
  description: string;
  relativePath?: string;
  contentMd?: string;
  source?: string | null;
  version?: string | null;
  enabled?: boolean;
}) {
  return request<{ skill: AgentSkillSummary }>("/api/agent/skills/shared", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function setAgentSkillOverride(skillName: string, enabled: boolean) {
  return request<{ skill: AgentSkillSummary }>("/api/agent/skills/override", {
    method: "POST",
    body: JSON.stringify({ skillName, enabled }),
  });
}

export function requestSkillShare(payload: {
  name: string;
  relativePath?: string;
  note?: string;
}) {
  return request<{ request: AgentSkillShareRequestSummary }>(
    "/api/agent/skills/share-request",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function fetchAgentSkillShareRequests() {
  return request<{ shareRequests: AgentSkillShareRequestSummary[] }>(
    "/api/agent/skills/share-requests",
  );
}

export function approveAgentSkillShareRequest(id: number, note?: string) {
  return request<{
    skill: AgentSkillSummary;
    request: AgentSkillShareRequestSummary;
  }>(`/api/agent/skills/share-requests/${id}/approve`, {
    method: "POST",
    body: JSON.stringify({ note }),
  });
}

export function rejectAgentSkillShareRequest(id: number, note?: string) {
  return request<{ request: AgentSkillShareRequestSummary }>(
    `/api/agent/skills/share-requests/${id}/reject`,
    {
      method: "POST",
      body: JSON.stringify({ note }),
    },
  );
}

export function fetchSharedSkillVersions(skillName: string) {
  const params = new URLSearchParams();
  params.set("skillName", skillName);
  return request<{ versions: AgentSharedSkillVersionSummary[] }>(
    `/api/agent/skills/shared/versions?${params.toString()}`,
  );
}

export function fetchSharedSkillContent(relativePath: string) {
  const params = new URLSearchParams();
  params.set("relativePath", relativePath);
  return request<AgentSharedSkillContent>(
    `/api/agent/skills/shared/content?${params.toString()}`,
  );
}

export function restoreSharedSkillVersion(versionId: number) {
  return request<{ skill: AgentSkillSummary }>(
    "/api/agent/skills/shared/restore",
    {
      method: "POST",
      body: JSON.stringify({ versionId }),
    },
  );
}

export function listAgentFiles(path = ".") {
  const params = new URLSearchParams();
  params.set("path", path);
  return request<AgentWorkspaceListing>(
    `/api/agent/files?${params.toString()}`,
  );
}

export function readAgentFile(path: string) {
  const params = new URLSearchParams();
  params.set("path", path);
  return request<AgentWorkspaceFile>(
    `/api/agent/files/content?${params.toString()}`,
  );
}

export function fetchAgentFileBlob(path: string) {
  const params = new URLSearchParams();
  params.set("path", path);
  return requestBlob(`/api/agent/files/blob?${params.toString()}`);
}

export function fetchAuthenticatedBlob(path: string) {
  return requestBlob(path);
}

export function writeAgentFile(path: string, content: string) {
  return request<{ path: string; sizeBytes: number; modifiedAt: string }>(
    "/api/agent/files/content",
    {
      method: "PUT",
      body: JSON.stringify({ path, content }),
    },
  );
}

export function uploadAgentFile(path: string, file: File) {
  const formData = new FormData();
  formData.append("path", path);
  formData.append("file", file);
  return requestForm<{ path: string; sizeBytes: number; modifiedAt: string }>(
    "/api/agent/files/upload",
    formData,
  );
}

export function createAgentDirectory(path: string) {
  return request<{ path: string }>("/api/agent/files/mkdir", {
    method: "POST",
    body: JSON.stringify({ path }),
  });
}

export function deleteAgentPath(path: string) {
  const params = new URLSearchParams();
  params.set("path", path);
  return request<{ ok: true; path: string }>(
    `/api/agent/files?${params.toString()}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchTheme() {
  return request<ThemeState>("/api/theme");
}

export function fetchProfile() {
  return request<ClientProfile>("/api/profile");
}

export function saveTheme(payload: ThemeState) {
  return request<{ ok: true }>("/api/theme", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchRegistryTablePreferences() {
  return request<{ preferences: RegistryTablePreferencesState }>(
    "/api/registry/table-preferences",
  );
}

export function saveRegistryTablePreferences(
  preferences: RegistryTablePreferencesState,
) {
  return request<{ ok: true }>("/api/registry/table-preferences", {
    method: "POST",
    body: JSON.stringify({ preferences }),
  });
}

export function fetchHomeUpgrades() {
  return request<HomeUpgradesResponse>("/api/home/upgrades");
}

export function fetchEquipmentCalendarStore() {
  return request<EquipmentCalendarStore>("/api/equipment-calendar");
}

export function fetchEquipmentCalendarPendingFeedback() {
  return request<EquipmentCalendarPendingFeedbackResponse>("/api/equipment-calendar/pending-feedback");
}

export function fetchCryoTrackerOverview() {
  return request<CryoTrackerOverview>("/api/cryo/overview");
}

export function fetchStorageOverview() {
  return request<StorageOverview>("/api/storage/overview");
}

export function createStorageFreezer(payload: {
  name: string;
  layoutPreset: StorageLayoutPreset;
  notes?: string | null;
}) {
  return request<{ id: string }>("/api/storage/freezers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateStorageFreezer(
  freezerId: string,
  payload: {
    name: string;
    notes?: string | null;
  },
) {
  return request<{ ok: true }>(
    `/api/storage/freezers/${encodeURIComponent(freezerId)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteStorageFreezer(freezerId: string) {
  return request<{ ok: true }>(
    `/api/storage/freezers/${encodeURIComponent(freezerId)}`,
    {
      method: "DELETE",
    },
  );
}

export function updateStorageRackOwner(
  rackId: string,
  payload: {
    ownerUserId?: number | null;
    ownerLabel?: string | null;
  },
) {
  return request<{ ok: true }>(
    `/api/storage/racks/${encodeURIComponent(rackId)}/owner`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function updateStorageDrawerOwner(
  drawerId: string,
  payload: {
    ownerUserId?: number | null;
    ownerLabel?: string | null;
  },
) {
  return request<{ ok: true }>(
    `/api/storage/drawers/${encodeURIComponent(drawerId)}/owner`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function assignRegistryItemToStorageDrawer(payload: {
  registryId: number;
  drawerId: string;
  slotIndex: number;
}) {
  return request<{ ok: true }>("/api/storage/assignments", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateStorageDrawerSlotCustomLabel(
  drawerId: string,
  slotIndex: number,
  payload: { label: string },
) {
  return request<{ ok: true }>(
    `/api/storage/drawers/${encodeURIComponent(drawerId)}/slots/${slotIndex}/custom-label`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function clearStorageDrawerSlot(drawerId: string, slotIndex: number) {
  return request<{ ok: true }>(
    `/api/storage/drawers/${encodeURIComponent(drawerId)}/slots/${slotIndex}`,
    {
      method: "DELETE",
    },
  );
}

export function removeRegistryItemFromStorageDrawer(registryId: number) {
  return request<{ ok: true }>(`/api/storage/assignments/${registryId}`, {
    method: "DELETE",
  });
}

export function createCryoContainer(payload: {
  name: string;
  type: CryoContainer["type"];
  parentContainerId?: string | null;
  slotPosition?: string | null;
  locationLabel?: string | null;
  capacity?: number | null;
  owner?: string | null;
  color?: string | null;
  sessionDate?: string | null;
  microscopeContainerId?: string | null;
  instrumentRegistryId?: number | null;
}) {
  return request<{ id: string }>("/api/cryo/containers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCryoContainer(
  id: string,
  payload: {
    name: string;
    type: CryoContainer["type"];
    parentContainerId?: string | null;
    slotPosition?: string | null;
    locationLabel?: string | null;
    capacity?: number | null;
    owner?: string | null;
    color?: string | null;
    sessionDate?: string | null;
    microscopeContainerId?: string | null;
    instrumentRegistryId?: number | null;
  },
) {
  return request<{ ok: boolean }>(
    `/api/cryo/containers/${encodeURIComponent(id)}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteCryoContainer(id: string) {
  return request<{ ok: boolean }>(
    `/api/cryo/containers/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );
}

export function createCryoGrid(payload: {
  name: string;
  description?: string | null;
  containerId?: string | null;
  slotPosition?: string | null;
  status?: CryoGridStatus;
  metadata?: RegistryItem["metadata"] | null;
  isPublic?: boolean;
}) {
  return request<{ id: number }>("/api/cryo/grids", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function transferCryoGrid(
  registryId: number,
  payload: {
    containerId?: string | null;
    slotPosition?: string | null;
    notes?: string | null;
  },
) {
  return request<{ ok: boolean }>(`/api/cryo/grids/${registryId}/transfer`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCryoGridStatus(
  registryId: number,
  payload: { status: CryoGridStatus; notes?: string | null },
) {
  return request<{ ok: boolean }>(`/api/cryo/grids/${registryId}/status`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateCryoGridMetadata(
  registryId: number,
  payload: { metadata: RegistryItem["metadata"] | Record<string, unknown> },
) {
  return request<{ ok: boolean }>(`/api/cryo/grids/${registryId}/metadata`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createCryoGridCollectionRun(
  registryId: number,
  payload: {
    microscopeContainerId?: string | null;
    microscopeName?: string | null;
    sessionId?: string | null;
    magnification?: number | null;
    pixelSizeA?: number | null;
    defocusRange?: string | null;
    doseEPerA2?: number | null;
    doseEPerPixPerS?: number | null;
    exposureTimeS?: number | null;
    fractions?: number | null;
    frames?: number | null;
    moviesCollected?: number | null;
    notes?: string | null;
  },
) {
  return request<{ id: number }>(
    `/api/cryo/grids/${registryId}/collection-runs`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateCryoGridCollectionRun(
  id: number,
  payload: {
    microscopeContainerId?: string | null;
    microscopeName?: string | null;
    sessionId?: string | null;
    magnification?: number | null;
    pixelSizeA?: number | null;
    defocusRange?: string | null;
    doseEPerA2?: number | null;
    doseEPerPixPerS?: number | null;
    exposureTimeS?: number | null;
    fractions?: number | null;
    frames?: number | null;
    moviesCollected?: number | null;
    notes?: string | null;
  },
) {
  return request<{ run: CryoGridCollectionRun }>(
    `/api/cryo/collection-runs/${id}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteCryoGridCollectionRun(id: number) {
  return request<{ ok: boolean }>(`/api/cryo/collection-runs/${id}`, {
    method: "DELETE",
  });
}

export function createEquipmentCalendarItem(payload: {
  name: string;
  location: string;
  manufacturer: string;
  sortOrder?: number;
  isAvailable?: boolean;
  unavailableReason?: string;
}) {
  return request<{ equipment: EquipmentCalendarItem }>(
    "/api/equipment-calendar/equipment",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateEquipmentCalendarItem(
  id: string,
  payload: {
    name: string;
    location: string;
    manufacturer: string;
    sortOrder?: number;
    isAvailable?: boolean;
    unavailableReason?: string;
  },
) {
  return request<{ equipment: EquipmentCalendarItem }>(
    `/api/equipment-calendar/equipment/${id}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export function deleteEquipmentCalendarItem(id: string) {
  return request<{ ok: boolean; deletedBookings: number }>(
    `/api/equipment-calendar/equipment/${id}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchEquipmentCalendarAdminUndo() {
  return request<{ action: EquipmentCalendarAdminUndoAction | null }>(
    "/api/equipment-calendar/admin/undo",
  );
}

export function undoEquipmentCalendarAdminAction() {
  return request<{
    ok: boolean;
    undone: EquipmentCalendarAdminUndoAction["type"];
    restoredBookings?: number;
    equipment?: EquipmentCalendarItem;
  }>("/api/equipment-calendar/admin/undo", {
    method: "POST",
  });
}

export function createEquipmentCalendarBookings(
  bookings: Array<{
    title: string;
    date: string;
    start: string;
    end: string;
    equipmentIds: string[];
    notes?: string;
  }>,
) {
  return request<{ bookings: EquipmentCalendarBooking[] }>(
    "/api/equipment-calendar/bookings",
    {
      method: "POST",
      body: JSON.stringify({ bookings }),
    },
  );
}

export function updateEquipmentCalendarBooking(
  id: string,
  booking: {
    title?: string;
    date?: string;
    start?: string;
    end?: string;
    equipmentIds?: string[];
    notes?: string;
  },
) {
  return request<{ booking: EquipmentCalendarBooking }>(
    `/api/equipment-calendar/bookings/${id}`,
    {
      method: "PUT",
      body: JSON.stringify({ booking }),
    },
  );
}

export function deleteEquipmentCalendarBooking(
  id: string,
  scope: "single" | "series" = "single",
) {
  const params = new URLSearchParams({ scope });
  return request<{ ok: boolean; deletedCount: number }>(
    `/api/equipment-calendar/bookings/${id}?${params.toString()}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchEntries(filters?: EntryFilters) {
  const params = new URLSearchParams();
  if (filters?.q) params.set("q", filters.q);
  if (filters?.project) params.set("project", filters.project);
  if (filters?.tag) params.set("tag", filters.tag);
  if (filters?.from) params.set("from", filters.from);
  if (filters?.to) params.set("to", filters.to);
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return request<Entry[]>(`/api/entries${suffix}`);
}

export function fetchEntryTags() {
  return request<string[]>("/api/entries/tags");
}

export function fetchEntry(id: number) {
  return request<Entry>(`/api/entries/${id}`);
}

export function createEntry(payload: EntryDraft) {
  return request<{ id: number }>("/api/entries", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateEntry(id: number, payload: EntryDraft) {
  return request<{ ok: boolean }>(`/api/entries/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function appendEntry(id: number, payload: EntryAppendPayload) {
  return request<{ ok: boolean }>(`/api/entries/${id}/append`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export type EntryImportOptions = {
  project?: string | null;
  includeImages?: boolean;
  includeOriginalPdfAttachment?: boolean;
  runOcrFallback?: boolean;
};

export type EntryImportUploadFile = {
  file: File;
  relativeDir?: string | null;
};

export function createEntryImportJob(
  files: EntryImportUploadFile[],
  options?: EntryImportOptions & {
    onUploadProgress?: (progress: {
      loaded: number;
      total: number | null;
      percent: number | null;
    }) => void;
  },
) {
  if (!Array.isArray(files) || files.length === 0) {
    throw new Error("At least one file is required.");
  }
  const formData = new FormData();
  files.forEach((item) => {
    formData.append("files", item.file);
    formData.append("relativeDirs", item.relativeDir?.trim() ?? "");
  });
  if (options?.project != null) {
    formData.append("project", options.project);
  }
  if (options?.includeImages != null) {
    formData.append("includeImages", String(options.includeImages));
  }
  if (options?.includeOriginalPdfAttachment != null) {
    formData.append(
      "includeOriginalPdfAttachment",
      String(options.includeOriginalPdfAttachment),
    );
  }
  if (options?.runOcrFallback != null) {
    formData.append("runOcrFallback", String(options.runOcrFallback));
  }
  return requestFormWithUploadProgress<{
    jobId: string;
    job: EntryImportJobStatus;
  }>("/api/entries/import/jobs", formData, {
    onUploadProgress: options?.onUploadProgress,
  });
}

export function fetchEntryImportJob(jobId: string) {
  return request<{ job: EntryImportJobStatus }>(
    `/api/entries/import/jobs/${encodeURIComponent(jobId)}`,
  );
}

export function deleteEntry(id: number) {
  return request<{ ok: boolean }>(`/api/entries/${id}`, {
    method: "DELETE",
  });
}

export function lockEntry(id: number) {
  return request<{ ok: boolean }>(`/api/entries/${id}/lock`, {
    method: "POST",
  });
}

export function unlockEntry(id: number) {
  return request<{ ok: boolean }>(`/api/entries/${id}/unlock`, {
    method: "POST",
  });
}

export function fetchEntryVersions(entryId: number) {
  return request<EntryVersion[]>(`/api/entries/${entryId}/versions`);
}

export function restoreEntryVersion(entryId: number, versionId: number) {
  return request<{ ok: boolean }>(`/api/entries/${entryId}/restore`, {
    method: "POST",
    body: JSON.stringify({ versionId }),
  });
}

export function fetchAuditLogs(limit = 50) {
  return request<AuditLog[]>(`/api/audit?limit=${limit}`);
}

export function fetchTemplates() {
  return request<Template[]>("/api/templates");
}

export type TemplatePayload = {
  name: string;
  project?: string | null;
  contentHtml: string;
};

export function createTemplate(payload: TemplatePayload) {
  return request<{ id: number }>("/api/templates", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function updateTemplate(id: number, payload: TemplatePayload) {
  return request<{ ok: boolean }>(`/api/templates/${id}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
}

export function renderTemplate(
  templateId: number,
  variables: Record<
    string,
    string | number | boolean | { registryId: number; field: string }
  >,
) {
  return request<{ renderedHtml: string; widgets: Widget[] }>(
    `/api/templates/${templateId}/render`,
    {
      method: "POST",
      body: JSON.stringify({ variables }),
    },
  );
}

export function exportEntryHtml(entryId: number) {
  return requestText(`/api/entries/${entryId}/export/html`);
}

export function exportRegistryCsv() {
  return requestBlob("/api/registry/export/csv");
}

export type RegistryImportTemplateColumn = {
  column: string;
  label: string;
  type: "string" | "number" | "boolean";
  metadataKey?: string;
  description?: string;
};

export type RegistryImportTemplate = {
  kind: string;
  label: string;
  supportsMapUploads?: boolean;
  columns: RegistryImportTemplateColumn[];
};

export type RegistryImportPreviewMapSuggestion = {
  fileName: string;
  score: number;
  method: "explicit" | "exact" | "fuzzy";
  selectedByDefault: boolean;
  candidateFileNames: string[];
};

export type RegistryImportPreviewRow = {
  rowIndex: number;
  name: string;
  kind: string;
  errors: string[];
  warnings: string[];
  mapSuggestion: RegistryImportPreviewMapSuggestion | null;
};

export type RegistryImportPreviewResponse = {
  kind: string;
  label: string;
  supportsMapUploads?: boolean;
  columns: RegistryImportTemplateColumn[];
  availableMapFiles: string[];
  rows: RegistryImportPreviewRow[];
  summary: {
    totalRows: number;
    validRows: number;
    invalidRows: number;
    suggestedMapRows: number;
  };
};

export type RegistryImportCommitResponse = {
  kind: string;
  createdCount: number;
  failedCount: number;
  items: Array<{
    rowIndex: number;
    id: number;
    name: string;
    kind: string;
    mapAttached: string | null;
  }>;
  failures: Array<{
    rowIndex: number;
    name: string;
    errors: string[];
  }>;
};

export function fetchRegistryImportTemplates() {
  return request<{ templates: RegistryImportTemplate[] }>(
    "/api/registry/import/templates",
  );
}

export function downloadRegistryImportTemplate(kind: string) {
  return requestBlob(
    `/api/registry/import/template/${encodeURIComponent(kind)}`,
  );
}

export function previewRegistryImport(file: File, mapFiles: File[] = []) {
  const formData = new FormData();
  formData.append("template", file);
  mapFiles.forEach((mapFile) => formData.append("maps", mapFile));
  return requestForm<RegistryImportPreviewResponse>(
    "/api/registry/import/preview",
    formData,
  );
}

export function commitRegistryImport(
  file: File,
  mapSelections: Record<number, string>,
  mapFiles: File[] = [],
) {
  const formData = new FormData();
  formData.append("template", file);
  formData.append("mapSelections", JSON.stringify(mapSelections));
  mapFiles.forEach((mapFile) => formData.append("maps", mapFile));
  return requestForm<RegistryImportCommitResponse>(
    "/api/registry/import/commit",
    formData,
  );
}

export function downloadEntryAttachment(entryId: number, attachmentId: number) {
  return requestBlob(
    `/api/entries/${entryId}/attachments/${attachmentId}/download`,
  );
}

export function downloadRegistryAttachment(
  itemId: number,
  attachmentId: number,
) {
  return requestBlob(
    `/api/registry/${itemId}/attachments/${attachmentId}/download`,
  );
}

export function fetchRegistryAttachmentSeqviz(
  itemId: number,
  attachmentId: number,
) {
  return request<SeqVizPayload>(
    `/api/registry/${itemId}/attachments/${attachmentId}/seqviz`,
  );
}

export function fetchPredictomesPartners(
  uniprotId: string,
  options: { limit?: number | "all" } = {},
) {
  const normalized = uniprotId.trim().toUpperCase();
  const params = new URLSearchParams();
  if (options.limit === "all") {
    params.set("limit", "all");
  } else if (options.limit != null && Number.isFinite(options.limit)) {
    params.set("limit", String(Math.max(1, Math.min(1000, Math.floor(options.limit)))));
  }
  const suffix = params.toString();
  return request<PredictomesPartnersResponse>(
    `/api/predictomes/${encodeURIComponent(normalized)}/partners${suffix ? `?${suffix}` : ""}`,
  );
}

export function fetchPredictomesArtifacts(rowId: string) {
  return request<PredictomesArtifactsResponse>(
    `/api/predictomes/rows/${encodeURIComponent(rowId.trim())}/artifacts`,
  );
}

export function fetchPredictomesModelPdb(rowId: string, modelId: string) {
  return requestText(
    `/api/predictomes/rows/${encodeURIComponent(rowId.trim())}/models/${encodeURIComponent(modelId.trim())}.pdb`,
  );
}

export function fetchCuratedInteractions(targetRegistryId: number) {
  return request<CuratedInteractionsResponse>(
    `/api/universe/curated-interactions/${targetRegistryId}`,
  );
}

export function fetchCuratedInteractionModelStructure(modelId: number) {
  return requestText(`/api/universe/curated-interaction-models/${modelId}/structure`);
}

export function fetchCuratedInteractionModelPae(modelId: number) {
  return requestBlob(`/api/universe/curated-interaction-models/${modelId}/pae?ts=${Date.now()}`);
}

export function uploadCuratedInteractionSet(input: UploadCuratedInteractionSetInput) {
  const formData = new FormData();
  formData.append("targetRegistryId", String(input.targetRegistryId));
  formData.append("sourceType", input.sourceType);
  if (input.label?.trim()) formData.append("label", input.label.trim());
  if (input.notes?.trim()) formData.append("notes", input.notes.trim());
  input.files.forEach((file, index) => {
    formData.append("files", file);
    const relativePath = input.relativePaths?.[index] ?? (file as File & { webkitRelativePath?: string }).webkitRelativePath ?? file.name;
    formData.append("relativePaths", relativePath);
  });
  return requestFormWithUploadProgress<{ ok: true; setId: number; modelCount: number }>(
    "/api/universe/curated-interactions/upload",
    formData,
    { onUploadProgress: input.onUploadProgress }
  );
}

export function createRegistryFromWidget(
  entryId: number,
  widgetId: number,
  payload: { nameOverride?: string } = {},
) {
  return request<{
    success: true;
    registryItem: { id: number; name: string; kind: string };
    widget: Widget | null;
  }>(`/api/entries/${entryId}/widgets/${widgetId}/create-registry`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchRegistryItem(id: number, includeEntryLinks = false) {
  const suffix = includeEntryLinks ? "?includeEntryLinks=1" : "";
  return request<RegistryItem>(`/api/registry/${id}${suffix}`);
}

export function fetchEntryShares(entryId: number) {
  return request<Share[]>(`/api/entries/${entryId}/shares`);
}

export function createEntryShare(
  entryId: number,
  payload: { userEmail: string; permission: "read" | "write" },
) {
  return request<{ id: number }>(`/api/entries/${entryId}/share`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteEntryShare(entryId: number, shareId: number) {
  return request<{ ok: boolean }>(`/api/entries/${entryId}/shares/${shareId}`, {
    method: "DELETE",
  });
}

export function fetchTemplateShares(templateId: number) {
  return request<Share[]>(`/api/templates/${templateId}/shares`);
}

export function createTemplateShare(
  templateId: number,
  payload: { userEmail: string; permission: "read" | "write" },
) {
  return request<{ id: number }>(`/api/templates/${templateId}/share`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteTemplateShare(templateId: number, shareId: number) {
  return request<{ ok: boolean }>(
    `/api/templates/${templateId}/shares/${shareId}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchRegistry(filters?: {
  q?: string;
  kind?: string;
  limit?: number;
  offset?: number;
  hasAttachments?: boolean;
  includeEntryLinks?: boolean;
  ownerOnly?: boolean;
  includePublic?: boolean;
}) {
  const params = new URLSearchParams();
  if (filters?.q) params.set("q", filters.q);
  if (filters?.kind) params.set("kind", filters.kind);
  if (filters?.limit != null) params.set("limit", String(filters.limit));
  if (filters?.offset != null) params.set("offset", String(filters.offset));
  if (filters?.hasAttachments) params.set("hasAttachments", "1");
  if (filters?.includeEntryLinks) params.set("includeEntryLinks", "1");
  if (filters?.ownerOnly) params.set("ownerOnly", "1");
  if (filters?.includePublic) params.set("includePublic", "1");
  const suffix = params.toString() ? `?${params.toString()}` : "";
  return request<{
    items: RegistryItem[];
    total: number;
    kindCounts?: Record<string, number>;
  }>(`/api/registry${suffix}`);
}

export function createRegistryItem(
  payload: Omit<RegistryItem, "id" | "createdAt">,
) {
  return request<{ id: number; metadata?: Record<string, unknown> | null }>(
    "/api/registry",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export type RegistrySequenceDuplicate = {
  id: number;
  name: string;
  kind: string;
};

export function checkRegistrySequenceDuplicates(
  payload: Omit<RegistryItem, "id" | "createdAt">,
) {
  return request<{ duplicates: RegistrySequenceDuplicate[] }>(
    "/api/registry/sequence-duplicates",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function formatRegistrySequenceDuplicateMessage(
  duplicates: RegistrySequenceDuplicate[],
) {
  const entries = duplicates
    .slice(0, 3)
    .map((item) => `${item.name} (${item.kind}, #${item.id})`);
  const remaining = duplicates.length - entries.length;
  const suffix = remaining > 0 ? ` and ${remaining} more` : "";
  return `An identical sequence already exists in the registry: ${entries.join(", ")}${suffix}.`;
}

export function updateRegistryItem(
  id: number,
  payload: Omit<RegistryItem, "id" | "createdAt">,
) {
  return request<{ ok: boolean; metadata?: Record<string, unknown> | null }>(
    `/api/registry/${id}`,
    {
      method: "PUT",
      body: JSON.stringify(payload),
    },
  );
}

export async function uploadImage(file: File) {
  const formData = new FormData();
  formData.append("file", file);
  const res = await fetch(toApiUrl("/api/uploads"), {
    method: "POST",
    body: formData,
    headers: {
      ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
    },
  });
  if (!res.ok) {
    throw new Error(`Upload failed: ${res.status}`);
  }
  return res.json() as Promise<{ url: string }>;
}

export function fetchEntryAttachments(entryId: number) {
  return request<Attachment[]>(`/api/entries/${entryId}/attachments`);
}

export function uploadEntryAttachment(entryId: number, file: File) {
  return uploadAttachment(`/api/entries/${entryId}/attachments`, file);
}

export function deleteEntryAttachment(entryId: number, attachmentId: number) {
  return request<{ ok: boolean }>(
    `/api/entries/${entryId}/attachments/${attachmentId}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchRegistryAttachments(itemId: number) {
  return request<Attachment[]>(`/api/registry/${itemId}/attachments`);
}

export function uploadRegistryAttachment(itemId: number, file: File) {
  return uploadAttachment(`/api/registry/${itemId}/attachments`, file);
}

export function replaceRegistryAttachment(itemId: number, attachmentId: number, file: File) {
  return uploadAttachment(`/api/registry/${itemId}/attachments?replaceAttachmentId=${attachmentId}`, file);
}

export function deleteRegistryAttachment(itemId: number, attachmentId: number) {
  return request<{ ok: boolean }>(
    `/api/registry/${itemId}/attachments/${attachmentId}`,
    {
      method: "DELETE",
    },
  );
}

export function deleteRegistryItem(id: number) {
  return request<{ ok: boolean }>(`/api/registry/${id}`, {
    method: "DELETE",
  });
}

export function parseRegistrySnapgene(file: File) {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(toApiUrl("/api/registry/parse-snapgene"), {
    method: "POST",
    body: formData,
    headers: {
      ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
    },
  }).then(async (res): Promise<ParseRegistrySnapgeneResponse> => {
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const message = body?.error ?? `Request failed: ${res.status}`;
      throw new Error(message);
    }
    return (await res.json()) as ParseRegistrySnapgeneResponse;
  });
}

export function computeRegistryProteinsFromSeqviz(
  itemId: number,
  payload: {
    name?: string;
    seq: string;
    annotations: Array<{
      name?: string;
      start: number;
      end: number;
      direction?: number;
      type?: string;
    }>;
    overwrite?: boolean;
    includeBackbone?: boolean;
    sourceLabel?: string;
  },
) {
  return request<{
    success: boolean;
    targetProteinCount: number;
    metadataUpdated: boolean;
    source: string;
  }>(`/api/registry/${itemId}/compute-proteins/seqviz`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function login(email: string, password: string) {
  return request<{ token: string; user: User }>("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email, password }),
  });
}

export function forgotPassword(email: string) {
  return request<{ ok: true; message?: string }>("/api/auth/forgot-password", {
    method: "POST",
    body: JSON.stringify({ email }),
  });
}

export function sendPasswordResetTestEmail(payload: { email?: string }) {
  return request<{ ok: true; message?: string }>(
    "/api/auth/forgot-password/test-email",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function createSignupRequest(payload: {
  email: string;
  name: string;
  initials: string;
  roles?: string[];
}) {
  return request<{ ok: true; message?: string }>("/api/auth/signup-request", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function fetchSignupRequests(
  status?: "pending" | "approved" | "denied",
) {
  const params = new URLSearchParams();
  if (status) params.set("status", status);
  const query = params.toString();
  return request<SignupRequest[]>(
    `/api/auth/signup-requests${query ? `?${query}` : ""}`,
  );
}

export function approveSignupRequest(id: number) {
  return request<{ ok: true; warning?: string }>(
    `/api/auth/signup-requests/${id}/approve`,
    {
      method: "POST",
    },
  );
}

export function denySignupRequest(
  id: number,
  payload: { decisionNote?: string },
) {
  return request<{ ok: true; warning?: string }>(
    `/api/auth/signup-requests/${id}/deny`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function fetchMe() {
  return request<{ user: User }>("/api/me");
}

export function fetchUsers() {
  return request<User[]>("/api/users");
}

export function trackPageUsage(payload: {
  page: string;
  sessionId: string;
  sessionStartedAt?: string;
  segmentStartedAt: string;
  segmentEndedAt: string;
  activeSeconds: number;
}) {
  return request<{ ok: true }>("/api/page-usage", {
    method: "POST",
    body: JSON.stringify(payload),
    keepalive: true,
  });
}

export function fetchPageUsageSummary(days = 30) {
  return request<{ summary: PageUsageSummary }>(
    `/api/admin/page-usage?days=${encodeURIComponent(String(days))}`,
  );
}

export function trackToolUsage(payload: { toolId: string }) {
  return request<{ ok: true }>("/api/tool-usage", {
    method: "POST",
    body: JSON.stringify(payload),
    keepalive: true,
  });
}

export function fetchToolUsageSummary(days = 30) {
  return request<{ summary: ToolUsageSummary }>(
    `/api/admin/tool-usage?days=${encodeURIComponent(String(days))}`,
  );
}

export function updateUserRoles(userId: number, payload: { roles: string[] }) {
  return request<{ ok: true; user: User }>(`/api/users/${userId}/roles`, {
    method: "PATCH",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (error instanceof Error && /404|405/.test(error.message)) {
      return request<{ ok: true; user: User }>(`/api/users/${userId}/roles`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    }
    throw error;
  });
}

export function deleteUser(userId: number) {
  return request<{ ok: true }>(`/api/users/${userId}`, {
    method: "DELETE",
  });
}

export function fetchNotebookFolders() {
  return request<NotebookFolder[]>("/api/notebook/folders");
}

export function createNotebookFolder(payload: {
  name: string;
  parentPath?: string;
}) {
  return request<{ ok: boolean; path: string; ownerUserId: number }>(
    "/api/notebook/folders",
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export function updateNotebookFolder(payload: {
  path: string;
  newName?: string;
  newParentPath?: string;
}) {
  return request<{ ok: boolean; path: string }>("/api/notebook/folders", {
    method: "PATCH",
    body: JSON.stringify(payload),
  });
}

export function deleteNotebookFolder(path: string) {
  const params = new URLSearchParams({ path });
  return request<{ ok: boolean; removedRows: number }>(
    `/api/notebook/folders?${params.toString()}`,
    {
      method: "DELETE",
    },
  );
}

export function moveEntryToFolder(entryId: number, project: string) {
  return request<{ ok: boolean; project: string }>(
    `/api/entries/${entryId}/move`,
    {
      method: "POST",
      body: JSON.stringify({ project }),
    },
  );
}

export function fetchRegistryShares(registryId: number) {
  return request<Share[]>(`/api/registry/${registryId}/shares`);
}

export function createRegistryShare(
  registryId: number,
  payload: { userId: number },
) {
  return request<{ id: number }>(`/api/registry/${registryId}/share`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function deleteRegistryShare(registryId: number, shareId: number) {
  return request<{ ok: boolean }>(
    `/api/registry/${registryId}/shares/${shareId}`,
    {
      method: "DELETE",
    },
  );
}

export function fetchRegistryPapers(registryId: number) {
  return request<Paper[]>(`/api/registry/${registryId}/papers`);
}

export function createPaper(payload: {
  title: string;
  authors?: string[];
  journal?: string | null;
  year?: number | null;
  doi?: string | null;
  url?: string | null;
  pdfUrl?: string | null;
  abstract?: string | null;
  source?: string | null;
  externalId?: string | null;
  registryId?: number;
  notes?: string | null;
}) {
  return request<Paper>("/api/papers", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function linkPaperToRegistry(
  registryId: number,
  payload: { paperId: number; notes?: string | null },
) {
  return request<{ ok: boolean }>(`/api/registry/${registryId}/papers/link`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function unlinkPaperFromRegistry(registryId: number, paperId: number) {
  return request<{ ok: boolean }>(
    `/api/registry/${registryId}/papers/${paperId}`,
    {
      method: "DELETE",
    },
  );
}

export function importPaperFromLink(payload: {
  url?: string;
  doi?: string;
  registryId?: number;
  notes?: string | null;
}) {
  return request<{ paper: Paper }>("/api/papers/import/link", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function resolveRegistryPaperMetadata(payload: {
  url?: string;
  doi?: string;
}) {
  return request<{
    title: string;
    authors: string[];
    journal?: string | null;
    year?: number | null;
    doi?: string | null;
    url?: string | null;
    pdfUrl?: string | null;
    abstract?: string | null;
  }>("/api/registry/papers/resolve", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function importPapersFromZotero(payload: {
  libraryType?: "users" | "groups";
  libraryId: string;
  apiKey: string;
  collectionKey?: string;
  query?: string;
  limit?: number;
  registryId?: number;
  notes?: string | null;
}) {
  return request<{ items: Paper[] }>("/api/papers/import/zotero", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function importPapersFromMendeley(payload: {
  accessToken: string;
  query?: string;
  limit?: number;
  registryId?: number;
  notes?: string | null;
}) {
  return request<{ items: Paper[] }>("/api/papers/import/mendeley", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function registerUser(payload: {
  email: string;
  name: string;
  initials: string;
  password: string;
}) {
  return request<{ id: number }>("/api/auth/register", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function changePassword(payload: {
  currentPassword: string;
  newPassword: string;
}) {
  return request<{ ok: true }>("/api/auth/change-password", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function submitFeedback(payload: {
  subject: string;
  message: string;
  category?: string;
  anonymous?: boolean;
}) {
  return request<{ ok: true; message?: string }>("/api/feedback", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export function createApiKey(payload: {
  name: string;
  userEmail: string;
  scopes: string[];
}) {
  return fetch(toApiUrl("/api/api-keys"), {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
    },
    body: JSON.stringify(payload),
  }).then(async (res) => {
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const message = body?.error ?? `Request failed: ${res.status}`;
      throw new Error(message);
    }
    return res.json() as Promise<{
      id: number;
      token: string;
      name: string;
      userEmail: string;
      scopes: string[];
      createdAt: string;
    }>;
  });
}

export function runGraFixSimulation(payload: {
  molecularWeightsKDa: number[];
  rotorId: "sw60-ti" | "sw55-ti" | "sw41-ti" | "sw40-ti" | "tls-55";
  rotorSpeedRpm: number;
  runTimeHours: number;
  gradientStartPercent: number;
  gradientEndPercent: number;
  gradientLengthCm: number;
}) {
  return request<GraFixSimulationResult>("/api/tools/grafix/simulate", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export type BufferLabelPrinterConfig = {
  bufferData: Record<
    string,
    {
      composition: string;
      ghs: Array<{ code: string; label?: string }>;
      name: string;
      notes: string;
      ph: string;
    }
  >;
  ghsData: Record<string, string>;
  printersData: Record<
    string,
    {
      device?: string;
      dpi?: number;
      label_height_in?: number;
      label_width_in?: number;
      model?: string;
    }
  >;
  templatesData: Record<
    string,
    {
      engine?: string;
      width_in?: number;
      height_in?: number;
    }
  >;
};

export function fetchBufferLabelPrinterConfig() {
  return request<BufferLabelPrinterConfig>("/api/tools/buffer-label-printer/config").catch((error) => {
    if (error instanceof Error && /Request failed:\s*404\b/.test(error.message)) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function printBufferLabel(payload: {
  printer: string;
  template: string;
  copies: number;
  standardBuffer?: string;
  ghs?: string;
  name: string;
  composition?: string;
  ph?: string;
  date?: string;
  initials?: string;
  notes?: string;
  freeform?: string;
  freeformAutoScale?: boolean;
}) {
  return request<{ ok: boolean; message?: string; error?: string }>("/api/tools/buffer-label-printer/print", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (error instanceof Error && /Request failed:\s*404\b/.test(error.message)) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runBigBacAssemblerTool(payload: {
  vectorType: "a" | "b" | "c" | "d" | "e";
  vectorConcentrationNgPerUl: number;
  inserts: Array<{
    sourceText: string;
    concentrationNgPerUl: number;
  }>;
}) {
  return request<BigBacAssemblerResult>("/api/tools/bigbac/run", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runPlasmidCreatorTool(payload: {
  inputType: "accession" | "sequence";
  sourceText: string;
  backboneId: "438-A" | "438-B" | "438-C" | "1-B" | "1-C" | "1-O";
}) {
  return request<PlasmidCreatorResult>("/api/tools/plasmid/create", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runPcrCalculatorTool(payload: {
  templateType: "plasmid" | "cdna";
  plasmidConcentrationNgPerUl?: number;
  masterMixReactions?: number;
}) {
  return request<PcrCalculatorResult>("/api/tools/pcr/calculate", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runBufferCalculatorTool(payload: {
  bufferName?: string;
  finalVolume: number;
  volumeUnit: "L" | "mL" | "µL";
  components: Array<{
    stockName: string;
    finalConcentration: number;
    finalUnit: "mM" | "M" | "%" | "X" | "µM" | "mg/mL";
  }>;
}) {
  return request<BufferCalculatorResult>("/api/tools/buffer/calculate", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runProteinParametersTool(payload: {
  sequence: string;
  includePurification?: boolean;
}) {
  return request<ProteinParametersToolResult>("/api/tools/protein-parameters/run", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runA280CalculatorTool(payload: {
  a280: number;
  dilutionFactor?: number;
  pathLength?: number;
  epsilon: number;
  molecularWeightDa: number;
}) {
  return request<A280CalculatorResult>("/api/tools/a280/calculate", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function inspectChromatogramTool(file: File) {
  const formData = new FormData();
  formData.append("file", file);
  return requestForm<ChromatogramToolInspectionResult>(
    "/api/tools/chromatogram/inspect",
    formData,
  ).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runChromatogramTool(payload: {
  file: File;
  extract?: ChromatogramToolResult["options"]["extract"];
  plotFormat?: ChromatogramToolResult["options"]["plotFormat"];
  dpi?: number;
  xmin?: number;
  xmax?: number;
  inject?: number;
  reduce?: number;
  autozero?: boolean;
  palette?: ChromatogramToolResult["options"]["palette"];
  lineWidth?: number;
  fontScale?: number;
  selectedTracks?: string[];
  par1?: string;
  par2?: string;
  showPoints?: boolean;
  noFractions?: boolean;
}) {
  const formData = new FormData();
  formData.append("file", payload.file);
  if (payload.extract) formData.append("extract", payload.extract);
  if (payload.plotFormat) formData.append("plotFormat", payload.plotFormat);
  if (payload.dpi != null) formData.append("dpi", String(payload.dpi));
  if (payload.xmin != null) formData.append("xmin", String(payload.xmin));
  if (payload.xmax != null) formData.append("xmax", String(payload.xmax));
  if (payload.inject != null) formData.append("inject", String(payload.inject));
  if (payload.reduce != null) formData.append("reduce", String(payload.reduce));
  formData.append("autozero", String(Boolean(payload.autozero)));
  if (payload.palette) formData.append("palette", payload.palette);
  if (payload.lineWidth != null) formData.append("lineWidth", String(payload.lineWidth));
  if (payload.fontScale != null) formData.append("fontScale", String(payload.fontScale));
  for (const track of payload.selectedTracks ?? []) {
    formData.append("selectedTracks", track);
  }
  if (payload.par1) formData.append("par1", payload.par1);
  if (payload.par2) formData.append("par2", payload.par2);
  formData.append("showPoints", String(Boolean(payload.showPoints)));
  formData.append("noFractions", String(Boolean(payload.noFractions)));
  return requestForm<ChromatogramToolResult>(
    "/api/tools/chromatogram/run",
    formData,
  ).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

export function runPrimerDesignerTool(payload: {
  inputType: "accession" | "sequence";
  sourceText: string;
  geneName?: string;
  indexNumber: number;
  initials: string;
  generateFragments?: boolean;
}) {
  return request<PrimerDesignerToolResult>("/api/tools/primer-designer/run", {
    method: "POST",
    body: JSON.stringify(payload),
  }).catch((error) => {
    if (
      error instanceof Error &&
      /Request failed:\s*404\b/.test(error.message)
    ) {
      throw new Error(
        "Tools API unavailable on the running BenchOS server. Restart the backend so the new /api/tools routes are loaded.",
      );
    }
    throw error;
  });
}

function uploadAttachment(path: string, file: File, method = "POST") {
  const formData = new FormData();
  formData.append("file", file);
  return fetch(toApiUrl(path), {
    method,
    body: formData,
    headers: {
      ...(getAuthToken() ? { Authorization: `Bearer ${getAuthToken()}` } : {}),
    },
  }).then(async (res) => {
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      const message = body?.error ?? `Request failed: ${res.status}`;
      throw new Error(message);
    }
    return res.json() as Promise<{
      id: number;
      fileUrl: string;
      previewUrl?: string | null;
    }>;
  });
}
