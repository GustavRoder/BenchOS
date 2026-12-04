import "./runtimeConfig.js";
import express from "express";
import cors from "cors";
import { z } from "zod";
import path from "node:path";
import fs from "node:fs";
import os from "node:os";
import { createRequire } from "node:module";
import { spawn, spawnSync } from "node:child_process";
import multer from "multer";
import jwt from "jsonwebtoken";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { getDb } from "./db.js";
import {
  buildPaeSvgFromFullData,
  parseCuratedInteractionUpload,
  readCuratedInteractionFullData,
  type CuratedInteractionUploadedFile
} from "./curatedInteractions.js";
import { PAGE_USAGE_PAGES, summarizePageUsage, type PageUsagePage } from "./pageUsage.js";
import { summarizeToolUsage } from "./toolUsage.js";
import {
  getClientProfile,
  getLabProfile,
  getNotebookLegacyTemplateAliases,
  getNotebookRootPath,
  getNotebookTemplatesPath,
  getNotebookTemplatesSharedPath
} from "./profile/index.js";
import {
  processGenBank,
  processSnapGeneData,
  computeProteinsRequestSchema,
  updateProteinRequestSchema,
  encodedProteinSchema,
  type EncodedProtein,
} from "./encodedProteins.js";
import {
  widgetTypes,
  widgetComputeRequestSchema,
  computeWidget,
  computeWidgets,
  injectWidgetsIntoHtml,
  WidgetComputationError,
  widgetInputSchema,
  type WidgetInput,
  type Widget
} from "./widgets.js";
import { asNumber, computeA280 } from "./shared/widgetComputations.js";
import { autoPopulateWidgets } from "./widgetPopulation.js";
import {
  createWorkspaceDirectory,
  deleteWorkspacePath,
  ensureAgentEnvironment,
  fetchAllowlistedWebContent,
  getAgentStatus,
  installCapabilityPackForUser,
  listCapabilityPacksForUser,
  listExecJobsForUser,
  listSharedSkillVersions,
  listSkillCatalogForUser,
  listWebAllowlistEntries,
  listWorkspaceFiles,
  readSharedSkillContent,
  readWorkspaceBinaryFile,
  readWorkspaceFile,
  recycleAgentContainerForUser,
  resetAgentSessionStateForUser,
  runAgentChatTurn,
  submitExecJob,
  streamAgentChatTurn,
  setUserSkillOverride,
  submitSkillShareRequest,
  writeWorkspaceBinaryFile,
  writeWorkspaceFile
} from "./agentRuntime.js";
import {
  combineChatMessageUi,
  extractEmbeddedChatMessageUi,
  parseChatMessageUi,
  deriveChatMessageUi,
  parseStoredChatMessageUi,
  sanitizeAssistantChatMessageUi,
  type ChatMessageUi
} from "./chatUi.js";
import { startSlackBot } from "./slackBot.js";
import {
  codonOptimize,
  IntegrationError,
  downloadExternalFile,
  notionGetDatabase,
  notionGetPage,
  notionListDatabases,
  notionQueryDatabase,
  notionReadPage,
  notionSearch,
  plasmidsaurusGetDownloadLinks,
  plasmidsaurusGetItem,
  plasmidsaurusListItems,
  quartzyCreateOrderRequest,
  quartzyHealth,
  quartzyInventory,
  quartzyInventoryItem,
  quartzyLab,
  quartzyLabs,
  quartzyOrderRequest,
  quartzyOrderRequests,
  quartzyTypes,
  quartzyUpdateInventoryItem,
  quartzyUpdateOrderRequest,
  quartzyUser,
  twistCreateOrder,
  twistListVectors,
  zebraPrint,
  zebraRender,
} from "./skillIntegrations.js";
import {
  bigBacToolRequestSchema,
  bufferCalculatorToolRequestSchema,
  pcrCalculatorToolRequestSchema,
  plasmidCreatorToolRequestSchema,
  runBigBacAssembler,
  runBufferCalculatorTool,
  runPcrCalculatorTool,
  runPlasmidCreatorTool,
} from "./labTools.js";
import {
  grafixToolRequestSchema,
  inspectChromatogramTool,
  parseChromatogramToolForm,
  parsePrimerDesignerToolBody,
  proteinParametersToolRequestSchema,
  runChromatogramTool,
  runGraFixTool,
  runPrimerDesignerTool,
  runProteinParametersTool
} from "./toolRuntime.js";
import { normalizeUpgradeLineSummary, summarizeCommitSubject, summarizeWorkspaceChanges, uniqueUpgradeLines } from "./homeUpgrades.js";
import { getDisplayTodayDate, renderEquipmentDisplayPng, resolveEquipmentDisplayItem } from "./equipmentDisplay.js";
import {
  getEquipmentDisplayBlobErrorMessage,
  isVercelBlobStoreSuspendedError,
  publishEquipmentDisplayToBlob
} from "./equipmentDisplayBlob.js";
import { listEquipmentDisplayTargets, resolveEquipmentDisplayCanonicalRef } from "./equipmentDisplayTargets.js";
import { findNextEquipmentDisplayRefreshPlan } from "./equipmentDisplayRefresh.js";
import { projectRootDir, resolvedDbPath, resolvedUploadsDir, serverRootDir } from "./runtimeConfig.js";

const app = express();
const configuredCorsOrigins = (process.env.CORS_ORIGINS ?? process.env.APP_BASE_URL ?? "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim().replace(/\/+$/, ""))
  .filter(Boolean);
const allowedCorsOrigins = new Set(configuredCorsOrigins);
app.use(
  cors({
    origin(origin, callback) {
      if (!origin) {
        callback(null, true);
        return;
      }
      const normalizedOrigin = origin.replace(/\/+$/, "");
      callback(null, allowedCorsOrigins.has(normalizedOrigin));
    }
  })
);
app.use(express.json({ limit: "2mb" }));

const localRequire = createRequire(import.meta.url);
const ACTIVE_LAB_PROFILE = getLabProfile();
const registryImportTemplateDir = path.join(serverRootDir, "registry_import_templates");

type UniProtDomain = {
  id?: string;
  name?: string;
  start: number;
  end: number;
  description?: string;
  status?: string;
};

type UniProtSummary = {
  lengthAa?: number;
  molecularWeightDa?: number;
  entryName?: string;
  proteinName?: string;
  functionSummary?: string;
  sequenceAA?: string;
  preferredPdbId?: string;
  preferredPdbChains?: string;
  preferredPdbChainCount?: number;
  oligomericState?: string;
  structures?: UniProtStructure[];
};

type UniProtStructure = {
  key: string;
  source: "alphafold" | "pdb";
  id: string;
  method: string;
  methodCategory: "alphafold" | "cryo-em" | "x-ray" | "nmr" | "model" | "other";
  label: string;
  resolutionA?: number;
  chains?: string;
  chainCount?: number;
};

type UniProtExperimentalMethodCategory = Exclude<UniProtStructure["methodCategory"], "alphafold">;

const uniprotDomainCache = new Map<string, { domains: UniProtDomain[]; summary: UniProtSummary; fetchedAt: number }>();
const UNIPROT_CACHE_TTL_MS = 1000 * 60 * 60 * 24;
const UNIPROT_PREFILL_ENABLED =
  (process.env.LABBOOK_REGISTRY_UNIPROT_PREFILL_ENABLED ?? "true").trim().toLowerCase() !== "false";
const UNIPROT_PREFILL_TIMEOUT_MS = parsePositiveInteger(process.env.LABBOOK_REGISTRY_UNIPROT_PREFILL_TIMEOUT_MS, 5000);
const UNIPROT_PREFILL_MAX_TERMS = parsePositiveInteger(process.env.LABBOOK_REGISTRY_UNIPROT_PREFILL_MAX_TERMS, 6);
const UNIPROT_SEARCH_CACHE_TTL_MS = 1000 * 60 * 60 * 6;

type UniProtSearchHit = {
  accession: string;
  proteinNames: string[];
  geneNames: string[];
  organismName: string;
  reviewed: boolean;
};

type UniProtPrefillDecision = {
  id: string | null;
  source: "encodedProteinTarget" | "encodedProtein" | "complexMember" | "inlineText" | "search" | null;
  term?: string;
  score?: number;
};

const uniprotSearchCache = new Map<string, { hits: UniProtSearchHit[]; fetchedAt: number }>();
const uniprotAccessionExistsCache = new Map<string, { exists: boolean; fetchedAt: number }>();
const UNIPROT_ACCESSION_EXISTS_CACHE_TTL_MS = 1000 * 60 * 60 * 24;

const UNIPROT_STOP_TERMS = new Set([
  "PROTEIN",
  "PREPARATION",
  "PLASMID",
  "VECTOR",
  "CONSTRUCT",
  "INSERT",
  "HUMAN",
  "MOUSE",
  "UNKNOWN",
  "SAMPLE",
  "RNA",
  "POLYMERASE",
  "COMPLEX",
  "PURIFICATION",
  "TAG",
  "HIS",
  "HIS6",
  "NHIS6",
  "MBP",
  "GST",
  "TEV",
  "FLAG",
  "STREP",
  "STREPTAG",
  "TWINSTREP",
  "SUMO",
  "TRX",
  "UBIQUITINLIKE",
  "NTERM",
  "CTERM",
  "NOTION",
  "ID",
  "DEMO",
  "TEST",
  "DELETE",
  "ME"
]);

function asObjectArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => asObjectRecord(item))
    .filter((item): item is Record<string, unknown> => Boolean(item));
}

function uniqueStrings(values: string[]) {
  return Array.from(new Set(values.filter(Boolean)));
}

function normalizePdbMethodCategory(value: string): UniProtExperimentalMethodCategory {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return "other" as const;
  if (normalized === "em" || normalized.includes("cryo")) return "cryo-em" as const;
  if (normalized.includes("x-ray")) return "x-ray" as const;
  if (normalized.includes("nmr")) return "nmr" as const;
  if (normalized.includes("model")) return "model" as const;
  return "other" as const;
}

function structureCategoryRank(value: UniProtStructure["methodCategory"]) {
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

function structureCategoryLabel(value: UniProtStructure["methodCategory"]) {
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

function normalizeUniProtAccession(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const raw = value.trim().toUpperCase();
  if (!raw) return null;
  const fromUrl = raw.match(/(?:UNIPROTKB|UNIPROT)\/([A-Z0-9]{6,10})(?:-\d+)?/);
  const fromRaw = raw.match(/(?:^|\b)([A-Z0-9]{6,10})(?:-\d+)?(?:\b|$)/);
  const candidate = fromUrl?.[1] ?? fromRaw?.[1] ?? "";
  if (!candidate) return null;
  const classic = /^(?:[OPQ][0-9][A-Z0-9]{3}[0-9]|[A-NR-Z][0-9][A-Z0-9]{3}[0-9])$/;
  const extended = /^[A-NR-Z][0-9][A-Z0-9]{3}[0-9][A-Z0-9]{3}[0-9]$/;
  if (!classic.test(candidate) && !extended.test(candidate)) return null;
  return candidate;
}

function extractExplicitUniProtIdsFromText(value: unknown): string[] {
  if (typeof value !== "string") return [];
  const upper = value.toUpperCase();
  const ids: string[] = [];
  const patterns = [
    /UNIPROT(?:KB)?(?:\s+(?:ID|ACCESSION))?\s*[:=#-]?\s*([A-Z0-9]{6,10})(?:-\d+)?/g,
    /UNIPROTKB\/([A-Z0-9]{6,10})(?:-\d+)?/g,
    /UNIPROT\.ORG\/UNIPROTKB\/([A-Z0-9]{6,10})(?:-\d+)?/g
  ];
  for (const pattern of patterns) {
    for (const match of upper.matchAll(pattern)) {
      const normalized = normalizeUniProtAccession(match[1]);
      if (normalized) ids.push(normalized);
    }
  }
  return uniqueStrings(ids);
}

function inferSpeciesConstraint(text: string): string | null {
  const normalized = text.toLowerCase();
  if (
    /\bhuman\b|\bhomo sapiens\b|\bhek293\b|\bu2os\b|\bhela\b|\b293t\b|\bhs[a-z0-9]/.test(
      normalized
    )
  ) {
    return "organism_id:9606";
  }
  if (/\bmouse\b|\bmus musculus\b|\bmef\b|\bc2c12\b|\bmm[a-z0-9]/.test(normalized)) {
    return "organism_id:10090";
  }
  if (/\be\.?\s*coli\b|\bescherichia coli\b|\bbl21\b|\bdh5a\b/.test(normalized)) {
    return "organism_id:562";
  }
  if (/\byeast\b|\bsaccharomyces cerevisiae\b/.test(normalized)) {
    return "organism_id:559292";
  }
  return null;
}

function sanitizeUniProtSearchTerm(value: string): string {
  return value
    .replace(/\([^)]*\)/g, " ")
    .replace(/[|/]+/g, " ")
    .replace(/[^a-zA-Z0-9-_\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLikelyUniProtSearchToken(token: string) {
  if (!token) return false;
  if (/^([A-Z0-9])\1+$/.test(token)) return false;
  if (/^[0-9]+$/.test(token)) return false;
  if (/^[A-F0-9]{4,10}$/.test(token) && /[0-9]/.test(token)) return false;
  if (/^[A-Z]{1,2}[0-9]{2,4}$/.test(token)) return false;
  const letterCount = (token.match(/[A-Z]/g) ?? []).length;
  const digitCount = (token.match(/[0-9]/g) ?? []).length;
  if (letterCount < 2) return false;
  if (digitCount > Math.max(4, letterCount + 1)) return false;
  return true;
}

function pushSearchTerm(collector: string[], value: unknown) {
  if (typeof value !== "string") return;
  const cleaned = sanitizeUniProtSearchTerm(value);
  if (!cleaned) return;
  if (cleaned.length > 80) return;
  const compact = cleaned.replace(/\s+/g, "");
  const cleanedUpper = cleaned.toUpperCase();
  if (isLikelyUniProtSearchToken(compact.toUpperCase()) && !UNIPROT_STOP_TERMS.has(cleanedUpper)) {
    collector.push(cleaned);
  }
  for (const token of cleaned.split(/[\s_-]+/)) {
    const normalized = token.trim().toUpperCase();
    if (normalized.length < 3 || normalized.length > 24) continue;
    if (UNIPROT_STOP_TERMS.has(normalized)) continue;
    if (!isLikelyUniProtSearchToken(normalized)) continue;
    collector.push(normalized);
  }
}

function pushNameDerivedSearchTerms(collector: string[], value: unknown) {
  if (typeof value !== "string") return;
  const cleaned = sanitizeUniProtSearchTerm(value);
  if (!cleaned) return;

  for (const segment of cleaned.split(/[+,/]/g)) {
    let normalized = segment
      .replace(/\b(?:N?HIS\d*|HIS\d*|MBP|GST|TEV|FLAG|HA|STREP(?:TAG)?|TWINSTREP|SUMO|TRX)\b/gi, " ")
      .replace(/\b(?:HUMAN|MOUSE|YEAST|ECOLI|SAPIENS)\b/gi, " ")
      .replace(/\b\d{1,4}\b/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!normalized) continue;

    pushSearchTerm(collector, normalized);

    const compact = normalized.replace(/\s+/g, "");
    if (compact.length >= 3 && compact.length <= 24 && isLikelyUniProtSearchToken(compact.toUpperCase())) {
      pushSearchTerm(collector, compact);
    }
  }
}

function extractProteinNamesFromUniProtDescription(value: unknown): string[] {
  const record = asObjectRecord(value);
  if (!record) return [];
  const names: string[] = [];
  const recommendedName = asObjectRecord(record.recommendedName);
  const recommendedFull = asObjectRecord(recommendedName?.fullName);
  if (typeof recommendedFull?.value === "string") names.push(recommendedFull.value);
  const alternatives = Array.isArray(record.alternativeNames) ? record.alternativeNames : [];
  for (const alt of alternatives) {
    const altRecord = asObjectRecord(alt);
    const fullName = asObjectRecord(altRecord?.fullName);
    if (typeof fullName?.value === "string") names.push(fullName.value);
  }
  const submissions = Array.isArray(record.submissionNames) ? record.submissionNames : [];
  for (const submission of submissions) {
    const subRecord = asObjectRecord(submission);
    const fullName = asObjectRecord(subRecord?.fullName);
    if (typeof fullName?.value === "string") names.push(fullName.value);
  }
  return uniqueStrings(names.map((name) => name.trim()).filter(Boolean));
}

function extractGeneNamesFromUniProtResult(value: unknown): string[] {
  const genes = Array.isArray(value) ? value : [];
  const names: string[] = [];
  for (const gene of genes) {
    const record = asObjectRecord(gene);
    const primary = asObjectRecord(record?.geneName);
    if (typeof primary?.value === "string") names.push(primary.value);
    const synonyms = Array.isArray(record?.synonyms) ? record?.synonyms : [];
    for (const synonym of synonyms) {
      const syn = asObjectRecord(synonym);
      if (typeof syn?.value === "string") names.push(syn.value);
    }
  }
  return uniqueStrings(names.map((name) => name.trim().toUpperCase()).filter(Boolean));
}

async function searchUniProtHits(term: string, speciesConstraint: string | null): Promise<UniProtSearchHit[]> {
  const cleaned = term.trim();
  if (!cleaned) return [];
  const cacheKey = `${cleaned.toUpperCase()}|${speciesConstraint ?? "-"}`;
  const now = Date.now();
  const cached = uniprotSearchCache.get(cacheKey);
  if (cached && now - cached.fetchedAt < UNIPROT_SEARCH_CACHE_TTL_MS) {
    return cached.hits;
  }

  const quotedTerm = cleaned.includes(" ") ? `"${cleaned.replace(/"/g, "")}"` : cleaned;
  const query = [quotedTerm, "reviewed:true", speciesConstraint].filter(Boolean).join(" AND ");
  const url = `https://rest.uniprot.org/uniprotkb/search?format=json&size=8&fields=accession,protein_name,gene_names,organism_name,reviewed&query=${encodeURIComponent(
    query
  )}`;

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UNIPROT_PREFILL_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      return [];
    }
    const payload: unknown = await response.json();
    const rows =
      payload && typeof payload === "object" && Array.isArray((payload as { results?: unknown[] }).results)
        ? ((payload as { results: unknown[] }).results ?? [])
        : [];
    const hits = rows
      .map((row) => {
        const record = asObjectRecord(row);
        if (!record) return null;
        const accession = normalizeUniProtAccession(record.primaryAccession);
        if (!accession) return null;
        const proteinNames = extractProteinNamesFromUniProtDescription(record.proteinDescription);
        const geneNames = extractGeneNamesFromUniProtResult(record.genes);
        const organism = asObjectRecord(record.organism);
        const organismName =
          typeof organism?.scientificName === "string"
            ? organism.scientificName
            : typeof organism?.commonName === "string"
              ? organism.commonName
              : "";
        const entryType = typeof record.entryType === "string" ? record.entryType.toLowerCase() : "";
        return {
          accession,
          proteinNames,
          geneNames,
          organismName,
          reviewed: entryType.includes("reviewed")
        } as UniProtSearchHit;
      })
      .filter((hit): hit is UniProtSearchHit => Boolean(hit));
    uniprotSearchCache.set(cacheKey, { hits, fetchedAt: now });
    return hits;
  } catch {
    return [];
  } finally {
    clearTimeout(timeout);
  }
}

async function uniProtAccessionExists(accession: string): Promise<boolean> {
  const normalized = normalizeUniProtAccession(accession);
  if (!normalized) return false;
  const now = Date.now();
  const cached = uniprotAccessionExistsCache.get(normalized);
  if (cached && now - cached.fetchedAt < UNIPROT_ACCESSION_EXISTS_CACHE_TTL_MS) {
    return cached.exists;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UNIPROT_PREFILL_TIMEOUT_MS);
  try {
    const response = await fetch(`https://rest.uniprot.org/uniprotkb/${normalized}.json`, { signal: controller.signal });
    const exists = response.ok;
    uniprotAccessionExistsCache.set(normalized, { exists, fetchedAt: now });
    return exists;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function scoreUniProtHit(
  hit: UniProtSearchHit,
  term: string,
  speciesConstraint: string | null,
  options?: { preferHumanYeast?: boolean }
) {
  const termUpper = term.trim().toUpperCase();
  const termLower = term.trim().toLowerCase();
  const organism = hit.organismName.toLowerCase();
  const isHuman = organism.includes("homo sapiens") || organism.includes("human");
  const isYeast = organism.includes("saccharomyces cerevisiae") || organism.includes("yeast");
  const isMouse = organism.includes("mus musculus") || organism.includes("mouse");
  const isEcoli = organism.includes("escherichia coli") || organism.includes("e. coli");
  let score = 0;
  if (hit.reviewed) score += 5;
  if (hit.accession === termUpper) score += 60;
  if (hit.geneNames.includes(termUpper)) score += 28;
  if (hit.geneNames.some((gene) => gene.includes(termUpper) || termUpper.includes(gene))) score += 12;
  if (hit.proteinNames.some((name) => name.toLowerCase() === termLower)) score += 16;
  if (hit.proteinNames.some((name) => name.toLowerCase().includes(termLower))) score += 8;
  if (speciesConstraint) {
    if (speciesConstraint === "organism_id:9606" && isHuman) {
      score += 10;
    }
    if (speciesConstraint === "organism_id:10090" && isMouse) {
      score += 10;
    }
    if (speciesConstraint === "organism_id:562" && isEcoli) {
      score += 10;
    }
    if (speciesConstraint === "organism_id:559292" && isYeast) {
      score += 10;
    }
  } else if (options?.preferHumanYeast) {
    // Lab preference fallback for ambiguous records without explicit species metadata.
    if (isHuman) score += 8;
    else if (isYeast) score += 6;
    else if (isMouse) score += 2;
    else if (isEcoli) score += 1;
  }
  return score;
}

async function inferRegistryUniProtPrefill(input: {
  name: string;
  kind: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
}): Promise<UniProtPrefillDecision> {
  if (!UNIPROT_PREFILL_ENABLED) return { id: null, source: null };
  const metadata = input.metadata ?? null;
  const existing = normalizeUniProtAccession(metadata?.uniprotId);
  if (existing) return { id: null, source: null };
  const normalizedKind = input.kind.trim().toLowerCase();
  const relaxedKind = normalizedKind === "plasmid" || normalizedKind === "protein preparation";

  const encodedProteins = asObjectArray(metadata?.encodedProteins);
  if (normalizedKind === "plasmid") {
    const targetCount = encodedProteins.filter((protein) => protein.isTarget === true).length;
    if (targetCount > 1) {
      // Multi-CDS plasmids should resolve to per-protein UniProt IDs instead of one global accession.
      return { id: null, source: null };
    }
  }
  const encodedTargetIds = uniqueStrings(
    encodedProteins
      .filter((protein) => protein.isTarget === true)
      .map((protein) => normalizeUniProtAccession(protein.uniprotId))
      .filter((id): id is string => Boolean(id))
  );
  if (encodedTargetIds.length === 1) {
    return { id: encodedTargetIds[0], source: "encodedProteinTarget" };
  }

  const encodedProteinIds = uniqueStrings(
    encodedProteins
      .map((protein) => normalizeUniProtAccession(protein.uniprotId))
      .filter((id): id is string => Boolean(id))
  );
  if (encodedProteinIds.length === 1) {
    return { id: encodedProteinIds[0], source: "encodedProtein" };
  }

  const complexMemberIds = uniqueStrings(
    asObjectArray(metadata?.complexMembers)
      .map((member) => normalizeUniProtAccession(member.uniprotId))
      .filter((id): id is string => Boolean(id))
  );
  if (complexMemberIds.length === 1) {
    return { id: complexMemberIds[0], source: "complexMember" };
  }
  const inlineIds = uniqueStrings([
    ...extractExplicitUniProtIdsFromText(input.name),
    ...extractExplicitUniProtIdsFromText(input.description),
    ...extractExplicitUniProtIdsFromText(metadata?.insert),
    ...extractExplicitUniProtIdsFromText(metadata?.proteinName)
  ]);
  if (inlineIds.length > 0) {
    const validInlineIds: string[] = [];
    for (const candidate of inlineIds.slice(0, 4)) {
      if (await uniProtAccessionExists(candidate)) {
        validInlineIds.push(candidate);
      }
    }
    if (validInlineIds.length === 1) {
      return { id: validInlineIds[0], source: "inlineText" };
    }
  }

  const searchTermsRaw: string[] = [];
  pushSearchTerm(searchTermsRaw, input.name);
  pushNameDerivedSearchTerms(searchTermsRaw, input.name);
  const descriptionLooksLikeTrackingId =
    typeof input.description === "string" && /\bnotion\s*id\b/i.test(input.description);
  if (!descriptionLooksLikeTrackingId) {
    pushSearchTerm(searchTermsRaw, input.description);
  }
  pushSearchTerm(searchTermsRaw, metadata?.insert);
  pushNameDerivedSearchTerms(searchTermsRaw, metadata?.insert);
  pushSearchTerm(searchTermsRaw, metadata?.proteinName);
  pushNameDerivedSearchTerms(searchTermsRaw, metadata?.proteinName);
  pushSearchTerm(searchTermsRaw, metadata?.gene);
  for (const protein of encodedProteins) {
    pushSearchTerm(searchTermsRaw, protein.name);
    pushSearchTerm(searchTermsRaw, protein.gene);
    pushSearchTerm(searchTermsRaw, protein.product);
  }
  for (const member of asObjectArray(metadata?.complexMembers)) {
    pushSearchTerm(searchTermsRaw, member.name);
  }

  const searchTerms = uniqueStrings(
    searchTermsRaw
      .map((term) => term.trim())
      .filter((term) => term.length >= 3 && term.length <= 80)
  ).slice(0, UNIPROT_PREFILL_MAX_TERMS);
  if (searchTerms.length === 0) {
    return { id: null, source: null };
  }

  const speciesConstraint = inferSpeciesConstraint(
    [input.name, input.kind, input.description ?? "", String(metadata?.species ?? ""), String(metadata?.expressionSystem ?? "")]
      .filter(Boolean)
      .join(" ")
  );

  const searchConstraints =
    speciesConstraint != null ? [speciesConstraint] : relaxedKind ? [null, "organism_id:9606", "organism_id:559292"] : [null];
  const bestByAccession = new Map<string, { score: number; term: string }>();
  for (const term of searchTerms) {
    for (const constraint of searchConstraints) {
      const hits = await searchUniProtHits(term, constraint);
      for (const hit of hits) {
        const score = scoreUniProtHit(hit, term, constraint, { preferHumanYeast: relaxedKind });
        const previous = bestByAccession.get(hit.accession);
        if (!previous || score > previous.score) {
          bestByAccession.set(hit.accession, { score, term });
        }
      }
    }
  }

  const ranked = Array.from(bestByAccession.entries())
    .map(([accession, value]) => ({ accession, score: value.score, term: value.term }))
    .sort((a, b) => b.score - a.score);
  if (ranked.length === 0) {
    return { id: null, source: null };
  }
  const best = ranked[0];
  const second = ranked[1];
  const minScore = relaxedKind ? 28 : 52;
  const minDelta = relaxedKind ? 0 : 6;
  const confident = best.score >= minScore && (!second || best.score - second.score >= minDelta);
  if (!confident) {
    return { id: null, source: null };
  }
  return { id: best.accession, source: "search", term: best.term, score: best.score };
}

function normalizeComponentProteinName(value: unknown) {
  if (typeof value !== "string") return "";
  return sanitizeUniProtSearchTerm(value)
    .replace(/\b(?:N?HIS\d*|HIS\d*|MBP|GST|TEV|FLAG|HA|STREP(?:TAG)?|TWINSTREP|SUMO|TRX)\b/gi, " ")
    .replace(/\b(?:HUMAN|MOUSE|YEAST|ECOLI|SAPIENS)\b/gi, " ")
    .replace(/\b(?:CODON|OPTIMIZED|DEAD|DEAA)\b/gi, " ")
    .replace(/\b\d{1,4}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokenizeProteinName(value: unknown) {
  if (typeof value !== "string") return [];
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, " ")
    .split(/[^a-z0-9]+/)
    .map((token) => token.trim())
    .filter(Boolean);
}

function isTagOnlyProteinName(value: unknown) {
  const tokens = tokenizeProteinName(value);
  if (tokens.length === 0) return true;
  const genericTokens = new Set(["protein", "prep", "preparation", "construct", "target", "insert", "fusion"]);
  return tokens.every((token) => {
    if (genericTokens.has(token)) return true;
    if (/^(?:n|c)?his\d*$/.test(token)) return true;
    return /^(?:mbp|gst|sumo|flag|strep|streptag|twinstrep|tev|myc|v5|avitag|trx)$/.test(token);
  });
}

function pickPreferredProteinName(candidates: unknown[], fallbacks: unknown[] = []) {
  const collect = (values: unknown[]) =>
    values
      .filter((value): value is string => typeof value === "string")
      .map((value) => value.trim())
      .filter(Boolean);

  const primary = collect(candidates);
  const secondary = collect(fallbacks);
  const normalizedPrimary = primary.map((value) => normalizeComponentProteinName(value)).filter(Boolean);
  const normalizedSecondary = secondary.map((value) => normalizeComponentProteinName(value)).filter(Boolean);

  for (const value of [...primary, ...secondary, ...normalizedPrimary, ...normalizedSecondary]) {
    if (!isTagOnlyProteinName(value)) return value;
  }

  return primary[0] || secondary[0] || normalizedPrimary[0] || normalizedSecondary[0] || "";
}

function splitEncodedProteinsMetadata(metadata: Record<string, unknown>) {
  const next = { ...metadata };
  const encodedProteins = Array.isArray(next.encodedProteins) ? next.encodedProteins : undefined;
  if (encodedProteins) {
    delete next.encodedProteins;
  }
  return { metadataForValidation: next, encodedProteins };
}

async function enrichEncodedProteinsWithUniProtIds(input: {
  itemName: string;
  kind: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
}) {
  const metadata = input.metadata && typeof input.metadata === "object" ? { ...input.metadata } : null;
  if (!metadata) {
    return { metadata: input.metadata, changed: false };
  }
  const encodedProteinsRaw = Array.isArray(metadata.encodedProteins) ? metadata.encodedProteins : [];
  if (encodedProteinsRaw.length === 0) {
    return { metadata, changed: false };
  }

  const encodedProteins = encodedProteinsRaw.map((protein) =>
    protein && typeof protein === "object" ? { ...(protein as Record<string, unknown>) } : (protein as Record<string, unknown>)
  );
  const hasExplicitTargets = encodedProteins.some((protein) => protein?.isTarget === true);
  const changedIds: string[] = [];

  for (let index = 0; index < encodedProteins.length; index += 1) {
    const protein = encodedProteins[index];
    if (!protein || typeof protein !== "object") continue;
    const shouldTreatAsTarget = hasExplicitTargets ? protein.isTarget === true : true;
    const preferredName = pickPreferredProteinName(
      [protein.gene, protein.product, protein.name],
      [input.itemName]
    );
    if (preferredName && protein.name !== preferredName) {
      protein.name = preferredName;
    }
    if (!shouldTreatAsTarget) continue;

    const existing = normalizeUniProtAccession(protein.uniprotId);
    if (existing) {
      if (protein.uniprotId !== existing) {
        protein.uniprotId = existing;
      }
      changedIds.push(existing);
      continue;
    }

    const rawCandidates = uniqueStrings(
      [
        protein.gene,
        protein.product,
        protein.name,
        normalizeComponentProteinName(protein.name),
        normalizeComponentProteinName(protein.gene),
        normalizeComponentProteinName(protein.product)
      ]
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean)
    );
    let inferred: string | null = null;
    for (const candidate of rawCandidates) {
      const decision = await inferRegistryUniProtPrefill({
        name: candidate,
        kind: "Protein",
        description: input.description,
        metadata: {
          ...(metadata as Record<string, unknown>),
          encodedProteins: [{ ...protein, isTarget: true }],
          uniprotId: undefined,
          complexMembers: undefined,
          insert: candidate,
          proteinName: candidate,
          gene: candidate
        }
      });
      if (decision.id) {
        inferred = decision.id;
        break;
      }
    }
    if (!inferred) continue;
    protein.uniprotId = inferred;
    changedIds.push(inferred);
  }

  metadata.encodedProteins = encodedProteins;
  const normalizedKind = input.kind.trim().toLowerCase();
  const targetProteins = encodedProteins.filter(
    (protein) => protein && typeof protein === "object" && (hasExplicitTargets ? protein.isTarget === true : true)
  );
  const primaryTarget =
    targetProteins
      .slice()
      .sort(
        (left, right) =>
          (Number((right as Record<string, unknown>).sequenceLength) || 0) -
          (Number((left as Record<string, unknown>).sequenceLength) || 0)
      )[0] ?? null;
  const preferredPrimaryName = pickPreferredProteinName(
    primaryTarget && typeof primaryTarget === "object"
      ? [primaryTarget.gene, primaryTarget.product, primaryTarget.name]
      : [],
    [input.itemName]
  );
  if (preferredPrimaryName) {
    if (typeof metadata.insert !== "string" || isTagOnlyProteinName(metadata.insert)) {
      metadata.insert = preferredPrimaryName;
    }
    if (typeof metadata.proteinName !== "string" || isTagOnlyProteinName(metadata.proteinName)) {
      metadata.proteinName = preferredPrimaryName;
    }
  }
  const targetMembers = targetProteins
    .map((protein) => {
      const uniprotId = normalizeUniProtAccession((protein as Record<string, unknown>).uniprotId);
      if (!uniprotId) return null;
      const nameSource =
        (protein as Record<string, unknown>).gene ??
        (protein as Record<string, unknown>).product ??
        (protein as Record<string, unknown>).name ??
        input.itemName;
      const name = normalizeComponentProteinName(nameSource) || String(nameSource ?? "Subunit").trim();
      return {
        name,
        uniprotId,
        stoichiometry: 1
      };
    })
    .filter((member): member is { name: string; uniprotId: string; stoichiometry: number } => Boolean(member));

  if (targetMembers.length >= 2) {
    metadata.complexMembers = targetMembers;
    if (normalizedKind === "plasmid" && typeof metadata.uniprotId === "string" && metadata.uniprotId.trim()) {
      delete metadata.uniprotId;
    }
  }

  return { metadata, changed: changedIds.length > 0 };
}

type RegistryUniProtBackfillRow = {
  id: number;
  name: string;
  kind: string;
  description: string | null;
  metadata_json: string | null;
  created_by: number | null;
};

type RegistryUniProtBackfillOptions = {
  limit?: number;
  ownerUserId?: number | null;
  dryRun?: boolean;
};

async function backfillRegistryUniProtIds(db: Db, options: RegistryUniProtBackfillOptions = {}) {
  const limit = Math.max(1, Math.min(options.limit ?? 500, 5000));
  const ownerUserId = typeof options.ownerUserId === "number" && options.ownerUserId > 0 ? options.ownerUserId : null;
  const whereParts = [
    "metadata_json IS NOT NULL",
    "(json_extract(metadata_json, '$.uniprotId') IS NULL OR TRIM(COALESCE(json_extract(metadata_json, '$.uniprotId'), '')) = '')"
  ];
  const params: Array<number> = [];
  if (ownerUserId != null) {
    whereParts.push("created_by = ?");
    params.push(ownerUserId);
  }
  params.push(limit);

  const rows = await db.all<RegistryUniProtBackfillRow[]>(
    `SELECT id, name, kind, description, metadata_json, created_by
     FROM registry_items
     WHERE ${whereParts.join(" AND ")}
     ORDER BY id ASC
     LIMIT ?`,
    ...params
  );

  const summary = {
    scanned: rows.length,
    updated: 0,
    skippedNoMetadata: 0,
    skippedNoInference: 0,
    failed: 0,
    dryRun: Boolean(options.dryRun),
    updates: [] as Array<{
      id: number;
      name: string;
      kind: string;
      inferredUniProtId: string;
      source: string | null;
      term: string | null;
      score: number | null;
    }>
  };

  for (const row of rows) {
    try {
      const metadataRaw = row.metadata_json ? safeParseJson(row.metadata_json) : null;
      const metadata = metadataRaw && typeof metadataRaw === "object" && !Array.isArray(metadataRaw)
        ? (metadataRaw as Record<string, unknown>)
        : null;
      if (!metadata) {
        summary.skippedNoMetadata += 1;
        continue;
      }

      const decision = await inferRegistryUniProtPrefill({
        name: row.name,
        kind: row.kind,
        description: row.description ?? null,
        metadata
      });
      if (!decision.id) {
        summary.skippedNoInference += 1;
        continue;
      }

      const nextMetadata = {
        ...metadata,
        uniprotId: decision.id
      };
      if (!options.dryRun) {
        await db.run("UPDATE registry_items SET metadata_json = ? WHERE id = ?", JSON.stringify(nextMetadata), row.id);
      }
      summary.updated += 1;
      summary.updates.push({
        id: row.id,
        name: row.name,
        kind: row.kind,
        inferredUniProtId: decision.id,
        source: decision.source ?? null,
        term: decision.term ?? null,
        score: decision.score ?? null
      });
    } catch {
      summary.failed += 1;
    }
  }

  return summary;
}

async function fetchUniProtDomains(uniprotId: string) {
  const now = Date.now();
  const cached = uniprotDomainCache.get(uniprotId);
  if (cached && now - cached.fetchedAt < UNIPROT_CACHE_TTL_MS) {
    return { domains: cached.domains, summary: cached.summary };
  }

  const url = `https://rest.uniprot.org/uniprotkb/${encodeURIComponent(uniprotId)}.json`;
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`UniProt request failed (${response.status})`);
  }
  const data: unknown = await response.json();
  const sequence =
    data && typeof data === "object" && "sequence" in data
      ? (data as { sequence?: { length?: unknown; molWeight?: unknown } }).sequence
      : undefined;
  const lengthAa = Number(sequence?.length);
  const molecularWeightDa = Number(sequence?.molWeight);
  const sequenceAA =
    sequence && typeof sequence === "object" && "value" in sequence
      ? String((sequence as { value?: unknown }).value ?? "").replace(/\s+/g, "").toUpperCase()
      : "";
  const entryName =
    data && typeof data === "object" && "uniProtkbId" in data ? String((data as { uniProtkbId?: unknown }).uniProtkbId ?? "") : "";
  const proteinName =
    data && typeof data === "object" && "proteinDescription" in data
      ? String(
          (data as {
            proteinDescription?: {
              recommendedName?: { fullName?: { value?: unknown } };
            };
          }).proteinDescription?.recommendedName?.fullName?.value ?? ""
        )
      : "";
  const crossReferences =
    data && typeof data === "object" && "uniProtKBCrossReferences" in data
      ? ((data as { uniProtKBCrossReferences?: unknown }).uniProtKBCrossReferences as unknown)
      : [];
  const pdbRefs = Array.isArray(crossReferences)
    ? crossReferences.filter((ref) => {
        const record = asObjectRecord(ref);
        return record?.database === "PDB";
      })
    : [];
  const pdbCandidates = pdbRefs
    .map((ref): {
      id: string;
      method: string;
      methodCategory: UniProtExperimentalMethodCategory;
      chains: string;
      chainCount: number;
      resolution: number;
    } | null => {
      const record = asObjectRecord(ref);
      if (!record || typeof record.id !== "string") return null;
      const properties = Array.isArray(record.properties) ? record.properties : [];
      const propertyMap = new Map<string, string>();
      for (const prop of properties) {
        const propertyRecord = asObjectRecord(prop);
        const key = typeof propertyRecord?.key === "string" ? propertyRecord.key.trim() : "";
        const value = typeof propertyRecord?.value === "string" ? propertyRecord.value.trim() : "";
        if (!key) continue;
        propertyMap.set(key, value);
      }
      const chains = propertyMap.get("Chains") ?? "";
      const method = propertyMap.get("Method") ?? "";
      const resolutionText = propertyMap.get("Resolution") ?? "";
      const resolutionMatch = resolutionText.match(/([0-9]+(?:\.[0-9]+)?)\s*A/i);
      const resolution = resolutionMatch ? Number(resolutionMatch[1]) : Number.NaN;
      const chainGroupMatches = Array.from(chains.matchAll(/([A-Za-z0-9](?:\/[A-Za-z0-9])*)\s*=/g));
      const chainCount = chainGroupMatches.reduce((count, match) => {
        const group = (match[1] ?? "").trim();
        if (!group) return count;
        const segments = group
          .split("/")
          .map((segment) => segment.trim())
          .filter(Boolean);
        return count + segments.length;
      }, 0);
      return {
        id: record.id.trim().toUpperCase(),
        method,
        methodCategory: normalizePdbMethodCategory(method),
        chains,
        chainCount,
        resolution: Number.isFinite(resolution) ? resolution : Number.POSITIVE_INFINITY
      };
    })
    .filter(
      (
        candidate
      ): candidate is {
        id: string;
        method: string;
        methodCategory: UniProtExperimentalMethodCategory;
        chains: string;
        chainCount: number;
        resolution: number;
      } => candidate !== null
    );
  const preferredPdb = pdbCandidates
    .slice()
    .sort((left, right) => {
      if (right.chainCount !== left.chainCount) return right.chainCount - left.chainCount;
      return left.resolution - right.resolution;
    })[0] ?? null;
  const structures: UniProtStructure[] = [
    {
      key: `alphafold:${uniprotId}`,
      source: "alphafold",
      id: uniprotId,
      method: "AlphaFold",
      methodCategory: "alphafold",
      label: "AlphaFold"
    },
    ...pdbCandidates
      .slice()
      .sort((left, right) => {
        const categoryDelta = structureCategoryRank(left.methodCategory) - structureCategoryRank(right.methodCategory);
        if (categoryDelta !== 0) return categoryDelta;
        if (right.chainCount !== left.chainCount) return right.chainCount - left.chainCount;
        if (left.resolution !== right.resolution) return left.resolution - right.resolution;
        return left.id.localeCompare(right.id);
      })
      .map(
        (candidate) =>
          ({
            key: `pdb:${candidate.id}`,
            source: "pdb",
            id: candidate.id,
            method: candidate.method || structureCategoryLabel(candidate.methodCategory),
            methodCategory: candidate.methodCategory,
            label: structureCategoryLabel(candidate.methodCategory),
            resolutionA: Number.isFinite(candidate.resolution) ? candidate.resolution : undefined,
            chains: candidate.chains || undefined,
            chainCount: Number.isFinite(candidate.chainCount) ? candidate.chainCount : undefined
          }) satisfies UniProtStructure
      )
  ];
  const comments =
    data && typeof data === "object" && "comments" in data
      ? ((data as { comments?: unknown }).comments as unknown)
      : [];
  const oligomericState =
    Array.isArray(comments)
      ? comments
          .map((comment) => asObjectRecord(comment))
          .find((comment) => comment?.commentType === "SUBUNIT")
      : null;
  const oligomericStateText = oligomericState
    ? [
        ...(Array.isArray(oligomericState.texts)
          ? oligomericState.texts
              .map((text) => asObjectRecord(text))
              .map((text) => (typeof text?.value === "string" ? text.value.trim() : ""))
          : []),
        ...(Array.isArray(oligomericState.subcellularLocations)
          ? oligomericState.subcellularLocations
              .map((location) => asObjectRecord(location))
              .map((location) => {
                const nestedLocation = asObjectRecord(location?.location);
                return typeof nestedLocation?.value === "string" ? nestedLocation.value.trim() : "";
              })
          : [])
      ]
          .find((value) => Boolean(value)) ?? ""
    : "";
  const functionComment =
    Array.isArray(comments)
      ? comments
          .map((comment) => asObjectRecord(comment))
          .find((comment) => comment?.commentType === "FUNCTION")
      : null;
  const functionSummary = functionComment
    ? (Array.isArray(functionComment.texts)
        ? functionComment.texts
            .map((text) => asObjectRecord(text))
            .map((text) => (typeof text?.value === "string" ? text.value.trim() : ""))
        : []
      ).find((value) => Boolean(value)) ?? ""
    : "";
  const featureSource =
    data && typeof data === "object" && "features" in data
      ? (data as { features?: unknown }).features
      : [];
  const features = Array.isArray(featureSource) ? featureSource : [];
  const allowedTypes = new Set([
    "Domain",
    "Region",
    "Repeat",
    "Motif",
    "Coiled coil",
    "Topological domain"
  ]);

  const domains = features
    .filter((feature: any) => allowedTypes.has(feature.type))
    .map((feature: any, idx: number) => {
      const start = Number(feature.location?.start?.value ?? feature.location?.start?.value);
      const end = Number(feature.location?.end?.value ?? feature.location?.end?.value);
      if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
      const name = feature.description ?? feature.type ?? `Domain ${idx + 1}`;
      return {
        id: feature.featureId ?? `${uniprotId.toLowerCase()}-${idx + 1}`,
        name,
        start,
        end,
        description: feature.description ?? feature.type,
        status: feature.type
      } as UniProtDomain;
    })
    .filter(Boolean) as UniProtDomain[];

  const summary: UniProtSummary = {
    lengthAa: Number.isFinite(lengthAa) ? lengthAa : undefined,
    molecularWeightDa: Number.isFinite(molecularWeightDa) ? molecularWeightDa : undefined,
    entryName: entryName || undefined,
    proteinName: proteinName || undefined,
    functionSummary: functionSummary || undefined,
    sequenceAA: sequenceAA || undefined,
    preferredPdbId: preferredPdb?.id || undefined,
    preferredPdbChains: preferredPdb?.chains || undefined,
    preferredPdbChainCount: preferredPdb && Number.isFinite(preferredPdb.chainCount) ? preferredPdb.chainCount : undefined,
    oligomericState: oligomericStateText || undefined,
    structures
  };

  uniprotDomainCache.set(uniprotId, { domains, summary, fetchedAt: now });
  return { domains, summary };
}

const uploadDir = resolvedUploadsDir;
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

const MAX_UPLOAD_FILE_SIZE_BYTES = parsePositiveInteger(process.env.LABBOOK_MAX_UPLOAD_FILE_SIZE_BYTES, 1024 * 1024 * 1024);
const MAX_UPLOAD_FILE_SIZE_MB = Math.round(MAX_UPLOAD_FILE_SIZE_BYTES / (1024 * 1024));
const ENTRY_IMPORT_MAX_FILE_SIZE_BYTES = MAX_UPLOAD_FILE_SIZE_BYTES;
const ENTRY_IMPORT_MAX_IMAGE_COUNT = 50;
const ENTRY_IMPORT_MAX_TEXT_CHARS = 250_000;
const ENTRY_IMPORT_JOB_TTL_MS = 1000 * 60 * 30;
const AGENT_FILE_UPLOAD_MAX_BYTES = MAX_UPLOAD_FILE_SIZE_BYTES;

type EntryImportFileStage =
  | "queued"
  | "extracting"
  | "creating_entry"
  | "attaching_assets"
  | "completed"
  | "failed";
type EntryImportJobStatus = "queued" | "running" | "completed" | "failed";
type EntryImportWarning = { code: string; message: string };
type EntryImportJobFile = {
  fileName: string;
  sizeBytes: number;
  stage: EntryImportFileStage;
  message: string | null;
  entryId: number | null;
  warnings: EntryImportWarning[];
  extractedImages: number;
  startedAt: string | null;
  finishedAt: string | null;
};
type EntryImportJobSnapshot = {
  id: string;
  status: EntryImportJobStatus;
  message: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  project: string | null;
  totalFiles: number;
  completedFiles: number;
  failedFiles: number;
  files: EntryImportJobFile[];
};
type EntryImportJobInternal = EntryImportJobSnapshot & {
  user: AuthUser;
  options: {
    project: string | null;
    includeImages: boolean;
    includeOriginalPdfAttachment: boolean;
    runOcrFallback: boolean;
  };
  sourceFiles: Array<{
    originalName: string;
    storedName: string;
    mimeType: string;
    sizeBytes: number;
    relativeDir: string | null;
  }>;
};

const entryImportJobs = new Map<string, EntryImportJobInternal>();

function sanitizeUploadBaseName(fileName: string, fallback = "file") {
  const ext = path.extname(fileName);
  const rawBase = path.basename(fileName, ext);
  const safeBase = rawBase.replace(/[^a-zA-Z0-9-_]/g, "").trim();
  return safeBase || fallback;
}

function normalizeUploadedOriginalName(fileName: string) {
  const normalized = fileName.normalize("NFC");
  try {
    const decoded = Buffer.from(normalized, "latin1").toString("utf8").normalize("NFC");
    if (!decoded || decoded.includes("\uFFFD")) return normalized;
    // Multer/browser filename mojibake commonly shows up as sequences like "Ã" or "Î".
    if (/[ÃÂÎÏÐÑ]/.test(normalized)) {
      return decoded;
    }
    return normalized;
  } catch {
    return normalized;
  }
}

function buildStoredUploadFilename(originalName: string, fallbackExt = ".bin") {
  const ext = (path.extname(originalName) || fallbackExt).toLowerCase();
  const safeBase = sanitizeUploadBaseName(originalName);
  return `${Date.now()}-${safeBase}${ext}`;
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    cb(null, uploadDir);
  },
  filename: (_req, file, cb) => {
    file.originalname = normalizeUploadedOriginalName(file.originalname);
    cb(null, buildStoredUploadFilename(file.originalname, ".png"));
  }
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_UPLOAD_FILE_SIZE_BYTES
  }
});
const agentWorkspaceUpload = multer({
  storage,
  limits: {
    fileSize: AGENT_FILE_UPLOAD_MAX_BYTES
  }
});
const importUpload = multer({
  storage,
  limits: {
    fileSize: ENTRY_IMPORT_MAX_FILE_SIZE_BYTES
  }
});
const registryImportUpload = multer({
  storage,
  limits: {
    files: 201,
    fileSize: ENTRY_IMPORT_MAX_FILE_SIZE_BYTES
  }
});
const curatedInteractionUpload = multer({
  storage,
  limits: {
    files: 500,
    fileSize: MAX_UPLOAD_FILE_SIZE_BYTES
  }
});

app.use("/uploads", express.static(uploadDir));

type CuratedInteractionSetRow = {
  id: number;
  target_registry_id: number;
  target_uniprot_id: string | null;
  label: string | null;
  notes: string | null;
  source_name: string;
  source_type: string;
  storage_dir: string;
  job_request_path: string | null;
  metadata_json: string | null;
  created_by: number;
  created_at: string;
  updated_at: string;
  creator_name?: string | null;
};

type CuratedInteractionModelRow = {
  id: number;
  set_id: number;
  model_key: string;
  model_index: number;
  display_rank: number | null;
  display_label: string;
  structure_format: string;
  structure_path: string;
  summary_confidences_path: string;
  full_data_path: string;
  metadata_json: string | null;
  ranking_score: number | null;
  ptm: number | null;
  iptm: number | null;
  mean_plddt: number | null;
  mean_pae: number | null;
  fraction_disordered: number | null;
  has_clash: number | null;
  num_recycles: number | null;
  created_at: string;
};

function normalizeRelativeUploadPaths(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((entry) => (typeof entry === "string" ? entry : "")).map((entry) => entry.replace(/\\/g, "/"));
  }
  if (typeof value === "string") {
    return [value.replace(/\\/g, "/")];
  }
  return [] as string[];
}

function buildCuratedInteractionSetResponse(
  setRow: CuratedInteractionSetRow,
  models: CuratedInteractionModelRow[]
) {
  const metadata = safeParseJson(setRow.metadata_json || "{}") ?? {};
  const jobRequest =
    metadata.jobRequest && typeof metadata.jobRequest === "object" && !Array.isArray(metadata.jobRequest)
      ? (metadata.jobRequest as Record<string, unknown>)
      : {};
  const sequences = Array.isArray(jobRequest?.sequences) ? jobRequest.sequences : [];
  const chainNames = sequences
    .map((sequence, index) => {
      if (!sequence || typeof sequence !== "object") return `Chain ${index + 1}`;
      const proteinChain = "proteinChain" in sequence && sequence.proteinChain && typeof sequence.proteinChain === "object"
        ? (sequence.proteinChain as Record<string, unknown>)
        : null;
      const id = proteinChain?.id;
      if (typeof id === "string") return id;
      if (Array.isArray(id)) {
        return id.filter((item): item is string => typeof item === "string").join(", ");
      }
      return `Chain ${index + 1}`;
    })
    .filter(Boolean);
  return {
    id: setRow.id,
    targetRegistryId: setRow.target_registry_id,
    targetUniProtId: setRow.target_uniprot_id,
    label: setRow.label,
    notes: setRow.notes,
    sourceName: setRow.source_name,
    sourceType: setRow.source_type,
    createdAt: setRow.created_at,
    updatedAt: setRow.updated_at,
    createdBy: {
      id: setRow.created_by,
      name: setRow.creator_name ?? null
    },
    jobName: typeof jobRequest?.name === "string" ? jobRequest.name : null,
    chainNames,
    chainCount: chainNames.length || null,
    sequenceCount: sequences.length || null,
    models: models.map((model) => ({
      id: model.id,
      modelKey: model.model_key,
      modelIndex: model.model_index,
      displayRank: model.display_rank,
      displayLabel: model.display_label,
      structureFormat: model.structure_format === "mmcif" ? "mmcif" : "pdb",
      rankingScore: model.ranking_score,
      ptm: model.ptm,
      iptm: model.iptm,
      meanPlddt: model.mean_plddt,
      meanPae: model.mean_pae,
      fractionDisordered: model.fraction_disordered,
      hasClash: model.has_clash,
      numRecycles: model.num_recycles,
      metadata: safeParseJson(model.metadata_json || "{}") ?? {},
      structureUrl: `/api/universe/curated-interaction-models/${model.id}/structure`,
      paeUrl: `/api/universe/curated-interaction-models/${model.id}/pae`
    }))
  };
}

async function handleUniProtDomainsRoute(req: express.Request, res: express.Response) {
  const id = String(req.params.id || "").trim().toUpperCase();
  if (!id) {
    res.status(400).json({ error: "Missing UniProt ID" });
    return;
  }
  try {
    const result = await fetchUniProtDomains(id);
    res.json({ ok: true, id, domains: result.domains, summary: result.summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : "UniProt lookup failed";
    res.status(400).json({ error: message });
  }
}

app.get("/api/uniprot/:id/domains", handleUniProtDomainsRoute);
app.get("/api/universe/uniprot/:id/domains", handleUniProtDomainsRoute);
app.get("/api/universe/:id/domains", handleUniProtDomainsRoute);

app.get("/api/predictomes/:uniprotId/partners", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const uniprotId = normalizePredictomesUniProt(req.params.uniprotId);
  if (!uniprotId) {
    return res.status(400).json({ error: "Missing UniProt ID" });
  }

  const cachedPartners = await loadPredictomesPartnersWithCache(db, uniprotId);
  const limitParam = typeof req.query.limit === "string" ? req.query.limit.trim().toLowerCase() : "";
  const limitRaw = limitParam && limitParam !== "all" ? Number(limitParam) : NaN;
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(Math.floor(limitRaw), 1000) : null;
  const partnerRows = limit == null ? cachedPartners : cachedPartners.slice(0, limit);
  const partnerIds = Array.from(
    new Set(partnerRows.map((row) => row.partnerUniprotId))
  );
  const partnerIdSet = new Set(partnerIds);
  const partnerUniProtSummaries = new Map<string, UniProtSummary>();
  await Promise.all(
    partnerIds.map(async (partnerId) => {
      try {
        const result = await fetchUniProtDomains(partnerId);
        if (result.summary) partnerUniProtSummaries.set(partnerId, result.summary);
      } catch {
        // ignore UniProt enrichment failures for Predictomes partner rows
      }
    })
  );

  let accessibleRegistryRows: Array<{
    id: number;
    name: string;
    kind: string;
    metadata_json: string | null;
  }> = [];
  if (partnerIds.length > 0) {
    accessibleRegistryRows =
      user.role === "admin"
        ? await db.all(
            `SELECT id, name, kind, metadata_json
             FROM registry_items
             WHERE metadata_json IS NOT NULL`
          )
        : await db.all(
            `SELECT DISTINCT registry_items.id, registry_items.name, registry_items.kind, registry_items.metadata_json
             FROM registry_items
             LEFT JOIN registry_shares
               ON registry_shares.registry_id = registry_items.id
              AND registry_shares.user_id = ?
             WHERE (registry_items.created_by = ? OR registry_shares.user_id = ? OR registry_items.is_public = 1)
               AND registry_items.metadata_json IS NOT NULL`,
            user.id,
            user.id,
            user.id
          );
  }

  const matchesByPartnerId = new Map<string, Array<{ registryId: number; name: string; kind: string }>>();
  accessibleRegistryRows.forEach((row) => {
    const metadata = row.metadata_json ? safeParseJson(row.metadata_json) : null;
    const ids = collectPredictomesRegistryUniProtIds(metadata);
    ids.forEach((id) => {
      if (!partnerIdSet.has(id)) return;
      const matches = matchesByPartnerId.get(id) ?? [];
      matches.push({ registryId: row.id, name: row.name, kind: row.kind });
      matchesByPartnerId.set(id, matches);
    });
  });

  const partners = partnerRows.map((row, index) => {
    const matches = matchesByPartnerId.get(row.partnerUniprotId) ?? [];
    const metadata = row.metadata ?? null;
    const metadataRank = metadata ? predictomesPickNumber(metadata, ["rank", "partner_rank", "partnerRank", "rr"]) : null;
    const metadataSpoc = metadata
      ? predictomesPickNumber(metadata, ["spoc", "score", "combined_score", "combinedScore", "probability"])
      : null;
    const metadataFdrRaw = metadata
      ? predictomesPickNumber(metadata, ["fdr", "fdr_percent", "fdrPercent", "q_value", "qValue", "qval"])
      : null;
    const metadataFdrPercent =
      metadataFdrRaw == null ? null : metadataFdrRaw <= 1 ? metadataFdrRaw * 100 : metadataFdrRaw;
    return {
      rowId: row.rowId,
      partnerProteinId: row.partnerProteinId,
      partnerUniprotId: row.partnerUniprotId,
      partnerEntryName: partnerUniProtSummaries.get(row.partnerUniprotId)?.entryName ?? null,
      partnerProteinName: partnerUniProtSummaries.get(row.partnerUniprotId)?.proteinName ?? null,
      partnerFunctionSummary: partnerUniProtSummaries.get(row.partnerUniprotId)?.functionSummary ?? null,
      rank:
        typeof row.rank === "number" && Number.isFinite(row.rank)
          ? row.rank
          : typeof metadataRank === "number" && Number.isFinite(metadataRank)
            ? metadataRank
            : index + 1,
      spocScore:
        typeof row.spocScore === "number" && Number.isFinite(row.spocScore)
          ? row.spocScore
          : typeof metadataSpoc === "number" && Number.isFinite(metadataSpoc)
            ? metadataSpoc
            : null,
      fdrPercent:
        typeof row.fdrPercent === "number" && Number.isFinite(row.fdrPercent)
          ? row.fdrPercent
          : typeof metadataFdrPercent === "number" && Number.isFinite(metadataFdrPercent)
            ? metadataFdrPercent
            : null,
      score: typeof row.score === "number" && Number.isFinite(row.score) ? row.score : null,
      sourceDataset: row.sourceDataset ?? null,
      evidence: row.evidence ?? null,
      metadata,
      hasLocalMatch: matches.length > 0,
      matches
    };
  });

  return res.json({
    ok: true,
    uniprotId,
    partners
  });
});

app.get("/api/predictomes/rows/:rowId/artifacts", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const rowId = String(req.params.rowId || "").trim();
  if (!rowId) {
    return res.status(400).json({ error: "Missing row ID" });
  }

  try {
    const summary = await loadPredictomesSummaryWithCache(db, rowId);
    const summaryUrl = `https://predictomes.org/hp/summary/${encodeURIComponent(rowId)}`;
    const models = summary.predictions.map((prediction) => ({
      modelId: prediction.modelId,
      modelIndex: prediction.modelIndex,
      numContacts: prediction.numContacts,
      pdockq: prediction.pdockq,
      plddtAvg: prediction.plddtAvg,
      paeAvg: prediction.paeAvg,
      paeUrl: prediction.paeUrl,
      modelUrl: prediction.pdbUrl
        ? `/api/predictomes/rows/${encodeURIComponent(rowId)}/models/${encodeURIComponent(prediction.modelId)}.pdb`
        : null,
      downloadUrl: prediction.pdbUrl ?? null
    }));
    return res.json({
      ok: true,
      summaryId: summary.summaryId,
      complexName: summary.complexName,
      spocScore: summary.spocScore,
      avgNModels: summary.avgNModels,
      maxIptm: summary.maxIptm,
      summaryUrl,
      models
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load Predictomes artifacts.";
    return res.status(400).json({ error: message });
  }
});

app.get("/api/predictomes/rows/:rowId/models/:modelId.pdb", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const rowId = String(req.params.rowId || "").trim();
  const modelId = String(req.params.modelId || "").trim();
  if (!rowId || !modelId) {
    return res.status(400).json({ error: "Missing model identifier" });
  }

  try {
    const summary = await loadPredictomesSummaryWithCache(db, rowId);
    const model = summary.predictions.find((prediction) => prediction.modelId === modelId);
    if (!model?.pdbUrl) {
      return res.status(404).json({ error: "Predictomes model not found" });
    }
    const pdbBuffer = await decompressPredictomesModel(model.pdbUrl);
    res.setHeader("Content-Type", "chemical/x-pdb; charset=utf-8");
    res.setHeader("Cache-Control", "private, max-age=86400");
    res.setHeader(
      "Content-Disposition",
      `inline; filename="${rowId.replace(/[^A-Za-z0-9._-]/g, "_")}_${modelId.replace(/[^A-Za-z0-9._-]/g, "_")}.pdb"`
    );
    return res.send(pdbBuffer);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load Predictomes model.";
    return res.status(400).json({ error: message });
  }
});

app.post("/api/universe/curated-interactions/upload", curatedInteractionUpload.array("files", 500), async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  const uploadedFiles = (Array.isArray(req.files) ? req.files : []) as Express.Multer.File[];
  try {
    if (!requireScope(user, "registry:write")) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const targetRegistryId = Number(req.body.targetRegistryId);
    if (!Number.isFinite(targetRegistryId)) {
      return res.status(400).json({ error: "Missing target registry item." });
    }
    const access = await getRegistryAccess(db, targetRegistryId, user);
    if (!access.exists) {
      return res.status(404).json({ error: "Target registry item not found." });
    }
    if (!canWriteRegistry(access)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    const sourceType = String(req.body.sourceType || "").trim().toLowerCase();
    if (sourceType !== "folder" && sourceType !== "zip") {
      return res.status(400).json({ error: "Upload source must be a folder or zip." });
    }
    if (uploadedFiles.length === 0) {
      return res.status(400).json({ error: "No files uploaded." });
    }
    const relativePaths = normalizeRelativeUploadPaths(req.body.relativePaths);
    const curatedFiles: CuratedInteractionUploadedFile[] = uploadedFiles.map((file, index) => ({
      tempPath: file.path,
      originalName: file.originalname,
      relativePath: relativePaths[index] || null
    }));
    const targetRegistryRow = await db.get<{ metadata_json: string | null; name: string }>(
      "SELECT metadata_json, name FROM registry_items WHERE id = ?",
      targetRegistryId
    );
    const targetMetadata = safeParseJson(targetRegistryRow?.metadata_json || "{}") ?? {};
    const targetUniProtId = normalizePredictomesUniProt(
      typeof targetMetadata.uniprotId === "string" ? targetMetadata.uniprotId : typeof targetMetadata.uniprot_id === "string" ? targetMetadata.uniprot_id : ""
    ) || null;
    const parsed = await parseCuratedInteractionUpload({
      uploadDir,
      sourceType,
      files: curatedFiles
    });
    const now = new Date().toISOString();
    const metadataJson = JSON.stringify(parsed.metadata ?? {});
    const insertSetResult = await db.run(
      `INSERT INTO curated_interaction_sets (
        target_registry_id,
        target_uniprot_id,
        label,
        notes,
        source_name,
        source_type,
        storage_dir,
        job_request_path,
        metadata_json,
        created_by,
        created_at,
        updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      targetRegistryId,
      targetUniProtId,
      String(req.body.label || "").trim() || parsed.jobName || null,
      String(req.body.notes || "").trim() || null,
      parsed.sourceName,
      sourceType,
      parsed.storageDir,
      parsed.jobRequestPath,
      metadataJson,
      user.id,
      now,
      now
    );
    const setId = Number(insertSetResult.lastID);
    for (const model of parsed.models) {
      await db.run(
        `INSERT INTO curated_interaction_models (
          set_id,
          model_key,
          model_index,
          display_rank,
          display_label,
          structure_format,
          structure_path,
          summary_confidences_path,
          full_data_path,
          metadata_json,
          ranking_score,
          ptm,
          iptm,
          mean_plddt,
          mean_pae,
          fraction_disordered,
          has_clash,
          num_recycles,
          created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        setId,
        model.modelKey,
        model.modelIndex,
        model.displayRank,
        model.displayLabel,
        model.structureFormat,
        model.structurePath,
        model.summaryConfidencesPath,
        model.fullDataPath,
        JSON.stringify(model.metadata ?? {}),
        model.rankingScore,
        model.ptm,
        model.iptm,
        model.meanPlddt,
        model.meanPae,
        model.fractionDisordered,
        model.hasClash,
        model.numRecycles,
        now
      );
    }
    await logAudit(db, user, "universe.curated_interaction.uploaded", "registry", targetRegistryId, {
      setId,
      modelCount: parsed.models.length,
      sourceType,
      sourceName: parsed.sourceName
    });
    return res.json({
      ok: true,
      setId,
      modelCount: parsed.models.length
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to import curated AlphaFold 3 prediction.";
    return res.status(400).json({ error: message });
  } finally {
    for (const file of uploadedFiles) {
      try {
        if (file.path && fs.existsSync(file.path)) {
          fs.unlinkSync(file.path);
        }
      } catch {
        // ignore cleanup errors for temporary uploads
      }
    }
  }
});

app.get("/api/universe/curated-interactions/:targetRegistryId", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const targetRegistryId = Number(req.params.targetRegistryId);
  if (!Number.isFinite(targetRegistryId)) {
    return res.status(400).json({ error: "Invalid registry item." });
  }
  const access = await getRegistryAccess(db, targetRegistryId, user);
  if (!access.exists || !canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }
  const setRows = await db.all<CuratedInteractionSetRow[]>(
    `SELECT curated_interaction_sets.*, users.name AS creator_name
     FROM curated_interaction_sets
     LEFT JOIN users ON users.id = curated_interaction_sets.created_by
     WHERE curated_interaction_sets.target_registry_id = ?
     ORDER BY curated_interaction_sets.created_at DESC, curated_interaction_sets.id DESC`,
    targetRegistryId
  );
  const modelRows = await db.all<CuratedInteractionModelRow[]>(
    `SELECT *
     FROM curated_interaction_models
     WHERE set_id IN (SELECT id FROM curated_interaction_sets WHERE target_registry_id = ?)
     ORDER BY display_rank ASC, id ASC`,
    targetRegistryId
  );
  const modelsBySetId = new Map<number, CuratedInteractionModelRow[]>();
  for (const modelRow of modelRows) {
    const rows = modelsBySetId.get(modelRow.set_id) ?? [];
    rows.push(modelRow);
    modelsBySetId.set(modelRow.set_id, rows);
  }
  return res.json({
    ok: true,
    targetRegistryId,
    sets: setRows.map((row) => buildCuratedInteractionSetResponse(row, modelsBySetId.get(row.id) ?? []))
  });
});

app.get("/api/universe/curated-interaction-models/:modelId/structure", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const modelId = Number(req.params.modelId);
  if (!Number.isFinite(modelId)) {
    return res.status(400).json({ error: "Invalid model identifier." });
  }
  const row = await db.get<CuratedInteractionModelRow & {
    target_registry_id: number;
    storage_dir: string;
  }>(
    `SELECT curated_interaction_models.*, curated_interaction_sets.target_registry_id, curated_interaction_sets.storage_dir
     FROM curated_interaction_models
     JOIN curated_interaction_sets ON curated_interaction_sets.id = curated_interaction_models.set_id
     WHERE curated_interaction_models.id = ?`,
    modelId
  );
  if (!row) {
    return res.status(404).json({ error: "Curated interaction model not found." });
  }
  const access = await getRegistryAccess(db, row.target_registry_id, user);
  if (!access.exists || !canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }
  const filePath = path.join(row.storage_dir, row.structure_path);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Structure file not found." });
  }
  const structureText = fs.readFileSync(filePath, "utf8");
  res.setHeader(
    "Content-Type",
    row.structure_format === "mmcif" ? "chemical/x-mmcif; charset=utf-8" : "chemical/x-pdb; charset=utf-8"
  );
  res.setHeader("Cache-Control", "private, max-age=86400");
  return res.send(structureText);
});

app.get("/api/universe/curated-interaction-models/:modelId/pae", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const modelId = Number(req.params.modelId);
  if (!Number.isFinite(modelId)) {
    return res.status(400).json({ error: "Invalid model identifier." });
  }
  const row = await db.get<CuratedInteractionModelRow & {
    target_registry_id: number;
    storage_dir: string;
  }>(
    `SELECT curated_interaction_models.*, curated_interaction_sets.target_registry_id, curated_interaction_sets.storage_dir
     FROM curated_interaction_models
     JOIN curated_interaction_sets ON curated_interaction_sets.id = curated_interaction_models.set_id
     WHERE curated_interaction_models.id = ?`,
    modelId
  );
  if (!row) {
    return res.status(404).json({ error: "Curated interaction model not found." });
  }
  const access = await getRegistryAccess(db, row.target_registry_id, user);
  if (!access.exists || !canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }
  try {
    const fullData = readCuratedInteractionFullData(row.storage_dir, row.full_data_path);
    const svg = buildPaeSvgFromFullData(fullData, 240);
    if (!svg) {
      return res.status(404).json({ error: "PAE matrix not found." });
    }
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "no-store, max-age=0");
    res.setHeader("Pragma", "no-cache");
    res.setHeader("Expires", "0");
    return res.send(svg);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to render PAE plot.";
    return res.status(400).json({ error: message });
  }
});

type CalendarTimelineItem = {
  date: string;
  startTime?: string;
  endTime?: string;
  text: string;
};

type CalendarExperiment = {
  id: string;
  title: string;
  project?: string;
  status?: string;
  seriesId?: string;
  seriesName?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  labbookEntryId?: number;
  labbookTitle?: string;
  labbookUpdatedAt?: string;
  notes?: string;
  timeline?: CalendarTimelineItem[];
  updatedAt?: string;
  createdByUserId?: number;
  createdByName?: string;
  assignedUserId?: number;
  assignedUserName?: string;
  presenterUserId?: number;
  presenterUserName?: string;
  isPrivate?: boolean;
  sharedWithAllLabMembers?: boolean;
  sharedWithUserIds?: number[];
  color?: string;
  recurrenceFrequency?: "none" | "daily" | "weekly" | "biweekly" | "monthly";
  recurrenceUntil?: string;
  reminderOffsetsDays?: number[];
};

type CalendarStore = {
  experiments: CalendarExperiment[];
};

type CalendarReminderReceipt = {
  key: string;
  experimentId: string;
  userId: number;
  offsetDays: number;
  eventDate: string;
  eventStartTime: string;
  sentAt: string;
};

type CalendarReminderReceiptStore = {
  receipts: CalendarReminderReceipt[];
};

type CalendarThemeState = {
  themeId: string;
  customTheme: Record<string, string> | null;
};

type CalendarThemeStore = {
  byUserId: Record<string, CalendarThemeState>;
  legacyDefault: CalendarThemeState | null;
};

type RegistryTableColumnPreferences = {
  order: string[];
  hidden: string[];
  widths: Record<string, number>;
};

type RegistryTablePreferencesState = Record<string, RegistryTableColumnPreferences>;

type HomeUpgradeItem = {
  date: string;
  title: string;
  detail: string;
  bullets?: string[];
};

type CalendarConfig = {
  entriesLookbackDays?: number;
};

type EquipmentCalendarItem = {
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

type EquipmentCalendarBooking = {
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
  sourceEntryId?: number;
  bookedByUserId?: number;
  bookedByName?: string;
  createdByUserId?: number;
  updatedByUserId?: number;
};

type EquipmentCalendarStore = {
  equipment: EquipmentCalendarItem[];
  bookings: EquipmentCalendarBooking[];
};

type EquipmentCalendarUndoAction =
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

type EquipmentCalendarDeleteScope = "single" | "series";

const EQUIPMENT_CALENDAR_FEEDBACK_MARKER = "Equipment feedback:";

const CALENDAR_DATE_LINE =
  /(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2})(?:\s*[-\u2013]\s*(\d{2}:\d{2}))?)?\s*[-\u2013:]\s*(.+)/;
const CALENDAR_DAY_LINE = /Day\s+(\d+)\s*[\|\-\u2013:]\s*(.+)/i;
const CALENDAR_TITLE_DATE = /(\d{4})(\d{2})(\d{2})/;
const CALENDAR_TIMELINE_LABEL = /TIMELINE\s*\(([^)]+)\)/i;
const CALENDAR_DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const CALENDAR_TIME_ONLY = /^([01]\d|2[0-3]):[0-5]\d$/;

function resolveCalendarDataDir() {
  const candidates = [
    process.env.CALENDAR_DATA_DIR,
    path.resolve(process.cwd(), "../lab_calendar/data"),
    path.resolve(process.cwd(), "../../lab_calendar/data"),
    path.resolve(process.cwd(), "lab_calendar/data")
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return candidates[0] ?? path.resolve(process.cwd(), "../lab_calendar/data");
}

const CALENDAR_DATA_DIR = resolveCalendarDataDir();
const CALENDAR_EXPERIMENTS_PATH = path.join(CALENDAR_DATA_DIR, "experiments.json");
const CALENDAR_THEME_PATH = path.join(CALENDAR_DATA_DIR, "theme.json");
const CALENDAR_REMINDER_RECEIPTS_PATH = path.join(CALENDAR_DATA_DIR, "calendar-reminder-receipts.json");
const CALENDAR_EQUIPMENT_PATH = path.join(CALENDAR_DATA_DIR, "equipment-calendar.json");
const CALENDAR_EQUIPMENT_UNDO_PATH = path.join(CALENDAR_DATA_DIR, "equipment-calendar-undo.json");
const CALENDAR_CONFIG_PATH = path.resolve(CALENDAR_DATA_DIR, "..", "config.json");
const EQUIPMENT_DISPLAY_TIME_ZONE = (process.env.EINK_DISPLAY_TIME_ZONE ?? "America/New_York").trim() || "America/New_York";
const EQUIPMENT_DISPLAY_BLOB_PREFIX = (process.env.EINK_DISPLAY_BLOB_PREFIX ?? "displays").trim() || "displays";

function ensureCalendarDir() {
  if (!fs.existsSync(CALENDAR_DATA_DIR)) {
    fs.mkdirSync(CALENDAR_DATA_DIR, { recursive: true });
  }
}

function readJsonFile<T>(filePath: string, fallback: T): T {
  if (!fs.existsSync(filePath)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(filePath, "utf-8")) as T;
  } catch {
    return fallback;
  }
}

function writeJsonFile(filePath: string, data: unknown) {
  ensureCalendarDir();
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2));
  fs.renameSync(tmpPath, filePath);
}

function loadCalendarConfig(): CalendarConfig {
  return readJsonFile<CalendarConfig>(CALENDAR_CONFIG_PATH, {});
}

function normalizeCalendarStatus(value?: string) {
  if (!value) return "Ongoing";
  const status = value.trim().toLowerCase();
  if (status === "planned" || status === "active" || status === "ongoing") return "Ongoing";
  if (status === "done" || status === "complete" || status === "completed") return "Complete";
  return value;
}

function toISODateLocal(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function updateCalendarExperimentDates(experiment: CalendarExperiment) {
  const timeline = experiment.timeline ?? [];
  const dates = timeline.map((item) => item.date).filter(Boolean);
  if (dates.length) {
    const sorted = [...dates].sort();
    experiment.startDate = sorted[0];
    experiment.endDate = sorted[sorted.length - 1];
  }

  let start = experiment.startDate ?? "";
  let end = experiment.endDate ?? "";
  if (!start && !end) return;
  if (!end) end = start;
  if (!start) start = end;
  experiment.startDate = start;
  experiment.endDate = end;

  const today = toISODateLocal(new Date());
  if (end < today) {
    experiment.status = "Complete";
  } else if (!experiment.status) {
    experiment.status = "Ongoing";
  } else {
    experiment.status = normalizeCalendarStatus(experiment.status);
  }
}

function normalizeCalendarColor(value?: string) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (["sky", "emerald", "amber", "rose", "violet", "slate", "teal", "cyan", "lime", "orange", "fuchsia"].includes(normalized)) {
    return normalized;
  }
  return "sky";
}

function normalizeCalendarRecurrenceFrequency(value?: string) {
  const normalized = String(value ?? "").trim().toLowerCase();
  if (normalized === "daily" || normalized === "weekly" || normalized === "biweekly" || normalized === "monthly") return normalized;
  return "none";
}

function normalizeCalendarReminderOffsets(value: unknown, fallback: number[] = [7, 3, 1]) {
  const raw = Array.isArray(value) ? value : null;
  if (!raw) return [...fallback];
  const allowed = new Set([1, 3, 7]);
  const unique = new Set<number>();
  for (const item of raw) {
    const parsed = typeof item === "number" ? item : Number.parseInt(String(item ?? "").trim(), 10);
    if (!Number.isInteger(parsed) || !allowed.has(parsed)) continue;
    unique.add(parsed);
  }
  return [...unique].sort((left, right) => right - left);
}

function normalizeCalendarText(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim();
}

function normalizeCalendarSharedUserIds(value: unknown, ownerUserId?: number) {
  const raw = Array.isArray(value) ? value : [];
  const unique = new Set<number>();
  for (const item of raw) {
    const parsed = parseUserId(item);
    if (!parsed || parsed === ownerUserId) continue;
    unique.add(parsed);
  }
  return [...unique].sort((left, right) => left - right);
}

function normalizeCalendarSharing(experiment: CalendarExperiment) {
  experiment.isPrivate = experiment.isPrivate !== false;
  experiment.sharedWithAllLabMembers = experiment.isPrivate ? false : Boolean(experiment.sharedWithAllLabMembers);
  experiment.sharedWithUserIds = experiment.isPrivate
    ? []
    : normalizeCalendarSharedUserIds(experiment.sharedWithUserIds, experiment.createdByUserId);
  experiment.color = normalizeCalendarColor(experiment.color);
  experiment.recurrenceFrequency = normalizeCalendarRecurrenceFrequency(experiment.recurrenceFrequency);
  experiment.recurrenceUntil =
    experiment.recurrenceFrequency === "none"
      ? ""
      : normalizeCalendarDateValue(experiment.recurrenceUntil) ?? normalizeCalendarDateValue(experiment.startDate) ?? "";
  experiment.seriesId = normalizeCalendarText(experiment.seriesId);
  experiment.seriesName = normalizeCalendarText(experiment.seriesName);
  experiment.location = normalizeCalendarText(experiment.location);
  experiment.assignedUserId = parseUserId(experiment.assignedUserId);
  experiment.assignedUserName = normalizeCalendarText(experiment.assignedUserName);
  experiment.presenterUserId = parseUserId(experiment.presenterUserId);
  experiment.presenterUserName = normalizeCalendarText(experiment.presenterUserName);
  experiment.reminderOffsetsDays = normalizeCalendarReminderOffsets(experiment.reminderOffsetsDays);
}

function calendarExperimentVisibleToUser(experiment: CalendarExperiment, userId: number) {
  if (experiment.createdByUserId === userId) return true;
  if (experiment.isPrivate !== false) return false;
  if (experiment.sharedWithAllLabMembers) return true;
  return (experiment.sharedWithUserIds ?? []).includes(userId);
}

function getVisibleCalendarExperimentsForUser(store: CalendarStore, userId: number) {
  return (store.experiments ?? []).filter((exp) => calendarExperimentVisibleToUser(exp, userId));
}

function getOwnedCalendarExperimentsForUser(store: CalendarStore, userId: number) {
  return (store.experiments ?? []).filter((exp) => exp.createdByUserId === userId);
}

async function backfillCalendarExperimentUserNames(db: Db, store: CalendarStore) {
  const userIds = Array.from(
    new Set(
      (store.experiments ?? [])
        .flatMap((exp) => [parseUserId(exp.createdByUserId), parseUserId(exp.assignedUserId), parseUserId(exp.presenterUserId)])
        .filter((id): id is number => Boolean(id))
    )
  );
  if (!userIds.length) return false;
  const placeholders = userIds.map(() => "?").join(", ");
  const rows = await db.all<Array<{ id: number; name: string }>>(
    `SELECT id, name FROM users WHERE id IN (${placeholders})`,
    ...userIds
  );
  const nameById = new Map<number, string>();
  rows.forEach((row) => nameById.set(row.id, row.name));
  let changed = false;
  for (const exp of store.experiments ?? []) {
    const ownerId = parseUserId(exp.createdByUserId);
    const assignedId = parseUserId(exp.assignedUserId);
    const presenterId = parseUserId(exp.presenterUserId);
    const nextOwnerName = ownerId ? nameById.get(ownerId) ?? exp.createdByName ?? "" : "";
    const nextAssignedName = assignedId ? nameById.get(assignedId) ?? exp.assignedUserName ?? "" : "";
    const nextPresenterName = presenterId ? nameById.get(presenterId) ?? exp.presenterUserName ?? "" : "";
    if (nextOwnerName && exp.createdByName !== nextOwnerName) {
      exp.createdByName = nextOwnerName;
      changed = true;
    }
    if (assignedId && nextAssignedName && exp.assignedUserName !== nextAssignedName) {
      exp.assignedUserName = nextAssignedName;
      changed = true;
    }
    if (presenterId && nextPresenterName && exp.presenterUserName !== nextPresenterName) {
      exp.presenterUserName = nextPresenterName;
      changed = true;
    }
  }
  return changed;
}

function loadCalendarStore(): CalendarStore {
  const store = readJsonFile<CalendarStore>(CALENDAR_EXPERIMENTS_PATH, { experiments: [] });
  let changed = false;
  for (const exp of store.experiments ?? []) {
    const before = [
      exp.status,
      exp.startDate,
      exp.endDate,
      exp.createdByUserId,
      exp.createdByName,
      exp.assignedUserId,
      exp.assignedUserName,
      exp.presenterUserId,
      exp.presenterUserName,
      exp.isPrivate,
      exp.sharedWithAllLabMembers,
      JSON.stringify(exp.sharedWithUserIds ?? []),
      exp.color,
      exp.recurrenceFrequency,
      exp.recurrenceUntil,
      JSON.stringify(exp.reminderOffsetsDays ?? [])
    ].join("|");
    exp.status = normalizeCalendarStatus(exp.status);
    const ownerId = parseUserId(exp.createdByUserId);
    if (ownerId) {
      exp.createdByUserId = ownerId;
    } else if (typeof exp.createdByUserId !== "undefined") {
      delete exp.createdByUserId;
    }
    normalizeCalendarSharing(exp);
    updateCalendarExperimentDates(exp);
    const after = [
      exp.status,
      exp.startDate,
      exp.endDate,
      exp.createdByUserId,
      exp.createdByName,
      exp.assignedUserId,
      exp.assignedUserName,
      exp.presenterUserId,
      exp.presenterUserName,
      exp.isPrivate,
      exp.sharedWithAllLabMembers,
      JSON.stringify(exp.sharedWithUserIds ?? []),
      exp.color,
      exp.recurrenceFrequency,
      exp.recurrenceUntil,
      JSON.stringify(exp.reminderOffsetsDays ?? [])
    ].join("|");
    if (before !== after) changed = true;
  }
  if (changed) writeJsonFile(CALENDAR_EXPERIMENTS_PATH, store);
  return store;
}

function saveCalendarStore(store: CalendarStore) {
  writeJsonFile(CALENDAR_EXPERIMENTS_PATH, store);
}

function loadCalendarReminderReceiptStore() {
  return readJsonFile<CalendarReminderReceiptStore>(CALENDAR_REMINDER_RECEIPTS_PATH, { receipts: [] });
}

function saveCalendarReminderReceiptStore(store: CalendarReminderReceiptStore) {
  writeJsonFile(CALENDAR_REMINDER_RECEIPTS_PATH, store);
}

async function backfillCalendarExperimentOwners(db: Db, store: CalendarStore) {
  const entryIds = Array.from(
    new Set(
      (store.experiments ?? [])
        .filter((exp) => typeof exp.createdByUserId === "undefined" && typeof exp.labbookEntryId === "number")
        .map((exp) => exp.labbookEntryId as number)
        .filter((id) => Number.isInteger(id) && id > 0)
    )
  );
  if (!entryIds.length) return false;

  const placeholders = entryIds.map(() => "?").join(", ");
  const rows = await db.all<Array<{ id: number; created_by: number | null }>>(
    `SELECT id, created_by FROM entries WHERE id IN (${placeholders})`,
    ...entryIds
  );
  const createdByByEntryId = new Map<number, number>();
  for (const row of rows) {
    const ownerId = parseUserId(row.created_by);
    if (ownerId) createdByByEntryId.set(row.id, ownerId);
  }

  let changed = false;
  for (const exp of store.experiments ?? []) {
    if (typeof exp.createdByUserId !== "undefined" || typeof exp.labbookEntryId !== "number") continue;
    const ownerId = createdByByEntryId.get(exp.labbookEntryId);
    if (!ownerId) continue;
    exp.createdByUserId = ownerId;
    changed = true;
  }
  return changed;
}

async function loadCalendarStoreWithOwnerBackfill(db: Db) {
  const store = loadCalendarStore();
  const ownershipChanged = await backfillCalendarExperimentOwners(db, store);
  const nameChanged = await backfillCalendarExperimentUserNames(db, store);
  const changed = ownershipChanged || nameChanged;
  if (changed) saveCalendarStore(store);
  return store;
}

async function listCalendarExperimentsForUser(db: Db, userId: number): Promise<CalendarStore> {
  const store = await loadCalendarStoreWithOwnerBackfill(db);
  return { experiments: getVisibleCalendarExperimentsForUser(store, userId) };
}

async function calendarCreateExperiment(user: AuthUser, experimentInput: Partial<CalendarExperiment>) {
  const store = loadCalendarStore();
  const assignedUserId = parseUserId(experimentInput.assignedUserId) ?? user.id;
  const presenterUserId = parseUserId(experimentInput.presenterUserId);
  const experiment: CalendarExperiment = {
    id: experimentInput.id || (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex")),
    title: experimentInput.title?.trim() || "Untitled",
    project: experimentInput.project || "",
    status: normalizeCalendarStatus(experimentInput.status),
    seriesId: normalizeCalendarText(experimentInput.seriesId),
    seriesName: normalizeCalendarText(experimentInput.seriesName),
    startDate: experimentInput.startDate || "",
    endDate: experimentInput.endDate || "",
    startTime: normalizeCalendarTimeValue(experimentInput.startTime) ?? "",
    endTime: normalizeCalendarTimeValue(experimentInput.endTime) ?? "",
    location: normalizeCalendarText(experimentInput.location),
    labbookEntryId: experimentInput.labbookEntryId,
    notes: experimentInput.notes || "",
    timeline: experimentInput.timeline ?? [],
    updatedAt: new Date().toISOString(),
    createdByUserId: user.id,
    createdByName: user.name,
    assignedUserId,
    assignedUserName: assignedUserId === user.id ? user.name : normalizeCalendarText(experimentInput.assignedUserName),
    presenterUserId,
    presenterUserName: presenterUserId === user.id ? user.name : normalizeCalendarText(experimentInput.presenterUserName),
    isPrivate: experimentInput.isPrivate !== false,
    sharedWithAllLabMembers: Boolean(experimentInput.sharedWithAllLabMembers),
    sharedWithUserIds: normalizeCalendarSharedUserIds(experimentInput.sharedWithUserIds, user.id),
    color: normalizeCalendarColor(experimentInput.color),
    recurrenceFrequency: normalizeCalendarRecurrenceFrequency(experimentInput.recurrenceFrequency),
    recurrenceUntil: normalizeCalendarDateValue(experimentInput.recurrenceUntil) ?? "",
    reminderOffsetsDays: normalizeCalendarReminderOffsets(experimentInput.reminderOffsetsDays)
  };
  normalizeCalendarSharing(experiment);
  updateCalendarExperimentDates(experiment);
  store.experiments = [...(store.experiments ?? []), experiment];
  saveCalendarStore(store);
  return { experiment };
}

async function calendarUpdateExperiment(db: Db, userId: number, id: string, experimentInput: Partial<CalendarExperiment>) {
  const store = await loadCalendarStoreWithOwnerBackfill(db);
  let updated: CalendarExperiment | null = null;
  store.experiments = (store.experiments ?? []).map((exp) => {
    if (exp.id !== id || exp.createdByUserId !== userId) return exp;
    const { createdByUserId: _ignoreOwner, createdByName: _ignoreOwnerName, ...safeInput } = experimentInput;
    const next: CalendarExperiment = {
      ...exp,
      ...safeInput,
      title: safeInput.title?.trim() || exp.title,
      status: normalizeCalendarStatus(safeInput.status ?? exp.status),
      seriesId: typeof safeInput.seriesId === "undefined" ? exp.seriesId ?? "" : normalizeCalendarText(safeInput.seriesId),
      seriesName: typeof safeInput.seriesName === "undefined" ? exp.seriesName ?? "" : normalizeCalendarText(safeInput.seriesName),
      startTime: typeof safeInput.startTime === "undefined" ? exp.startTime ?? "" : normalizeCalendarTimeValue(safeInput.startTime) ?? "",
      endTime: typeof safeInput.endTime === "undefined" ? exp.endTime ?? "" : normalizeCalendarTimeValue(safeInput.endTime) ?? "",
      location: typeof safeInput.location === "undefined" ? exp.location ?? "" : normalizeCalendarText(safeInput.location),
      createdByUserId: userId,
      sharedWithUserIds:
        typeof safeInput.sharedWithUserIds === "undefined"
          ? exp.sharedWithUserIds ?? []
          : normalizeCalendarSharedUserIds(safeInput.sharedWithUserIds, userId),
      assignedUserId:
        typeof safeInput.assignedUserId === "undefined"
          ? exp.assignedUserId ?? userId
          : parseUserId(safeInput.assignedUserId) ?? userId,
      assignedUserName:
        typeof safeInput.assignedUserName === "undefined"
          ? exp.assignedUserName ?? ""
          : normalizeCalendarText(safeInput.assignedUserName),
      presenterUserId:
        typeof safeInput.presenterUserId === "undefined"
          ? exp.presenterUserId
          : parseUserId(safeInput.presenterUserId),
      presenterUserName:
        typeof safeInput.presenterUserName === "undefined"
          ? exp.presenterUserName ?? ""
          : normalizeCalendarText(safeInput.presenterUserName),
      color: normalizeCalendarColor(safeInput.color ?? exp.color),
      recurrenceFrequency: normalizeCalendarRecurrenceFrequency(safeInput.recurrenceFrequency ?? exp.recurrenceFrequency),
      recurrenceUntil:
        typeof safeInput.recurrenceUntil === "undefined"
          ? exp.recurrenceUntil ?? ""
          : normalizeCalendarDateValue(safeInput.recurrenceUntil) ?? "",
      reminderOffsetsDays:
        typeof safeInput.reminderOffsetsDays === "undefined"
          ? normalizeCalendarReminderOffsets(exp.reminderOffsetsDays)
          : normalizeCalendarReminderOffsets(safeInput.reminderOffsetsDays),
      updatedAt: new Date().toISOString()
    };
    normalizeCalendarSharing(next);
    updateCalendarExperimentDates(next);
    updated = next;
    return next;
  });
  if (!updated) {
    throw new Error("Experiment not found");
  }
  saveCalendarStore(store);
  return { experiment: updated };
}

async function calendarDeleteExperiment(db: Db, userId: number, id: string) {
  const store = await loadCalendarStoreWithOwnerBackfill(db);
  const before = store.experiments?.length ?? 0;
  store.experiments = (store.experiments ?? []).filter((exp) => !(exp.id === id && exp.createdByUserId === userId));
  if ((store.experiments?.length ?? 0) === before) {
    throw new Error("Experiment not found");
  }
  saveCalendarStore(store);
  return { ok: true };
}

async function loadCalendarUserNamesById(db: Db, userIds: number[]) {
  const normalizedIds = Array.from(new Set(userIds.filter((id) => Number.isInteger(id) && id > 0)));
  if (!normalizedIds.length) return new Map<number, string>();
  const placeholders = normalizedIds.map(() => "?").join(", ");
  const rows = await db.all<Array<{ id: number; name: string }>>(
    `SELECT id, name FROM users WHERE id IN (${placeholders})`,
    ...normalizedIds
  );
  return new Map<number, string>(rows.map((row) => [row.id, row.name]));
}

async function calendarBulkUpsertSeries(
  db: Db,
  user: AuthUser,
  input: { seriesId?: string; seriesName?: string; experiments?: Array<Partial<CalendarExperiment>> }
) {
  const store = await loadCalendarStoreWithOwnerBackfill(db);
  const requestedSeriesId = normalizeCalendarText(input.seriesId);
  const seriesId = requestedSeriesId || randomCalendarId();
  const experimentsInput = Array.isArray(input.experiments) ? input.experiments : [];
  const referencedUserIds = experimentsInput.flatMap((item) => [
    parseUserId(item.assignedUserId),
    parseUserId(item.presenterUserId)
  ]).filter((id): id is number => Boolean(id));
  const userNamesById = await loadCalendarUserNamesById(db, referencedUserIds);
  const nowIso = new Date().toISOString();
  const existingOwnedSeriesExperiments = (store.experiments ?? []).filter(
    (exp) => exp.createdByUserId === user.id && normalizeCalendarText(exp.seriesId) === seriesId
  );
  const existingById = new Map(existingOwnedSeriesExperiments.map((exp) => [exp.id, exp]));
  const keptIds = new Set<string>();
  const nextExperiments: CalendarExperiment[] = [];

  for (const row of experimentsInput) {
    const existing = row.id ? existingById.get(row.id) ?? null : null;
    const assignedUserId = parseUserId(row.assignedUserId) ?? existing?.assignedUserId ?? user.id;
    const presenterUserId = parseUserId(row.presenterUserId) ?? existing?.presenterUserId;
    const next: CalendarExperiment = {
      ...(existing ?? {}),
      id: row.id && existing ? row.id : randomCalendarId(),
      title: normalizeCalendarText(row.title) || existing?.title || "Untitled",
      project: normalizeCalendarText(row.project) || existing?.project || "",
      status: normalizeCalendarStatus(row.status ?? existing?.status),
      seriesId,
      seriesName: normalizeCalendarText(input.seriesName ?? row.seriesName) || existing?.seriesName || "",
      startDate: normalizeCalendarDateValue(row.startDate) ?? existing?.startDate ?? "",
      endDate: normalizeCalendarDateValue(row.endDate) ?? normalizeCalendarDateValue(row.startDate) ?? existing?.endDate ?? existing?.startDate ?? "",
      startTime:
        typeof row.startTime === "undefined"
          ? existing?.startTime ?? ""
          : normalizeCalendarTimeValue(row.startTime) ?? "",
      endTime:
        typeof row.endTime === "undefined"
          ? existing?.endTime ?? ""
          : normalizeCalendarTimeValue(row.endTime) ?? "",
      location: normalizeCalendarText(row.location) || existing?.location || "",
      labbookEntryId: existing?.labbookEntryId,
      labbookTitle: existing?.labbookTitle,
      labbookUpdatedAt: existing?.labbookUpdatedAt,
      notes: typeof row.notes === "string" ? row.notes : existing?.notes ?? "",
      timeline: [],
      updatedAt: nowIso,
      createdByUserId: user.id,
      createdByName: user.name,
      assignedUserId,
      assignedUserName: userNamesById.get(assignedUserId) ?? (assignedUserId === user.id ? user.name : existing?.assignedUserName ?? ""),
      presenterUserId,
      presenterUserName:
        presenterUserId == null ? "" : userNamesById.get(presenterUserId) ?? (presenterUserId === user.id ? user.name : existing?.presenterUserName ?? ""),
      isPrivate: typeof row.isPrivate === "boolean" ? row.isPrivate : existing?.isPrivate ?? false,
      sharedWithAllLabMembers:
        typeof row.sharedWithAllLabMembers === "boolean"
          ? row.sharedWithAllLabMembers
          : existing?.sharedWithAllLabMembers ?? true,
      sharedWithUserIds:
        typeof row.sharedWithUserIds === "undefined"
          ? existing?.sharedWithUserIds ?? []
          : normalizeCalendarSharedUserIds(row.sharedWithUserIds, user.id),
      color: normalizeCalendarColor(row.color ?? existing?.color),
      recurrenceFrequency: "none",
      recurrenceUntil: "",
      reminderOffsetsDays: normalizeCalendarReminderOffsets(row.reminderOffsetsDays ?? existing?.reminderOffsetsDays)
    };
    normalizeCalendarSharing(next);
    updateCalendarExperimentDates(next);
    nextExperiments.push(next);
    keptIds.add(next.id);
  }

  store.experiments = (store.experiments ?? [])
    .filter((exp) => !(exp.createdByUserId === user.id && normalizeCalendarText(exp.seriesId) === seriesId && !keptIds.has(exp.id)))
    .map((exp) => {
      const replacement = nextExperiments.find((candidate) => candidate.id === exp.id);
      return replacement ?? exp;
    });
  const existingIds = new Set(store.experiments.map((exp) => exp.id));
  for (const experiment of nextExperiments) {
    if (!existingIds.has(experiment.id)) {
      store.experiments.push(experiment);
    }
  }
  saveCalendarStore(store);
  return { seriesId, experiments: nextExperiments };
}

function normalizeCalendarThemeState(input: unknown): CalendarThemeState {
  const asRecord = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const themeId = typeof asRecord.themeId === "string" && asRecord.themeId.trim() ? asRecord.themeId : "sage";
  const customTheme =
    asRecord.customTheme && typeof asRecord.customTheme === "object" && !Array.isArray(asRecord.customTheme)
      ? (asRecord.customTheme as Record<string, string>)
      : null;
  return { themeId, customTheme };
}

function loadCalendarThemeStore(): CalendarThemeStore {
  if (!fs.existsSync(CALENDAR_THEME_PATH)) {
    return { byUserId: {}, legacyDefault: null };
  }

  const raw = readJsonFile<unknown>(CALENDAR_THEME_PATH, null);
  if (!raw || typeof raw !== "object") {
    return { byUserId: {}, legacyDefault: null };
  }

  const asRecord = raw as Record<string, unknown>;
  const byUserIdRaw = asRecord.byUserId;
  if (byUserIdRaw && typeof byUserIdRaw === "object" && !Array.isArray(byUserIdRaw)) {
    const byUserId: Record<string, CalendarThemeState> = {};
    Object.entries(byUserIdRaw as Record<string, unknown>).forEach(([userId, value]) => {
      byUserId[userId] = normalizeCalendarThemeState(value);
    });
    const legacyDefault = asRecord.legacyDefault ? normalizeCalendarThemeState(asRecord.legacyDefault) : null;
    return { byUserId, legacyDefault };
  }

  // Backward-compatible migration: previous format stored a single global theme.
  if (Object.prototype.hasOwnProperty.call(asRecord, "themeId") || Object.prototype.hasOwnProperty.call(asRecord, "customTheme")) {
    return { byUserId: {}, legacyDefault: normalizeCalendarThemeState(asRecord) };
  }

  return { byUserId: {}, legacyDefault: null };
}

function saveCalendarThemeStore(store: CalendarThemeStore) {
  writeJsonFile(CALENDAR_THEME_PATH, store);
}

function loadCalendarThemeForUser(userId: number): CalendarThemeState {
  const store = loadCalendarThemeStore();
  const key = String(userId);
  const userTheme = store.byUserId[key];
  if (userTheme) {
    return normalizeCalendarThemeState(userTheme);
  }
  return { themeId: "sage", customTheme: null };
}

function saveCalendarThemeForUser(userId: number, theme: CalendarThemeState) {
  const store = loadCalendarThemeStore();
  const key = String(userId);
  store.byUserId[key] = normalizeCalendarThemeState(theme);
  saveCalendarThemeStore(store);
}

function normalizeRegistryTableColumnPreferences(input: unknown): RegistryTableColumnPreferences {
  const asRecord = input && typeof input === "object" && !Array.isArray(input) ? (input as Record<string, unknown>) : {};
  const order = Array.isArray(asRecord.order)
    ? asRecord.order.filter((value): value is string => typeof value === "string")
    : [];
  const hidden = Array.isArray(asRecord.hidden)
    ? asRecord.hidden.filter((value): value is string => typeof value === "string")
    : [];
  const widthsRaw =
    asRecord.widths && typeof asRecord.widths === "object" && !Array.isArray(asRecord.widths)
      ? (asRecord.widths as Record<string, unknown>)
      : {};
  const widths: Record<string, number> = {};
  for (const [columnId, value] of Object.entries(widthsRaw)) {
    if (typeof columnId !== "string" || !columnId.trim()) continue;
    if (typeof value !== "number" || !Number.isFinite(value)) continue;
    const rounded = Math.round(value);
    if (rounded < 40 || rounded > 2000) continue;
    widths[columnId] = rounded;
  }
  return { order, hidden, widths };
}

function normalizeRegistryTablePreferencesState(input: unknown): RegistryTablePreferencesState {
  if (!input || typeof input !== "object" || Array.isArray(input)) return {};
  const normalized: RegistryTablePreferencesState = {};
  for (const [tab, value] of Object.entries(input as Record<string, unknown>)) {
    if (typeof tab !== "string" || !tab.trim()) continue;
    normalized[tab] = normalizeRegistryTableColumnPreferences(value);
  }
  return normalized;
}

async function loadRegistryTablePreferencesForUser(db: Db, userId: number): Promise<RegistryTablePreferencesState> {
  const row = await db.get<{ ui_preferences_json: string | null }>(
    "SELECT ui_preferences_json FROM users WHERE id = ?",
    userId
  );
  const parsed = row?.ui_preferences_json ? safeParseJson(row.ui_preferences_json) : null;
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
  return normalizeRegistryTablePreferencesState((parsed as Record<string, unknown>).registryTablePreferences);
}

async function saveRegistryTablePreferencesForUser(db: Db, userId: number, preferences: RegistryTablePreferencesState) {
  const row = await db.get<{ ui_preferences_json: string | null }>(
    "SELECT ui_preferences_json FROM users WHERE id = ?",
    userId
  );
  const parsed = row?.ui_preferences_json ? safeParseJson(row.ui_preferences_json) : null;
  const existing =
    parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const next = {
    ...existing,
    registryTablePreferences: normalizeRegistryTablePreferencesState(preferences)
  };
  await db.run("UPDATE users SET ui_preferences_json = ? WHERE id = ?", JSON.stringify(next), userId);
}

function toCalendarMinutes(value: string) {
  if (!CALENDAR_TIME_ONLY.test(value)) {
    throw new Error("Time must use HH:MM format.");
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function toCalendarDateTime(date: string, time: string) {
  return new Date(`${date}T${time}:00`);
}

function parseUserId(value: unknown): number | undefined {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseInt(value, 10);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return undefined;
}

function normalizeEquipmentText(value: unknown, fallback: string) {
  if (typeof value !== "string") return fallback;
  const trimmed = value.trim();
  return trimmed || fallback;
}

function normalizeEquipmentCalendarStore(input: unknown): EquipmentCalendarStore {
  const fallback: EquipmentCalendarStore = { equipment: [], bookings: [] };
  if (!input || typeof input !== "object") return fallback;
  const raw = input as Record<string, unknown>;
  const equipmentInput = Array.isArray(raw.equipment) ? raw.equipment : [];
  const bookingsInput = Array.isArray(raw.bookings) ? raw.bookings : [];
  const nowIso = new Date().toISOString();
  const equipment: EquipmentCalendarItem[] = [];
  const bookings: EquipmentCalendarBooking[] = [];

  for (const entry of equipmentInput) {
    if (!entry || typeof entry !== "object") continue;
    const source = entry as Record<string, unknown>;
    const id = normalizeEquipmentText(source.id, "");
    const name = normalizeEquipmentText(source.name, "");
    if (!id || !name) continue;
    equipment.push({
      id,
      name,
      location: normalizeEquipmentText(source.location, "Unassigned"),
      manufacturer: normalizeEquipmentText(source.manufacturer, "Unknown"),
      sortOrder: typeof source.sortOrder === "number" && Number.isFinite(source.sortOrder) ? source.sortOrder : equipment.length,
      isAvailable: typeof source.isAvailable === "boolean" ? source.isAvailable : true,
      unavailableReason: normalizeEquipmentText(source.unavailableReason, ""),
      createdAt: normalizeEquipmentText(source.createdAt, nowIso),
      createdByUserId: parseUserId(source.createdByUserId)
    });
  }

  for (const entry of bookingsInput) {
    if (!entry || typeof entry !== "object") continue;
    const source = entry as Record<string, unknown>;
    const id = normalizeEquipmentText(source.id, "");
    const title = normalizeEquipmentText(source.title, "");
    const date = normalizeEquipmentText(source.date, "");
    const start = normalizeEquipmentText(source.start, "");
    const end = normalizeEquipmentText(source.end, "");
    const equipmentIds = Array.isArray(source.equipmentIds)
      ? source.equipmentIds.map((item) => normalizeEquipmentText(item, "")).filter(Boolean)
      : [];
    if (!id || !title || !CALENDAR_DATE_ONLY.test(date) || !CALENDAR_TIME_ONLY.test(start) || !CALENDAR_TIME_ONLY.test(end)) {
      continue;
    }
    if (equipmentIds.length === 0) continue;
    bookings.push({
      id,
      title,
      date,
      start,
      end,
      equipmentIds: Array.from(new Set(equipmentIds)),
      notes: normalizeEquipmentText(source.notes, ""),
      createdAt: normalizeEquipmentText(source.createdAt, nowIso),
      updatedAt: normalizeEquipmentText(source.updatedAt, nowIso),
      seriesId: typeof source.seriesId === "string" && source.seriesId.trim() ? source.seriesId.trim() : undefined,
      sourceEntryId: parseUserId(source.sourceEntryId),
      bookedByUserId: parseUserId(source.bookedByUserId),
      bookedByName: normalizeEquipmentText(source.bookedByName, ""),
      createdByUserId: parseUserId(source.createdByUserId),
      updatedByUserId: parseUserId(source.updatedByUserId)
    });
  }

  return {
    equipment,
    bookings
  };
}

function loadEquipmentCalendarStore(): EquipmentCalendarStore {
  const raw = readJsonFile<unknown>(CALENDAR_EQUIPMENT_PATH, {
    equipment: [],
    bookings: []
  });
  return normalizeEquipmentCalendarStore(raw);
}

function saveEquipmentCalendarStore(store: EquipmentCalendarStore) {
  writeJsonFile(CALENDAR_EQUIPMENT_PATH, store);
}

function loadEquipmentCalendarUndoAction(): EquipmentCalendarUndoAction | null {
  const raw = readJsonFile<unknown>(CALENDAR_EQUIPMENT_UNDO_PATH, null);
  if (!raw || typeof raw !== "object") return null;
  const source = raw as Record<string, unknown>;
  const createdAt = normalizeEquipmentText(source.createdAt, "");
  if (!createdAt) return null;
  if (source.type === "create_equipment") {
    const normalized = normalizeEquipmentCalendarStore({
      equipment: [source.equipment],
      bookings: []
    });
    const equipment = normalized.equipment[0];
    return equipment ? { type: "create_equipment", equipment, createdAt } : null;
  }
  if (source.type === "update_equipment") {
    const normalized = normalizeEquipmentCalendarStore({
      equipment: [source.before, source.after],
      bookings: []
    });
    const [before, after] = normalized.equipment;
    return before && after ? { type: "update_equipment", before, after, createdAt } : null;
  }
  if (source.type === "delete_equipment") {
    const normalized = normalizeEquipmentCalendarStore({
      equipment: [source.equipment],
      bookings: Array.isArray(source.deletedBookings) ? source.deletedBookings : []
    });
    const equipment = normalized.equipment[0];
    return equipment ? { type: "delete_equipment", equipment, deletedBookings: normalized.bookings, createdAt } : null;
  }
  return null;
}

function saveEquipmentCalendarUndoAction(action: EquipmentCalendarUndoAction | null) {
  if (!action) {
    if (fs.existsSync(CALENDAR_EQUIPMENT_UNDO_PATH)) {
      fs.unlinkSync(CALENDAR_EQUIPMENT_UNDO_PATH);
    }
    return;
  }
  writeJsonFile(CALENDAR_EQUIPMENT_UNDO_PATH, action);
}

type EquipmentDisplayPublishTarget = {
  equipmentRef: string;
  date: string;
  publishCurrentAlias: boolean;
};

function buildEquipmentDisplayPublishTargetKey(target: EquipmentDisplayPublishTarget) {
  return `${target.equipmentRef}::${target.date}::${target.publishCurrentAlias ? "current" : "dated"}`;
}

function collectEquipmentDisplayPublishTargets(
  store: EquipmentCalendarStore,
  bookings: Array<Pick<EquipmentCalendarBooking, "date" | "equipmentIds">>,
  timeZone = EQUIPMENT_DISPLAY_TIME_ZONE
) {
  const today = getDisplayTodayDate(timeZone);
  const seen = new Set<string>();
  const targets: EquipmentDisplayPublishTarget[] = [];
  for (const booking of bookings) {
    if (!CALENDAR_DATE_ONLY.test(booking.date)) continue;
    for (const equipmentId of booking.equipmentIds) {
      const equipment = store.equipment.find((item) => item.id === equipmentId);
      if (!equipment) continue;
      const canonicalRef = resolveEquipmentDisplayCanonicalRef([equipment.name, equipment.id]);
      if (!listEquipmentDisplayTargets().some((target) => target.publicRef === canonicalRef)) {
        continue;
      }
      const target: EquipmentDisplayPublishTarget = {
        equipmentRef: canonicalRef,
        date: booking.date,
        publishCurrentAlias: booking.date === today
      };
      const key = buildEquipmentDisplayPublishTargetKey(target);
      if (seen.has(key)) continue;
      seen.add(key);
      targets.push(target);
    }
  }
  return targets;
}

let equipmentDisplayRefreshTimer: NodeJS.Timeout | null = null;
let equipmentDisplayBlobDisabledReason: string | null = null;

function getEquipmentDisplayBlobDisabledReason() {
  if (equipmentDisplayBlobDisabledReason) return equipmentDisplayBlobDisabledReason;
  if (!process.env.BLOB_READ_WRITE_TOKEN?.trim()) {
    return "Vercel Blob is not configured. Set BLOB_READ_WRITE_TOKEN.";
  }
  return null;
}

function disableEquipmentDisplayBlobPublishing(reason: string) {
  if (equipmentDisplayBlobDisabledReason) return;
  equipmentDisplayBlobDisabledReason = reason;
  console.error(`[equipment-display] blob publishing disabled: ${reason}`);
}

function handleEquipmentDisplayBlobPublishError(error: unknown) {
  const message = getEquipmentDisplayBlobErrorMessage(error);
  if (isVercelBlobStoreSuspendedError(error)) {
    disableEquipmentDisplayBlobPublishing(message);
    return { disabled: true, message };
  }
  return { disabled: false, message };
}

async function publishCurrentEquipmentDisplays(store: EquipmentCalendarStore, equipmentRefs: string[]) {
  if (getEquipmentDisplayBlobDisabledReason()) return;
  for (const equipmentRef of equipmentRefs) {
    try {
      await publishEquipmentDisplayToBlob(store, {
        equipmentRef,
        timeZone: EQUIPMENT_DISPLAY_TIME_ZONE,
        prefix: EQUIPMENT_DISPLAY_BLOB_PREFIX,
        publishCurrentAlias: true
      });
    } catch (error) {
      const { disabled, message } = handleEquipmentDisplayBlobPublishError(error);
      if (disabled) return;
      if (message === "Equipment not found.") continue;
      console.error(`[equipment-display] current publish failed for ${equipmentRef}: ${message}`);
    }
  }
}

async function publishCurrentEquipmentDisplaySet(store: EquipmentCalendarStore) {
  await publishCurrentEquipmentDisplays(
    store,
    listEquipmentDisplayTargets().map((target) => target.publicRef)
  );
}

function scheduleCurrentEquipmentDisplayRefresh(store: EquipmentCalendarStore) {
  if (equipmentDisplayRefreshTimer) {
    clearTimeout(equipmentDisplayRefreshTimer);
    equipmentDisplayRefreshTimer = null;
  }
  if (getEquipmentDisplayBlobDisabledReason()) return;
  const nextRefresh = findNextEquipmentDisplayRefreshPlan(store, EQUIPMENT_DISPLAY_TIME_ZONE);
  if (!nextRefresh) return;
  const delayMs = Math.max(1000, nextRefresh.refreshAt.getTime() - Date.now() + 250);
  equipmentDisplayRefreshTimer = setTimeout(() => {
    const latestStore = loadEquipmentCalendarStore();
    const refreshedTargets =
      findNextEquipmentDisplayRefreshPlan(latestStore, EQUIPMENT_DISPLAY_TIME_ZONE, new Date())?.equipmentRefs ?? nextRefresh.equipmentRefs;
    void publishCurrentEquipmentDisplays(latestStore, refreshedTargets).finally(() => {
      scheduleCurrentEquipmentDisplayRefresh(latestStore);
    });
  }, delayMs);
}

function scheduleEquipmentDisplayBlobPublish(store: EquipmentCalendarStore, targets: EquipmentDisplayPublishTarget[]) {
  scheduleCurrentEquipmentDisplayRefresh(store);
  if (targets.length === 0) return;
  if (getEquipmentDisplayBlobDisabledReason()) return;
  void (async () => {
    for (const target of targets) {
      try {
        await publishEquipmentDisplayToBlob(store, {
          equipmentRef: target.equipmentRef,
          date: target.date,
          timeZone: EQUIPMENT_DISPLAY_TIME_ZONE,
          prefix: EQUIPMENT_DISPLAY_BLOB_PREFIX,
          publishCurrentAlias: target.publishCurrentAlias
        });
      } catch (error) {
        const { disabled, message } = handleEquipmentDisplayBlobPublishError(error);
        if (disabled) return;
        console.error(`[equipment-display] blob publish failed for ${target.equipmentRef} ${target.date}: ${message}`);
      }
    }
  })();
}

function bookingSharesEquipment(a: EquipmentCalendarBooking, b: EquipmentCalendarBooking) {
  const bSet = new Set(b.equipmentIds);
  return a.equipmentIds.some((id) => bSet.has(id));
}

function bookingOverlaps(a: EquipmentCalendarBooking, b: EquipmentCalendarBooking) {
  if (a.date !== b.date) return false;
  const aStart = toCalendarMinutes(a.start);
  const aEnd = toCalendarMinutes(a.end);
  const bStart = toCalendarMinutes(b.start);
  const bEnd = toCalendarMinutes(b.end);
  return aStart < bEnd && bStart < aEnd;
}

function bookingSeriesFallbackKey(booking: EquipmentCalendarBooking) {
  const equipmentSignature = [...booking.equipmentIds].sort().join("|");
  const createdBy = booking.createdByUserId ? String(booking.createdByUserId) : "";
  return `${createdBy}::${booking.createdAt}::${booking.title}::${booking.start}::${booking.end}::${equipmentSignature}::${booking.notes}`;
}

function getBookingSeriesMembers(reference: EquipmentCalendarBooking, store: EquipmentCalendarStore) {
  if (reference.seriesId) {
    return store.bookings.filter((booking) => booking.seriesId === reference.seriesId);
  }
  const fallbackKey = bookingSeriesFallbackKey(reference);
  return store.bookings.filter((booking) => !booking.seriesId && bookingSeriesFallbackKey(booking) === fallbackKey);
}

function ensureBookingReferencesExist(
  booking: Pick<EquipmentCalendarBooking, "equipmentIds">,
  store: EquipmentCalendarStore
) {
  const equipmentSet = new Set(store.equipment.map((item) => item.id));
  for (const equipmentId of booking.equipmentIds) {
    if (!equipmentSet.has(equipmentId)) {
      throw new Error("One or more selected equipment items no longer exist.");
    }
  }
}

function ensureBookingReferencesAvailable(
  booking: Pick<EquipmentCalendarBooking, "equipmentIds">,
  store: EquipmentCalendarStore,
  options: { allowedUnavailableEquipmentIds?: string[] } = {}
) {
  const allowedUnavailableEquipmentIds = new Set(options.allowedUnavailableEquipmentIds ?? []);
  for (const equipmentId of booking.equipmentIds) {
    const equipment = store.equipment.find((item) => item.id === equipmentId);
    if (!equipment) continue;
    if (!equipment.isAvailable && !allowedUnavailableEquipmentIds.has(equipmentId)) {
      const reason = equipment.unavailableReason.trim();
      throw new Error(
        reason
          ? `${equipment.name} is unavailable: ${reason}`
          : `${equipment.name} is unavailable for booking.`
      );
    }
  }
}

function normalizeBookingInput(
  input: {
    title: string;
    date: string;
    start: string;
    end: string;
    equipmentIds: string[];
    notes?: string;
  },
  store: EquipmentCalendarStore,
  options: {
    allowPastStart?: boolean;
    allowedUnavailableEquipmentIds?: string[];
  } = {}
): Omit<
  EquipmentCalendarBooking,
  "id" | "createdAt" | "updatedAt" | "bookedByUserId" | "bookedByName" | "createdByUserId" | "updatedByUserId"
> {
  const title = input.title.trim();
  const date = input.date.trim();
  const start = input.start.trim();
  const end = input.end.trim();
  const notes = (input.notes ?? "").trim();
  const equipmentIds = Array.from(
    new Set(
      input.equipmentIds
        .map((item) => item.trim())
        .filter(Boolean)
    )
  );

  if (!CALENDAR_DATE_ONLY.test(date)) throw new Error("Date must use YYYY-MM-DD format.");
  if (!CALENDAR_TIME_ONLY.test(start) || !CALENDAR_TIME_ONLY.test(end)) {
    throw new Error("Start and end times must use HH:MM format.");
  }
  if (toCalendarMinutes(start) >= toCalendarMinutes(end)) {
    throw new Error("Booking end time must be later than start time.");
  }
  if (equipmentIds.length === 0) throw new Error("Select at least one equipment item.");
  const startsAt = toCalendarDateTime(date, start);
  if (Number.isNaN(startsAt.getTime())) {
    throw new Error("Invalid booking date or time.");
  }
  if (!options.allowPastStart && startsAt.getTime() < Date.now()) {
    throw new Error("Bookings cannot start in the past.");
  }

  const booking = {
    title,
    date,
    start,
    end,
    equipmentIds,
    notes
  };
  ensureBookingReferencesExist(booking, store);
  ensureBookingReferencesAvailable(booking, store, {
    allowedUnavailableEquipmentIds: options.allowedUnavailableEquipmentIds
  });
  return booking;
}

function assertBookingConflicts(
  booking: EquipmentCalendarBooking,
  existing: EquipmentCalendarBooking[],
  ignoreBookingId?: string
) {
  const conflict = existing.find((candidate) => {
    if (ignoreBookingId && candidate.id === ignoreBookingId) return false;
    if (!bookingSharesEquipment(booking, candidate)) return false;
    return bookingOverlaps(booking, candidate);
  });
  if (!conflict) return;
  throw new Error(
    `Booking conflict for ${booking.date} ${booking.start}-${booking.end} (${conflict.title || "existing booking"}).`
  );
}

class EquipmentCalendarPermissionError extends Error {}

class EquipmentCalendarFeedbackRequiredError extends Error {
  bookingId: string;

  constructor(bookingId: string) {
    super("Leave feedback on your last booking before creating a new one.");
    this.bookingId = bookingId;
  }
}

function assertEquipmentBookingWritePermission(
  actor: { id: number; role: "admin" | "user" },
  booking: Pick<EquipmentCalendarBooking, "createdByUserId">
) {
  if (actor.role === "admin") return;
  if (booking.createdByUserId === actor.id) return;
  throw new EquipmentCalendarPermissionError("Only the booking owner or an admin can modify this booking.");
}

function bookingHasFeedback(booking: Pick<EquipmentCalendarBooking, "notes">) {
  return booking.notes.includes(EQUIPMENT_CALENDAR_FEEDBACK_MARKER);
}

function findLatestCompletedBooking(store: EquipmentCalendarStore, now = Date.now()) {
  return [...store.bookings]
    .map((booking) => ({
      booking,
      completedAt: new Date(`${booking.date}T${booking.end}:00`).getTime()
    }))
    .filter(({ completedAt }) => Number.isFinite(completedAt) && completedAt <= now)
    .sort((a, b) => {
      if (a.completedAt !== b.completedAt) return b.completedAt - a.completedAt;
      return b.booking.updatedAt.localeCompare(a.booking.updatedAt);
    })[0]?.booking ?? null;
}

function findLatestCompletedBookingForUser(store: EquipmentCalendarStore, userId: number, now = Date.now()) {
  return [...store.bookings]
    .filter((booking) => booking.bookedByUserId === userId || booking.createdByUserId === userId)
    .map((booking) => ({
      booking,
      completedAt: new Date(`${booking.date}T${booking.end}:00`).getTime()
    }))
    .filter(({ completedAt }) => Number.isFinite(completedAt) && completedAt <= now)
    .sort((a, b) => {
      if (a.completedAt !== b.completedAt) return b.completedAt - a.completedAt;
      return b.booking.updatedAt.localeCompare(a.booking.updatedAt);
    })[0]?.booking ?? null;
}

function findPendingFeedbackBookingForUser(store: EquipmentCalendarStore, userId: number, now = Date.now()) {
  const latestCompletedBooking = findLatestCompletedBookingForUser(store, userId, now);
  if (!latestCompletedBooking) return null;
  return bookingHasFeedback(latestCompletedBooking) ? null : latestCompletedBooking;
}

function createEquipmentCalendarItem(
  input: { name: string; location: string; manufacturer: string; sortOrder?: number; isAvailable?: boolean; unavailableReason?: string },
  userId: number
) {
  const store = loadEquipmentCalendarStore();
  const name = input.name.trim();
  const location = input.location.trim();
  const manufacturer = input.manufacturer.trim();
  const isAvailable = input.isAvailable ?? true;
  const unavailableReason = isAvailable ? "" : (input.unavailableReason ?? "").trim();
  if (!name) throw new Error("Equipment name is required.");
  if (!location) throw new Error("Equipment location is required.");
  if (!manufacturer) throw new Error("Equipment manufacturer is required.");
  if (!isAvailable && !unavailableReason) throw new Error("Provide a reason when equipment is unavailable.");
  if (
    store.equipment.some(
      (item) => item.name.trim().toLowerCase() === name.toLowerCase() && item.location.trim().toLowerCase() === location.toLowerCase()
    )
  ) {
    throw new Error("An equipment entry with this name already exists in that location.");
  }
  const now = new Date().toISOString();
  const maxSortOrder = store.equipment.reduce((max, item) => Math.max(max, item.sortOrder), -1);
  const equipment: EquipmentCalendarItem = {
    id: crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex"),
    name,
    location,
    manufacturer,
    sortOrder: typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder) ? input.sortOrder : maxSortOrder + 1,
    isAvailable,
    unavailableReason,
    createdAt: now,
    createdByUserId: userId
  };
  store.equipment = [...store.equipment, equipment];
  saveEquipmentCalendarStore(store);
  saveEquipmentCalendarUndoAction({
    type: "create_equipment",
    equipment,
    createdAt: new Date().toISOString()
  });
  return { equipment };
}

function updateEquipmentCalendarItem(
  id: string,
  input: { name: string; location: string; manufacturer: string; sortOrder?: number; isAvailable?: boolean; unavailableReason?: string }
) {
  const store = loadEquipmentCalendarStore();
  const current = store.equipment.find((item) => item.id === id);
  if (!current) throw new Error("Equipment not found.");

  const name = input.name.trim();
  const location = input.location.trim();
  const manufacturer = input.manufacturer.trim();
  const isAvailable = input.isAvailable ?? true;
  const unavailableReason = isAvailable ? "" : (input.unavailableReason ?? "").trim();
  if (!name) throw new Error("Equipment name is required.");
  if (!location) throw new Error("Equipment location is required.");
  if (!manufacturer) throw new Error("Equipment manufacturer is required.");
  if (!isAvailable && !unavailableReason) throw new Error("Provide a reason when equipment is unavailable.");
  if (
    store.equipment.some(
      (item) =>
        item.id !== id &&
        item.name.trim().toLowerCase() === name.toLowerCase() &&
        item.location.trim().toLowerCase() === location.toLowerCase()
    )
  ) {
    throw new Error("An equipment entry with this name already exists in that location.");
  }

  const equipment: EquipmentCalendarItem = {
    ...current,
    name,
    location,
    manufacturer,
    sortOrder: typeof input.sortOrder === "number" && Number.isFinite(input.sortOrder) ? input.sortOrder : current.sortOrder,
    isAvailable,
    unavailableReason
  };
  store.equipment = store.equipment.map((item) => (item.id === id ? equipment : item));
  saveEquipmentCalendarStore(store);
  saveEquipmentCalendarUndoAction({
    type: "update_equipment",
    before: current,
    after: equipment,
    createdAt: new Date().toISOString()
  });
  return { equipment };
}

function deleteEquipmentCalendarItem(id: string) {
  const store = loadEquipmentCalendarStore();
  const current = store.equipment.find((item) => item.id === id);
  if (!current) throw new Error("Equipment not found.");

  const removedBookings = store.bookings.filter((booking) => booking.equipmentIds.includes(id));
  store.equipment = store.equipment.filter((item) => item.id !== id);
  store.bookings = store.bookings.filter((booking) => !booking.equipmentIds.includes(id));
  saveEquipmentCalendarStore(store);
  saveEquipmentCalendarUndoAction({
    type: "delete_equipment",
    equipment: current,
    deletedBookings: removedBookings,
    createdAt: new Date().toISOString()
  });
  if (removedBookings.length > 0) {
    scheduleEquipmentDisplayBlobPublish(store, collectEquipmentDisplayPublishTargets(store, removedBookings));
  }
  return { ok: true, deletedBookings: removedBookings.length };
}

function undoEquipmentCalendarAdminAction() {
  const action = loadEquipmentCalendarUndoAction();
  if (!action) {
    throw new Error("No admin equipment action to undo.");
  }

  const store = loadEquipmentCalendarStore();
  if (action.type === "create_equipment") {
    const exists = store.equipment.some((item) => item.id === action.equipment.id);
    if (!exists) {
      throw new Error("Cannot undo create because the equipment no longer exists.");
    }
    store.equipment = store.equipment.filter((item) => item.id !== action.equipment.id);
    store.bookings = store.bookings.filter((booking) => !booking.equipmentIds.includes(action.equipment.id));
    saveEquipmentCalendarStore(store);
    saveEquipmentCalendarUndoAction(null);
    return { ok: true, undone: action.type };
  }

  if (action.type === "update_equipment") {
    const current = store.equipment.find((item) => item.id === action.after.id);
    if (!current) {
      throw new Error("Cannot undo update because the equipment no longer exists.");
    }
    if (
      store.equipment.some(
        (item) =>
          item.id !== action.before.id &&
          item.name.trim().toLowerCase() === action.before.name.trim().toLowerCase() &&
          item.location.trim().toLowerCase() === action.before.location.trim().toLowerCase()
      )
    ) {
      throw new Error("Cannot undo update because that name/location is already taken.");
    }
    store.equipment = store.equipment.map((item) => (item.id === action.before.id ? action.before : item));
    saveEquipmentCalendarStore(store);
    saveEquipmentCalendarUndoAction(null);
    const affectedBookings = store.bookings.filter((booking) => booking.equipmentIds.includes(action.before.id));
    if (affectedBookings.length > 0) {
      scheduleEquipmentDisplayBlobPublish(store, collectEquipmentDisplayPublishTargets(store, affectedBookings));
    }
    return { ok: true, undone: action.type, equipment: action.before };
  }

  const equipmentExists = store.equipment.some((item) => item.id === action.equipment.id);
  if (equipmentExists) {
    throw new Error("Cannot undo delete because the equipment id is already in use.");
  }
  if (
    store.equipment.some(
      (item) =>
        item.name.trim().toLowerCase() === action.equipment.name.trim().toLowerCase() &&
        item.location.trim().toLowerCase() === action.equipment.location.trim().toLowerCase()
    )
  ) {
    throw new Error("Cannot undo delete because that name/location already exists.");
  }
  const conflictingBookingId = action.deletedBookings.find((booking) => store.bookings.some((existing) => existing.id === booking.id));
  if (conflictingBookingId) {
    throw new Error("Cannot undo delete because one of the deleted booking ids is already in use.");
  }
  store.equipment = [...store.equipment, action.equipment];
  store.bookings = [...store.bookings, ...action.deletedBookings];
  saveEquipmentCalendarStore(store);
  saveEquipmentCalendarUndoAction(null);
  if (action.deletedBookings.length > 0) {
    scheduleEquipmentDisplayBlobPublish(store, collectEquipmentDisplayPublishTargets(store, action.deletedBookings));
  }
  return {
    ok: true,
    undone: action.type,
    equipment: action.equipment,
    restoredBookings: action.deletedBookings.length
  };
}

function createEquipmentCalendarBookings(
  inputs: Array<{
    title: string;
    date: string;
    start: string;
    end: string;
    equipmentIds: string[];
    notes?: string;
  }>,
  actor: { id: number; name: string; role: "admin" | "user" }
) {
  const store = loadEquipmentCalendarStore();
  const pendingFeedbackBooking = findPendingFeedbackBookingForUser(store, actor.id);
  if (pendingFeedbackBooking) {
    throw new EquipmentCalendarFeedbackRequiredError(pendingFeedbackBooking.id);
  }
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error("At least one booking is required.");
  }
  const now = new Date().toISOString();
  const seriesId = inputs.length > 1 ? (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex")) : undefined;
  const bookings = inputs.map((input) => {
    const normalized = normalizeBookingInput(input, store);
    const booking: EquipmentCalendarBooking = {
      id: crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex"),
      createdAt: now,
      updatedAt: now,
      seriesId,
      bookedByUserId: actor.id,
      bookedByName: actor.name,
      createdByUserId: actor.id,
      updatedByUserId: actor.id,
      ...normalized
    };
    return booking;
  });

  for (let index = 0; index < bookings.length; index += 1) {
    const booking = bookings[index];
    assertBookingConflicts(booking, store.bookings);
    assertBookingConflicts(booking, bookings.slice(0, index));
  }

  store.bookings = [...store.bookings, ...bookings];
  saveEquipmentCalendarStore(store);
  scheduleEquipmentDisplayBlobPublish(store, collectEquipmentDisplayPublishTargets(store, bookings));
  return { bookings };
}

function updateEquipmentCalendarBooking(
  id: string,
  input: {
    title?: string;
    date?: string;
    start?: string;
    end?: string;
    equipmentIds?: string[];
    notes?: string;
  },
  actor: { id: number; role: "admin" | "user" }
) {
  const store = loadEquipmentCalendarStore();
  const current = store.bookings.find((booking) => booking.id === id);
  if (!current) throw new Error("Booking not found.");
  assertEquipmentBookingWritePermission(actor, current);

  const timingChanged = input.date !== undefined || input.start !== undefined || input.end !== undefined;
  const mergedInput = {
    title: input.title ?? current.title,
    date: input.date ?? current.date,
    start: input.start ?? current.start,
    end: input.end ?? current.end,
    equipmentIds: input.equipmentIds ?? current.equipmentIds,
    notes: input.notes ?? current.notes
  };
  const normalized = normalizeBookingInput(mergedInput, store, {
    allowPastStart: !timingChanged,
    allowedUnavailableEquipmentIds: current.equipmentIds
  });
  const updated: EquipmentCalendarBooking = {
    ...current,
    ...normalized,
    updatedAt: new Date().toISOString(),
    updatedByUserId: actor.id
  };
  assertBookingConflicts(updated, store.bookings, id);

  store.bookings = store.bookings.map((booking) => (booking.id === id ? updated : booking));
  saveEquipmentCalendarStore(store);
  scheduleEquipmentDisplayBlobPublish(store, collectEquipmentDisplayPublishTargets(store, [current, updated]));
  return { booking: updated };
}

function deleteEquipmentCalendarBooking(
  id: string,
  actor: { id: number; role: "admin" | "user" },
  scope: EquipmentCalendarDeleteScope
) {
  const store = loadEquipmentCalendarStore();
  const existing = store.bookings.find((booking) => booking.id === id);
  if (!existing) {
    throw new Error("Booking not found.");
  }
  const targets = scope === "series" ? getBookingSeriesMembers(existing, store) : [existing];
  if (targets.length === 0) {
    throw new Error("Booking not found.");
  }
  targets.forEach((booking) => {
    assertEquipmentBookingWritePermission(actor, booking);
  });
  const targetIds = new Set(targets.map((booking) => booking.id));
  const before = store.bookings.length;
  store.bookings = store.bookings.filter((booking) => !targetIds.has(booking.id));
  if (store.bookings.length === before || store.bookings.length !== before - targetIds.size) {
    throw new Error("Booking not found.");
  }
  saveEquipmentCalendarStore(store);
  scheduleEquipmentDisplayBlobPublish(store, collectEquipmentDisplayPublishTargets(store, targets));
  return { ok: true, deletedCount: targetIds.size };
}

function decodeHtml(value: string) {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, "\"")
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'");
}

function stripTags(value: string) {
  return decodeHtml(value.replace(/<[^>]+>/g, "")).trim();
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function extractSection(contentHtml: string | null | undefined, heading: string) {
  if (!contentHtml) return null;
  const pattern = new RegExp(`<h2>${escapeRegExp(heading)}</h2>(.*?)(?=<h2>|<h1>|$)`, "is");
  const match = contentHtml.match(pattern);
  return match ? match[1] : null;
}

function extractListItems(sectionHtml: string | null | undefined) {
  if (!sectionHtml) return [];
  const items: string[] = [];
  const regex = /<li>(.*?)<\/li>/gis;
  let match = regex.exec(sectionHtml);
  while (match) {
    const text = stripTags(match[1]);
    if (text) items.push(text);
    match = regex.exec(sectionHtml);
  }
  return items;
}

function parseTimelineItems(items: string[], baseDate?: Date | null) {
  const timeline: CalendarTimelineItem[] = [];
  for (const item of items) {
    const match = CALENDAR_DATE_LINE.exec(item);
    if (match) {
      const [, date, startTime, endTime, text] = match;
      timeline.push({
        date,
        startTime: startTime || "",
        endTime: endTime || "",
        text: text.trim()
      });
      continue;
    }
    const dayMatch = CALENDAR_DAY_LINE.exec(item);
    if (dayMatch && baseDate) {
      const dayOffset = Number(dayMatch[1]);
      if (Number.isNaN(dayOffset)) continue;
      const target = new Date(baseDate);
      target.setDate(target.getDate() + dayOffset);
      timeline.push({
        date: toISODateLocal(target),
        startTime: "",
        endTime: "",
        text: dayMatch[2].trim()
      });
    }
  }
  return timeline;
}

function parseExperimentSection(contentHtml: string | null | undefined) {
  const section = extractSection(contentHtml, "Experiment");
  const items = extractListItems(section);
  const data: Record<string, string> = {};
  for (const item of items) {
    if (!item.includes(":")) continue;
    const [rawKey, ...rest] = item.split(":");
    const key = rawKey.trim().toLowerCase();
    const value = rest.join(":").trim();
    if (key === "status") {
      data.status = normalizeCalendarStatus(value);
    } else if (key === "start") {
      data.startDate = value;
    } else if (key === "end") {
      data.endDate = value;
    } else if (key === "start time") {
      data.startTime = value;
    } else if (key === "end time") {
      data.endTime = value;
    } else if (key === "project") {
      data.project = value;
    } else if (key === "repeat") {
      data.recurrenceFrequency = normalizeCalendarRecurrenceFrequency(value);
    } else if (key === "repeat until") {
      data.recurrenceUntil = value;
    }
  }
  return data;
}

function buildExperimentSection(experiment: CalendarExperiment) {
  const startDate = experiment.startDate ?? "";
  const endDate = experiment.endDate ?? "";
  const startTime = experiment.startTime ?? "";
  const endTime = experiment.endTime ?? "";
  const project = experiment.project ?? "";
  const items: string[] = [];
  if (project) items.push(`<li><p>Project: ${escapeHtml(project)}</p></li>`);
  if (startDate) items.push(`<li><p>Start: ${escapeHtml(startDate)}</p></li>`);
  if (endDate) items.push(`<li><p>End: ${escapeHtml(endDate)}</p></li>`);
  if (startTime) items.push(`<li><p>Start Time: ${escapeHtml(startTime)}</p></li>`);
  if (endTime) items.push(`<li><p>End Time: ${escapeHtml(endTime)}</p></li>`);
  if (experiment.recurrenceFrequency && experiment.recurrenceFrequency !== "none") {
    items.push(`<li><p>Repeat: ${escapeHtml(experiment.recurrenceFrequency)}</p></li>`);
  }
  if (experiment.recurrenceUntil) {
    items.push(`<li><p>Repeat Until: ${escapeHtml(experiment.recurrenceUntil)}</p></li>`);
  }
  return `<h2>Experiment</h2><ul>${items.join("")}</ul>`;
}

function buildTimelineSection(timeline: CalendarTimelineItem[]) {
  const items = (timeline || []).map((item) => {
    const dateStr = item.date || "";
    const startTime = item.startTime || "";
    const endTime = item.endTime || "";
    const text = item.text || "";
    let timePart = "";
    if (startTime && endTime) {
      timePart = ` ${startTime}-${endTime}`;
    } else if (startTime) {
      timePart = ` ${startTime}`;
    }
    const line = `${dateStr}${timePart} - ${text}`.trim();
    return `<li><p>${escapeHtml(line)}</p></li>`;
  });
  return `<h2>Timeline</h2><ul>${items.join("")}</ul>`;
}

function replaceSection(contentHtml: string, heading: string, newSectionHtml: string) {
  const pattern = new RegExp(`<h2>${escapeRegExp(heading)}</h2>.*?(?=<h2>|<h1>|$)`, "is");
  if (pattern.test(contentHtml)) {
    return contentHtml.replace(pattern, newSectionHtml);
  }
  return `${contentHtml.trim()}${newSectionHtml}`;
}

function extractTimelineLabel(contentHtml: string | null | undefined) {
  const match = CALENDAR_TIMELINE_LABEL.exec(contentHtml ?? "");
  if (!match) return "";
  return stripTags(match[1]);
}

function extractDayLines(contentHtml: string | null | undefined) {
  if (!contentHtml) return [];
  const lines: string[] = [];
  const regex = /Day\s+\d+\s*[\|\-\u2013:].+?(?=<br>|<\/p>|\n|$)/gi;
  let match = regex.exec(contentHtml);
  while (match) {
    lines.push(stripTags(match[0]));
    match = regex.exec(contentHtml);
  }
  return lines;
}

function parseTitleDate(title: string | null | undefined) {
  const match = CALENDAR_TITLE_DATE.exec(title ?? "");
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!year || !month || !day) return null;
  const date = new Date(year, month - 1, day);
  return Number.isNaN(date.getTime()) ? null : date;
}

function mergeCalendarMetadata(existing: Record<string, unknown> | null | undefined, labCalendar: Record<string, unknown>) {
  return { ...(existing ?? {}), labCalendar };
}

async function listEntriesForCalendar(
  db: Db,
  user: AuthUser,
  from: string,
  to: string
): Promise<Array<{ id: number; title: string; contentHtml: string; updatedAt: string }>> {
  const activeFilters: string[] = [];
  const params: Array<string | number> = [];
  const baseSelect =
    user.role === "admin"
      ? `SELECT entries.* FROM entries`
      : `SELECT DISTINCT entries.*, entry_shares.permission AS share_permission
         FROM entries
         LEFT JOIN entry_shares ON entry_shares.entry_id = entries.id AND entry_shares.user_id = ?`;

  if (user.role !== "admin") {
    params.push(user.id);
    activeFilters.push(
      "(entries.created_by = ? OR entry_shares.user_id = ? OR LOWER(entries.project) = ? OR LOWER(entries.project) LIKE ?)"
    );
    params.push(
      user.id,
      user.id,
      NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase(),
      `${NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase()}/%`
    );
  }

  const parseDate = (value: string, endOfDay: boolean) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    if (endOfDay) {
      date.setHours(23, 59, 59, 999);
    } else {
      date.setHours(0, 0, 0, 0);
    }
    return date.toISOString();
  };

  if (from) {
    const fromIso = parseDate(from, false);
    if (fromIso) {
      activeFilters.push("entries.updated_at >= ?");
      params.push(fromIso);
    }
  }
  if (to) {
    const toIso = parseDate(to, true);
    if (toIso) {
      activeFilters.push("entries.updated_at <= ?");
      params.push(toIso);
    }
  }

  const whereClause = activeFilters.length ? `WHERE ${activeFilters.join(" AND ")}` : "";
  const rows = await db.all<any[]>(
    `${baseSelect} ${whereClause} ORDER BY entries.updated_at DESC`,
    ...params
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    contentHtml: row.content_html,
    updatedAt: row.updated_at
  }));
}

async function getEntryForCalendar(db: Db, user: AuthUser, id: number) {
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) return null;
  if (!canReadEntry(access)) return null;
  const row = await db.get<{
    title: string;
    project: string | null;
    tags: string | null;
    content_html: string;
    metadata_json: string | null;
  }>("SELECT title, project, tags, content_html, metadata_json FROM entries WHERE id = ?", id);
  if (!row) return null;
  return {
    title: row.title,
    project: row.project,
    tags: row.tags ? row.tags.split(",").filter(Boolean) : [],
    contentHtml: row.content_html,
    metadata: row.metadata_json ? safeParseJson(row.metadata_json) : {}
  };
}

function computeCalendarDateRange(config: CalendarConfig) {
  const lookback = Math.max(Number(config.entriesLookbackDays ?? 120), 1);
  const today = new Date();
  const start = new Date(today);
  start.setDate(today.getDate() - lookback);
  return { from: toISODateLocal(start), to: toISODateLocal(today) };
}

function computeCalendarYearRange() {
  const today = new Date();
  const start = new Date(today.getFullYear(), 0, 1);
  const end = new Date(today.getFullYear(), 11, 31);
  return { from: toISODateLocal(start), to: toISODateLocal(end) };
}

async function calendarSyncPull(db: Db, user: AuthUser) {
  const store = await loadCalendarStoreWithOwnerBackfill(db);
  const config = loadCalendarConfig();
  const { from, to } = computeCalendarDateRange(config);
  let entries = await listEntriesForCalendar(db, user, from, to);
  if (entries.length < 5) {
    const yearRange = computeCalendarYearRange();
    entries = await listEntriesForCalendar(db, user, yearRange.from, yearRange.to);
  }

  const experiments = getOwnedCalendarExperimentsForUser(store, user.id);
  const experimentsByEntry = new Map<number, CalendarExperiment>();
  experiments.forEach((exp) => {
    if (typeof exp.labbookEntryId === "number") {
      experimentsByEntry.set(exp.labbookEntryId, exp);
    }
  });

  let updated = 0;
  let imported = 0;
  const nowIso = new Date().toISOString();

  for (const entry of entries) {
    const baseDate = parseTitleDate(entry.title);
    let timeline = parseTimelineItems(extractListItems(extractSection(entry.contentHtml, "Timeline")), baseDate);
    if (!timeline.length) {
      const dayLines = extractDayLines(entry.contentHtml);
      if (dayLines.length && baseDate) {
        timeline = parseTimelineItems(dayLines, baseDate);
      }
    }
    const timelineLabel = extractTimelineLabel(entry.contentHtml);
    const expFields = parseExperimentSection(entry.contentHtml);
    if (!timeline.length && Object.keys(expFields).length === 0) {
      continue;
    }

    const existing = experimentsByEntry.get(entry.id);
    if (existing) {
      const lastSync = existing.labbookUpdatedAt ?? "";
      if (entry.updatedAt && lastSync && entry.updatedAt <= lastSync) {
        if (timelineLabel && existing.title !== timelineLabel) {
          existing.title = timelineLabel;
          existing.updatedAt = nowIso;
          updated += 1;
        }
        continue;
      }
      existing.labbookTitle = entry.title || existing.labbookTitle;
      existing.title = timelineLabel || entry.title || existing.title;
      existing.timeline = timeline.length ? timeline : existing.timeline;
      existing.project = expFields.project ?? existing.project;
      existing.status = normalizeCalendarStatus(expFields.status ?? existing.status);
      if (expFields.startDate) existing.startDate = expFields.startDate;
      if (expFields.endDate) existing.endDate = expFields.endDate;
      if (expFields.recurrenceFrequency) existing.recurrenceFrequency = normalizeCalendarRecurrenceFrequency(expFields.recurrenceFrequency);
      if (typeof expFields.recurrenceUntil === "string") existing.recurrenceUntil = expFields.recurrenceUntil;
      normalizeCalendarSharing(existing);
      updateCalendarExperimentDates(existing);
      existing.labbookUpdatedAt = entry.updatedAt;
      existing.updatedAt = nowIso;
      updated += 1;
    } else {
      const exp: CalendarExperiment = {
        id: crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex"),
        title: timelineLabel || entry.title || "Untitled",
        labbookTitle: entry.title || "Untitled",
        project: expFields.project ?? "",
        status: normalizeCalendarStatus(expFields.status),
        startDate: expFields.startDate ?? "",
        endDate: expFields.endDate ?? "",
        notes: "",
        timeline,
        labbookEntryId: entry.id,
        labbookUpdatedAt: entry.updatedAt,
        updatedAt: nowIso,
        createdByUserId: user.id,
        createdByName: user.name,
        isPrivate: true,
        sharedWithAllLabMembers: false,
        sharedWithUserIds: [],
        color: "sky",
        recurrenceFrequency: normalizeCalendarRecurrenceFrequency(expFields.recurrenceFrequency),
        recurrenceUntil: expFields.recurrenceUntil ?? ""
      };
      normalizeCalendarSharing(exp);
      updateCalendarExperimentDates(exp);
      store.experiments = [...(store.experiments ?? []), exp];
      experimentsByEntry.set(entry.id, exp);
      imported += 1;
    }
  }

  saveCalendarStore(store);
  return { imported, updated };
}

async function calendarSyncPush(db: Db, user: AuthUser) {
  const store = await loadCalendarStoreWithOwnerBackfill(db);
  const experiments = getOwnedCalendarExperimentsForUser(store, user.id);
  let pushed = 0;
  const created = 0;
  const nowIso = new Date().toISOString();

  for (const exp of experiments) {
    if (!exp.id) {
      exp.id = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex");
    }
    const timeline = exp.timeline ?? [];
    const entryId = exp.labbookEntryId;

    if (entryId) {
      const entry = await getEntryForCalendar(db, user, entryId);
      if (!entry) continue;
      const experimentSection = buildExperimentSection(exp);
      const timelineSection = buildTimelineSection(timeline);
      let contentHtml = replaceSection(entry.contentHtml, "Experiment", experimentSection);
      contentHtml = replaceSection(contentHtml, "Timeline", timelineSection);
      const metadata = mergeCalendarMetadata(entry.metadata ?? {}, {
        experimentId: exp.id,
        timeline,
        status: normalizeCalendarStatus(exp.status)
      });
      await updateEntryForUser(db, user, entryId, {
        title: exp.labbookTitle || entry.title || exp.title || "Untitled",
        project: entry.project ?? null,
        tags: entry.tags,
        contentHtml,
        metadata,
        agentId: "lab-calendar"
      });
      exp.labbookUpdatedAt = nowIso;
      pushed += 1;
    }

    exp.createdByUserId = user.id;
    exp.createdByName = user.name;
    normalizeCalendarSharing(exp);
    exp.updatedAt = nowIso;
  }

  saveCalendarStore(store);
  return { pushed, created };
}

function addDaysToIsoDate(date: string, deltaDays: number) {
  if (!CALENDAR_DATE_ONLY.test(date)) return date;
  const next = new Date(`${date}T12:00:00`);
  next.setDate(next.getDate() + deltaDays);
  return toISODateLocal(next);
}

function calendarReminderReceiptKey(input: {
  experimentId: string;
  userId: number;
  offsetDays: number;
  eventDate: string;
  eventStartTime?: string;
}) {
  return [input.experimentId, input.userId, input.offsetDays, input.eventDate, input.eventStartTime || ""].join("|");
}

function buildCalendarReminderEmailText(payload: {
  userName: string;
  title: string;
  eventDate: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  presenterName?: string;
  offsetDays: number;
  notes?: string;
}) {
  const firstName = payload.userName.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const lines = [
    greeting,
    "",
    `Reminder: "${payload.title}" is in ${payload.offsetDays} day${payload.offsetDays === 1 ? "" : "s"}.`,
    "",
    `Date: ${payload.eventDate}`
  ];
  if (payload.startTime || payload.endTime) {
    lines.push(`Time: ${payload.startTime || "TBD"}${payload.endTime ? ` - ${payload.endTime}` : ""}`);
  }
  if (payload.location) {
    lines.push(`Location: ${payload.location}`);
  }
  if (payload.presenterName) {
    lines.push(`Presenter: ${payload.presenterName}`);
  }
  if (payload.notes?.trim()) {
    lines.push("", "Notes:", payload.notes.trim());
  }
  return lines.join("\n");
}

let calendarReminderScanInFlight = false;

async function runCalendarReminderScan() {
  if (calendarReminderScanInFlight) return;
  calendarReminderScanInFlight = true;
  try {
    const store = loadCalendarStore();
    const receiptStore = loadCalendarReminderReceiptStore();
    const receiptsByKey = new Set((receiptStore.receipts ?? []).map((receipt) => receipt.key));
    const todayIso = toISODateLocal(new Date());
    const db = await getDb();
    const recipientUserIds = Array.from(
      new Set(
        (store.experiments ?? [])
          .map((experiment) => parseUserId(experiment.assignedUserId) ?? parseUserId(experiment.presenterUserId))
          .filter((id): id is number => Boolean(id))
      )
    );
    if (!recipientUserIds.length) return;
    const placeholders = recipientUserIds.map(() => "?").join(", ");
    const recipients = await db.all<Array<{ id: number; email: string; name: string }>>(
      `SELECT id, email, name FROM users WHERE id IN (${placeholders})`,
      ...recipientUserIds
    );
    const recipientById = new Map(recipients.map((row) => [row.id, row]));
    let changed = false;

    for (const experiment of store.experiments ?? []) {
      const eventDate = normalizeCalendarDateValue(experiment.startDate);
      if (!eventDate || eventDate < todayIso) continue;
      const targetUserId = parseUserId(experiment.assignedUserId) ?? parseUserId(experiment.presenterUserId);
      if (!targetUserId) continue;
      const recipient = recipientById.get(targetUserId);
      if (!recipient?.email) continue;
      const reminderOffsets = normalizeCalendarReminderOffsets(experiment.reminderOffsetsDays);
      for (const offsetDays of reminderOffsets) {
        const triggerDate = addDaysToIsoDate(eventDate, -offsetDays);
        if (triggerDate !== todayIso) continue;
        const receiptKey = calendarReminderReceiptKey({
          experimentId: experiment.id,
          userId: targetUserId,
          offsetDays,
          eventDate,
          eventStartTime: experiment.startTime
        });
        if (receiptsByKey.has(receiptKey)) continue;
        await sendAuthEmail({
          to: recipient.email,
          subject: `BenchOS reminder: ${experiment.title || "Calendar event"}`,
          text: buildCalendarReminderEmailText({
            userName: recipient.name,
            title: experiment.title || "Calendar event",
            eventDate,
            startTime: experiment.startTime,
            endTime: experiment.endTime,
            location: experiment.location,
            presenterName: experiment.presenterUserName || experiment.assignedUserName || "",
            offsetDays,
            notes: experiment.notes
          })
        });
        const receipt: CalendarReminderReceipt = {
          key: receiptKey,
          experimentId: experiment.id,
          userId: targetUserId,
          offsetDays,
          eventDate,
          eventStartTime: experiment.startTime || "",
          sentAt: new Date().toISOString()
        };
        receiptStore.receipts.push(receipt);
        receiptsByKey.add(receiptKey);
        changed = true;
      }
    }
    if (changed) {
      saveCalendarReminderReceiptStore(receiptStore);
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[calendar] reminder scan failed: ${message}`);
  } finally {
    calendarReminderScanInFlight = false;
  }
}

type EntryCalendarSyncInput = {
  entryId: number;
  ownerUserId: number;
  ownerName: string;
  title: string;
  project?: string | null;
  tags: string[];
  metadata: unknown;
  updatedAt: string;
};

type NormalizedEquipmentBookingInput = {
  title: string;
  date: string;
  start: string;
  end: string;
  equipmentIds: string[];
  notes: string;
};

function randomCalendarId() {
  return crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex");
}

function asObjectRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function normalizeNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeCalendarDateValue(value: unknown): string | null {
  const raw = normalizeNonEmptyString(value);
  if (!raw) return null;
  if (CALENDAR_DATE_ONLY.test(raw)) return raw;
  const slashMatch = raw.match(/^(\d{4})[\/](\d{2})[\/](\d{2})$/);
  if (slashMatch) {
    const normalized = `${slashMatch[1]}-${slashMatch[2]}-${slashMatch[3]}`;
    return CALENDAR_DATE_ONLY.test(normalized) ? normalized : null;
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return toISODateLocal(parsed);
}

function normalizeCalendarTimeValue(value: unknown): string | null {
  const raw = normalizeNonEmptyString(value);
  if (!raw) return null;

  const hhmm = raw.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
  if (hhmm) {
    const hour = hhmm[1].padStart(2, "0");
    return `${hour}:${hhmm[2]}`;
  }

  const hourOnly = raw.match(/^([01]?\d|2[0-3])$/);
  if (hourOnly) {
    return `${hourOnly[1].padStart(2, "0")}:00`;
  }

  const ampm = raw.match(/^([1-9]|1[0-2])(?::([0-5]\d))?\s*([AaPp][Mm])$/);
  if (ampm) {
    const hourRaw = Number(ampm[1]);
    const minutes = ampm[2] ?? "00";
    const meridiem = ampm[3].toLowerCase();
    const hour24 = meridiem === "pm" ? (hourRaw === 12 ? 12 : hourRaw + 12) : hourRaw === 12 ? 0 : hourRaw;
    return `${String(hour24).padStart(2, "0")}:${minutes}`;
  }

  return null;
}

function parseCalendarDateTimeString(value: unknown): { date: string; time: string } | null {
  const raw = normalizeNonEmptyString(value);
  if (!raw) return null;
  const direct = raw.match(/^(\d{4}-\d{2}-\d{2})[T\s]([0-2]\d:[0-5]\d)/);
  if (direct) {
    return { date: direct[1], time: direct[2] };
  }
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  const date = toISODateLocal(parsed);
  const hours = String(parsed.getHours()).padStart(2, "0");
  const minutes = String(parsed.getMinutes()).padStart(2, "0");
  return { date, time: `${hours}:${minutes}` };
}

function equipmentReferenceMatchKey(value: string) {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .sort()
    .join(" ");
}

function collectEquipmentReferences(input: Record<string, unknown>) {
  const refs: string[] = [];
  const add = (value: unknown, splitText = false) => {
    if (Array.isArray(value)) {
      value.forEach((item) => add(item, splitText));
      return;
    }
    if (typeof value !== "string") return;
    const next = splitText ? value.split(/[,\n]/g) : [value];
    next
      .map((token) => token.trim())
      .filter(Boolean)
      .forEach((token) => refs.push(token));
  };

  add(input.equipmentIds, false);
  add(input.equipmentId, false);
  add(input.equipment, true);
  add(input.equipmentName, true);
  add(input.resource, true);
  add(input.resourceName, true);
  add(input.instrument, true);
  add(input.device, true);

  return refs;
}

function resolveEquipmentIdFromReference(
  reference: string,
  store: EquipmentCalendarStore,
  ownerUserId: number,
  nowIso: string,
  createIfMissing: boolean
): string | null {
  const trimmed = reference.trim();
  if (!trimmed) return null;

  const byId = store.equipment.find((item) => item.id === trimmed);
  if (byId) return byId.id;

  const lowered = trimmed.toLowerCase();
  const byExactName = store.equipment.find((item) => item.name.trim().toLowerCase() === lowered);
  if (byExactName) return byExactName.id;

  const refKey = equipmentReferenceMatchKey(trimmed);
  if (refKey) {
    const byKey = store.equipment.find((item) => equipmentReferenceMatchKey(item.name) === refKey);
    if (byKey) return byKey.id;
  }

  const byContains = store.equipment
    .filter((item) => {
      const nameLower = item.name.toLowerCase();
      return nameLower.includes(lowered) || lowered.includes(nameLower);
    })
    .sort((left, right) => left.name.length - right.name.length)[0];
  if (byContains) return byContains.id;

  if (!createIfMissing) return null;

  const created: EquipmentCalendarItem = {
    id: randomCalendarId(),
    name: trimmed,
    location: "Unspecified",
    manufacturer: "Unknown",
    sortOrder: store.equipment.reduce((max, item) => Math.max(max, item.sortOrder), -1) + 1,
    isAvailable: true,
    unavailableReason: "",
    createdAt: nowIso,
    createdByUserId: ownerUserId
  };
  store.equipment = [...store.equipment, created];
  return created.id;
}

function normalizeEquipmentBookingInputFromUnknown(
  rawBooking: unknown,
  store: EquipmentCalendarStore,
  ownerUserId: number,
  nowIso: string,
  createMissingEquipment: boolean
): NormalizedEquipmentBookingInput | null {
  const record = asObjectRecord(rawBooking);
  if (!record) return null;

  const allDay = Boolean(record.allDay);
  let date =
    normalizeCalendarDateValue(record.date) ??
    normalizeCalendarDateValue(record.day) ??
    normalizeCalendarDateValue(record.startDate);
  let start = normalizeCalendarTimeValue(record.start) ?? normalizeCalendarTimeValue(record.startTime);
  let end = normalizeCalendarTimeValue(record.end) ?? normalizeCalendarTimeValue(record.endTime);

  const startAt = parseCalendarDateTimeString(record.startAt ?? record.startsAt);
  const endAt = parseCalendarDateTimeString(record.endAt ?? record.endsAt);
  if (!date && startAt) date = startAt.date;
  if (!date && endAt) date = endAt.date;
  if (!start && startAt) start = startAt.time;
  if (!end && endAt) end = endAt.time;

  if (allDay) {
    start = "00:00";
    end = "23:59";
  }

  if (!date || !start || !end) return null;
  if (!CALENDAR_DATE_ONLY.test(date) || !CALENDAR_TIME_ONLY.test(start) || !CALENDAR_TIME_ONLY.test(end)) {
    return null;
  }
  if (toCalendarMinutes(start) >= toCalendarMinutes(end)) {
    return null;
  }

  const references = collectEquipmentReferences(record);
  if (references.length === 0) return null;

  const resolvedEquipmentIds = Array.from(
    new Set(
      references
        .map((reference) => resolveEquipmentIdFromReference(reference, store, ownerUserId, nowIso, createMissingEquipment))
        .filter((value): value is string => Boolean(value))
    )
  );
  if (resolvedEquipmentIds.length === 0) return null;

  const title =
    normalizeNonEmptyString(record.title) ??
    normalizeNonEmptyString(record.text) ??
    normalizeNonEmptyString(record.name) ??
    "Booking";
  const notes = normalizeNonEmptyString(record.notes) ?? normalizeNonEmptyString(record.description) ?? "";

  return {
    title,
    date,
    start,
    end,
    equipmentIds: resolvedEquipmentIds,
    notes
  };
}

function normalizeEquipmentBookingPayload(
  body: unknown,
  ownerUserId: number
): { bookings: NormalizedEquipmentBookingInput[] } {
  const source = asObjectRecord(body);
  const candidates: unknown[] = Array.isArray(source?.bookings)
    ? source.bookings
    : source?.booking
      ? [source.booking]
      : Array.isArray(body)
        ? body
        : source
          ? [source]
          : [];

  const store = loadEquipmentCalendarStore();
  const initialEquipmentCount = store.equipment.length;
  const nowIso = new Date().toISOString();
  const bookings = candidates
    .map((candidate) => normalizeEquipmentBookingInputFromUnknown(candidate, store, ownerUserId, nowIso, false))
    .filter((booking): booking is NormalizedEquipmentBookingInput => booking != null);

  if (store.equipment.length !== initialEquipmentCount) {
    saveEquipmentCalendarStore(store);
  }
  return { bookings };
}

function normalizeLabTimelineFromMetadata(labCalendar: Record<string, unknown>) {
  const timelineRaw = Array.isArray(labCalendar.timeline) ? labCalendar.timeline : [];
  const timeline: CalendarTimelineItem[] = [];
  for (const rawItem of timelineRaw) {
    const item = asObjectRecord(rawItem);
    if (!item) continue;
    const allDay = Boolean(item.allDay);
    const date = normalizeCalendarDateValue(item.date) ?? normalizeCalendarDateValue(item.day);
    let start = normalizeCalendarTimeValue(item.startTime) ?? normalizeCalendarTimeValue(item.start);
    let end = normalizeCalendarTimeValue(item.endTime) ?? normalizeCalendarTimeValue(item.end);
    if (allDay) {
      start = start ?? "00:00";
      end = end ?? "23:59";
    }
    if (!date) continue;
    if (start && !CALENDAR_TIME_ONLY.test(start)) continue;
    if (end && !CALENDAR_TIME_ONLY.test(end)) continue;
    if (start && end && toCalendarMinutes(start) >= toCalendarMinutes(end)) continue;
    const text =
      normalizeNonEmptyString(item.text) ??
      normalizeNonEmptyString(item.title) ??
      normalizeNonEmptyString(item.label) ??
      normalizeNonEmptyString(item.description);
    if (!text) continue;
    timeline.push({
      date,
      startTime: start ?? "",
      endTime: end ?? "",
      text
    });
  }
  return timeline;
}

function syncCalendarStoresFromEntryMetadata(input: EntryCalendarSyncInput) {
  const metadata = asObjectRecord(input.metadata) ?? {};
  const tags = new Set((input.tags ?? []).map((tag) => tag.trim().toLowerCase()).filter(Boolean));
  const nowIso = new Date().toISOString();

  const labCalendar = asObjectRecord(metadata.labCalendar);
  const hasLabCalendarIntent = Boolean(labCalendar) || tags.has("lab-calendar");
  const calendarStore = loadCalendarStore();
  const existingExperimentIndex = calendarStore.experiments.findIndex(
    (exp) => exp.labbookEntryId === input.entryId && exp.createdByUserId === input.ownerUserId
  );

  if (hasLabCalendarIntent) {
    const timeline = labCalendar ? normalizeLabTimelineFromMetadata(labCalendar) : [];
    const startDate =
      normalizeCalendarDateValue(labCalendar?.startDate) ??
      normalizeCalendarDateValue(labCalendar?.date) ??
      (timeline.length > 0 ? timeline.map((item) => item.date).sort()[0] : null);
    const endDate =
      normalizeCalendarDateValue(labCalendar?.endDate) ??
      (timeline.length > 0 ? timeline.map((item) => item.date).sort().slice(-1)[0] ?? null : null) ??
      startDate;
    const status =
      normalizeNonEmptyString(labCalendar?.status) ??
      normalizeNonEmptyString(labCalendar?.state) ??
      "Planned";
    const title =
      normalizeNonEmptyString(labCalendar?.title) ??
      normalizeNonEmptyString(labCalendar?.name) ??
      normalizeNonEmptyString(input.title) ??
      "Untitled";
    const notes = normalizeNonEmptyString(labCalendar?.notes) ?? "";
    const project = normalizeNonEmptyString(labCalendar?.project) ?? normalizeNonEmptyString(input.project ?? "") ?? "";

    const nextExperiment: CalendarExperiment =
      existingExperimentIndex >= 0
        ? {
            ...calendarStore.experiments[existingExperimentIndex],
            title,
            project,
            status,
            startDate: startDate ?? calendarStore.experiments[existingExperimentIndex].startDate ?? "",
            endDate: endDate ?? calendarStore.experiments[existingExperimentIndex].endDate ?? "",
            notes: notes || calendarStore.experiments[existingExperimentIndex].notes || "",
            timeline: timeline.length > 0 ? timeline : calendarStore.experiments[existingExperimentIndex].timeline ?? [],
            labbookEntryId: input.entryId,
            labbookTitle: input.title,
            labbookUpdatedAt: input.updatedAt,
            updatedAt: nowIso,
            createdByUserId: input.ownerUserId
          }
        : {
            id: randomCalendarId(),
            title,
            project,
            status,
            startDate: startDate ?? "",
            endDate: endDate ?? "",
            notes,
            timeline,
            labbookEntryId: input.entryId,
            labbookTitle: input.title,
            labbookUpdatedAt: input.updatedAt,
            updatedAt: nowIso,
            createdByUserId: input.ownerUserId
          };
    nextExperiment.sharedWithUserIds = normalizeCalendarSharedUserIds(nextExperiment.sharedWithUserIds, input.ownerUserId);
    normalizeCalendarSharing(nextExperiment);
    nextExperiment.status = normalizeCalendarStatus(nextExperiment.status);
    updateCalendarExperimentDates(nextExperiment);

    if (existingExperimentIndex >= 0) {
      calendarStore.experiments[existingExperimentIndex] = nextExperiment;
    } else {
      calendarStore.experiments = [...calendarStore.experiments, nextExperiment];
    }
    saveCalendarStore(calendarStore);
  } else if (existingExperimentIndex >= 0) {
    calendarStore.experiments = calendarStore.experiments.filter((exp, index) => index !== existingExperimentIndex);
    saveCalendarStore(calendarStore);
  }

  const equipmentCalendar = asObjectRecord(metadata.equipmentCalendar);
  const hasEquipmentIntent = Boolean(equipmentCalendar) || tags.has("equipment-calendar");
  const equipmentStore = loadEquipmentCalendarStore();
  const equipmentCountBefore = equipmentStore.equipment.length;
  const bookingCountBefore = equipmentStore.bookings.length;
  equipmentStore.bookings = equipmentStore.bookings.filter((booking) => booking.sourceEntryId !== input.entryId);
  const incomingBookings = Array.isArray(equipmentCalendar?.bookings) ? equipmentCalendar.bookings : [];
  const seenIds = new Set(equipmentStore.bookings.map((booking) => booking.id));

  if (hasEquipmentIntent) {
    for (const rawBooking of incomingBookings) {
      const bookingInput = normalizeEquipmentBookingInputFromUnknown(
        rawBooking,
        equipmentStore,
        input.ownerUserId,
        nowIso,
        true
      );
      if (!bookingInput) continue;
      const bookingRecord = asObjectRecord(rawBooking) ?? {};
      let id = normalizeNonEmptyString(bookingRecord.id);
      if (!id || seenIds.has(id)) {
        id = randomCalendarId();
      }
      seenIds.add(id);
      const seriesId =
        normalizeNonEmptyString(bookingRecord.seriesId) ?? normalizeNonEmptyString(bookingRecord.recurrenceId) ?? undefined;
      const booking: EquipmentCalendarBooking = {
        id,
        ...bookingInput,
        createdAt: nowIso,
        updatedAt: nowIso,
        seriesId,
        sourceEntryId: input.entryId,
        bookedByUserId: input.ownerUserId,
        bookedByName: input.ownerName,
        createdByUserId: input.ownerUserId,
        updatedByUserId: input.ownerUserId
      };
      equipmentStore.bookings = [...equipmentStore.bookings, booking];
    }
  }

  if (
    equipmentStore.equipment.length !== equipmentCountBefore ||
    equipmentStore.bookings.length !== bookingCountBefore
  ) {
    saveEquipmentCalendarStore(equipmentStore);
  }
}

function getSafeDownloadName(name: string) {
  return name.replace(/[\\/]/g, "_").replace(/["\r\n]/g, "_");
}

function parseBooleanFormValue(value: unknown, defaultValue: boolean) {
  if (typeof value === "boolean") return value;
  if (typeof value !== "string") return defaultValue;
  const lowered = value.trim().toLowerCase();
  if (["1", "true", "yes", "on"].includes(lowered)) return true;
  if (["0", "false", "no", "off"].includes(lowered)) return false;
  return defaultValue;
}

function resolvePdfImportScriptPath(): string | null {
  const candidates = [
    process.env.PDF_IMPORT_SCRIPT,
    path.resolve(serverRootDir, "scripts", "pdf_import_extract.py"),
    path.resolve(projectRootDir, "server", "scripts", "pdf_import_extract.py")
  ].filter(Boolean) as string[];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function guessMimeTypeFromFileName(fileName: string) {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".gif") return "image/gif";
  if (ext === ".webp") return "image/webp";
  if (ext === ".bmp") return "image/bmp";
  if (ext === ".tif" || ext === ".tiff") return "image/tiff";
  if (ext === ".pdf") return "application/pdf";
  return "application/octet-stream";
}

type PdfImportExtractedImage = {
  fileName: string;
  path: string;
  mimeType: string | null;
  sizeBytes: number | null;
  page: number | null;
  y: number | null;
};

type PdfImportExtractedLine = {
  text: string;
  indent: number;
  y: number;
  isBullet: boolean;
  ordered: boolean;
  blankBefore: boolean;
  page: number;
};

type PdfImportExtractedTableCell = {
  text: string;
  rowSpan: number;
  colSpan: number;
  isHeader: boolean;
  backgroundColor: string | null;
};

type PdfImportExtractedTable = {
  page: number;
  x: number;
  y: number;
  rows: Array<Array<PdfImportExtractedTableCell | null>>;
  headerExternal: boolean;
  headerNames: string[];
};

type ImportedInlineImage = {
  src: string;
  caption: string;
  page: number;
  y: number | null;
};

type PdfImportExtractionResult = {
  tempDir: string;
  title?: string | null;
  author?: string | null;
  pageCount: number;
  text: string;
  lines: PdfImportExtractedLine[];
  tables: PdfImportExtractedTable[];
  images: PdfImportExtractedImage[];
  warnings: string[];
};

function runPdfImportExtraction(pdfPath: string, options: { runOcrFallback: boolean }): PdfImportExtractionResult {
  const scriptPath = resolvePdfImportScriptPath();
  if (!scriptPath) {
    throw new Error("PDF import script not found.");
  }
  const python = resolveSnapgenePython();
  const outputDir = fs.mkdtempSync(path.join(os.tmpdir(), "labbook-pdf-import-"));
  const cleanup = () => {
    try {
      fs.rmSync(outputDir, { recursive: true, force: true });
    } catch {
      // no-op
    }
  };
  try {
    const args = [scriptPath, "--input", pdfPath, "--outdir", outputDir];
    if (options.runOcrFallback) {
      args.push("--ocr");
    }
    const result = spawnSync(python, args, { encoding: "utf-8" });
    if (result.status !== 0) {
      const message = (result.stderr || result.stdout || "PDF extraction failed.").trim();
      throw new Error(message || "PDF extraction failed.");
    }
    const raw = (result.stdout || "").trim();
    if (!raw) {
      throw new Error("PDF extraction returned empty output.");
    }
    let parsed: unknown = null;
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error("PDF extraction returned invalid JSON.");
    }
    if (!parsed || typeof parsed !== "object") {
      throw new Error("PDF extraction output is malformed.");
    }
    const payload = parsed as {
      title?: unknown;
      author?: unknown;
      pageCount?: unknown;
      text?: unknown;
      lines?: unknown;
      tables?: unknown;
      images?: unknown;
      warnings?: unknown;
    };
    const lines = Array.isArray(payload.lines)
      ? payload.lines
          .map((entry) => {
            if (!entry || typeof entry !== "object") return null;
            const typed = entry as Record<string, unknown>;
            const text = typeof typed.text === "string" ? typed.text : "";
            if (!text.trim()) return null;
            return {
              text,
              indent: Math.max(0, Number(typed.indent) || 0),
              y: Number.isFinite(Number(typed.y)) ? Number(typed.y) : 0,
              isBullet: Boolean(typed.isBullet),
              ordered: Boolean(typed.ordered),
              blankBefore: Boolean(typed.blankBefore),
              page: Math.max(1, Number(typed.page) || 1)
            } satisfies PdfImportExtractedLine;
          })
          .filter((entry): entry is PdfImportExtractedLine => entry != null)
      : [];
    const tables = Array.isArray(payload.tables)
      ? payload.tables
          .map((entry) => {
            if (!entry || typeof entry !== "object") return null;
            const typed = entry as Record<string, unknown>;
            const rows = Array.isArray(typed.rows)
              ? typed.rows
                  .map((row) => {
                    if (!Array.isArray(row)) return null;
                    const parsedRow = row.map((cell) => {
                      if (cell == null) return null;
                      if (typeof cell !== "object") return null;
                      const typedCell = cell as Record<string, unknown>;
                      return {
                        text: typeof typedCell.text === "string" ? typedCell.text : "",
                        rowSpan: Math.max(1, Number(typedCell.rowSpan) || 1),
                        colSpan: Math.max(1, Number(typedCell.colSpan) || 1),
                        isHeader: Boolean(typedCell.isHeader),
                        backgroundColor:
                          typeof typedCell.backgroundColor === "string" && /^#[0-9a-f]{6}$/i.test(typedCell.backgroundColor)
                            ? typedCell.backgroundColor
                            : null
                      } satisfies PdfImportExtractedTableCell;
                    });
                    return parsedRow.some((cell) => cell != null) ? parsedRow : null;
                  })
                  .filter((row): row is Array<PdfImportExtractedTableCell | null> => row != null)
              : [];
            if (rows.length === 0) return null;
            return {
              page: Math.max(1, Number(typed.page) || 1),
              x: Number.isFinite(Number(typed.x)) ? Number(typed.x) : 0,
              y: Number.isFinite(Number(typed.y)) ? Number(typed.y) : 0,
              rows,
              headerExternal: Boolean(typed.headerExternal),
              headerNames: Array.isArray(typed.headerNames)
                ? typed.headerNames
                    .map((value) => (typeof value === "string" ? value.trim() : ""))
                    .filter(Boolean)
                : []
            } satisfies PdfImportExtractedTable;
          })
          .filter((entry): entry is PdfImportExtractedTable => entry != null)
      : [];
    const images = Array.isArray(payload.images)
      ? payload.images
          .map((entry) => {
            if (!entry || typeof entry !== "object") return null;
            const typed = entry as Record<string, unknown>;
            const imagePath = typeof typed.path === "string" ? typed.path : "";
            const fileName = typeof typed.fileName === "string" ? typed.fileName : path.basename(imagePath || "");
            if (!imagePath || !fileName) return null;
            return {
              fileName,
              path: imagePath,
              mimeType: typeof typed.mimeType === "string" ? typed.mimeType : null,
              sizeBytes: typeof typed.sizeBytes === "number" ? typed.sizeBytes : null,
              page: typeof typed.page === "number" ? typed.page : null,
              y: typeof typed.y === "number" ? typed.y : null
            } satisfies PdfImportExtractedImage;
          })
          .filter((entry): entry is PdfImportExtractedImage => entry != null)
      : [];
    return {
      tempDir: outputDir,
      title: typeof payload.title === "string" ? payload.title : null,
      author: typeof payload.author === "string" ? payload.author : null,
      pageCount: Math.max(0, Number(payload.pageCount) || 0),
      text: typeof payload.text === "string" ? payload.text : "",
      lines,
      tables,
      images,
      warnings: Array.isArray(payload.warnings)
        ? payload.warnings.map((warning) => String(warning)).filter(Boolean)
        : []
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

function trimImportedText(rawText: string) {
  const normalized = rawText.replace(/\r\n/g, "\n").trim();
  if (!normalized) return "";
  if (normalized.length <= ENTRY_IMPORT_MAX_TEXT_CHARS) return normalized;
  return normalized.slice(0, ENTRY_IMPORT_MAX_TEXT_CHARS);
}

function normalizeImportedTitleCandidate(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

function isImportedTitleCandidate(value: string) {
  const candidate = normalizeImportedTitleCandidate(value);
  if (candidate.length < 3 || candidate.length > 180) return false;
  if (/^[\W_]+$/.test(candidate)) return false;
  if (/^(project|author|entry created on|entry last modified|export generated on):/i.test(candidate)) return false;
  if (/^page\s+\d+(\s*(?:\/|of)\s*\d+)?$/i.test(candidate)) return false;
  if (/^https?:\/\//i.test(candidate)) return false;
  if (/^[\d\s./-]+$/.test(candidate)) return false;
  return true;
}

function deriveImportedEntryTitleFromLines(lines?: PdfImportExtractedLine[]) {
  if (!Array.isArray(lines) || lines.length === 0) return null;
  const firstPageLines = lines.filter((line) => line.page === 1).slice(0, 12);
  if (firstPageLines.length === 0) return null;

  const passes = [
    firstPageLines.filter((line) => !line.isBullet && line.indent <= 16),
    firstPageLines.filter((line) => !line.isBullet)
  ];
  for (const candidates of passes) {
    for (const line of candidates) {
      const candidate = normalizeImportedTitleCandidate(line.text);
      if (isImportedTitleCandidate(candidate)) {
        return candidate;
      }
    }
  }
  return null;
}

function deriveImportedEntryTitle(
  sourceName: string,
  extractedTitle?: string | null,
  extractedLines?: PdfImportExtractedLine[]
) {
  const candidate = (extractedTitle ?? "").trim();
  if (candidate) return candidate;
  const derivedFromLines = deriveImportedEntryTitleFromLines(extractedLines);
  if (derivedFromLines) return derivedFromLines;
  const ext = path.extname(sourceName);
  const fallback = path.basename(sourceName, ext).trim();
  return fallback || "Imported PDF";
}

function escapeImportedHtml(value: string) {
  return value.replace(/[&<>"]/g, (char) => {
    if (char === "&") return "&amp;";
    if (char === "<") return "&lt;";
    if (char === ">") return "&gt;";
    return "&quot;";
  });
}

function renderImportedTable(table: PdfImportExtractedTable) {
  const renderCellContent = (value: string) => {
    const paragraphs = value
      .split(/\n{2,}/)
      .map((segment) => segment.trim())
      .filter(Boolean);
    if (paragraphs.length === 0) {
      return "<p></p>";
    }
    return paragraphs
      .map((paragraph) => `<p>${escapeImportedHtml(paragraph).replace(/\n/g, "<br>")}</p>`)
      .join("");
  };
  const hasInlineHeaderRow = table.rows.some((row) => row.some((cell) => cell?.isHeader));
  const firstBodyRowIndex = hasInlineHeaderRow
    ? table.rows.findIndex((row) => row.some((cell) => cell != null && !cell.isHeader))
    : 0;
  const headerRowCount = firstBodyRowIndex === -1 ? table.rows.length : firstBodyRowIndex;
  const renderRows = (rows: Array<Array<PdfImportExtractedTableCell | null>>) =>
    rows
      .map((row) => {
        const cells = row
          .map((cell) => {
            if (!cell) return "";
            const tag = cell.isHeader ? "th" : "td";
            const rowSpanAttr = cell.rowSpan > 1 ? ` rowspan=\"${cell.rowSpan}\"` : "";
            const colSpanAttr = cell.colSpan > 1 ? ` colspan=\"${cell.colSpan}\"` : "";
            const backgroundStyleAttr = cell.backgroundColor
              ? ` style=\"background-color: ${escapeImportedHtml(cell.backgroundColor)}\"`
              : "";
            return `<${tag}${rowSpanAttr}${colSpanAttr}${backgroundStyleAttr}>${renderCellContent(cell.text)}</${tag}>`;
          })
          .filter(Boolean)
          .join("");
        return cells ? `<tr>${cells}</tr>` : "";
      })
      .filter(Boolean)
      .join("");

  const renderedRows: string[] = [];
  if (table.headerExternal && table.headerNames.length > 0) {
    renderedRows.push(`<tr>${table.headerNames.map((name) => `<th>${renderCellContent(name)}</th>`).join("")}</tr>`);
  } else if (headerRowCount > 0) {
    renderedRows.push(renderRows(table.rows.slice(0, headerRowCount)));
  }

  const bodyRows = headerRowCount > 0 && !table.headerExternal ? table.rows.slice(headerRowCount) : table.rows;
  if (bodyRows.length > 0) {
    renderedRows.push(renderRows(bodyRows));
  }
  return `<table>${renderedRows.join("")}</table>`;
}

function renderImportedStructuredContent(
  lines: PdfImportExtractedLine[],
  images: ImportedInlineImage[],
  tables: PdfImportExtractedTable[]
) {
  const blocks: string[] = [];
  let paragraphLines: string[] = [];
  let paragraphIndent = 0;
  const listStack: Array<{ tag: "ul" | "ol"; indent: number; depth: number; liOpen: boolean }> = [];
  const normalizeLineText = (value: string) =>
    value
      .replace(/[\u200B-\u200D\u2060\uFEFF]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  const markerOnlyLine = (value: string) =>
    /^[\u2022\u25CF\u25CB\u25E6\u25AA\u25AB\-*–—]+$/.test(value) || /^((?:\d+|[A-Za-z])[.)])$/.test(value);
  const normalizedLines = lines
    .map((line) => ({ ...line, text: normalizeLineText(line.text) }))
    .filter((line) => line.text.length > 0 && !markerOnlyLine(line.text));
  const INDENT_CLUSTER_TOLERANCE = 12;
  const buildIndentLevels = (tag: "ul" | "ol") => {
    const uniqueIndents = Array.from(
      new Set(
        normalizedLines
          .filter((line) => line.isBullet && (tag === "ol" ? line.ordered : !line.ordered))
          .map((line) => Math.max(0, line.indent))
      )
    ).sort((a, b) => a - b);
    const levels: number[] = [];
    uniqueIndents.forEach((indent) => {
      const last = levels[levels.length - 1];
      if (last == null || indent - last > INDENT_CLUSTER_TOLERANCE) {
        levels.push(indent);
      }
    });
    return levels;
  };
  const unorderedIndentLevels = buildIndentLevels("ul");
  const orderedIndentLevels = buildIndentLevels("ol");
  const resolveBulletDepth = (tag: "ul" | "ol", indent: number) => {
    const levels = tag === "ol" ? orderedIndentLevels : unorderedIndentLevels;
    if (levels.length === 0) return 0;
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    levels.forEach((level, index) => {
      const distance = Math.abs(level - indent);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestIndex = index;
      }
    });
    return bestIndex;
  };

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const indentStyle = paragraphIndent > 0 ? ` style=\"margin-left:${paragraphIndent}px\"` : "";
    blocks.push(`<p${indentStyle}>${paragraphLines.join("<br>")}</p>`);
    paragraphLines = [];
    paragraphIndent = 0;
  };

  const listStyleType = (tag: "ul" | "ol", depth: number) => {
    if (tag === "ol") {
      if (depth <= 0) return "decimal";
      if (depth === 1) return "lower-alpha";
      return "lower-roman";
    }
    if (depth <= 0) return "disc";
    if (depth === 1) return "circle";
    return "square";
  };

  const openList = (tag: "ul" | "ol", indent: number, depth: number) => {
    const resolvedIndent = Math.max(0, indent);
    const marker = listStyleType(tag, depth);
    blocks.push(
      `<${tag} style=\"margin:0 0 0 ${resolvedIndent}px; padding-left:1.2em; list-style-type:${marker};\">`
    );
    listStack.push({ tag, indent: resolvedIndent, depth, liOpen: false });
  };

  const closeTopList = () => {
    const top = listStack[listStack.length - 1];
    if (!top) return;
    if (top.liOpen) {
      blocks.push("</li>");
      top.liOpen = false;
    }
    blocks.push(`</${top.tag}>`);
    listStack.pop();
  };

  const closeAllLists = () => {
    while (listStack.length > 0) {
      closeTopList();
    }
  };

  const ensureListForBullet = (depth: number, tag: "ul" | "ol", indent: number) => {
    while (listStack.length - 1 > depth) {
      closeTopList();
    }

    if (listStack.length === 0) {
      openList(tag, indent, depth);
      return;
    }

    while (listStack.length - 1 < depth) {
      const parent = listStack[listStack.length - 1];
      if (parent && !parent.liOpen) {
        blocks.push("<li>");
        parent.liOpen = true;
      }
      openList(tag, indent, listStack.length);
    }

    const current = listStack[listStack.length - 1];
    if (!current) {
      openList(tag, indent, depth);
      return;
    }
    if (current.tag !== tag || Math.abs(current.indent - indent) > 8) {
      closeTopList();
      openList(tag, indent, depth);
    }
  };

  const sortedLines = [...normalizedLines].sort((a, b) => (a.page === b.page ? a.y - b.y : a.page - b.page));
  const sortedImages = [...images].sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page;
    const ay = a.y == null ? Number.POSITIVE_INFINITY : a.y;
    const by = b.y == null ? Number.POSITIVE_INFINITY : b.y;
    return ay - by;
  });
  const sortedTables = [...tables].sort((a, b) => (a.page === b.page ? a.y - b.y : a.page - b.page));
  const items: Array<
    | { kind: "line"; page: number; y: number; value: PdfImportExtractedLine }
    | { kind: "image"; page: number; y: number; value: ImportedInlineImage }
    | { kind: "table"; page: number; y: number; value: PdfImportExtractedTable }
  > = [
    ...sortedLines.map((line) => ({ kind: "line" as const, page: line.page, y: line.y, value: line })),
    ...sortedImages.map((image) => ({
      kind: "image" as const,
      page: image.page,
      y: image.y == null ? Number.POSITIVE_INFINITY : image.y,
      value: image
    })),
    ...sortedTables.map((table) => ({ kind: "table" as const, page: table.page, y: table.y, value: table }))
  ].sort((a, b) => {
    if (a.page !== b.page) return a.page - b.page;
    if (a.y !== b.y) return a.y - b.y;
    const rank: Record<"line" | "table" | "image", number> = { line: 0, table: 1, image: 2 };
    return rank[a.kind] - rank[b.kind];
  });

  const emitImage = (image: ImportedInlineImage) => {
    flushParagraph();
    closeAllLists();
    blocks.push(
      `<figure><img src=\"${escapeImportedHtml(image.src)}\" alt=\"Imported image\"></figure>`
    );
  };

  const emitTable = (table: PdfImportExtractedTable) => {
    flushParagraph();
    closeAllLists();
    blocks.push(renderImportedTable(table));
  };

  for (const item of items) {
    if (item.kind === "image") {
      emitImage(item.value);
      continue;
    }
    if (item.kind === "table") {
      emitTable(item.value);
      continue;
    }

    const line = item.value;
    if (!line.text.trim()) continue;
    if (line.blankBefore) {
      flushParagraph();
      if (!line.isBullet) {
        closeAllLists();
      }
    }

    if (line.isBullet) {
      flushParagraph();
      const desiredTag: "ul" | "ol" = line.ordered ? "ol" : "ul";
      const desiredIndent = Math.max(0, line.indent);
      const depth = resolveBulletDepth(desiredTag, desiredIndent);
      ensureListForBullet(depth, desiredTag, desiredIndent);
      const current = listStack[listStack.length - 1];
      if (!current) continue;
      if (current.liOpen) {
        blocks.push("</li>");
        current.liOpen = false;
      }
      blocks.push(`<li>${escapeImportedHtml(line.text)}`);
      current.liOpen = true;
      continue;
    }

    closeAllLists();
    if (paragraphLines.length === 0) {
      paragraphIndent = line.indent;
    } else if (Math.abs(paragraphIndent - line.indent) >= 12) {
      flushParagraph();
      paragraphIndent = line.indent;
    }
    paragraphLines.push(escapeImportedHtml(line.text));
  }

  flushParagraph();
  closeAllLists();
  return blocks.join("");
}

function buildImportedEntryHtml(payload: {
  sourceName: string;
  text: string;
  lines?: PdfImportExtractedLine[];
  tables?: PdfImportExtractedTable[];
  inlineImages?: ImportedInlineImage[];
}) {
  const blocks: string[] = [];
  blocks.push(`<h2>Imported from ${escapeImportedHtml(payload.sourceName)}</h2>`);
  if (
    (Array.isArray(payload.lines) && payload.lines.length > 0) ||
    (Array.isArray(payload.tables) && payload.tables.length > 0) ||
    (Array.isArray(payload.inlineImages) && payload.inlineImages.length > 0)
  ) {
    blocks.push(renderImportedStructuredContent(payload.lines ?? [], payload.inlineImages ?? [], payload.tables ?? []));
  } else if (payload.text.trim()) {
    const textBlocks = payload.text
      .split(/\n{2,}/)
      .map((block) => block.trim())
      .filter(Boolean);
    if (textBlocks.length > 0) {
      textBlocks.forEach((block) => {
        blocks.push(`<p>${escapeImportedHtml(block).replace(/\n/g, "<br>")}</p>`);
      });
    } else {
      blocks.push("<p><em>No extractable text found in this PDF.</em></p>");
    }
  } else {
    blocks.push("<p><em>No extractable text found in this PDF.</em></p>");
  }

  return blocks.join("");
}

async function createAttachmentRecord(
  db: Db,
  user: AuthUser,
  payload: {
    entryId: number;
    fileName: string;
    filePath: string;
    mimeType?: string | null;
    sizeBytes?: number | null;
  }
) {
  const now = new Date().toISOString();
  const result = await db.run(
    "INSERT INTO attachments (entity_type, entity_id, file_name, file_path, mime_type, size_bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    "entry",
    payload.entryId,
    payload.fileName,
    payload.filePath,
    payload.mimeType ?? null,
    payload.sizeBytes ?? null,
    user.id,
    now
  );
  return Number(result.lastID);
}

function copyIntoUploadDir(sourcePath: string, originalName: string) {
  const targetName = buildStoredUploadFilename(originalName);
  const targetPath = path.join(uploadDir, targetName);
  fs.copyFileSync(sourcePath, targetPath);
  const stats = fs.statSync(targetPath);
  return { storedName: targetName, sizeBytes: stats.size };
}

function removeStoredUploadFiles(storedNames: string[]) {
  storedNames.forEach((storedName) => {
    const filePath = path.join(uploadDir, storedName);
    try {
      if (fs.existsSync(filePath)) {
        fs.unlinkSync(filePath);
      }
    } catch {
      // no-op
    }
  });
}

function snapshotImportJob(job: EntryImportJobInternal): EntryImportJobSnapshot {
  return {
    id: job.id,
    status: job.status,
    message: job.message,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    project: job.project,
    totalFiles: job.totalFiles,
    completedFiles: job.completedFiles,
    failedFiles: job.failedFiles,
    files: job.files.map((file) => ({
      fileName: file.fileName,
      sizeBytes: file.sizeBytes,
      stage: file.stage,
      message: file.message,
      entryId: file.entryId,
      warnings: [...file.warnings],
      extractedImages: file.extractedImages,
      startedAt: file.startedAt,
      finishedAt: file.finishedAt
    }))
  };
}

function formStringArray(value: unknown) {
  if (Array.isArray(value)) {
    return value.map((item) => (typeof item === "string" ? item : ""));
  }
  if (typeof value === "string") {
    return [value];
  }
  return [] as string[];
}

function normalizeImportRelativeDirectory(value: unknown) {
  if (typeof value !== "string") return null;
  const normalized = joinNotebookPathSegments(splitNotebookPathSegments(value));
  return normalized || null;
}

function resolveImportProjectPath(baseProject: string | null, relativeDir: string | null) {
  const normalizedRelativeDir = normalizeImportRelativeDirectory(relativeDir);
  const normalizedBaseProject = typeof baseProject === "string" ? baseProject.trim() : "";
  if (!normalizedRelativeDir) {
    return normalizedBaseProject || null;
  }
  if (!normalizedBaseProject) {
    return normalizedRelativeDir;
  }
  return joinNotebookPathSegments([
    ...splitNotebookPathSegments(normalizedBaseProject),
    ...splitNotebookPathSegments(normalizedRelativeDir)
  ]);
}

function updateImportJob(job: EntryImportJobInternal, update: Partial<EntryImportJobInternal>) {
  Object.assign(job, update);
  job.updatedAt = new Date().toISOString();
}

function updateImportJobFile(
  job: EntryImportJobInternal,
  fileIndex: number,
  update: Partial<EntryImportJobFile>
) {
  const current = job.files[fileIndex];
  if (!current) return;
  Object.assign(current, update);
  job.updatedAt = new Date().toISOString();
}

function resolveSnapgeneCliPath(): string | null {
  const candidates = [
    process.env.SNAPGENE_CLI,
    path.resolve(projectRootDir, "scripts", "snapgene_cli.py"),
    path.resolve(serverRootDir, "scripts", "snapgene_cli.py"),
    path.resolve(process.cwd(), "..", "..", "scripts", "snapgene_cli.py"),
    path.resolve(process.cwd(), "..", "scripts", "snapgene_cli.py"),
    path.resolve(process.cwd(), "scripts", "snapgene_cli.py")
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveSnapgenePython(): string {
  const candidates = [
    process.env.SNAPGENE_PYTHON,
    path.resolve(projectRootDir, "venv", "bin", "python"),
    path.resolve(projectRootDir, "venv", "bin", "python3"),
    path.resolve(process.cwd(), "..", "..", "venv", "bin", "python"),
    path.resolve(process.cwd(), "..", "..", "venv", "bin", "python3"),
    "/opt/homebrew/bin/python3.13",
    "/usr/bin/python3",
    "python3"
  ].filter(Boolean) as string[];

  for (const candidate of candidates) {
    if (candidate === "python3" || fs.existsSync(candidate)) return candidate;
  }
  return "python3";
}

function resolveLocalSeqparsePath(): string | null {
  const candidates = [
    path.resolve(projectRootDir, "client", "node_modules", "seqparse", "dist", "index.js"),
    path.resolve(process.cwd(), "..", "client", "node_modules", "seqparse", "dist", "index.js"),
    path.resolve(process.cwd(), "client", "node_modules", "seqparse", "dist", "index.js")
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function decodeXmlAttributeValue(value: string): string {
  return value
    .replace(/&quot;/g, "\"")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function parseXmlAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of raw.matchAll(/([A-Za-z_][A-Za-z0-9_:\-.]*)="([^"]*)"/g)) {
    attrs[match[1]] = decodeXmlAttributeValue(match[2]);
  }
  return attrs;
}

function normalizeSnapGenePrimerRange(locationRaw: string, sequenceLength: number): string | null {
  const match = locationRaw.match(/^(\d+)-(\d+)$/);
  if (!match) return null;
  let start = Number(match[1]);
  let end = Number(match[2]);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  if (sequenceLength > 0) {
    start = ((start - 1) % sequenceLength + sequenceLength) % sequenceLength + 1;
    end = ((end - 1) % sequenceLength + sequenceLength) % sequenceLength + 1;
  }
  if (start <= end) return `${start}-${end}`;
  return `${end}-${start}`;
}

function extractSnapGenePrimerRecords(source: Buffer, sequenceLength: number): Array<{
  type: string;
  name: string;
  range: string;
  strand: "+" | "-";
  sequence?: string;
  qualifiers: { label: string; note: string };
}> {
  let offset = 0;
  const read = (size: number) => {
    const start = offset;
    offset += size;
    return source.subarray(start, offset);
  };
  const readString = (size: number, encoding: BufferEncoding) => read(size).toString(encoding);

  if (source.length < 19) return [];
  read(1);
  const headerLength = read(4).readUInt32BE();
  const headerTitle = readString(8, "ascii");
  if (headerLength !== 14 || headerTitle !== "SnapGene") return [];
  read(2);
  read(2);
  read(2);

  let primerXml = "";
  while (offset + 5 <= source.length) {
    const ord = read(1).toString().charCodeAt(0);
    const blockSize = read(4).readUInt32BE();
    if (blockSize < 0 || offset + blockSize > source.length) break;
    const block = read(blockSize);
    if (ord === 5) {
      primerXml = block.toString("utf8");
      break;
    }
  }
  if (!primerXml) return [];

  const primers: Array<{
    type: string;
    name: string;
    range: string;
    strand: "+" | "-";
    sequence?: string;
    qualifiers: { label: string; note: string };
  }> = [];
  const seen = new Set<string>();

  for (const primerMatch of primerXml.matchAll(/<Primer\b([^>]*)>([\s\S]*?)<\/Primer>/g)) {
    const primerAttrs = parseXmlAttributes(primerMatch[1]);
    const primerBody = primerMatch[2];
    const primerName = (primerAttrs.name ?? "").trim() || "primer";
    const allSites = [...primerBody.matchAll(/<BindingSite\b([^>]*)>/g)].map((siteMatch) =>
      parseXmlAttributes(siteMatch[1])
    );
    const preferredSites = allSites.filter((site) => site.simplified !== "1");
    const sites = preferredSites.length > 0 ? preferredSites : allSites;
    for (const site of sites) {
      const range = normalizeSnapGenePrimerRange(site.location ?? "", sequenceLength);
      if (!range) continue;
      const strand: "+" | "-" = site.boundStrand === "1" ? "-" : "+";
      const key = `${primerName}|${range}|${strand}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const sequence = typeof primerAttrs.sequence === "string" ? primerAttrs.sequence.trim() : "";
      primers.push({
        type: "primer_bind",
        name: primerName,
        range,
        strand,
        sequence: sequence || undefined,
        qualifiers: { label: primerName, note: "primer_bind" }
      });
    }
  }

  return primers;
}

function normalizeSnapGenePrimerSequence(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const sequence = value.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!/^[ACGTRYSWKMBDHVNU]+$/.test(sequence)) return undefined;
  if (sequence.length < 8) return undefined;
  return sequence;
}

function enrichSnapGeneDataWithPrimerSequences(data: any, inputPath: string): any {
  if (!data || typeof data !== "object") return data;

  let source: Buffer;
  try {
    source = fs.readFileSync(inputPath);
  } catch {
    return data;
  }

  const seqLength = String((data as { seq?: unknown; sequence?: unknown }).seq ?? (data as { sequence?: unknown }).sequence ?? "")
    .replace(/\s+/g, "")
    .length;
  const primerRecords = extractSnapGenePrimerRecords(source, seqLength);
  if (primerRecords.length === 0) return data;

  const sequenceByName = new Map<string, string>();
  for (const primer of primerRecords) {
    const normalizedName = primer.name.trim().toLowerCase();
    if (!normalizedName) continue;
    const normalizedSequence = normalizeSnapGenePrimerSequence(primer.sequence);
    if (!normalizedSequence) continue;
    if (!sequenceByName.has(normalizedName)) {
      sequenceByName.set(normalizedName, normalizedSequence);
    }
  }
  if (sequenceByName.size === 0) return data;

  const hydrateRecord = (record: any) => {
    if (!record || typeof record !== "object") return;

    const nameCandidates: string[] = [];
    if (typeof record.name === "string" && record.name.trim()) nameCandidates.push(record.name.trim());
    const qualifiers = record.qualifiers && typeof record.qualifiers === "object" ? record.qualifiers : {};
    const qualifierLabel = (qualifiers as Record<string, unknown>).label;
    if (typeof qualifierLabel === "string" && qualifierLabel.trim()) nameCandidates.push(qualifierLabel.trim());
    const qualifierGene = (qualifiers as Record<string, unknown>).gene;
    if (typeof qualifierGene === "string" && qualifierGene.trim()) nameCandidates.push(qualifierGene.trim());

    let resolvedSequence: string | undefined;
    for (const candidate of nameCandidates) {
      const seq = sequenceByName.get(candidate.toLowerCase());
      if (seq) {
        resolvedSequence = seq;
        break;
      }
    }
    if (!resolvedSequence) return;

    const existingSequence = normalizeSnapGenePrimerSequence(record.sequence);
    if (!existingSequence) {
      record.sequence = resolvedSequence;
    }

    const qualifierSequence = normalizeSnapGenePrimerSequence(
      (qualifiers as Record<string, unknown>).sequence
    );
    if (!qualifierSequence) {
      record.qualifiers = {
        ...(qualifiers as Record<string, unknown>),
        sequence: resolvedSequence,
      };
    }
  };

  if (Array.isArray((data as { primers?: unknown[] }).primers)) {
    for (const primer of (data as { primers: unknown[] }).primers) {
      hydrateRecord(primer);
    }
  }

  if (Array.isArray((data as { features?: unknown[] }).features)) {
    for (const feature of (data as { features: unknown[] }).features) {
      if (!feature || typeof feature !== "object") continue;
      const record = feature as Record<string, unknown>;
      const type = typeof record.type === "string" ? record.type.toLowerCase() : "";
      const name = typeof record.name === "string" ? record.name : "";
      if (type === "primer_bind" || type === "primer" || type === "primer_bind_rev" || /\bprimer\b/i.test(name)) {
        hydrateRecord(feature);
      }
    }
  }

  return data;
}

function parseSnapgeneWithLocalSeqparse(inputPath: string): any {
  const parserPath = resolveLocalSeqparsePath();
  if (!parserPath) {
    throw new Error("Local seqparse parser not found. Install client dependencies.");
  }
  const parserModule = localRequire(parserPath) as { parseFile?: (input: string, opts?: any) => any[] };
  if (typeof parserModule.parseFile !== "function") {
    throw new Error("Local seqparse parser is unavailable.");
  }

  const source = fs.readFileSync(inputPath);
  const parsed = parserModule.parseFile("__snapgene__", {
    fileName: path.basename(inputPath),
    source
  })?.[0];
  const seq = String(parsed?.seq ?? "").replace(/\s+/g, "").toUpperCase();
  if (!seq) {
    throw new Error("Local seqparse parser returned an empty sequence.");
  }

  const rawFeatures: Array<{
    type: string;
    name: string;
    start: number;
    end: number;
    strand: "+" | "-";
    qualifiers: { label: string; note: string };
  } | null> = (Array.isArray(parsed?.annotations) ? parsed.annotations : [])
    .map((annotation: any, index: number) => {
      const rawStart = Number(annotation?.start);
      const rawEnd = Number(annotation?.end);
      if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) return null;

      const start1 = Math.max(1, Math.floor(Math.min(rawStart, rawEnd)) + 1);
      const end1 = Math.max(start1, Math.floor(Math.max(rawStart, rawEnd)) + 1);
      const type = String(annotation?.type ?? "gene").trim() || "gene";
      const name =
        String(annotation?.name ?? "").trim() ||
        `${type}-${index + 1}`;

      return {
        type,
        name,
        start: start1,
        end: end1,
        strand: annotation?.direction === -1 ? "-" : "+",
        qualifiers: {
          label: name,
          note: type
        }
      };
    });
  const features = rawFeatures.filter((feature): feature is NonNullable<typeof feature> => feature != null);
  const primers = extractSnapGenePrimerRecords(source, seq.length);

  return {
    name: String(parsed?.name ?? path.basename(inputPath, path.extname(inputPath))),
    seq,
    features,
    primers
  };
}

function parseSnapgeneJson(inputPath: string): any {
  const errors: string[] = [];
  const cliPath = resolveSnapgeneCliPath();
  if (cliPath) {
    const python = resolveSnapgenePython();
    const result = spawnSync(python, [cliPath, inputPath, "--json"], { encoding: "utf-8" });
    if (result.status === 0) {
      const raw = (result.stdout || "").trim();
      if (raw) {
        try {
          return enrichSnapGeneDataWithPrimerSequences(JSON.parse(raw), inputPath);
        } catch {
          errors.push("SnapGene CLI returned invalid JSON.");
        }
      } else {
        errors.push("SnapGene CLI returned empty output.");
      }
    } else {
      const message = (result.stderr || result.stdout || "SnapGene conversion failed").trim();
      errors.push(message || "SnapGene conversion failed");
    }
  } else {
    errors.push("SnapGene CLI parser not found.");
  }

  try {
    return enrichSnapGeneDataWithPrimerSequences(parseSnapgeneWithLocalSeqparse(inputPath), inputPath);
  } catch (err) {
    const localMessage = err instanceof Error ? err.message : "Local SnapGene parse failed.";
    errors.push(localMessage);
  }

  throw new Error(`SnapGene parser not found or failed. ${errors.join(" ")}`.trim());
}

function loadGenBankContentFromAttachment(filePath: string, fileName?: string | null): string {
  return fs.readFileSync(filePath, "utf-8");
}

function isGenBankSequenceFileName(fileName: string): boolean {
  return /\.(gb|gbk|genbank|ape)$/i.test(fileName);
}

function isPlainSequenceFileName(fileName: string): boolean {
  return /\.(fa|fasta|fna|seq|txt)$/i.test(fileName);
}

function isSupportedSequenceFileName(fileName: string): boolean {
  return /\.dna$/i.test(fileName) || isGenBankSequenceFileName(fileName) || isPlainSequenceFileName(fileName);
}

function buildSeqVizPayloadFromPlainSequence(content: string, fallbackName: string): SeqVizPayload {
  const headerMatch = content.match(/^>\s*([^\r\n]+)/m);
  const body = content
    .split(/\r?\n/)
    .filter((line) => !line.trim().startsWith(">"))
    .join("");
  const seq = body.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!seq) {
    throw new Error("No sequence found in attachment.");
  }
  return {
    name: (headerMatch?.[1] || fallbackName || "Sequence").trim(),
    seq,
    type: /^[ACGURYSWKMBDHVN]+$/i.test(seq) && /U/i.test(seq) && !/T/i.test(seq)
      ? "rna"
      : /^[ACGTRYSWKMBDHVN]+$/i.test(seq)
        ? "dna"
        : "aa",
    annotations: [],
  };
}

function buildSeqVizPayloadFromSequenceFile(filePath: string, fileName: string): SeqVizPayload {
  if (/\.dna$/i.test(fileName)) {
    return buildSeqVizPayloadFromSnapGene(parseSnapgeneJson(filePath), fileName);
  }
  if (isGenBankSequenceFileName(fileName)) {
    return buildSeqVizPayloadFromGenBank(loadGenBankContentFromAttachment(filePath, fileName), fileName);
  }
  if (isPlainSequenceFileName(fileName)) {
    return buildSeqVizPayloadFromPlainSequence(fs.readFileSync(filePath, "utf-8"), fileName);
  }
  throw new Error("Attachment format is not supported for sequence parsing.");
}

function manualUpgradeLinesForDate(date: string) {
  return HOME_UPGRADE_MANUAL_ITEMS
    .filter((item) => item.date === date)
    .map((item) => (item.detail?.trim() || item.title.trim()))
    .filter(Boolean);
}

function buildGroupedUpgradeDay(date: string, lines: string[]): HomeUpgradeItem {
  const uniqueLines = uniqueUpgradeLines(lines);
  return {
    date,
    title: `Updates for ${date}`,
    detail: `${uniqueLines.length} update${uniqueLines.length === 1 ? "" : "s"} shipped.`,
    bullets: uniqueLines
  };
}

function buildDailyHomeFallback(message: string): HomeUpgradeItem[] {
  const today = new Date();
  const items: HomeUpgradeItem[] = [];
  for (let index = 0; index < HOME_UPGRADE_DAY_COUNT; index += 1) {
    const day = new Date(today);
    day.setDate(today.getDate() - index);
    const date = toISODateLocal(day);
    const manualLines = manualUpgradeLinesForDate(date);
    if (manualLines.length > 0) {
      items.push(buildGroupedUpgradeDay(date, manualLines));
      continue;
    }
    items.push({
      date,
      title: index === 0 ? "Upgrade feed unavailable" : "No upgrades logged",
      detail: index === 0 ? message : "No BenchOS commits were recorded for this day."
    });
  }
  return items;
}

function resolveGitRepoRoot(): string | null {
  const candidates = [process.cwd(), path.resolve(process.cwd(), ".."), path.resolve(process.cwd(), "..", "..")];
  for (const candidate of candidates) {
    if (fs.existsSync(path.join(candidate, ".git"))) {
      return candidate;
    }
  }
  return null;
}

function loadUncommittedUpgradeLinesByDay(repoRoot: string, days: string[]) {
  const linesByDay = new Map<string, string[]>();
  const statusResult = spawnSync(
    "git",
    ["-C", repoRoot, "status", "--porcelain", "--untracked-files=no", "--", ...HOME_UPGRADE_SCOPE_PATHS],
    { encoding: "utf-8" }
  );
  if (statusResult.status !== 0) {
    return linesByDay;
  }

  const pathsByDay = new Map<string, Set<string>>();
  const validDays = new Set(days);
  for (const lineRaw of (statusResult.stdout || "").split(/\r?\n/)) {
    const line = lineRaw.trimEnd();
    if (!line) continue;
    const payload = line.slice(3).trim();
    if (!payload) continue;
    const repoRelativePath = payload.includes(" -> ")
      ? payload.split(" -> ").pop()?.trim() || ""
      : payload;
    if (!repoRelativePath) continue;
    const absolutePath = path.join(repoRoot, repoRelativePath);
    let modifiedAt: Date;
    try {
      modifiedAt = fs.statSync(absolutePath).mtime;
    } catch {
      continue;
    }
    const date = toISODateLocal(modifiedAt);
    if (!validDays.has(date)) continue;
    const current = pathsByDay.get(date) ?? new Set<string>();
    current.add(repoRelativePath.replace(/\\/g, "/"));
    pathsByDay.set(date, current);
  }

  pathsByDay.forEach((paths, date) => {
    const sortedPaths = Array.from(paths).sort((a, b) => a.localeCompare(b));
    if (sortedPaths.length === 0) return;
    const diffResult = spawnSync(
      "git",
      ["-C", repoRoot, "diff", "--no-ext-diff", "--unified=0", "HEAD", "--", ...sortedPaths],
      { encoding: "utf-8", maxBuffer: 1024 * 1024 * 8 }
    );
    const diffText = diffResult.status === 0 ? diffResult.stdout || "" : "";
    linesByDay.set(date, summarizeWorkspaceChanges(sortedPaths, diffText));
  });
  return linesByDay;
}

function loadDailyHomeUpgradesFromGit(): HomeUpgradeItem[] {
  const repoRoot = resolveGitRepoRoot();
  if (!repoRoot) {
    return buildDailyHomeFallback("BenchOS could not locate the git repository for changelog generation.");
  }

  const today = new Date();
  const days: string[] = [];
  for (let index = 0; index < HOME_UPGRADE_DAY_COUNT; index += 1) {
    const day = new Date(today);
    day.setDate(today.getDate() - index);
    days.push(toISODateLocal(day));
  }
  const uncommittedLinesByDay = loadUncommittedUpgradeLinesByDay(repoRoot, days);

  const oldestDay = days[days.length - 1];
  const gitResult = spawnSync(
    "git",
    [
      "-C",
      repoRoot,
      "log",
      "--no-merges",
      `--since=${oldestDay} 00:00:00`,
      "--pretty=format:%ad%x1f%s",
      "--date=short",
      "--",
      ...HOME_UPGRADE_SCOPE_PATHS
    ],
    { encoding: "utf-8" }
  );

  if (gitResult.status !== 0) {
    const gitError = (gitResult.stderr || gitResult.stdout || "").trim();
    const detail = gitError ? `Git log error: ${gitError}` : "BenchOS could not read git log output for changelog generation.";
    return buildDailyHomeFallback(detail);
  }

  const commitsByDay = new Map<string, string[]>();
  for (const line of (gitResult.stdout || "").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const [dateRaw, subjectRaw] = trimmed.split("\u001f");
    const date = String(dateRaw || "").trim();
    const subject = summarizeCommitSubject(String(subjectRaw || "").trim());
    if (!date || !subject) continue;
    if (!days.includes(date)) continue;
    const current = commitsByDay.get(date) ?? [];
    if (!current.includes(subject)) {
      current.push(subject);
      commitsByDay.set(date, current);
    }
  }

  return days.map((date) => {
    const manualLines = manualUpgradeLinesForDate(date);
    const commitLines = commitsByDay.get(date) ?? [];
    const uncommittedLines = uncommittedLinesByDay.get(date) ?? [];
    const lines = uniqueUpgradeLines([...manualLines, ...commitLines, ...uncommittedLines]);
    if (lines.length > 0) {
      return buildGroupedUpgradeDay(date, lines);
    }
    return {
      date,
      title: "No upgrades logged",
      detail: "No BenchOS commits were recorded for this day."
    };
  });
}

type SeqVizAnnotation = {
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
};

type SeqVizPayload = {
  name: string;
  seq: string;
  type: "dna" | "rna" | "aa" | "unknown";
  annotations: SeqVizAnnotation[];
};

type SnapGenePrimerSuggestion = {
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

const PRIMER_ANNOTATION_COLOR = "var(--seqviz-primer-color)";

function isPrimerFeatureType(type?: string, name?: string): boolean {
  const normalizedType = (type ?? "").toLowerCase();
  if (normalizedType === "primer_bind" || normalizedType === "primer" || normalizedType === "primer_bind_rev") {
    return true;
  }
  return /\bprimer\b/i.test(name ?? "");
}

function normalizePrimerSequence(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const sequence = value.replace(/[^A-Za-z]/g, "").toUpperCase();
  if (!/^[ACGTRYSWKMBDHVNU]+$/.test(sequence)) return undefined;
  if (sequence.length < 8) return undefined;
  return sequence;
}

function buildSeqVizAnnotationId(annotation: SeqVizAnnotation, index: number): string {
  const safeType =
    (annotation.type ?? "feature")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "") || "feature";
  const safeName =
    annotation.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "item";
  const direction = annotation.direction === -1 ? "r" : annotation.direction === 1 ? "f" : "u";
  return `seqviz-${safeType}-${safeName}-${annotation.start}-${annotation.end}-${direction}-${index}`;
}

function normalizeLocationRanges(location: string): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];
  for (const match of location.matchAll(/(\d+)\.\.(\d+)/g)) {
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    ranges.push({ start: Math.min(start, end), end: Math.max(start, end) });
  }
  // Handle single-position features like "123" when no explicit range is present.
  if (ranges.length === 0) {
    const single = location.trim().match(/^(\d+)$/);
    if (single) {
      const pos = Number(single[1]);
      if (Number.isFinite(pos)) {
        ranges.push({ start: pos, end: pos });
      }
    }
  }
  return ranges;
}

function sanitizeQualifierValue(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) {
    return trimmed.slice(1, -1).trim();
  }
  if (trimmed.startsWith('"')) return trimmed.slice(1).trim();
  if (trimmed.endsWith('"')) return trimmed.slice(0, -1).trim();
  return trimmed;
}

function parseAnnotationNoteMetadata(note: string | undefined) {
  const raw = typeof note === "string" ? note : "";
  const colorMatch = raw.match(/(?:^|;\s*)color=([^;]+)/i);
  const primerSequenceMatch = raw.match(/(?:^|;\s*)primerSequence=([^;]+)/i);
  const primer5Match = raw.match(/(?:^|;\s*)benchosPrimer5=([^;]+)/i);
  const primer3Match = raw.match(/(?:^|;\s*)benchosPrimer3=([^;]+)/i);
  const notesMatch = raw.match(/(?:^|;\s*)notes=(.+)$/i);
  return {
    color: colorMatch?.[1]?.trim(),
    primerSequence: primerSequenceMatch?.[1]?.trim(),
    primer5: primer5Match?.[1]?.trim(),
    primer3: primer3Match?.[1]?.trim(),
    notes: notesMatch?.[1]?.trim(),
  };
}

function pickAnnotationName(
  fallback: string,
  qualifiers: Record<string, string>
): string {
  const fields = ["label", "gene", "product", "note", "locus_tag", "name"];
  for (const field of fields) {
    const value = qualifiers[field];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return fallback;
}

function normalizeSeqVizAnnotation(
  annotation: SeqVizAnnotation,
  sequenceLength: number
): SeqVizAnnotation | null {
  if (!Number.isFinite(annotation.start) || !Number.isFinite(annotation.end)) return null;
  if (sequenceLength <= 0) return null;
  const start = Math.max(0, Math.min(sequenceLength - 1, Math.floor(annotation.start)));
  const rawEnd = Math.max(start + 1, Math.floor(annotation.end));
  const end = Math.max(start + 1, Math.min(sequenceLength, rawEnd));
  return {
    ...annotation,
    start,
    end,
  };
}

function buildSeqVizPayloadFromGenBank(content: string, fallbackName: string): SeqVizPayload {
  const locusMatch = content.match(/^LOCUS\s+(\S+)/m);
  const name = (locusMatch?.[1] || fallbackName || "Plasmid").trim();
  const originMatch = content.match(/ORIGIN\s*\n([\s\S]*?)\/\//);
  const seq = (originMatch?.[1] || "").replace(/[\s0-9]/g, "").toUpperCase();

  const featuresSectionMatch = content.match(/FEATURES\s+Location\/Qualifiers([\s\S]*?)ORIGIN/m);
  const featureLines = (featuresSectionMatch?.[1] || "").split(/\r?\n/);
  const annotations: SeqVizAnnotation[] = [];
  let currentFeature: { type: string; location: string; qualifiers: Record<string, string> } | null = null;
  let currentQualifier: string | null = null;
  let currentQualifierValue = "";

  const flushQualifier = () => {
    if (!currentFeature || !currentQualifier) return;
    currentFeature.qualifiers[currentQualifier] = sanitizeQualifierValue(currentQualifierValue);
    currentQualifier = null;
    currentQualifierValue = "";
  };

  const flushFeature = () => {
    if (!currentFeature) return;
    flushQualifier();
    if (currentFeature.type.toLowerCase() === "source") {
      currentFeature = null;
      return;
    }
    const ranges = normalizeLocationRanges(currentFeature.location);
    if (ranges.length > 0) {
      const minStart = Math.min(...ranges.map((range) => range.start));
      const maxEnd = Math.max(...ranges.map((range) => range.end));
      const noteMetadata = parseAnnotationNoteMetadata(currentFeature.qualifiers.note);
      const raw: SeqVizAnnotation = {
        name: pickAnnotationName(currentFeature.type, currentFeature.qualifiers),
        start: Math.max(0, minStart - 1),
        end: Math.max(1, maxEnd),
        direction: /complement/i.test(currentFeature.location) ? -1 : 1,
        color:
          noteMetadata.color ||
          (isPrimerFeatureType(currentFeature.type) ? PRIMER_ANNOTATION_COLOR : undefined),
        type: currentFeature.type,
        primerSequence: isPrimerFeatureType(currentFeature.type)
          ? normalizePrimerSequence(
              currentFeature.qualifiers.primer ??
                currentFeature.qualifiers.sequence ??
                noteMetadata.primerSequence ??
                currentFeature.qualifiers.note
            )
          : undefined,
        primer5: isPrimerFeatureType(currentFeature.type) ? noteMetadata.primer5 ?? "" : undefined,
        primer3: isPrimerFeatureType(currentFeature.type) ? noteMetadata.primer3 ?? "" : undefined,
      };
      const normalized = normalizeSeqVizAnnotation(raw, seq.length);
      if (normalized) {
        if (noteMetadata.notes) {
          normalized.notes = noteMetadata.notes;
        }
        normalized.id = normalized.id ?? buildSeqVizAnnotationId(normalized, annotations.length);
        annotations.push(normalized);
      }
    }
    currentFeature = null;
  };

  for (const line of featureLines) {
    const featureMatch = line.match(/^\s{5}(\S+)\s+(.+)$/);
    if (featureMatch) {
      flushFeature();
      currentFeature = {
        type: featureMatch[1],
        location: featureMatch[2].trim(),
        qualifiers: {},
      };
      continue;
    }

    if (!currentFeature) continue;

    const qualifierMatch = line.match(/^\s{21}\/([^=]+)(?:=(.*))?$/);
    if (qualifierMatch) {
      flushQualifier();
      currentQualifier = qualifierMatch[1].trim();
      currentQualifierValue = qualifierMatch[2] ?? "";
      continue;
    }

    if (currentQualifier && /^\s{21}\S/.test(line)) {
      currentQualifierValue += line.trim();
      continue;
    }
  }
  flushFeature();

  return {
    name,
    seq,
    type: "dna",
    annotations: annotations.sort((left, right) => left.start - right.start || left.end - right.end),
  };
}

function getSnapGeneDirection(feature: any): number | undefined {
  if (feature?.strand === "-" || feature?.directionality === "2" || feature?.directionality === 2) return -1;
  if (feature?.strand === "+" || feature?.directionality === "1" || feature?.directionality === 1) return 1;
  return undefined;
}

function parseSnapGeneRanges(record: any): Array<{ start: number; end: number }> {
  const ranges: Array<{ start: number; end: number }> = [];

  const pushRange = (startRaw: unknown, endRaw: unknown) => {
    const start = Number(startRaw);
    const end = Number(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    ranges.push({ start: Math.min(start, end), end: Math.max(start, end) });
  };

  const parseRangeValue = (rangeValue: unknown) => {
    if (typeof rangeValue !== "string") return;
    const match = rangeValue.match(/^(\d+)-(\d+)$/);
    if (!match) return;
    pushRange(match[1], match[2]);
  };

  const segments = Array.isArray(record?.segments) ? record.segments : [];
  for (const segment of segments) {
    parseRangeValue((segment as any)?.["@range"] ?? (segment as any)?.range);
  }

  parseRangeValue(record?.range);

  if (typeof record?.location === "string") {
    for (const match of record.location.matchAll(/(\d+)\.\.(\d+)/g)) {
      pushRange(match[1], match[2]);
    }
  }

  if (ranges.length === 0) {
    pushRange(record?.start, record?.end);
  }

  return ranges;
}

function getSnapGeneRecordName(record: any, fallbackType: string): string {
  const qualifiers = record?.qualifiers && typeof record.qualifiers === "object" ? record.qualifiers : {};
  const getQualifierString = (key: string) => {
    const value = (qualifiers as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) return value.trim();
    if (Array.isArray(value)) {
      const fromArray = value.find((entry) => typeof entry === "string" && entry.trim());
      if (typeof fromArray === "string") return fromArray.trim();
    }
    return "";
  };
  const pickFirstNonEmpty = (...values: unknown[]) => {
    for (const value of values) {
      if (typeof value === "string" && value.trim()) return value.trim();
    }
    return "";
  };
  const note = getQualifierString("note");
  return pickFirstNonEmpty(
    record?.name,
    getQualifierString("label"),
    getQualifierString("gene"),
    getQualifierString("product"),
    note,
    record?.type,
    fallbackType
  );
}

function buildSeqVizPayloadFromSnapGene(data: any, fallbackName: string): SeqVizPayload {
  const seq = String(data?.seq ?? data?.sequence ?? "").replace(/\s+/g, "").toUpperCase();
  const name = String(data?.name ?? fallbackName ?? "Plasmid").trim() || "Plasmid";
  const features = Array.isArray(data?.features) ? data.features : [];
  const primers = Array.isArray(data?.primers) ? data.primers : [];
  const annotations: SeqVizAnnotation[] = [];

  const pushSnapGeneRecord = (record: any, fallbackType: string, forcedType?: string) => {
    const ranges = parseSnapGeneRanges(record);
    if (ranges.length === 0) return;
    const type =
      (typeof forcedType === "string" && forcedType.trim()) ||
      (typeof record?.type === "string" && record.type.trim()) ||
      fallbackType;
    const annotationName = getSnapGeneRecordName(record, type);
    const primerSequence = isPrimerFeatureType(type, annotationName)
      ? normalizePrimerSequence(
          record?.sequence ??
            (record?.qualifiers && typeof record.qualifiers === "object"
              ? (record.qualifiers as Record<string, unknown>).sequence
              : undefined) ??
            (record?.qualifiers && typeof record.qualifiers === "object"
              ? (record.qualifiers as Record<string, unknown>).note
              : undefined)
        )
      : undefined;
    const raw: SeqVizAnnotation = {
      name: annotationName,
      start: Math.max(0, Math.min(...ranges.map((range) => range.start)) - 1),
      end: Math.max(...ranges.map((range) => range.end)),
      direction: getSnapGeneDirection(record),
      color: isPrimerFeatureType(type, annotationName) ? PRIMER_ANNOTATION_COLOR : undefined,
      type,
      primerSequence,
    };
    const normalized = normalizeSeqVizAnnotation(raw, seq.length);
    if (normalized) {
      normalized.id = normalized.id ?? buildSeqVizAnnotationId(normalized, annotations.length);
      annotations.push(normalized);
    }
  };

  for (const feature of features) {
    pushSnapGeneRecord(feature, "feature");
  }
  for (const primer of primers) {
    pushSnapGeneRecord(primer, "primer_bind", "primer_bind");
  }

  return {
    name,
    seq,
    type: "dna",
    annotations: annotations.sort((left, right) => left.start - right.start || left.end - right.end),
  };
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

function computePrimerStatsFromSequence(sequence: string):
  | {
      primerLength: number;
      primerGcContent: number;
      primerTm: number;
      primerMw: number;
    }
  | null {
  const normalized = normalizePrimerSequence(sequence)?.replace(/U/g, "T");
  if (!normalized || !/^[ACGT]+$/.test(normalized)) return null;

  const length = normalized.length;
  const counts = normalized.split("").reduce(
    (acc, base) => {
      if (base === "A") acc.a += 1;
      if (base === "C") acc.c += 1;
      if (base === "G") acc.g += 1;
      if (base === "T") acc.t += 1;
      return acc;
    },
    { a: 0, c: 0, g: 0, t: 0 }
  );
  const gc = counts.g + counts.c;
  const gcContent = (gc / length) * 100;
  const tm =
    length < 14
      ? 2 * (counts.a + counts.t) + 4 * gc
      : 64.9 + (41 * (gc - 16.4)) / length;
  // Approximate ssDNA MW (g/mol), phosphodiester-corrected.
  const mw = counts.a * 313.21 + counts.t * 304.2 + counts.c * 289.18 + counts.g * 329.21 - 61.96;

  return {
    primerLength: length,
    primerGcContent: roundTo(gcContent, 2),
    primerTm: roundTo(tm, 2),
    primerMw: roundTo(mw, 2),
  };
}

function buildSnapGenePrimerSuggestions(data: any): SnapGenePrimerSuggestion[] {
  const primerRecords = Array.isArray(data?.primers) ? data.primers : [];
  const suggestions: SnapGenePrimerSuggestion[] = [];
  const seen = new Set<string>();

  for (const record of primerRecords) {
    const primerSequence = normalizePrimerSequence(
      record?.sequence ??
        (record?.qualifiers && typeof record.qualifiers === "object"
          ? (record.qualifiers as Record<string, unknown>).sequence
          : undefined) ??
        (record?.qualifiers && typeof record.qualifiers === "object"
          ? (record.qualifiers as Record<string, unknown>).primer
          : undefined)
    );
    if (!primerSequence) continue;
    const stats = computePrimerStatsFromSequence(primerSequence);
    if (!stats) continue;

    const name = getSnapGeneRecordName(record, "Primer");
    const key = `${name.toLowerCase()}|${primerSequence.toUpperCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);

    const ranges = parseSnapGeneRanges(record);
    const primerType = typeof record?.type === "string" && record.type.trim() ? record.type.trim() : "primer_bind";

    suggestions.push({
      name,
      primerType,
      primerSequence: primerSequence.toUpperCase(),
      ...stats,
      start: ranges.length > 0 ? Math.min(...ranges.map((range) => range.start)) : undefined,
      end: ranges.length > 0 ? Math.max(...ranges.map((range) => range.end)) : undefined,
      direction: getSnapGeneDirection(record),
    });
  }

  return suggestions;
}

const jwtSecret = (process.env.JWT_SECRET ?? "").trim();
if (!jwtSecret) {
  throw new Error("Missing JWT_SECRET. Set JWT_SECRET in the environment before starting the server.");
}
const HOME_UPGRADE_DAY_COUNT = 5;
const HOME_UPGRADE_SCOPE_PATHS = ["client/src", "server/src"] as const;
const HOME_UPGRADE_MANUAL_ITEMS: HomeUpgradeItem[] = [
  {
    date: "2026-02-28",
    title: "Home panel compact layout + session action card",
    detail: "Centered and compacted the BenchOS home panel, limited upgrade feed display to three days with scrolling, and added a signed-in/sign-out application card."
  },
  {
    date: "2026-02-26",
    title: "Notebook filesystem root + owner folders",
    detail: "Introduced `<Organization>/<User>/...` notebook roots with owner-scoped folders while preserving legacy template paths."
  },
  {
    date: "2026-02-26",
    title: "Folder APIs and path migration",
    detail: "Added notebook folder create/read/update/delete and project-path migration into the new hierarchy."
  },
  {
    date: "2026-02-26",
    title: "Interactive sidebar filesystem",
    detail: "Enabled right-click folder actions and drag-and-drop movement for both folders and notebook entries."
  },
  {
    date: "2026-02-26",
    title: "Permission-aware folder visibility",
    detail: "Updated tree rendering so non-shared empty branches are hidden and visible content is share-relevant."
  },
  {
    date: "2026-02-26",
    title: "Notebook first-open splash",
    detail: "Added a guided notebook splash screen for creating a new entry or opening one from navigation."
  },
  {
    date: "2026-02-26",
    title: "Share workflow overhaul",
    detail: "Replaced email-only sharing with user checkbox selection plus a one-click `share with all users` option."
  },
  {
    date: "2026-02-26",
    title: "Share panel scaling + scrolling",
    detail: "Resized share modals and added internal scrolling so growing lab-member lists stay usable."
  }
];
const FORGOT_PASSWORD_SUCCESS_MESSAGE = "If an account exists for that email, a temporary password has been sent.";
const SIGNUP_REQUEST_SUCCESS_MESSAGE = "Your access request has been submitted. An administrator will review it soon.";
const parsedForgotPasswordCooldownMs = Number(process.env.PASSWORD_RESET_COOLDOWN_MS ?? 60_000);
const FORGOT_PASSWORD_COOLDOWN_MS =
  Number.isFinite(parsedForgotPasswordCooldownMs) && parsedForgotPasswordCooldownMs > 0
    ? parsedForgotPasswordCooldownMs
    : 60_000;
const forgotPasswordLastRequestedAt = new Map<string, number>();
const passwordResetFrom =
  process.env.PASSWORD_RESET_FROM?.trim() || ACTIVE_LAB_PROFILE.auth.passwordResetFromEmail?.trim() || "no-reply@benchos.local";
const passwordResetSubject =
  process.env.PASSWORD_RESET_SUBJECT?.trim() ||
  ACTIVE_LAB_PROFILE.auth.passwordResetSubject?.trim() ||
  "BenchOS temporary password";
const passwordResetTestSubject = process.env.PASSWORD_RESET_TEST_SUBJECT?.trim() || "BenchOS password reset email test";
const signupRequestNotificationSubject =
  process.env.SIGNUP_REQUEST_NOTIFICATION_SUBJECT?.trim() || "BenchOS new signup request";
const feedbackNotificationSubject =
  process.env.FEEDBACK_NOTIFICATION_SUBJECT?.trim() || "BenchOS user feedback";
const signupApprovalSubject =
  process.env.SIGNUP_APPROVAL_SUBJECT?.trim() ||
  ACTIVE_LAB_PROFILE.auth.signupApprovalSubject?.trim() ||
  "Your BenchOS account is ready";
const signupDenialSubject =
  process.env.SIGNUP_DENIAL_SUBJECT?.trim() ||
  ACTIVE_LAB_PROFILE.auth.signupDenialSubject?.trim() ||
  "BenchOS access request update";
const configuredSignupNotificationEmails =
  process.env.SIGNUP_REQUEST_NOTIFICATION_EMAILS?.trim() ||
  ACTIVE_LAB_PROFILE.auth.signupRequestNotificationEmails?.join(",") ||
  "";
const configuredFeedbackNotificationEmails = process.env.FEEDBACK_NOTIFICATION_EMAILS?.trim() || "";
const signupRequestNotificationBaseUrl =
  process.env.SIGNUP_REQUEST_NOTIFICATION_BASE_URL?.trim() || process.env.APP_BASE_URL?.trim() || "";
const passwordResetCommand = process.env.PASSWORD_RESET_EMAIL_COMMAND?.trim() || "";
const parsedSmtpFamily = Number(process.env.PASSWORD_RESET_SMTP_FAMILY ?? process.env.SMTP_FAMILY ?? 0);
const passwordResetSmtpFamily = parsedSmtpFamily === 4 || parsedSmtpFamily === 6 ? parsedSmtpFamily : null;
const allowConsolePasswordResetDelivery =
  (process.env.PASSWORD_RESET_ALLOW_CONSOLE_DELIVERY ??
    (process.env.NODE_ENV === "production" ? "false" : "true")).toLowerCase() === "true";

type PasswordResetEmailInput = {
  email: string;
  name: string;
  temporaryPassword: string;
};

type SignupRequestInput = {
  name: string;
  initials: string;
  email: string;
  roles?: UserRoleTag[];
};

type SignupApprovalEmailInput = {
  email: string;
  name: string;
  temporaryPassword: string;
  baseUrl?: string | null;
};

type SignupDenialEmailInput = {
  email: string;
  name: string;
  decisionNote?: string | null;
};

type AuthEmailDeliveryInput = {
  to: string;
  subject: string;
  text: string;
  extraEnv?: Record<string, string>;
};

let nodemailerModule: any | null | undefined;

function getOptionalNodemailerModule() {
  if (nodemailerModule !== undefined) return nodemailerModule;
  try {
    nodemailerModule = localRequire("nodemailer");
  } catch {
    nodemailerModule = null;
  }
  return nodemailerModule;
}

function markForgotPasswordRequest(key: string) {
  const now = Date.now();
  const previous = forgotPasswordLastRequestedAt.get(key);
  if (typeof previous === "number" && now - previous < FORGOT_PASSWORD_COOLDOWN_MS) {
    return {
      allowed: false,
      retryAfterMs: Math.max(FORGOT_PASSWORD_COOLDOWN_MS - (now - previous), 0)
    };
  }
  forgotPasswordLastRequestedAt.set(key, now);
  const expirationMs = FORGOT_PASSWORD_COOLDOWN_MS * 5;
  for (const [candidateKey, timestamp] of forgotPasswordLastRequestedAt.entries()) {
    if (now - timestamp > expirationMs) {
      forgotPasswordLastRequestedAt.delete(candidateKey);
    }
  }
  return { allowed: true, retryAfterMs: 0 };
}

function normalizeEmailAddress(email: string) {
  return email.trim().toLowerCase();
}

function parseEmailList(value: string) {
  return value
    .split(",")
    .map((item) => normalizeEmailAddress(item))
    .filter(Boolean);
}

function normalizeBaseUrl(value: string | null | undefined) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  try {
    const parsed = new URL(trimmed);
    return parsed.origin.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function inferBaseUrlFromRequest(req: express.Request) {
  const originHeader = normalizeBaseUrl(req.get("origin"));
  if (originHeader) return originHeader;

  const forwardedProto = (req.get("x-forwarded-proto") || "").split(",")[0]?.trim();
  const forwardedHost = (req.get("x-forwarded-host") || "").split(",")[0]?.trim();
  if (forwardedProto && forwardedHost) {
    const forwardedUrl = normalizeBaseUrl(`${forwardedProto}://${forwardedHost}`);
    if (forwardedUrl) return forwardedUrl;
  }

  const host = req.get("host")?.trim() || "";
  if (host) {
    const protocol = req.secure ? "https" : "http";
    const hostUrl = normalizeBaseUrl(`${protocol}://${host}`);
    if (hostUrl) return hostUrl;
  }

  return normalizeBaseUrl(signupRequestNotificationBaseUrl);
}

function buildSettingsPageLink(baseUrl?: string | null) {
  const base = normalizeBaseUrl(baseUrl) || normalizeBaseUrl(signupRequestNotificationBaseUrl);
  if (!base) return "";
  return `${base}#settings`;
}

function generateTemporaryPassword(length = 14) {
  const uppercase = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lowercase = "abcdefghijkmnopqrstuvwxyz";
  const digits = "23456789";
  const symbols = "!@#$%*";
  const all = `${uppercase}${lowercase}${digits}${symbols}`;
  const passwordChars = [
    uppercase[crypto.randomInt(uppercase.length)],
    lowercase[crypto.randomInt(lowercase.length)],
    digits[crypto.randomInt(digits.length)],
    symbols[crypto.randomInt(symbols.length)]
  ];
  while (passwordChars.length < length) {
    passwordChars.push(all[crypto.randomInt(all.length)]);
  }
  for (let index = passwordChars.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.randomInt(index + 1);
    [passwordChars[index], passwordChars[swapIndex]] = [passwordChars[swapIndex], passwordChars[index]];
  }
  return passwordChars.join("");
}

function buildPasswordResetEmailText(payload: PasswordResetEmailInput) {
  const firstName = payload.name.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const appBaseUrl = process.env.APP_BASE_URL?.trim();
  const loginLine = appBaseUrl ? `Sign in here: ${appBaseUrl}` : "Sign in to BenchOS and change your password immediately.";
  return [
    greeting,
    "",
    "A temporary password was requested for your BenchOS account.",
    "",
    `Temporary password: ${payload.temporaryPassword}`,
    "",
    "After signing in, go to Settings and choose a new permanent password right away.",
    "",
    loginLine,
    "",
    "If you did not request this reset, contact your administrator."
  ].join("\n");
}

function sendAuthEmailWithCommand(input: AuthEmailDeliveryInput) {
  const result = spawnSync("/bin/sh", ["-lc", passwordResetCommand], {
    encoding: "utf-8",
    input: input.text,
    env: {
      ...process.env,
      PASSWORD_RESET_TO: input.to,
      PASSWORD_RESET_FROM: passwordResetFrom,
      PASSWORD_RESET_SUBJECT: input.subject,
      PASSWORD_RESET_TEXT: input.text,
      ...(input.extraEnv ?? {})
    }
  });
  if (result.status !== 0) {
    const details = result.stderr?.trim() || result.stdout?.trim() || "password reset email command failed";
    throw new Error(details);
  }
}

async function sendAuthEmail(input: AuthEmailDeliveryInput) {
  if (passwordResetCommand) {
    sendAuthEmailWithCommand(input);
    return;
  }

  const smtpHost = process.env.PASSWORD_RESET_SMTP_HOST?.trim() || process.env.SMTP_HOST?.trim() || "";
  if (smtpHost) {
    const nodemailer = getOptionalNodemailerModule();
    if (!nodemailer) {
      throw new Error("SMTP configured but nodemailer is not installed.");
    }
    const parsedPort = Number(process.env.PASSWORD_RESET_SMTP_PORT ?? process.env.SMTP_PORT ?? 587);
    const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
    const secureFlag = process.env.PASSWORD_RESET_SMTP_SECURE ?? process.env.SMTP_SECURE;
    const secure = secureFlag ? secureFlag.toLowerCase() === "true" : port === 465;
    const smtpUser = process.env.PASSWORD_RESET_SMTP_USER?.trim() || process.env.SMTP_USER?.trim() || "";
    const smtpPass = process.env.PASSWORD_RESET_SMTP_PASS ?? process.env.SMTP_PASS ?? "";
    const transportConfig: Record<string, unknown> = {
      host: smtpHost,
      port,
      secure,
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000
    };
    if (passwordResetSmtpFamily) {
      transportConfig.family = passwordResetSmtpFamily;
    }
    if (smtpUser && smtpPass) {
      transportConfig.auth = { user: smtpUser, pass: smtpPass };
    }
    const transporter = nodemailer.createTransport(transportConfig);
    const result = await transporter.sendMail({
      from: passwordResetFrom,
      to: input.to,
      subject: input.subject,
      text: input.text
    });
    if (!result.accepted || result.accepted.length === 0) {
      throw new Error("SMTP accepted no recipients.");
    }
    return;
  }

  if (allowConsolePasswordResetDelivery) {
    console.info(`[auth] Email delivery fallback for ${input.to}`);
    console.info(input.text);
    return;
  }

  throw new Error("Password reset email delivery is not configured.");
}

async function sendPasswordResetEmail(payload: PasswordResetEmailInput) {
  const text = buildPasswordResetEmailText(payload);
  await sendAuthEmail({
    to: payload.email,
    subject: passwordResetSubject,
    text,
    extraEnv: { PASSWORD_RESET_TEMP_PASSWORD: payload.temporaryPassword }
  });
}

function buildPasswordResetTestEmailText(payload: { requestedBy: string }) {
  return [
    "This is a BenchOS password reset email delivery test.",
    "",
    "No account password was changed.",
    "",
    `Triggered by administrator: ${payload.requestedBy}`,
    `Timestamp: ${new Date().toISOString()}`
  ].join("\n");
}

async function sendPasswordResetTestEmail(payload: { email: string; requestedBy: string }) {
  const text = buildPasswordResetTestEmailText(payload);
  await sendAuthEmail({
    to: payload.email,
    subject: passwordResetTestSubject,
    text
  });
}

function buildSignupRequestNotificationText(payload: SignupRequestInput, baseUrl?: string | null) {
  const settingsLink = buildSettingsPageLink(baseUrl);
  const settingsLine = settingsLink
    ? `Review in Settings: ${settingsLink}`
    : "Sign in as an admin and open Settings to review requests.";
  return [
    "A new BenchOS signup request was submitted.",
    "",
    `Name: ${payload.name}`,
    `Initials: ${payload.initials.toUpperCase()}`,
    `Email: ${payload.email}`,
    "",
    settingsLine,
    "",
    `Timestamp: ${new Date().toISOString()}`
  ].join("\n");
}

function buildSignupApprovalEmailText(payload: SignupApprovalEmailInput) {
  const firstName = payload.name.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const appBaseUrl = normalizeBaseUrl(payload.baseUrl) || normalizeBaseUrl(process.env.APP_BASE_URL?.trim());
  const loginLine = appBaseUrl ? `Sign in here: ${appBaseUrl}` : "Sign in to BenchOS and change your password immediately.";
  return [
    greeting,
    "",
    "Your BenchOS access request has been approved.",
    "",
    `Username: ${payload.email}`,
    `Temporary password: ${payload.temporaryPassword}`,
    "",
    "After signing in, go to Settings and change your password right away.",
    "",
    loginLine
  ].join("\n");
}

function buildSignupDenialEmailText(payload: SignupDenialEmailInput) {
  const firstName = payload.name.trim().split(/\s+/)[0];
  const greeting = firstName ? `Hi ${firstName},` : "Hi,";
  const lines = [
    greeting,
    "",
    "Sorry, we cannot provide access to BenchOS at this time.",
    "Please contact an administrator for more information."
  ];
  if (payload.decisionNote?.trim()) {
    lines.push("", `Administrator note: ${payload.decisionNote.trim()}`);
  }
  return lines.join("\n");
}

async function sendSignupApprovalEmail(payload: SignupApprovalEmailInput) {
  await sendAuthEmail({
    to: payload.email,
    subject: signupApprovalSubject,
    text: buildSignupApprovalEmailText(payload),
    extraEnv: { PASSWORD_RESET_TEMP_PASSWORD: payload.temporaryPassword }
  });
}

async function sendSignupDenialEmail(payload: SignupDenialEmailInput) {
  await sendAuthEmail({
    to: payload.email,
    subject: signupDenialSubject,
    text: buildSignupDenialEmailText(payload)
  });
}

type UserRoleTag = "Admin" | "Group Leader" | "Postdoc" | "Student" | "Rotation Student";

const USER_ROLE_TAG_VALUES = ["Admin", "Group Leader", "Postdoc", "Student", "Rotation Student"] as const;
const USER_ROLE_TAGS: UserRoleTag[] = [...USER_ROLE_TAG_VALUES];

function normalizeRoleTags(value: unknown): UserRoleTag[] {
  if (!Array.isArray(value)) return [];
  return Array.from(
    new Set(value.filter((item): item is UserRoleTag => USER_ROLE_TAGS.includes(item as UserRoleTag)))
  );
}

function primaryRoleFromRoleTags(roles: UserRoleTag[]) {
  return roles.includes("Admin") ? "admin" : "user";
}

type AuthUser = {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  roles?: UserRoleTag[];
  scopes?: string[];
  actor?: string;
};

type AuthedRequest = express.Request & { user?: AuthUser };
type Db = Awaited<ReturnType<typeof getDb>>;
const DEFAULT_AGENT_SCOPES = ["entries:read", "entries:write", "registry:read", "registry:write"] as const;

async function hydrateCurrentUser(db: Db, user: AuthUser): Promise<AuthUser> {
  const row = await db.get<{ id: number; email: string; name: string; role: "admin" | "user"; roles_json: string | null }>(
    "SELECT id, email, name, role, roles_json FROM users WHERE id = ?",
    user.id
  );
  if (!row) {
    return user;
  }
  const roles = normalizeRoleTags(safeParseJson(row.roles_json ?? "[]") ?? []);
  return {
    ...user,
    id: row.id,
    email: row.email,
    name: row.name,
    role: primaryRoleFromRoleTags(roles.length > 0 ? roles : row.role === "admin" ? ["Admin"] : []),
    roles
  };
}

async function getAdminNotificationRecipients(db: Db, configuredEmails?: string | null) {
  const adminRows = await db.all<Array<{ email: string }>>("SELECT email FROM users WHERE role = 'admin'");
  const adminEmails = adminRows
    .map((row) => normalizeEmailAddress(row.email))
    .filter(Boolean);
  const configured = parseEmailList(configuredEmails ?? "");
  if (configured.length > 0) {
    return Array.from(new Set(configured));
  }
  return Array.from(new Set(adminEmails));
}

async function getSignupNotificationRecipients(db: Db) {
  return getAdminNotificationRecipients(db, configuredSignupNotificationEmails);
}

async function sendSignupRequestNotificationEmails(db: Db, payload: SignupRequestInput, baseUrl?: string | null) {
  const recipients = await getSignupNotificationRecipients(db);
  const text = buildSignupRequestNotificationText(payload, baseUrl);
  await Promise.all(
    recipients.map((email) =>
      sendAuthEmail({
        to: email,
        subject: signupRequestNotificationSubject,
        text
      })
    )
  );
}

function buildFeedbackEmailText(payload: {
  subject: string;
  message: string;
  category?: string | null;
  anonymous: boolean;
  submittedBy: AuthUser;
}) {
  const submittedByLine = payload.anonymous
    ? "Submitted by: Anonymous user"
    : `Submitted by: ${payload.submittedBy.name} <${payload.submittedBy.email}>`;
  const rolesLine =
    !payload.anonymous && Array.isArray(payload.submittedBy.roles) && payload.submittedBy.roles.length > 0
      ? `Roles: ${payload.submittedBy.roles.join(", ")}`
      : null;
  return [
    "New BenchOS feedback was submitted.",
    "",
    `Subject: ${payload.subject}`,
    `Category: ${payload.category?.trim() || "General feedback"}`,
    submittedByLine,
    rolesLine,
    `Timestamp: ${new Date().toISOString()}`,
    "",
    "Message:",
    payload.message.trim()
  ]
    .filter(Boolean)
    .join("\n");
}

async function sendFeedbackNotificationEmails(
  db: Db,
  payload: {
    subject: string;
    message: string;
    category?: string | null;
    anonymous: boolean;
  },
  submittedBy: AuthUser
) {
  const recipients = await getAdminNotificationRecipients(db, configuredFeedbackNotificationEmails);
  if (recipients.length === 0) {
    throw new Error("No admin feedback recipients are configured.");
  }
  const text = buildFeedbackEmailText({
    ...payload,
    submittedBy
  });
  const subject = `${feedbackNotificationSubject}: ${payload.subject.trim()}`.slice(0, 220);
  await Promise.all(
    recipients.map((email) =>
      sendAuthEmail({
        to: email,
        subject,
        text
      })
    )
  );
}

function getUserFromToken(token: string): AuthUser | null {
  try {
    return jwt.verify(token, jwtSecret) as AuthUser;
  } catch {
    return null;
  }
}

function getBearerTokenFromRequest(req: AuthedRequest) {
  const header = req.headers.authorization ?? "";
  const headerMatch = header.match(/^Bearer\s+(.+)$/);
  if (headerMatch) return headerMatch[1];
  const queryToken = typeof req.query?.token === "string" ? req.query.token.trim() : "";
  return queryToken || null;
}

function createAgentTokenForUser(user: AuthUser) {
  const effectiveScopes =
    Array.isArray(user.scopes) && user.scopes.length > 0 ? [...user.scopes] : [...DEFAULT_AGENT_SCOPES];
  const payload = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    scopes: effectiveScopes,
    actor: "agent"
  };
  return jwt.sign(payload, jwtSecret, { expiresIn: "30m" });
}

function requireUser(req: AuthedRequest, res: express.Response): AuthUser | null {
  const token = getBearerTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (token.startsWith("key_")) {
    return null;
  }
  const user = getUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  req.user = user;
  return user;
}

async function requireUserOrKey(req: AuthedRequest, res: express.Response): Promise<AuthUser | null> {
  const token = getBearerTokenFromRequest(req);
  if (!token) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  if (token.startsWith("key_")) {
    const db = await getDb();
    const keyHash = crypto.createHash("sha256").update(token).digest("hex");
    const row = await db.get<any>(
      "SELECT api_keys.*, users.email, users.name, users.role FROM api_keys JOIN users ON users.id = api_keys.user_id WHERE api_keys.key_hash = ?",
      keyHash
    );
    if (!row) {
      res.status(401).json({ error: "Unauthorized" });
      return null;
    }
    await db.run("UPDATE api_keys SET last_used_at = ? WHERE id = ?", new Date().toISOString(), row.id);
    const scopes = safeParseJson(row.scopes_json) as string[] | null;
    const user: AuthUser = {
      id: row.user_id,
      email: row.email,
      name: row.name,
      role: row.role,
      scopes: Array.isArray(scopes) ? scopes : []
    };
    req.user = user;
    return user;
  }
  const user = getUserFromToken(token);
  if (!user) {
    res.status(401).json({ error: "Unauthorized" });
    return null;
  }
  req.user = user;
  return user;
}

function requireScope(user: AuthUser, scope: string): boolean {
  if (user.role === "admin") return true;
  if (!user.scopes) return true;
  return user.scopes.includes(scope);
}

const pageUsageSegmentSchema = z.object({
  page: z.enum(PAGE_USAGE_PAGES),
  sessionId: z.string().trim().min(1).max(120),
  sessionStartedAt: z.string().datetime().optional(),
  segmentStartedAt: z.string().datetime(),
  segmentEndedAt: z.string().datetime(),
  activeSeconds: z.number().finite().min(0).max(24 * 60 * 60)
});

const toolUsageEventSchema = z.object({
  toolId: z.string().trim().min(1).max(120)
});

function asPositiveRegistryId(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number.parseInt(value, 10);
    if (Number.isInteger(parsed) && parsed > 0) return parsed;
  }
  return null;
}

type ParsedParentLink = {
  parentId: number;
  relation?: string;
};

const HIERARCHY_STAGE_ORDER: Record<string, number> = {
  primers: 0,
  primer: 0,
  plasmid: 1,
  protein: 2,
  expression: 2,
  "protein preparation": 3
};

function normalizeParentRelation(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed ? trimmed : undefined;
}

function parseParentRegistryIds(value: unknown): number[] {
  const parsed: number[] = [];
  if (Array.isArray(value)) {
    value.forEach((entry) => {
      const parentId = asPositiveRegistryId(entry);
      if (parentId) parsed.push(parentId);
    });
    return parsed;
  }
  if (typeof value === "string" && value.trim()) {
    value.split(",").forEach((token) => {
      const parentId = asPositiveRegistryId(token);
      if (parentId) parsed.push(parentId);
    });
    return parsed;
  }
  const single = asPositiveRegistryId(value);
  return single ? [single] : [];
}

function parseHierarchyParentLinks(metadata: unknown): ParsedParentLink[] {
  if (!metadata || typeof metadata !== "object") return [];
  const source = metadata as {
    parentLinks?: unknown;
    parentRegistryIds?: unknown;
    parentRegistryId?: unknown;
    parentRelation?: unknown;
  };
  const links: ParsedParentLink[] = [];
  const addLink = (parentId: number, relation?: string) => {
    const existing = links.find((link) => link.parentId === parentId);
    if (existing) {
      if (!existing.relation && relation) {
        existing.relation = relation;
      }
      return;
    }
    links.push({ parentId, ...(relation ? { relation } : {}) });
  };

  if (Array.isArray(source.parentLinks)) {
    source.parentLinks.forEach((entry) => {
      if (!entry || typeof entry !== "object") return;
      const typed = entry as { parentRegistryId?: unknown; parentId?: unknown; relation?: unknown };
      const parentId = asPositiveRegistryId(typed.parentRegistryId ?? typed.parentId);
      if (!parentId) return;
      addLink(parentId, normalizeParentRelation(typed.relation));
    });
  }

  const sharedRelation = normalizeParentRelation(source.parentRelation);
  parseParentRegistryIds(source.parentRegistryIds).forEach((parentId) => addLink(parentId, sharedRelation));
  const legacyParentId = asPositiveRegistryId(source.parentRegistryId);
  if (legacyParentId) {
    addLink(legacyParentId, sharedRelation);
  }

  return links;
}

function normalizeHierarchyMetadata(
  metadata: Record<string, unknown> | null | undefined
): Record<string, unknown> | null {
  if (!metadata || typeof metadata !== "object") return null;
  const next: Record<string, unknown> = { ...metadata };
  const parentLinks = parseHierarchyParentLinks(next);
  if (parentLinks.length > 0) {
    next.parentRegistryIds = parentLinks.map((link) => link.parentId);
    next.parentLinks = parentLinks.map((link) => ({
      parentRegistryId: link.parentId,
      ...(link.relation ? { relation: link.relation } : {})
    }));
    const relations = Array.from(
      new Set(parentLinks.map((link) => link.relation).filter((relation): relation is string => Boolean(relation)))
    );
    if (relations.length === 1) {
      next.parentRelation = relations[0];
    } else {
      delete next.parentRelation;
    }
  } else {
    delete next.parentRegistryIds;
    delete next.parentLinks;
    delete next.parentRelation;
  }
  delete (next as { parentRegistryId?: unknown }).parentRegistryId;
  return Object.keys(next).length > 0 ? next : null;
}

function getHierarchyStage(kind: string | null | undefined): number | null {
  if (!kind) return null;
  const normalized = kind.trim().toLowerCase();
  return Object.prototype.hasOwnProperty.call(HIERARCHY_STAGE_ORDER, normalized)
    ? HIERARCHY_STAGE_ORDER[normalized]
    : null;
}

async function validateHierarchyMetadata(
  db: Db,
  metadata: Record<string, unknown> | null,
  options: { itemId?: number | null; childKind?: string | null } = {}
) {
  const itemId = options.itemId ?? null;
  const childKind = options.childKind ?? null;
  const parentLinks = parseHierarchyParentLinks(metadata);
  const parentIds = parentLinks.map((link) => link.parentId);
  if (parentIds.length === 0) return null;

  if (itemId != null && parentIds.includes(itemId)) {
    return "A registry item cannot be its own parent.";
  }

  const placeholders = parentIds.map(() => "?").join(", ");
  const parentRows = await db.all<{ id: number; kind: string }[]>(
    `SELECT id, kind FROM registry_items WHERE id IN (${placeholders})`,
    ...parentIds
  );
  if (parentRows.length !== parentIds.length) {
    return "Selected parent does not exist.";
  }

  const parentKindById = new Map(parentRows.map((row) => [row.id, row.kind]));
  const childStage = getHierarchyStage(childKind);
  if (childStage != null) {
    for (const parentId of parentIds) {
      const parentKind = parentKindById.get(parentId) ?? "";
      const parentStage = getHierarchyStage(parentKind);
      if (parentStage == null || parentStage >= childStage) {
        return `Parent kind "${parentKind}" is not valid for child kind "${childKind}".`;
      }
    }
  }

  const rows = itemId != null
    ? await db.all<{ id: number; metadata_json: string | null }[]>(
        "SELECT id, metadata_json FROM registry_items WHERE id != ?",
        itemId
      )
    : await db.all<{ id: number; metadata_json: string | null }[]>(
        "SELECT id, metadata_json FROM registry_items"
      );

  const parentsByChild = new Map<number, number[]>();
  rows.forEach((row) => {
    const parsedMeta = row.metadata_json ? safeParseJson(row.metadata_json) : null;
    const rowParentIds = parseHierarchyParentLinks(parsedMeta)
      .map((link) => link.parentId)
      .filter((parentId, index, source) => source.indexOf(parentId) === index)
      .filter((parentId) => parentId !== row.id);
    if (rowParentIds.length === 0) return;
    parentsByChild.set(row.id, rowParentIds);
  });

  if (itemId != null) {
    parentsByChild.set(itemId, parentIds);
  }

  const nodeState = new Map<number, "visiting" | "visited">();
  const nodes = new Set<number>();
  parentsByChild.forEach((parents, childId) => {
    nodes.add(childId);
    parents.forEach((parentId) => nodes.add(parentId));
  });

  const visit = (nodeId: number): boolean => {
    const state = nodeState.get(nodeId);
    if (state === "visiting") return true;
    if (state === "visited") return false;
    nodeState.set(nodeId, "visiting");
    const parents = parentsByChild.get(nodeId) ?? [];
    for (const parentId of parents) {
      if (visit(parentId)) {
        return true;
      }
    }
    nodeState.set(nodeId, "visited");
    return false;
  };

  for (const nodeId of nodes) {
    if (visit(nodeId)) {
      return "Selected parents would create a cycle in the hierarchy.";
    }
  }

  return null;
}

function getAgentIdFromRequest(req: express.Request, fallback?: string | null) {
  const header = req.headers["x-agent-id"];
  const headerValue = Array.isArray(header) ? header[0] : header;
  const normalized = typeof headerValue === "string" ? headerValue.trim() : "";
  if (normalized) return normalized;
  if (typeof fallback === "string" && fallback.trim()) return fallback.trim();
  return null;
}

const NOTEBOOK_ROOT_PATH = getNotebookRootPath(ACTIVE_LAB_PROFILE);
const NOTEBOOK_TEMPLATES_PATH = getNotebookTemplatesPath(ACTIVE_LAB_PROFILE);
const NOTEBOOK_TEMPLATES_SHARED_PATH = getNotebookTemplatesSharedPath(ACTIVE_LAB_PROFILE);
const NOTEBOOK_SHARED_PATH = joinNotebookPathSegments([NOTEBOOK_ROOT_PATH, "Shared"]);
const LEGACY_NOTEBOOK_TEMPLATES_SEGMENTS = getNotebookLegacyTemplateAliases(ACTIVE_LAB_PROFILE);

function sanitizeNotebookPathSegment(value: string, fallback = "") {
  const sanitized = value
    .replace(/[\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized || fallback;
}

function splitNotebookPathSegments(value: string) {
  return value
    .split("/")
    .map((segment) => sanitizeNotebookPathSegment(segment))
    .filter(Boolean);
}

function joinNotebookPathSegments(segments: string[]) {
  return segments
    .map((segment) => sanitizeNotebookPathSegment(segment))
    .filter(Boolean)
    .join("/");
}

function remapLegacyNotebookTemplatesSegments(rawSegments: string[]) {
  if (rawSegments.length === 0) return null;
  const templatesRootSegments = splitNotebookPathSegments(NOTEBOOK_TEMPLATES_PATH);
  const normalizedRawSegments = rawSegments.map((segment) => segment.toLowerCase());
  for (const alias of LEGACY_NOTEBOOK_TEMPLATES_SEGMENTS) {
    const aliasSegments = splitNotebookPathSegments(alias);
    if (aliasSegments.length === 0) continue;
    const normalizedAliasSegments = aliasSegments.map((segment) => segment.toLowerCase());
    let aliasIndex = -1;
    for (let index = 0; index <= normalizedRawSegments.length - normalizedAliasSegments.length; index += 1) {
      const matchesAlias = normalizedAliasSegments.every(
        (segment, offset) => normalizedRawSegments[index + offset] === segment
      );
      if (matchesAlias) {
        aliasIndex = index;
        break;
      }
    }
    if (aliasIndex >= 0) {
      return [...templatesRootSegments, ...rawSegments.slice(aliasIndex + aliasSegments.length)];
    }
  }
  return null;
}

function stripLeadingUnfiledSegment(segments: string[]) {
  if (segments[0]?.toLowerCase() === "unfiled") {
    return segments.slice(1);
  }
  return segments;
}

function normalizeNotebookProjectPath(rawProject: string | null | undefined, ownerRootPath: string) {
  const ownerRootSegments = splitNotebookPathSegments(ownerRootPath);
  if (ownerRootSegments.length === 0) return NOTEBOOK_ROOT_PATH;
  const rootLower = NOTEBOOK_ROOT_PATH.toLowerCase();
  const templatesRootSegments = splitNotebookPathSegments(NOTEBOOK_TEMPLATES_PATH);
  const ownerRoot = joinNotebookPathSegments(ownerRootSegments);
  const ownerRootLower = ownerRoot.toLowerCase();
  const initialRawSegments = splitNotebookPathSegments(String(rawProject ?? "").trim());
  const rawSegments = remapLegacyNotebookTemplatesSegments(initialRawSegments) ?? initialRawSegments;

  if (rawSegments.length === 0) {
    return ownerRoot;
  }

  const normalizedRaw = joinNotebookPathSegments(rawSegments);
  const normalizedRawLower = normalizedRaw.toLowerCase();
  const templatesRootLower = NOTEBOOK_TEMPLATES_PATH.toLowerCase();
  if (normalizedRawLower === templatesRootLower || normalizedRawLower.startsWith(`${templatesRootLower}/`)) {
    const templateSuffix = rawSegments.slice(templatesRootSegments.length);
    if (templateSuffix.length <= 1) return normalizedRaw;
    const cleanedTemplateSuffix = [templateSuffix[0], ...stripLeadingUnfiledSegment(templateSuffix.slice(1))];
    return joinNotebookPathSegments([...templatesRootSegments, ...cleanedTemplateSuffix]);
  }
  if (normalizedRawLower === ownerRootLower || normalizedRawLower.startsWith(`${ownerRootLower}/`)) {
    const ownerRelative = stripLeadingUnfiledSegment(rawSegments.slice(ownerRootSegments.length));
    return joinNotebookPathSegments([...ownerRootSegments, ...ownerRelative]) || ownerRoot;
  }

  if (normalizedRawLower === rootLower || normalizedRawLower.startsWith(`${rootLower}/`)) {
    const suffix = rawSegments.slice(1);
    if (suffix.length === 0) {
      return ownerRoot;
    }
    if (suffix[0]?.toLowerCase() === ownerRootSegments[1]?.toLowerCase()) {
      const ownerRelative = stripLeadingUnfiledSegment(suffix.slice(1));
      return joinNotebookPathSegments([NOTEBOOK_ROOT_PATH, ownerRootSegments[1], ...ownerRelative]) || ownerRoot;
    }
    const mappedRelative = stripLeadingUnfiledSegment(suffix);
    return joinNotebookPathSegments([...ownerRootSegments, ...mappedRelative]) || ownerRoot;
  }

  if (rawSegments[0]?.toLowerCase() === ownerRootSegments[1]?.toLowerCase()) {
    const ownerRelative = stripLeadingUnfiledSegment(rawSegments.slice(1));
    return joinNotebookPathSegments([NOTEBOOK_ROOT_PATH, ownerRootSegments[1], ...ownerRelative]) || ownerRoot;
  }

  const mappedRelative = stripLeadingUnfiledSegment(rawSegments);
  return joinNotebookPathSegments([...ownerRootSegments, ...mappedRelative]) || ownerRoot;
}

function isNotebookTemplatesPath(pathValue: string | null | undefined) {
  const rawSegments = splitNotebookPathSegments(String(pathValue ?? "").trim());
  const normalized = joinNotebookPathSegments(remapLegacyNotebookTemplatesSegments(rawSegments) ?? rawSegments);
  if (!normalized) return false;
  const templatesRootLower = NOTEBOOK_TEMPLATES_PATH.toLowerCase();
  const normalizedLower = normalized.toLowerCase();
  return normalizedLower === templatesRootLower || normalizedLower.startsWith(`${templatesRootLower}/`);
}

function isNotebookTemplatesSharedPath(pathValue: string | null | undefined) {
  const rawSegments = splitNotebookPathSegments(String(pathValue ?? "").trim());
  const normalized = joinNotebookPathSegments(remapLegacyNotebookTemplatesSegments(rawSegments) ?? rawSegments);
  if (!normalized) return false;
  const sharedRootLower = NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase();
  const normalizedLower = normalized.toLowerCase();
  return normalizedLower === sharedRootLower || normalizedLower.startsWith(`${sharedRootLower}/`);
}

function normalizeNotebookTemplateProjectPath(
  rawProject: string | null | undefined,
  ownerTemplateRootPath: string
) {
  const initialRawSegments = splitNotebookPathSegments(String(rawProject ?? "").trim());
  const rawSegments = remapLegacyNotebookTemplatesSegments(initialRawSegments) ?? initialRawSegments;
  if (rawSegments.length === 0) return null;
  const ownerTemplateRootSegments = splitNotebookPathSegments(ownerTemplateRootPath);
  if (ownerTemplateRootSegments.length < 3) return null;
  const ownerTemplateRootLower = ownerTemplateRootPath.toLowerCase();
  const templatesRootSegments = splitNotebookPathSegments(NOTEBOOK_TEMPLATES_PATH);
  const templatesRootLower = NOTEBOOK_TEMPLATES_PATH.toLowerCase();
  const ownerFolderName = ownerTemplateRootSegments[templatesRootSegments.length] ?? "";
  const normalizedRaw = joinNotebookPathSegments(rawSegments);
  const normalizedRawLower = normalizedRaw.toLowerCase();

  const toOwnerTemplatePath = (segmentsAfterRoot: string[]) => {
    if (segmentsAfterRoot.length === 0) return ownerTemplateRootPath;
    const relative =
      ownerFolderName && segmentsAfterRoot[0]?.toLowerCase() === ownerFolderName.toLowerCase()
        ? segmentsAfterRoot.slice(1)
        : segmentsAfterRoot;
    const suffix = stripLeadingUnfiledSegment(relative);
    return joinNotebookPathSegments([
      ...ownerTemplateRootSegments,
      ...suffix
    ]) || ownerTemplateRootPath;
  };

  if (normalizedRawLower === ownerTemplateRootLower || normalizedRawLower.startsWith(`${ownerTemplateRootLower}/`)) {
    const ownerRelative = stripLeadingUnfiledSegment(rawSegments.slice(ownerTemplateRootSegments.length));
    return joinNotebookPathSegments([...ownerTemplateRootSegments, ...ownerRelative]) || ownerTemplateRootPath;
  }

  if (normalizedRawLower === templatesRootLower) {
    return ownerTemplateRootPath;
  }
  if (normalizedRawLower.startsWith(`${templatesRootLower}/`)) {
    return toOwnerTemplatePath(rawSegments.slice(templatesRootSegments.length));
  }
  if (rawSegments[0]?.toLowerCase() === "templates") {
    return toOwnerTemplatePath(rawSegments.slice(1));
  }
  return null;
}

function notebookPathDepth(pathValue: string) {
  return splitNotebookPathSegments(pathValue).length;
}

function resolveNotebookFolderOwnerUserId(pathValue: string, ownerUserId: number | null) {
  if (ownerUserId == null) return null;
  const normalizedPath = joinNotebookPathSegments(splitNotebookPathSegments(pathValue));
  if (!normalizedPath) return ownerUserId;
  const normalizedLower = normalizedPath.toLowerCase();
  const sharedRootLower = NOTEBOOK_SHARED_PATH.toLowerCase();
  const templatesSharedRootLower = NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase();
  if (
    normalizedLower === NOTEBOOK_ROOT_PATH.toLowerCase() ||
    normalizedLower === sharedRootLower ||
    normalizedLower === NOTEBOOK_TEMPLATES_PATH.toLowerCase() ||
    normalizedLower === templatesSharedRootLower ||
    normalizedLower.startsWith(`${sharedRootLower}/`) ||
    normalizedLower.startsWith(`${templatesSharedRootLower}/`)
  ) {
    return null;
  }
  return ownerUserId;
}

async function ensureNotebookRootFolder(db: Db, actorUserId: number | null) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
     VALUES (?, NULL, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       owner_user_id = NULL,
       updated_at = excluded.updated_at`,
    NOTEBOOK_ROOT_PATH,
    actorUserId,
    now,
    now
  );
}

async function ensureNotebookTemplatesRootFolder(db: Db, actorUserId: number | null) {
  await ensureNotebookRootFolder(db, actorUserId);
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
     VALUES (?, NULL, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       owner_user_id = NULL,
       updated_at = excluded.updated_at`,
    NOTEBOOK_TEMPLATES_PATH,
    actorUserId,
    now,
    now
  );
}

async function ensureNotebookSharedFolder(db: Db, actorUserId: number | null) {
  await ensureNotebookRootFolder(db, actorUserId);
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
     VALUES (?, NULL, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       owner_user_id = NULL,
       updated_at = excluded.updated_at`,
    NOTEBOOK_SHARED_PATH,
    actorUserId,
    now,
    now
  );
  return NOTEBOOK_SHARED_PATH;
}

async function ensureNotebookTemplatesSharedFolder(db: Db, actorUserId: number | null) {
  await ensureNotebookTemplatesRootFolder(db, actorUserId);
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
     VALUES (?, NULL, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       owner_user_id = NULL,
       updated_at = excluded.updated_at`,
    NOTEBOOK_TEMPLATES_SHARED_PATH,
    actorUserId,
    now,
    now
  );
  return NOTEBOOK_TEMPLATES_SHARED_PATH;
}

async function ensureNotebookUserRootFolder(
  db: Db,
  ownerUserId: number,
  ownerName: string,
  actorUserId: number | null
) {
  await ensureNotebookRootFolder(db, actorUserId);
  const existing = await db.get<{ path: string }>(
    `SELECT path
     FROM notebook_folders
     WHERE owner_user_id = ?
       AND LOWER(path) <> LOWER(?)
       AND LOWER(path) NOT LIKE LOWER(?)
     ORDER BY LENGTH(path) ASC, path ASC
     LIMIT 1`,
    ownerUserId,
    NOTEBOOK_TEMPLATES_PATH,
    `${NOTEBOOK_TEMPLATES_PATH}/%`
  );
  if (existing?.path && existing.path.toLowerCase().startsWith(`${NOTEBOOK_ROOT_PATH.toLowerCase()}/`)) {
    return existing.path;
  }

  const firstName = sanitizeNotebookPathSegment(ownerName.split(/\s+/)[0] ?? "", `User ${ownerUserId}`);
  const basePath = joinNotebookPathSegments([NOTEBOOK_ROOT_PATH, firstName]);
  const claimPath = async (candidatePath: string) => {
    const existingPath = await db.get<{ owner_user_id: number | null }>(
      "SELECT owner_user_id FROM notebook_folders WHERE path = ?",
      candidatePath
    );
    if (!existingPath || existingPath.owner_user_id === ownerUserId || existingPath.owner_user_id == null) {
      return candidatePath;
    }
    return null;
  };

  let chosenPath = await claimPath(basePath);
  if (!chosenPath) {
    chosenPath = await claimPath(`${basePath}-${ownerUserId}`);
  }
  let suffix = 2;
  while (!chosenPath) {
    chosenPath = await claimPath(`${basePath}-${ownerUserId}-${suffix}`);
    suffix += 1;
  }

  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       owner_user_id = COALESCE(notebook_folders.owner_user_id, excluded.owner_user_id),
       updated_at = excluded.updated_at`,
    chosenPath,
    ownerUserId,
    actorUserId,
    now,
    now
  );
  return chosenPath;
}

async function ensureNotebookTemplateUserFolder(
  db: Db,
  ownerUserId: number,
  ownerName: string,
  actorUserId: number | null
) {
  await ensureNotebookTemplatesRootFolder(db, actorUserId);
  await ensureNotebookTemplatesSharedFolder(db, actorUserId);
  const existing = await db.get<{ path: string }>(
    `SELECT path
     FROM notebook_folders
     WHERE owner_user_id = ?
       AND LOWER(path) LIKE LOWER(?)
       AND LOWER(path) <> LOWER(?)
       AND LOWER(path) <> LOWER(?)
       AND LOWER(path) NOT LIKE LOWER(?)
     ORDER BY LENGTH(path) ASC, path ASC
     LIMIT 1`,
    ownerUserId,
    `${NOTEBOOK_TEMPLATES_PATH}/%`,
    NOTEBOOK_TEMPLATES_PATH,
    NOTEBOOK_TEMPLATES_SHARED_PATH,
    `${NOTEBOOK_TEMPLATES_SHARED_PATH}/%`
  );
  if (existing?.path && existing.path.toLowerCase().startsWith(`${NOTEBOOK_TEMPLATES_PATH.toLowerCase()}/`)) {
    return existing.path;
  }

  const firstName = sanitizeNotebookPathSegment(ownerName.split(/\s+/)[0] ?? "", `User ${ownerUserId}`);
  const basePath = joinNotebookPathSegments([...splitNotebookPathSegments(NOTEBOOK_TEMPLATES_PATH), firstName]);
  const claimPath = async (candidatePath: string) => {
    const existingPath = await db.get<{ owner_user_id: number | null }>(
      "SELECT owner_user_id FROM notebook_folders WHERE path = ?",
      candidatePath
    );
    if (!existingPath || existingPath.owner_user_id === ownerUserId || existingPath.owner_user_id == null) {
      return candidatePath;
    }
    return null;
  };

  let chosenPath = await claimPath(basePath);
  if (!chosenPath) {
    chosenPath = await claimPath(`${basePath}-${ownerUserId}`);
  }
  let suffix = 2;
  while (!chosenPath) {
    chosenPath = await claimPath(`${basePath}-${ownerUserId}-${suffix}`);
    suffix += 1;
  }

  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(path) DO UPDATE SET
       owner_user_id = COALESCE(notebook_folders.owner_user_id, excluded.owner_user_id),
       updated_at = excluded.updated_at`,
    chosenPath,
    ownerUserId,
    actorUserId,
    now,
    now
  );
  return chosenPath;
}

async function ensureNotebookFolderPath(
  db: Db,
  ownerUserId: number | null,
  fullPath: string,
  actorUserId: number | null
) {
  const segments = splitNotebookPathSegments(fullPath);
  if (segments.length === 0) return;
  const now = new Date().toISOString();
  for (let depth = 1; depth <= segments.length; depth += 1) {
    const pathAtDepth = joinNotebookPathSegments(segments.slice(0, depth));
    const ownerAtDepth = resolveNotebookFolderOwnerUserId(pathAtDepth, depth >= 2 ? ownerUserId : null);
    await db.run(
      `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(path) DO UPDATE SET
         owner_user_id = COALESCE(notebook_folders.owner_user_id, excluded.owner_user_id),
         updated_at = excluded.updated_at`,
      pathAtDepth,
      ownerAtDepth,
      actorUserId,
      now,
      now
    );
  }
}

async function normalizeProjectPathForOwner(
  db: Db,
  ownerUserId: number | null,
  rawProject: string | null | undefined,
  ownerNameHint: string,
  actorUserId: number | null
) {
  if (ownerUserId == null) {
    await ensureNotebookRootFolder(db, actorUserId);
    const sharedRoot = await ensureNotebookSharedFolder(db, actorUserId);
    return normalizeNotebookProjectPath(rawProject, sharedRoot);
  }
  const templateRootPath = await ensureNotebookTemplateUserFolder(db, ownerUserId, ownerNameHint, actorUserId);
  const templatePath = normalizeNotebookTemplateProjectPath(rawProject, templateRootPath);
  if (templatePath) {
    return templatePath;
  }
  const rootPath = await ensureNotebookUserRootFolder(db, ownerUserId, ownerNameHint, actorUserId);
  return normalizeNotebookProjectPath(rawProject, rootPath);
}

async function getEntryOwnerUserId(db: Db, entryId: number) {
  const row = await db.get<{ owner_user_id: number | null }>(
    "SELECT COALESCE(created_by_user_id, created_by) AS owner_user_id FROM entries WHERE id = ?",
    entryId
  );
  return row?.owner_user_id ?? null;
}

function isSameOrChildPath(pathValue: string, candidateParent: string) {
  const pathLower = pathValue.toLowerCase();
  const parentLower = candidateParent.toLowerCase();
  return pathLower === parentLower || pathLower.startsWith(`${parentLower}/`);
}

function replacePathPrefix(pathValue: string, sourcePrefix: string, targetPrefix: string) {
  if (pathValue === sourcePrefix) return targetPrefix;
  if (!pathValue.startsWith(`${sourcePrefix}/`)) return pathValue;
  return `${targetPrefix}${pathValue.slice(sourcePrefix.length)}`;
}

function parentPathOf(pathValue: string) {
  const segments = splitNotebookPathSegments(pathValue);
  if (segments.length <= 1) return null;
  return joinNotebookPathSegments(segments.slice(0, -1));
}

async function getNotebookFolderRow(db: Db, pathValue: string) {
  return db.get<{ path: string; owner_user_id: number | null }>(
    "SELECT path, owner_user_id FROM notebook_folders WHERE path = ?",
    pathValue
  );
}

async function assertCanManageFolder(db: Db, user: AuthUser, pathValue: string) {
  const folder = await getNotebookFolderRow(db, pathValue);
  if (!folder) {
    throw new Error("Folder not found.");
  }
  if (pathValue === NOTEBOOK_ROOT_PATH) {
    throw new Error("Root folder cannot be modified.");
  }
  if (user.role === "admin") {
    return folder;
  }
  if (folder.owner_user_id == null || folder.owner_user_id !== user.id) {
    throw new Error("Forbidden");
  }
  return folder;
}

async function moveNotebookFolderPath(
  db: Db,
  user: AuthUser,
  sourcePath: string,
  destinationPath: string
) {
  const sourceFolder = await assertCanManageFolder(db, user, sourcePath);
  if (sourcePath === destinationPath) return sourcePath;
  if (isSameOrChildPath(destinationPath, sourcePath)) {
    throw new Error("Cannot move a folder into itself.");
  }
  const destinationParent = parentPathOf(destinationPath);
  if (!destinationParent) {
    throw new Error("Invalid destination folder.");
  }
  const destinationParentFolder = await getNotebookFolderRow(db, destinationParent);
  if (!destinationParentFolder) {
    throw new Error("Destination folder does not exist.");
  }
  if (user.role !== "admin") {
    const ownerRoot = await ensureNotebookUserRootFolder(db, user.id, user.name, user.id);
    const ownerTemplateRoot = await ensureNotebookTemplateUserFolder(db, user.id, user.name, user.id);
    const sourceInOwnerRoot = isSameOrChildPath(sourcePath, ownerRoot);
    const destinationInOwnerRoot = isSameOrChildPath(destinationPath, ownerRoot);
    const sourceInTemplateRoot = isSameOrChildPath(sourcePath, ownerTemplateRoot);
    const destinationInTemplateRoot = isSameOrChildPath(destinationPath, ownerTemplateRoot);
    if ((!sourceInOwnerRoot && !sourceInTemplateRoot) || (!destinationInOwnerRoot && !destinationInTemplateRoot)) {
      throw new Error("Forbidden");
    }
    if ((sourceInOwnerRoot && !destinationInOwnerRoot) || (sourceInTemplateRoot && !destinationInTemplateRoot)) {
      throw new Error("Cannot move folder across different workspace roots.");
    }
  } else if (sourceFolder.owner_user_id != null && destinationParentFolder.owner_user_id != null) {
    // Keep owner metadata consistent when moving admin-managed user folders.
    if (sourceFolder.owner_user_id !== destinationParentFolder.owner_user_id) {
      throw new Error("Cannot move folder across different user roots.");
    }
  }

  const existingDestination = await getNotebookFolderRow(db, destinationPath);
  if (existingDestination) {
    throw new Error("A folder with that name already exists in destination.");
  }

  const sourceFolders = await db.all<Array<{ path: string; owner_user_id: number | null }>>(
    `SELECT path, owner_user_id
     FROM notebook_folders
     WHERE path = ? OR path LIKE ?`,
    sourcePath,
    `${sourcePath}/%`
  );
  const sourcePathSet = new Set(sourceFolders.map((folder) => folder.path));
  for (const folder of sourceFolders) {
    const candidatePath = replacePathPrefix(folder.path, sourcePath, destinationPath);
    const conflict = await db.get<{ path: string }>(
      "SELECT path FROM notebook_folders WHERE path = ?",
      candidatePath
    );
    if (conflict && !sourcePathSet.has(conflict.path)) {
      throw new Error(`Destination conflict at ${candidatePath}.`);
    }
  }

  await db.run("BEGIN");
  try {
    // Update deepest paths first to avoid transient unique collisions.
    for (const folder of sourceFolders
      .slice()
      .sort((a, b) => splitNotebookPathSegments(b.path).length - splitNotebookPathSegments(a.path).length)) {
      const nextPath = replacePathPrefix(folder.path, sourcePath, destinationPath);
      await db.run(
        "UPDATE notebook_folders SET path = ?, updated_at = ? WHERE path = ?",
        nextPath,
        new Date().toISOString(),
        folder.path
      );
    }

    const affectedEntries = await db.all<Array<{ id: number; project: string }>>(
      "SELECT id, project FROM entries WHERE project = ? OR project LIKE ?",
      sourcePath,
      `${sourcePath}/%`
    );
    for (const row of affectedEntries) {
      const nextProject = replacePathPrefix(row.project, sourcePath, destinationPath);
      await db.run(
        "UPDATE entries SET project = ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
        nextProject,
        user.id,
        "folder-move",
        new Date().toISOString(),
        row.id
      );
    }

    const affectedVersions = await db.all<Array<{ id: number; project: string }>>(
      "SELECT id, project FROM entry_versions WHERE project = ? OR project LIKE ?",
      sourcePath,
      `${sourcePath}/%`
    );
    for (const row of affectedVersions) {
      const nextProject = replacePathPrefix(row.project, sourcePath, destinationPath);
      await db.run("UPDATE entry_versions SET project = ? WHERE id = ?", nextProject, row.id);
    }
    await db.run("COMMIT");
  } catch (error) {
    await db.run("ROLLBACK");
    throw error;
  }

  await logAudit(db, user, "notebook.folder.moved", "notebook_folder", null, {
    from: sourcePath,
    to: destinationPath
  });
  return destinationPath;
}

type EntryAccess = {
  exists: boolean;
  owner: boolean;
  permission: "read" | "write" | null;
  isLocked: boolean;
};

type RegistryAccess = {
  exists: boolean;
  owner: boolean;
  isPublic: boolean;
  permission: "read" | "write" | null;
};

type EntryRegistryLink = {
  id: number;
  registryId: number;
  registryName: string;
  registryKind: string;
  linkType: "uses" | "produces";
  details: Record<string, unknown>;
};

type RegistryEntryLink = {
  id: number;
  entryId: number;
  entryTitle: string;
  linkType: "uses" | "produces";
  details: Record<string, unknown>;
  entryDate: string;
};

type RegistryResponseItem = {
  id: number;
  name: string;
  kind: string;
  description: string | null;
  metadata: Record<string, unknown> | null;
  isPublic: boolean;
  sharedPermission: "read" | "write" | null;
  canEdit: boolean;
  createdByUserId: number | null;
  createdAt: string;
  entryLinks?: RegistryEntryLink[];
  storageAssignment?: StorageAssignmentRecord | null;
};

type PaperRecord = {
  id: number;
  title: string;
  authors: string[];
  journal: string | null;
  year: number | null;
  doi: string | null;
  url: string | null;
  pdfUrl: string | null;
  abstract: string | null;
  source: string | null;
  externalId: string | null;
  createdAt: string;
  updatedAt: string;
  linkedAt?: string;
  linkNotes?: string | null;
};

async function getEntryAccess(db: Db, entryId: number, user: AuthUser): Promise<EntryAccess> {
  const entry = await db.get<{ created_by: number | null; is_locked: number | null; project: string | null }>(
    "SELECT created_by, is_locked, project FROM entries WHERE id = ?",
    entryId
  );
  if (!entry) {
    return { exists: false, owner: false, permission: null, isLocked: false };
  }
  if (user.role === "admin") {
    return { exists: true, owner: true, permission: "write", isLocked: Boolean(entry.is_locked) };
  }
  if (entry.created_by === user.id) {
    return { exists: true, owner: true, permission: "write", isLocked: Boolean(entry.is_locked) };
  }
  const share = await db.get<{ permission: "read" | "write" }>(
    "SELECT permission FROM entry_shares WHERE entry_id = ? AND user_id = ?",
    entryId,
    user.id
  );
  if (share?.permission) {
    return { exists: true, owner: false, permission: share.permission, isLocked: Boolean(entry.is_locked) };
  }
  if (isNotebookTemplatesSharedPath(entry.project)) {
    return { exists: true, owner: false, permission: "read", isLocked: Boolean(entry.is_locked) };
  }
  return {
    exists: true,
    owner: false,
    permission: null,
    isLocked: Boolean(entry.is_locked)
  };
}

function canReadEntry(access: EntryAccess) {
  return access.owner || access.permission === "read" || access.permission === "write";
}

function canWriteEntry(access: EntryAccess) {
  return access.owner || access.permission === "write";
}

async function getRegistryAccess(db: Db, registryId: number, user: AuthUser): Promise<RegistryAccess> {
  const row = await db.get<{ created_by: number | null; is_public: number | null }>(
    "SELECT created_by, is_public FROM registry_items WHERE id = ?",
    registryId
  );
  if (!row) {
    return { exists: false, owner: false, isPublic: false, permission: null };
  }
  if (user.role === "admin") {
    return { exists: true, owner: true, isPublic: Boolean(row.is_public), permission: "write" };
  }
  if (row.created_by === user.id) {
    return { exists: true, owner: true, isPublic: Boolean(row.is_public), permission: "write" };
  }
  if (row.is_public) {
    return { exists: true, owner: false, isPublic: true, permission: "read" };
  }
  const share = await db.get<{ id: number }>(
    "SELECT id FROM registry_shares WHERE registry_id = ? AND user_id = ?",
    registryId,
    user.id
  );
  return {
    exists: true,
    owner: false,
    isPublic: Boolean(row.is_public),
    permission: share ? "read" : null
  };
}

function canReadRegistry(access: RegistryAccess) {
  return access.owner || access.permission === "read" || access.permission === "write";
}

function canWriteRegistry(access: RegistryAccess) {
  return access.owner || access.permission === "write";
}

function normalizePredictomesUniProt(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase();
}

type PredictomesCachedPartner = {
  rowId: string;
  partnerProteinId: number | null;
  partnerUniprotId: string;
  rank: number | null;
  spocScore: number | null;
  fdrPercent: number | null;
  score: number | null;
  sourceDataset: string | null;
  evidence: string | null;
  metadata: Record<string, unknown> | null;
};

type PredictomesProtein = {
  id: number;
  uniprotId: string;
  primaryGeneName: string | null;
  entryName: string | null;
  name: string | null;
  raw: Record<string, unknown>;
};

const PREDICTOMES_API_BASE_URL = "https://predictomes.org/hp/api";
const PREDICTOMES_PARTNER_CACHE_TTL_MS = parsePositiveInteger(
  process.env.LABBOOK_PREDICTOMES_CACHE_TTL_MS,
  1000 * 60 * 60 * 24
);
const PREDICTOMES_PROTEIN_CATALOG_CACHE_TTL_MS = parsePositiveInteger(
  process.env.LABBOOK_PREDICTOMES_PROTEIN_CATALOG_CACHE_TTL_MS,
  1000 * 60 * 60 * 6
);
const PREDICTOMES_SUMMARY_CACHE_TTL_MS = parsePositiveInteger(
  process.env.LABBOOK_PREDICTOMES_SUMMARY_CACHE_TTL_MS,
  1000 * 60 * 60 * 24
);

let predictomesProteinCatalogCache:
  | {
      proteins: PredictomesProtein[];
      byId: Map<number, PredictomesProtein>;
      byUniProt: Map<string, PredictomesProtein>;
      fetchedAt: number;
    }
  | null = null;

function asPredictomesObject(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function predictomesPickString(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function predictomesPickNumber(source: Record<string, unknown>, keys: string[]) {
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number" && Number.isFinite(value)) return value;
    if (typeof value === "string" && value.trim()) {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return null;
}

async function fetchPredictomesAction(action: string, data?: Record<string, unknown>) {
  const params = new URLSearchParams({ action });
  if (data) {
    params.set("data", JSON.stringify(data));
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(`${PREDICTOMES_API_BASE_URL}?${params.toString()}`, {
      signal: controller.signal
    });
    if (!response.ok) {
      throw new Error(`Predictomes request failed (${response.status}).`);
    }
    const payload = (await response.json()) as Record<string, unknown>;
    if (payload.status !== 1) {
      const errorMessage =
        typeof payload.error === "string" && payload.error.trim()
          ? payload.error.trim()
          : "Predictomes returned an error.";
      throw new Error(errorMessage);
    }
    return payload.data;
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchPredictomesProteinCatalog() {
  if (
    predictomesProteinCatalogCache &&
    Date.now() - predictomesProteinCatalogCache.fetchedAt < PREDICTOMES_PROTEIN_CATALOG_CACHE_TTL_MS
  ) {
    return predictomesProteinCatalogCache;
  }
  const data = await fetchPredictomesAction("get_all_proteins");
  const payload = asPredictomesObject(data);
  const proteinsRaw = Array.isArray(payload?.proteins) ? payload.proteins : [];
  const proteins: PredictomesProtein[] = proteinsRaw
    .map((item) => asPredictomesObject(item))
    .filter((item): item is Record<string, unknown> => Boolean(item))
    .map((item) => {
      const id = predictomesPickNumber(item, ["id", "protein_id", "proteinId"]);
      const uniprotId = normalizePredictomesUniProt(
        predictomesPickString(item, ["uniprot_id", "uniprotId", "accession", "primary_accession"])
      );
      if (id == null || !uniprotId) return null;
      return {
        id,
        uniprotId,
        primaryGeneName: predictomesPickString(item, ["primary_gene_name", "gene", "gene_name"]) || null,
        entryName: predictomesPickString(item, ["uniprot_entry_name", "entry_name"]) || null,
        name: predictomesPickString(item, ["name", "protein_name"]) || null,
        raw: item
      } satisfies PredictomesProtein;
    })
    .filter((item): item is PredictomesProtein => Boolean(item));

  predictomesProteinCatalogCache = {
    proteins,
    byId: new Map(proteins.map((protein) => [protein.id, protein])),
    byUniProt: new Map(proteins.map((protein) => [protein.uniprotId, protein])),
    fetchedAt: Date.now()
  };
  return predictomesProteinCatalogCache;
}

function extractPredictomesPartnerUniProtFromRow(
  row: Record<string, unknown>,
  queryProteinId: number,
  queryUniprotId: string,
  proteinsById: Map<number, PredictomesProtein>
) {
  const directUniProtKeys = [
    "partner_uniprot_id",
    "partnerUniprotId",
    "other_uniprot_id",
    "otherUniprotId",
    "uniprot_id",
    "uniprotId"
  ];
  for (const key of directUniProtKeys) {
    const normalized = normalizePredictomesUniProt(row[key]);
    if (normalized && normalized !== queryUniprotId) return normalized;
  }

  const pairUniProtA = normalizePredictomesUniProt(row.uniprot_a);
  const pairUniProtB = normalizePredictomesUniProt(row.uniprot_b);
  if (pairUniProtA && pairUniProtB) {
    if (pairUniProtA === queryUniprotId && pairUniProtB !== queryUniprotId) return pairUniProtB;
    if (pairUniProtB === queryUniprotId && pairUniProtA !== queryUniprotId) return pairUniProtA;
  }

  const candidateIds = new Set<number>();
  const pushId = (value: unknown) => {
    const normalized = typeof value === "number" && Number.isFinite(value)
      ? value
      : typeof value === "string" && value.trim()
        ? Number(value)
        : NaN;
    if (Number.isFinite(normalized) && normalized !== queryProteinId) {
      candidateIds.add(normalized);
    }
  };

  [
    "pid",
    "partner_protein_id",
    "partnerProteinId",
    "other_protein_id",
    "otherProteinId",
    "protein_id",
    "proteinId",
    "protein_a_id",
    "proteinAId",
    "protein_b_id",
    "proteinBId",
    "protein_1_id",
    "protein_2_id"
  ].forEach((key) => pushId(row[key]));

  Object.entries(row).forEach(([key, value]) => {
    if (!/protein/i.test(key) || !/id/i.test(key)) return;
    pushId(value);
  });

  for (const candidateId of candidateIds) {
    const protein = proteinsById.get(candidateId);
    if (protein?.uniprotId && protein.uniprotId !== queryUniprotId) {
      return protein.uniprotId;
    }
  }
  return "";
}

function normalizePredictomesPartners(
  rows: unknown,
  queryProteinId: number,
  queryUniprotId: string,
  proteinsById: Map<number, PredictomesProtein>
) {
  const partnerMap = new Map<string, PredictomesCachedPartner>();
  const rowList = Array.isArray(rows) ? rows : [];
  rowList.forEach((item) => {
    const row = asPredictomesObject(item);
    if (!row) return;
    const partnerUniprotId = extractPredictomesPartnerUniProtFromRow(
      row,
      queryProteinId,
      queryUniprotId,
      proteinsById
    );
    if (!partnerUniprotId) return;
    const score =
      predictomesPickNumber(row, ["spoc", "score", "combined_score", "combinedScore", "probability"]) ?? null;
    const rank =
      predictomesPickNumber(row, ["rank", "partner_rank", "partnerRank", "order", "idx", "index", "rr"]) ?? null;
    const fdrRaw =
      predictomesPickNumber(row, ["fdr", "fdr_percent", "fdrPercent", "q_value", "qValue", "qval"]) ?? null;
    const fdrPercent = fdrRaw == null ? null : fdrRaw <= 1 ? fdrRaw * 100 : fdrRaw;
    const sourceDataset =
      predictomesPickString(row, ["source_dataset", "sourceDataset", "dataset", "source"]) || "Predictomes";
    const evidence =
      predictomesPickString(row, ["evidence", "evidence_type", "evidenceType", "model_type"]) || null;
    const rowId = predictomesPickString(row, ["id", "summary_id", "summaryId"]);
    const partnerProteinId =
      predictomesPickNumber(row, ["pid", "partner_protein_id", "partnerProteinId", "other_protein_id"]) ?? null;
    const existing = partnerMap.get(partnerUniprotId);
    if (existing && (existing.score ?? Number.NEGATIVE_INFINITY) >= (score ?? Number.NEGATIVE_INFINITY)) {
      return;
    }
    partnerMap.set(partnerUniprotId, {
      rowId,
      partnerProteinId,
      partnerUniprotId,
      rank,
      spocScore: score,
      fdrPercent,
      score,
      sourceDataset,
      evidence,
      metadata: row
    });
  });
  return Array.from(partnerMap.values()).sort((left, right) => {
    const leftScore = left.score ?? Number.NEGATIVE_INFINITY;
    const rightScore = right.score ?? Number.NEGATIVE_INFINITY;
    return rightScore - leftScore || left.partnerUniprotId.localeCompare(right.partnerUniprotId);
  });
}

async function fetchLivePredictomesPartners(uniprotId: string) {
  const catalog = await fetchPredictomesProteinCatalog();
  const protein = catalog.byUniProt.get(uniprotId);
  if (!protein) return [] as PredictomesCachedPartner[];
  const data = await fetchPredictomesAction("get_scores_for_protein", { protein_id: protein.id });
  const payload = asPredictomesObject(data);
  return normalizePredictomesPartners(payload?.rows, protein.id, uniprotId, catalog.byId);
}

async function loadPredictomesPartnersWithCache(db: Db, uniprotId: string) {
  const now = Date.now();
  const cached = await db.get<{ response_json: string; expires_at: string }>(
    "SELECT response_json, expires_at FROM predictomes_partner_cache WHERE uniprot_id = ?",
    uniprotId
  );
  if (cached) {
    const expiresAt = Date.parse(cached.expires_at);
    if (Number.isFinite(expiresAt) && expiresAt > now) {
      const parsed = safeParseJson(cached.response_json);
      if (Array.isArray(parsed)) {
        const cachedPartners = parsed.filter(
          (item): item is PredictomesCachedPartner =>
            Boolean(asPredictomesObject(item)) &&
            typeof (item as PredictomesCachedPartner).rowId === "string" &&
            typeof (item as PredictomesCachedPartner).partnerUniprotId === "string"
        );
        if (cachedPartners.length > 0) {
          return cachedPartners;
        }
      }
    }
  }

  const partners = await fetchLivePredictomesPartners(uniprotId);
  const fetchedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + PREDICTOMES_PARTNER_CACHE_TTL_MS).toISOString();
  await db.run(
    `INSERT INTO predictomes_partner_cache (uniprot_id, response_json, fetched_at, expires_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(uniprot_id) DO UPDATE SET
       response_json = excluded.response_json,
       fetched_at = excluded.fetched_at,
       expires_at = excluded.expires_at`,
    uniprotId,
    JSON.stringify(partners),
    fetchedAt,
    expiresAt
  );
  return partners;
}

type PredictomesSummaryPrediction = {
  modelId: string;
  modelIndex: number;
  numContacts: number | null;
  pdockq: number | null;
  plddtAvg: number | null;
  paeAvg: number | null;
  pdbUrl: string | null;
  paeUrl: string | null;
};

type PredictomesSummaryData = {
  summaryId: string;
  complexName: string | null;
  spocScore: number | null;
  avgNModels: number | null;
  maxIptm: number | null;
  predictions: PredictomesSummaryPrediction[];
};

function normalizePredictomesSummaryData(summaryId: string, data: unknown): PredictomesSummaryData {
  const payload = asPredictomesObject(data) ?? {};
  const predictionsRaw = asPredictomesObject(payload.predictions) ?? {};
  const predictions = Object.entries(predictionsRaw)
    .map(([modelId, value]) => {
      const prediction = asPredictomesObject(value);
      if (!prediction) return null;
      const modelIndex =
        Number.parseInt(modelId.replace(/^[^\d]+/, ""), 10) ||
        predictomesPickNumber(prediction, ["model_num", "modelIndex", "rank"]) ||
        0;
      return {
        modelId,
        modelIndex,
        numContacts: predictomesPickNumber(prediction, ["num_contacts", "numContacts", "contacts"]) ?? null,
        pdockq: predictomesPickNumber(prediction, ["pdockq", "pDockQ"]) ?? null,
        plddtAvg: predictomesPickNumber(prediction, ["plddt_avg", "plddtAvg"]) ?? null,
        paeAvg: predictomesPickNumber(prediction, ["pae_avg", "paeAvg"]) ?? null,
        pdbUrl: predictomesPickString(prediction, ["pdb_url", "pdbUrl"]) || null,
        paeUrl: predictomesPickString(prediction, ["pae_url", "paeUrl"]) || null
      } satisfies PredictomesSummaryPrediction;
    })
    .filter((item): item is PredictomesSummaryPrediction => Boolean(item))
    .sort((left, right) => left.modelIndex - right.modelIndex || left.modelId.localeCompare(right.modelId));

  return {
    summaryId,
    complexName: predictomesPickString(payload, ["complex_name", "complexName"]) || null,
    spocScore: predictomesPickNumber(payload, ["spoc_score", "spocScore"]) ?? null,
    avgNModels: predictomesPickNumber(payload, ["avg_n_models", "avgNModels"]) ?? null,
    maxIptm: predictomesPickNumber(payload, ["max_iptm", "maxIptm"]) ?? null,
    predictions
  };
}

async function loadPredictomesSummaryWithCache(db: Db, summaryId: string) {
  const now = Date.now();
  const cached = await db.get<{ response_json: string; expires_at: string }>(
    "SELECT response_json, expires_at FROM predictomes_summary_cache WHERE summary_id = ?",
    summaryId
  );
  if (cached) {
    const expiresAt = Date.parse(cached.expires_at);
    if (Number.isFinite(expiresAt) && expiresAt > now) {
      const parsed = safeParseJson(cached.response_json);
      if (parsed && typeof parsed === "object") {
        return parsed as PredictomesSummaryData;
      }
    }
  }
  const data = await fetchPredictomesAction("get_data_for_summary", { summary_id: summaryId });
  const normalized = normalizePredictomesSummaryData(summaryId, data);
  const fetchedAt = new Date(now).toISOString();
  const expiresAt = new Date(now + PREDICTOMES_SUMMARY_CACHE_TTL_MS).toISOString();
  await db.run(
    `INSERT INTO predictomes_summary_cache (summary_id, response_json, fetched_at, expires_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(summary_id) DO UPDATE SET
       response_json = excluded.response_json,
       fetched_at = excluded.fetched_at,
       expires_at = excluded.expires_at`,
    summaryId,
    JSON.stringify(normalized),
    fetchedAt,
    expiresAt
  );
  return normalized;
}

async function decompressPredictomesModel(url: string) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 30_000);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      throw new Error(`Predictomes model request failed (${response.status}).`);
    }
    const compressed = Buffer.from(await response.arrayBuffer());
    return await new Promise<Buffer>((resolve, reject) => {
      const child = spawn("xz", ["-dc"], { stdio: ["pipe", "pipe", "pipe"] });
      const stdoutChunks: Buffer[] = [];
      const stderrChunks: Buffer[] = [];
      child.stdout.on("data", (chunk: Buffer) => stdoutChunks.push(chunk));
      child.stderr.on("data", (chunk: Buffer) => stderrChunks.push(chunk));
      child.on("error", (error) => reject(error));
      child.on("close", (code) => {
        if (code !== 0) {
          reject(new Error(Buffer.concat(stderrChunks).toString("utf-8") || `xz exited with code ${code}`));
          return;
        }
        resolve(Buffer.concat(stdoutChunks));
      });
      child.stdin.write(compressed);
      child.stdin.end();
    });
  } finally {
    clearTimeout(timeout);
  }
}

function collectPredictomesRegistryUniProtIds(metadata: unknown) {
  const ids = new Set<string>();
  const push = (value: unknown) => {
    const normalized = normalizePredictomesUniProt(value);
    if (normalized) ids.add(normalized);
  };
  if (!metadata || typeof metadata !== "object") return ids;
  const source = metadata as Record<string, unknown>;
  push(source.uniprotId);
  if (Array.isArray(source.encodedProteins)) {
    source.encodedProteins.forEach((protein) => {
      if (protein && typeof protein === "object") {
        push((protein as Record<string, unknown>).uniprotId);
      }
    });
  }
  if (Array.isArray(source.complexMembers)) {
    source.complexMembers.forEach((member) => {
      if (member && typeof member === "object") {
        push((member as Record<string, unknown>).uniprotId);
      }
    });
  }
  return ids;
}

const CRYO_PLACEABLE_CONTAINER_TYPES = new Set(["grid_box", "grid_box_12", "session_load"]);
const CRYO_GRID_STATUSES = new Set([
  "made",
  "clipped",
  "in_facility",
  "discarded"
]);
const CRYO_CONTAINER_PARENT_TYPE: Record<string, string | null> = {
  dewar: null,
  puck_cane: "dewar",
  puck: "puck_cane",
  grid_box: "puck",
  grid_box_12: "puck",
  microscope_session: null,
  session_load: "microscope_session",
  microscope: null
};

type CryoContainerRecord = {
  id: string;
  name: string;
  type: string;
  parentContainerId: string | null;
  slotPosition: string | null;
  locationLabel: string | null;
  capacity: number | null;
  owner: string | null;
  color: string | null;
  sessionDate: string | null;
  microscopeContainerId: string | null;
  instrumentRegistryId: number | null;
  sortOrder: number;
  createdByUserId: number | null;
  createdByUserName: string | null;
  createdAt: string;
  updatedAt: string;
};

type CryoGridStateRecord = {
  registryId: number;
  containerId: string | null;
  slotPosition: string | null;
  status: string;
  updatedByUserId: number | null;
  updatedAt: string;
};

type CryoGridEventRecord = {
  id: number;
  registryId: number;
  eventType: string;
  fromContainerId: string | null;
  fromSlotPosition: string | null;
  toContainerId: string | null;
  toSlotPosition: string | null;
  status: string | null;
  notes: string | null;
  metadata: Record<string, unknown> | null;
  createdByUserId: number | null;
  createdAt: string;
};

type CryoSessionLoadEntryRecord = {
  id: number;
  loadContainerId: string;
  registryId: number;
  slotPosition: string;
  loadedAt: string;
  unloadedAt: string | null;
  loadedFromContainerId: string | null;
  loadedFromSlotPosition: string | null;
  unloadedToContainerId: string | null;
  unloadedToSlotPosition: string | null;
  notes: string | null;
  createdByUserId: number | null;
  updatedAt: string;
};

type CryoGridCollectionRunRecord = {
  id: number;
  registryId: number;
  microscopeContainerId: string | null;
  microscopeName: string | null;
  sessionId: string | null;
  magnification: number | null;
  pixelSizeA: number | null;
  defocusRange: string | null;
  doseEPerA2: number | null;
  doseEPerPixPerS: number | null;
  exposureTimeS: number | null;
  fractions: number | null;
  frames: number | null;
  moviesCollected: number | null;
  notes: string | null;
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

type CryoSlotOccupantRecord = {
  containerId: string;
  slotPosition: string;
  itemKind: "grid" | "container";
  occupantId: string | number;
  occupantContainerType: string | null;
  displayName: string;
  ownerName: string | null;
  createdByUserId: number | null;
  isVisible: boolean;
};

function defaultCryoContainerCapacity(type: string) {
  if (type === "dewar" || type === "puck_cane") return 10;
  if (type === "grid_box") return 4;
  if (type === "grid_box_12" || type === "session_load") return 12;
  return null;
}

const DEFAULT_CRYO_CONTAINER_COLOR = "#2563eb";

function normalizeCryoSlotPosition(value: string | null | undefined) {
  const trimmed = String(value ?? "").trim();
  return trimmed ? trimmed : null;
}

function validateCryoContainerSlotPosition(
  parent: CryoContainerRecord | null,
  slotPosition: string | null
) {
  const normalizedSlot = normalizeCryoSlotPosition(slotPosition);
  if (!parent) {
    if (normalizedSlot) {
      throw new Error("A container slot position requires a parent container.");
    }
    return;
  }
  if (parent.type !== "puck" && parent.type !== "dewar") {
    if (normalizedSlot) {
      throw new Error("Only containers stored in a puck or dewar can use a position value.");
    }
    return;
  }
  if (!normalizedSlot) {
    return;
  }
  const slotNumber = Number.parseInt(normalizedSlot, 10);
  const slotLimit = parent.capacity ?? defaultCryoContainerCapacity(parent.type);
  if (!Number.isFinite(slotNumber) || slotNumber <= 0) {
    throw new Error("Container position must be a positive integer.");
  }
  if (slotLimit && slotNumber > slotLimit) {
    throw new Error(`Container position must be between 1 and ${slotLimit}.`);
  }
}

function chooseCryoContainerSlotPosition(
  parent: CryoContainerRecord | null,
  siblingContainers: CryoContainerRecord[],
  preferredSlotPosition: string | null,
  currentContainerId: string | null = null,
  preserveExistingSlotPosition: string | null = null
) {
  const normalizedPreferred = normalizeCryoSlotPosition(preferredSlotPosition);
  validateCryoContainerSlotPosition(parent, normalizedPreferred);
  if (!parent || (parent.type !== "puck" && parent.type !== "dewar")) {
    return null;
  }
  if (normalizedPreferred) {
    return normalizedPreferred;
  }
  const preserved = normalizeCryoSlotPosition(preserveExistingSlotPosition);
  if (preserved) {
    return preserved;
  }
  const slotLimit = parent.capacity ?? defaultCryoContainerCapacity(parent.type);
  if (!slotLimit) {
    return null;
  }
  const occupied = new Set<number>();
  siblingContainers.forEach((container) => {
    if (currentContainerId && container.id === currentContainerId) return;
    const slotNumber = Number.parseInt(container.slotPosition ?? "", 10);
    if (Number.isFinite(slotNumber) && slotNumber > 0) {
      occupied.add(slotNumber);
    }
  });
  for (let slot = 1; slot <= slotLimit; slot += 1) {
    if (!occupied.has(slot)) {
      return String(slot);
    }
  }
  throw new Error(`No open positions remain in ${parent.name}.`);
}

async function ensureCryoContainerSlotAvailable(
  db: Db,
  parentContainerId: string | null,
  slotPosition: string | null,
  containerId: string | null = null
) {
  const normalizedSlot = normalizeCryoSlotPosition(slotPosition);
  if (!parentContainerId || !normalizedSlot) return;
  const occupied = await db.get<{ id: string }>(
    `SELECT id
     FROM cryo_containers
     WHERE parent_container_id = ? AND slot_position = ? AND (? IS NULL OR id <> ?)
     LIMIT 1`,
    parentContainerId,
    normalizedSlot,
    containerId,
    containerId
  );
  if (occupied) {
    throw new Error("That container position is already occupied by another container.");
  }
}

function isCryoPlaceableContainer(type: string) {
  return CRYO_PLACEABLE_CONTAINER_TYPES.has(type);
}

async function listCryoContainers(db: Db): Promise<CryoContainerRecord[]> {
  const rows = await db.all<Array<{
    id: string;
    name: string;
    type: string;
    parent_container_id: string | null;
    slot_position: string | null;
    location_label: string | null;
    capacity: number | null;
    owner: string | null;
    color: string | null;
    session_date: string | null;
    microscope_container_id: string | null;
    instrument_registry_id: number | null;
    sort_order: number | null;
    created_by: number | null;
    created_by_name: string | null;
    created_at: string;
    updated_at: string;
  }>>(
    `SELECT cryo_containers.id,
            cryo_containers.name,
            cryo_containers.type,
            cryo_containers.parent_container_id,
            cryo_containers.slot_position,
            cryo_containers.location_label,
            cryo_containers.capacity,
            cryo_containers.owner,
            cryo_containers.color,
            cryo_containers.session_date,
            cryo_containers.microscope_container_id,
            cryo_containers.instrument_registry_id,
            cryo_containers.sort_order,
            cryo_containers.created_by,
            users.name AS created_by_name,
            cryo_containers.created_at,
            cryo_containers.updated_at
     FROM cryo_containers
     LEFT JOIN users ON users.id = cryo_containers.created_by
     ORDER BY cryo_containers.sort_order ASC, cryo_containers.name COLLATE NOCASE ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    type: row.type,
    parentContainerId: row.parent_container_id,
    slotPosition: row.slot_position,
    locationLabel: row.location_label,
    capacity: row.capacity,
    owner: row.owner,
    color: row.color,
    sessionDate: row.session_date,
    microscopeContainerId: row.microscope_container_id,
    instrumentRegistryId: row.instrument_registry_id,
    sortOrder: row.sort_order ?? 0,
    createdByUserId: row.created_by,
    createdByUserName: row.created_by_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

function getCryoLocationChain(containersById: Map<string, CryoContainerRecord>, containerId: string | null | undefined) {
  const chain: CryoContainerRecord[] = [];
  let currentId = containerId ?? null;
  while (currentId) {
    const container = containersById.get(currentId);
    if (!container) break;
    chain.unshift(container);
    currentId = container.parentContainerId;
  }
  return chain;
}

function buildCryoLocationLabel(containersById: Map<string, CryoContainerRecord>, containerId: string | null | undefined, slotPosition?: string | null) {
  if (!containerId) return null;
  const chain = getCryoLocationChain(containersById, containerId);
  if (chain.length === 0) return null;
  const parts = chain.map((container) => container.name);
  const normalizedSlot = normalizeCryoSlotPosition(slotPosition);
  if (normalizedSlot) parts.push(`Pos ${normalizedSlot}`);
  return parts.join(" → ");
}

function stripUndefinedRecord(input: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(input).filter(([, value]) => value !== undefined));
}

function sanitizeRegistryMetadataValue(value: unknown): unknown {
  if (value === null || value === undefined) {
    return undefined;
  }
  if (Array.isArray(value)) {
    return value
      .map((entry) => sanitizeRegistryMetadataValue(entry))
      .filter((entry) => entry !== undefined);
  }
  if (typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .map(([key, entry]) => [key, sanitizeRegistryMetadataValue(entry)] as const)
        .filter(([, entry]) => entry !== undefined)
    );
  }
  return value;
}

function normalizeRegistryMetadataObject(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {} as Record<string, unknown>;
  }
  const sanitized = sanitizeRegistryMetadataValue(value);
  if (!sanitized || typeof sanitized !== "object" || Array.isArray(sanitized)) {
    return {} as Record<string, unknown>;
  }
  return sanitized as Record<string, unknown>;
}

function mergeRegistryMetadataObjects(existing: unknown, patch?: Record<string, unknown> | null) {
  const merged = {
    ...normalizeRegistryMetadataObject(existing)
  };
  if (patch && typeof patch === "object") {
    for (const [key, value] of Object.entries(patch)) {
      if (value === null || value === undefined) {
        delete merged[key];
        continue;
      }
      const sanitized = sanitizeRegistryMetadataValue(value);
      if (sanitized === undefined) {
        delete merged[key];
      } else {
        merged[key] = sanitized;
      }
    }
  }
  return Object.keys(merged).length ? merged : null;
}

async function listAccessibleCryoGridRows(db: Db, user: AuthUser) {
  if (user.role === "admin") {
    return db.all<any[]>(
      `SELECT registry_items.*
       FROM registry_items
       WHERE registry_items.kind = 'Cryo-EM Grid'
       ORDER BY registry_items.created_at DESC`
    );
  }
  return db.all<any[]>(
    `SELECT DISTINCT registry_items.*
     FROM registry_items
     LEFT JOIN registry_shares ON registry_shares.registry_id = registry_items.id AND registry_shares.user_id = ?
     WHERE registry_items.kind = 'Cryo-EM Grid'
       AND (registry_items.created_by = ? OR registry_shares.user_id = ? OR registry_items.is_public = 1)
     ORDER BY registry_items.created_at DESC`,
    user.id,
    user.id,
    user.id
  );
}

async function fetchCryoGridStateMap(db: Db, registryIds: number[]) {
  if (registryIds.length === 0) return new Map<number, CryoGridStateRecord>();
  const placeholders = registryIds.map(() => "?").join(",");
  const rows = await db.all<Array<{
    registry_id: number;
    container_id: string | null;
    slot_position: string | null;
    status: string;
    updated_by: number | null;
    updated_at: string;
  }>>(
    `SELECT registry_id, container_id, slot_position, status, updated_by, updated_at
     FROM cryo_grid_state
     WHERE registry_id IN (${placeholders})`,
    ...registryIds
  );
  return new Map(
    rows.map((row) => [
      row.registry_id,
      {
        registryId: row.registry_id,
        containerId: row.container_id,
        slotPosition: row.slot_position,
        status: row.status,
        updatedByUserId: row.updated_by,
        updatedAt: row.updated_at
      }
    ])
  );
}

async function fetchCryoGridEvents(db: Db, registryIds: number[]) {
  if (registryIds.length === 0) return [] as CryoGridEventRecord[];
  const placeholders = registryIds.map(() => "?").join(",");
  const rows = await db.all<Array<{
    id: number;
    registry_id: number;
    event_type: string;
    from_container_id: string | null;
    from_slot_position: string | null;
    to_container_id: string | null;
    to_slot_position: string | null;
    status: string | null;
    notes: string | null;
    metadata_json: string | null;
    created_by: number | null;
    created_at: string;
  }>>(
    `SELECT id, registry_id, event_type, from_container_id, from_slot_position, to_container_id, to_slot_position, status, notes, metadata_json, created_by, created_at
     FROM cryo_grid_events
     WHERE registry_id IN (${placeholders})
     ORDER BY created_at DESC, id DESC`,
    ...registryIds
  );
  return rows.map((row) => ({
    id: row.id,
    registryId: row.registry_id,
    eventType: row.event_type,
    fromContainerId: row.from_container_id,
    fromSlotPosition: row.from_slot_position,
    toContainerId: row.to_container_id,
    toSlotPosition: row.to_slot_position,
    status: row.status,
    notes: row.notes,
    metadata: row.metadata_json ? safeParseJson(row.metadata_json) : null,
    createdByUserId: row.created_by,
    createdAt: row.created_at
  }));
}

async function fetchCryoSessionLoadEntries(db: Db, registryIds: number[]) {
  if (registryIds.length === 0) return [] as CryoSessionLoadEntryRecord[];
  const placeholders = registryIds.map(() => "?").join(",");
  const rows = await db.all<Array<{
    id: number;
    load_container_id: string;
    registry_id: number;
    slot_position: string;
    loaded_at: string;
    unloaded_at: string | null;
    loaded_from_container_id: string | null;
    loaded_from_slot_position: string | null;
    unloaded_to_container_id: string | null;
    unloaded_to_slot_position: string | null;
    notes: string | null;
    created_by: number | null;
    updated_at: string;
  }>>(
    `SELECT id, load_container_id, registry_id, slot_position, loaded_at, unloaded_at, loaded_from_container_id, loaded_from_slot_position, unloaded_to_container_id, unloaded_to_slot_position, notes, created_by, updated_at
     FROM cryo_session_load_entries
     WHERE registry_id IN (${placeholders})
     ORDER BY loaded_at DESC, id DESC`,
    ...registryIds
  );
  return rows.map((row) => ({
    id: row.id,
    loadContainerId: row.load_container_id,
    registryId: row.registry_id,
    slotPosition: row.slot_position,
    loadedAt: row.loaded_at,
    unloadedAt: row.unloaded_at,
    loadedFromContainerId: row.loaded_from_container_id,
    loadedFromSlotPosition: row.loaded_from_slot_position,
    unloadedToContainerId: row.unloaded_to_container_id,
    unloadedToSlotPosition: row.unloaded_to_slot_position,
    notes: row.notes,
    createdByUserId: row.created_by,
    updatedAt: row.updated_at
  }));
}

async function fetchCryoGridCollectionRuns(db: Db, registryIds: number[]) {
  if (registryIds.length === 0) return [] as CryoGridCollectionRunRecord[];
  const placeholders = registryIds.map(() => "?").join(",");
  const rows = await db.all<Array<{
    id: number;
    registry_id: number;
    microscope_container_id: string | null;
    microscope_name: string | null;
    session_id: string | null;
    magnification: number | null;
    pixel_size_a: number | null;
    defocus_range: string | null;
    dose_e_per_a2: number | null;
    dose_e_per_pix_per_s: number | null;
    exposure_time_s: number | null;
    fractions: number | null;
    frames: number | null;
    movies_collected: number | null;
    notes: string | null;
    created_by: number | null;
    created_at: string;
    updated_at: string;
  }>>(
    `SELECT id, registry_id, microscope_container_id, microscope_name, session_id, magnification, pixel_size_a, defocus_range, dose_e_per_a2, dose_e_per_pix_per_s, exposure_time_s, fractions, frames, movies_collected, notes, created_by, created_at, updated_at
     FROM cryo_grid_collection_runs
     WHERE registry_id IN (${placeholders})
     ORDER BY created_at DESC, id DESC`,
    ...registryIds
  );
  return rows.map((row) => ({
    id: row.id,
    registryId: row.registry_id,
    microscopeContainerId: row.microscope_container_id,
    microscopeName: row.microscope_name,
    sessionId: row.session_id,
    magnification: row.magnification,
    pixelSizeA: row.pixel_size_a,
    defocusRange: row.defocus_range,
    doseEPerA2: row.dose_e_per_a2,
    doseEPerPixPerS: row.dose_e_per_pix_per_s,
    exposureTimeS: row.exposure_time_s,
    fractions: row.fractions,
    frames: row.frames,
    moviesCollected: row.movies_collected,
    notes: row.notes,
    createdByUserId: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

async function fetchCryoSlotOccupants(
  db: Db,
  user: AuthUser,
  containers: CryoContainerRecord[],
  visibleRegistryIds: Set<number>
) {
  const occupants: CryoSlotOccupantRecord[] = [];

  containers.forEach((container) => {
    const slotPosition = normalizeCryoSlotPosition(container.slotPosition);
    if (!container.parentContainerId || !slotPosition) return;
    const isVisible = user.role === "admin" || container.createdByUserId === user.id;
    occupants.push({
      containerId: container.parentContainerId,
      slotPosition,
      itemKind: "container",
      occupantId: container.id,
      occupantContainerType: container.type,
      displayName: isVisible ? container.name : "Occupied",
      ownerName: container.createdByUserName ?? null,
      createdByUserId: container.createdByUserId,
      isVisible
    });
  });

  const gridRows = await db.all<Array<{
    registry_id: number;
    container_id: string | null;
    slot_position: string | null;
    name: string;
    created_by: number | null;
    created_by_name: string | null;
  }>>(
    `SELECT cryo_grid_state.registry_id,
            cryo_grid_state.container_id,
            cryo_grid_state.slot_position,
            registry_items.name,
            registry_items.created_by,
            users.name AS created_by_name
     FROM cryo_grid_state
     INNER JOIN registry_items ON registry_items.id = cryo_grid_state.registry_id
     LEFT JOIN users ON users.id = registry_items.created_by
     WHERE registry_items.kind = 'Cryo-EM Grid'
       AND cryo_grid_state.container_id IS NOT NULL
       AND cryo_grid_state.slot_position IS NOT NULL`
  );

  gridRows.forEach((row) => {
    const containerId = row.container_id ? String(row.container_id) : null;
    const slotPosition = normalizeCryoSlotPosition(row.slot_position);
    if (!containerId || !slotPosition) return;
    const isVisible = user.role === "admin" || visibleRegistryIds.has(row.registry_id);
    occupants.push({
      containerId,
      slotPosition,
      itemKind: "grid",
      occupantId: row.registry_id,
      occupantContainerType: null,
      displayName: isVisible ? row.name : "Occupied",
      ownerName: row.created_by_name ?? null,
      createdByUserId: row.created_by,
      isVisible
    });
  });

  occupants.sort((left, right) => {
    if (left.containerId !== right.containerId) {
      return left.containerId.localeCompare(right.containerId);
    }
    const leftSlot = Number.parseInt(left.slotPosition, 10);
    const rightSlot = Number.parseInt(right.slotPosition, 10);
    if (Number.isFinite(leftSlot) && Number.isFinite(rightSlot) && leftSlot !== rightSlot) {
      return leftSlot - rightSlot;
    }
    return left.slotPosition.localeCompare(right.slotPosition);
  });

  return occupants;
}

async function fetchCryoRelatedRegistryItems(
  db: Db,
  user: AuthUser,
  registryIds: number[]
) {
  if (registryIds.length === 0) return [] as Array<{ id: number; name: string; kind: string }>;
  const visibleItems: Array<{ id: number; name: string; kind: string }> = [];
  for (const registryId of registryIds) {
    const access = await getRegistryAccess(db, registryId, user);
    if (!access.exists || !canReadRegistry(access)) continue;
    const row = await db.get<{ id: number; name: string; kind: string }>(
      "SELECT id, name, kind FROM registry_items WHERE id = ?",
      registryId
    );
    if (row) visibleItems.push(row);
  }
  return visibleItems;
}

function validateCryoContainerParent(
  containerType: string,
  parentContainerId: string | null,
  containersById: Map<string, CryoContainerRecord>,
  currentContainerId: string | null = null
) {
  const expectedParentType = CRYO_CONTAINER_PARENT_TYPE[containerType] ?? null;
  if (!expectedParentType && parentContainerId) {
    throw new Error("This container type must be top-level.");
  }
  if (expectedParentType && !parentContainerId) {
    throw new Error(`This container type requires a parent of type ${expectedParentType}.`);
  }
  if (!parentContainerId) return;
  const parent = containersById.get(parentContainerId);
  if (!parent) {
    throw new Error("Selected parent container was not found.");
  }
  if (parent.type !== expectedParentType) {
    throw new Error(`Parent must be a ${(expectedParentType ?? "matching container").replace(/_/g, " ")}.`);
  }
  if (currentContainerId && parent.id === currentContainerId) {
    throw new Error("A container cannot be its own parent.");
  }
  if (currentContainerId) {
    const visited = new Set<string>();
    let cursor: string | null = parent.parentContainerId;
    while (cursor) {
      if (cursor === currentContainerId) {
        throw new Error("Container moves cannot create cycles.");
      }
      if (visited.has(cursor)) break;
      visited.add(cursor);
      cursor = containersById.get(cursor)?.parentContainerId ?? null;
    }
  }
}

function validateCryoSlotAssignment(
  container: CryoContainerRecord | null,
  slotPosition: string | null
) {
  const normalizedSlot = normalizeCryoSlotPosition(slotPosition);
  if (!container) {
    if (normalizedSlot) {
      throw new Error("A slot position requires a destination container.");
    }
    return;
  }
  if (!isCryoPlaceableContainer(container.type)) {
    throw new Error("Only grid boxes and session loads can hold grids.");
  }
  if (!normalizedSlot) {
    throw new Error("A slot position is required for this destination.");
  }
  const slotNumber = Number.parseInt(normalizedSlot, 10);
  if (!Number.isFinite(slotNumber) || slotNumber <= 0) {
    throw new Error("Slot position must be a positive integer.");
  }
  const slotLimit = container.capacity ?? defaultCryoContainerCapacity(container.type);
  if (slotLimit && slotNumber > slotLimit) {
    throw new Error(`Slot position must be between 1 and ${slotLimit}.`);
  }
}

async function ensureCryoSlotAvailable(
  db: Db,
  containerId: string | null,
  slotPosition: string | null,
  registryId: number
) {
  const normalizedSlot = normalizeCryoSlotPosition(slotPosition);
  if (!containerId || !normalizedSlot) return;
  const occupied = await db.get<{ registry_id: number }>(
    `SELECT registry_id
     FROM cryo_grid_state
     WHERE container_id = ? AND slot_position = ? AND registry_id <> ?`,
    containerId,
    normalizedSlot,
    registryId
  );
  if (occupied) {
    throw new Error("That slot is already occupied.");
  }
}

async function recordCryoSessionLoadTransfer(
  db: Db,
  registryId: number,
  existingState: CryoGridStateRecord | null,
  destinationContainer: CryoContainerRecord | null,
  destinationSlotPosition: string | null,
  notes: string | null,
  userId: number,
  now: string,
  containersById: Map<string, CryoContainerRecord>
) {
  const normalizedDestinationSlot = normalizeCryoSlotPosition(destinationSlotPosition);
  const fromContainer =
    existingState?.containerId ? containersById.get(existingState.containerId) ?? null : null;
  const fromLoadId = fromContainer?.type === "session_load" ? fromContainer.id : null;
  const toLoadId = destinationContainer?.type === "session_load" ? destinationContainer.id : null;

  if (fromLoadId && toLoadId && fromLoadId === toLoadId) {
    await db.run(
      `UPDATE cryo_session_load_entries
       SET slot_position = ?,
           notes = COALESCE(?, notes),
           updated_at = ?
       WHERE load_container_id = ?
         AND registry_id = ?
         AND unloaded_at IS NULL`,
      normalizedDestinationSlot ?? existingState?.slotPosition ?? "1",
      notes,
      now,
      fromLoadId,
      registryId
    );
    return;
  }

  if (fromLoadId) {
    await db.run(
      `UPDATE cryo_session_load_entries
       SET unloaded_at = ?,
           unloaded_to_container_id = ?,
           unloaded_to_slot_position = ?,
           notes = COALESCE(?, notes),
           updated_at = ?
       WHERE load_container_id = ?
         AND registry_id = ?
         AND unloaded_at IS NULL`,
      now,
      destinationContainer?.id ?? null,
      normalizedDestinationSlot,
      notes,
      now,
      fromLoadId,
      registryId
    );
  }

  if (toLoadId) {
    await db.run(
      `INSERT INTO cryo_session_load_entries
       (load_container_id, registry_id, slot_position, loaded_at, unloaded_at, loaded_from_container_id, loaded_from_slot_position, unloaded_to_container_id, unloaded_to_slot_position, notes, created_by, updated_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?, NULL, NULL, ?, ?, ?)`,
      toLoadId,
      registryId,
      normalizedDestinationSlot ?? "1",
      now,
      existingState?.containerId ?? null,
      normalizeCryoSlotPosition(existingState?.slotPosition),
      notes,
      userId,
      now
    );
  }
}

async function upsertCryoGridState(
  db: Db,
  registryId: number,
  nextState: {
    containerId: string | null;
    slotPosition: string | null;
    status: string;
  },
  userId: number,
  now: string
) {
  await db.run(
    `INSERT INTO cryo_grid_state (registry_id, container_id, slot_position, status, updated_by, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(registry_id) DO UPDATE SET
       container_id = excluded.container_id,
       slot_position = excluded.slot_position,
       status = excluded.status,
       updated_by = excluded.updated_by,
       updated_at = excluded.updated_at`,
    registryId,
    nextState.containerId,
    normalizeCryoSlotPosition(nextState.slotPosition),
    nextState.status,
    userId,
    now
  );
}

async function appendCryoGridEvent(
  db: Db,
  payload: {
    registryId: number;
    eventType: "created" | "transfer" | "status" | "metadata" | "collection_run";
    fromContainerId?: string | null;
    fromSlotPosition?: string | null;
    toContainerId?: string | null;
    toSlotPosition?: string | null;
    status?: string | null;
    notes?: string | null;
    metadata?: Record<string, unknown> | null;
    userId: number;
    createdAt: string;
  }
) {
  await db.run(
    `INSERT INTO cryo_grid_events
     (registry_id, event_type, from_container_id, from_slot_position, to_container_id, to_slot_position, status, notes, metadata_json, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    payload.registryId,
    payload.eventType,
    payload.fromContainerId ?? null,
    normalizeCryoSlotPosition(payload.fromSlotPosition),
    payload.toContainerId ?? null,
    normalizeCryoSlotPosition(payload.toSlotPosition),
    payload.status ?? null,
    payload.notes ?? null,
    payload.metadata ? JSON.stringify(payload.metadata) : null,
    payload.userId,
    payload.createdAt
  );
}

async function mergeRegistryMetadataPatch(
  db: Db,
  registryId: number,
  patch: Record<string, unknown>
) {
  const row = await db.get<{
    name: string;
    kind: string;
    description: string | null;
    is_public: number | null;
    metadata_json: string | null;
  }>(
    "SELECT name, kind, description, is_public, metadata_json FROM registry_items WHERE id = ?",
    registryId
  );
  if (!row) {
    throw new Error("Registry item not found.");
  }
  const existingMeta = row.metadata_json ? safeParseJson(row.metadata_json) : {};
  const merged = mergeRegistryMetadataObjects(existingMeta, patch);
  const parsed = registrySchema.safeParse({
    name: row.name,
    kind: row.kind,
    description: row.description,
    isPublic: Boolean(row.is_public),
    metadata: merged
  });
  if (!parsed.success) {
    throw new Error("Registry metadata update was invalid.");
  }
  const metadataJson = parsed.data.metadata ? JSON.stringify(parsed.data.metadata) : null;
  await db.run("UPDATE registry_items SET metadata_json = ? WHERE id = ?", metadataJson, registryId);
  return parsed.data.metadata ?? null;
}

function normalizeCryoGridStatus(value: unknown) {
  if (typeof value !== "string") return "made";
  const trimmed = value.trim();
  if (trimmed === "in_microscope" || trimmed === "collected" || trimmed === "stored") {
    return "in_facility";
  }
  return CRYO_GRID_STATUSES.has(trimmed) ? trimmed : "made";
}

async function buildCryoTrackerOverview(db: Db, user: AuthUser) {
  const containers = await listCryoContainers(db);
  const containersById = new Map(containers.map((container) => [container.id, container]));
  const gridRows = await listAccessibleCryoGridRows(db, user);
  const registryIds = gridRows
    .map((row) => Number(row.id))
    .filter((registryId) => Number.isInteger(registryId) && registryId > 0);
  const visibleRegistryIds = new Set(registryIds);
  const [stateMap, events, sessionLoadEntries, collectionRuns, slotOccupants, entryLinksMap] = await Promise.all([
    fetchCryoGridStateMap(db, registryIds),
    fetchCryoGridEvents(db, registryIds),
    fetchCryoSessionLoadEntries(db, registryIds),
    fetchCryoGridCollectionRuns(db, registryIds),
    fetchCryoSlotOccupants(db, user, containers, visibleRegistryIds),
    fetchRegistryEntryLinks(db, registryIds, user)
  ]);
  const latestCollectionRunByRegistryId = new Map<number, CryoGridCollectionRunRecord>();
  collectionRuns.forEach((run) => {
    const current = latestCollectionRunByRegistryId.get(run.registryId);
    if (!current || current.createdAt < run.createdAt || (current.createdAt === run.createdAt && current.id < run.id)) {
      latestCollectionRunByRegistryId.set(run.registryId, run);
    }
  });

  const relatedRegistryIds = new Set<number>();
  containers.forEach((container) => {
    if (container.instrumentRegistryId) {
      relatedRegistryIds.add(container.instrumentRegistryId);
    }
  });

  const grids = await Promise.all(
    gridRows.map(async (row) => {
      const access = await getRegistryAccess(db, row.id, user);
      const metadata =
        row.metadata_json && typeof row.metadata_json === "string" ? safeParseJson(row.metadata_json) : null;
      const metaRecord =
        metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : null;
      const sampleRefId = asPositiveRegistryId(metaRecord?.sampleRefId);
      if (sampleRefId) {
        relatedRegistryIds.add(sampleRefId);
      }
      const trackerState = stateMap.get(row.id) ?? null;
      const currentStatus = normalizeCryoGridStatus(
        trackerState?.status ?? metaRecord?.gridStatus ?? "made"
      );
      return {
        id: row.id,
        name: row.name,
        kind: row.kind,
        description: row.description,
        metadata: metaRecord,
        isPublic: Boolean(row.is_public),
        sharedPermission: access.owner ? null : access.permission,
        canEdit: canWriteRegistry(access),
        createdByUserId: row.created_by ?? null,
        entryLinks: entryLinksMap.get(row.id) ?? [],
        createdAt: row.created_at,
        trackerState,
        currentStatus,
        latestCollectionRun: latestCollectionRunByRegistryId.get(row.id) ?? null,
        currentLocationLabel: buildCryoLocationLabel(
          containersById,
          trackerState?.containerId ?? null,
          trackerState?.slotPosition ?? null
        )
      };
    })
  );

  const relatedRegistryItems = await fetchCryoRelatedRegistryItems(db, user, Array.from(relatedRegistryIds));
  return {
    containers,
    grids,
    events,
    sessionLoadEntries,
    collectionRuns,
    slotOccupants,
    relatedRegistryItems
  };
}

const STORAGE_LAYOUT_PRESETS = {
  mixed_5_6: [5, 6, 5, 6],
  all_5: [5, 5, 5, 5]
} as const;

const STORAGE_ROW_COUNT = 4;
const STORAGE_RACKS_PER_ROW = 7;

type StorageLayoutPreset = keyof typeof STORAGE_LAYOUT_PRESETS;

type StorageFreezerRecord = {
  id: string;
  name: string;
  layoutPreset: StorageLayoutPreset;
  notes: string | null;
  rows: Array<{ rowIndex: number; rackCount: number; drawersPerRack: number }>;
  createdByUserId: number | null;
  createdAt: string;
  updatedAt: string;
};

type StorageRackRecord = {
  id: string;
  freezerId: string;
  rowIndex: number;
  columnIndex: number;
  name: string;
  drawerCount: number;
  ownerUserId: number | null;
  ownerUserName: string | null;
  ownerLabel: string | null;
  createdAt: string;
  updatedAt: string;
};

type StorageDrawerRecord = {
  id: string;
  rackId: string;
  drawerIndex: number;
  name: string;
  ownerUserId: number | null;
  ownerUserName: string | null;
  ownerLabel: string | null;
  createdAt: string;
  updatedAt: string;
};

type StorageAssignmentRecord = {
  registryId: number;
  drawerId: string;
  slotIndex: number;
  notes: string | null;
  quantityLabel: string | null;
  assignedByUserId: number | null;
  assignedAt: string;
  updatedAt: string;
  freezerId: string;
  freezerName: string;
  rowIndex: number;
  rackId: string;
  rackName: string;
  columnIndex: number;
  drawerName: string;
  drawerIndex: number;
  locationLabel: string;
};

type StorageDrawerSlotRecord = {
  drawerId: string;
  slotIndex: number;
  kind: "registry" | "custom_label";
  registryId: number | null;
  customLabel: string | null;
  updatedAt: string;
};

function normalizeStorageLayoutPreset(value: unknown): StorageLayoutPreset {
  if (typeof value === "string" && value in STORAGE_LAYOUT_PRESETS) {
    return value as StorageLayoutPreset;
  }
  return "mixed_5_6";
}

function getStorageRowDrawerCounts(layoutPreset: StorageLayoutPreset) {
  return STORAGE_LAYOUT_PRESETS[layoutPreset] ?? STORAGE_LAYOUT_PRESETS.mixed_5_6;
}

function getStorageRowConfigs(layoutPreset: StorageLayoutPreset) {
  return getStorageRowDrawerCounts(layoutPreset).map((drawersPerRack, rowIndex) => ({
    rowIndex,
    rackCount: STORAGE_RACKS_PER_ROW,
    drawersPerRack
  }));
}

function buildStorageRackName(rowIndex: number, columnIndex: number) {
  return `Rack ${rowIndex + 1}.${columnIndex + 1}`;
}

function buildStorageDrawerName(drawerIndex: number) {
  return `Drawer ${drawerIndex + 1}`;
}

function buildStorageLocationLabel(input: {
  freezerName: string;
  rowIndex: number;
  columnIndex: number;
  drawerIndex: number;
}) {
  return `${input.freezerName} -> Row ${input.rowIndex + 1} Rack ${input.columnIndex + 1} -> Drawer ${input.drawerIndex + 1}`;
}

function buildStorageSlotLocationLabel(input: {
  freezerName: string;
  rowIndex: number;
  columnIndex: number;
  drawerIndex: number;
  slotIndex: number;
}) {
  return `${buildStorageLocationLabel(input)} -> Position ${input.slotIndex + 1}`;
}

async function ensureStorageDrawerCustomLabelsTable(db: Db) {
  await db.exec(
    `CREATE TABLE IF NOT EXISTS storage_drawer_custom_labels (
      id TEXT PRIMARY KEY,
      drawer_id TEXT NOT NULL,
      slot_index INTEGER NOT NULL,
      label TEXT NOT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE(drawer_id, slot_index)
    )`
  );
  await db.exec(
    "CREATE INDEX IF NOT EXISTS idx_storage_custom_labels_drawer_slot ON storage_drawer_custom_labels(drawer_id, slot_index);"
  );
}

async function listStorageFreezers(db: Db): Promise<StorageFreezerRecord[]> {
  const rows = await db.all<Array<{
    id: string;
    name: string;
    layout_preset: string;
    notes: string | null;
    created_by: number | null;
    created_at: string;
    updated_at: string;
  }>>(
    `SELECT id, name, layout_preset, notes, created_by, created_at, updated_at
     FROM storage_freezers
     ORDER BY created_at ASC, name COLLATE NOCASE ASC`
  );
  return rows.map((row) => {
    const layoutPreset = normalizeStorageLayoutPreset(row.layout_preset);
    return {
      id: row.id,
      name: row.name,
      layoutPreset,
      notes: row.notes,
      rows: getStorageRowConfigs(layoutPreset),
      createdByUserId: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  });
}

async function listStorageRacks(db: Db): Promise<StorageRackRecord[]> {
  const rows = await db.all<Array<{
    id: string;
    freezer_id: string;
    row_index: number;
    column_index: number;
    name: string;
    drawer_count: number;
    owner_user_id: number | null;
    owner_label: string | null;
    owner_user_name: string | null;
    created_at: string;
    updated_at: string;
  }>>(
    `SELECT storage_racks.id,
            storage_racks.freezer_id,
            storage_racks.row_index,
            storage_racks.column_index,
            storage_racks.name,
            storage_racks.drawer_count,
            storage_racks.owner_user_id,
            storage_racks.owner_label,
            users.name AS owner_user_name,
            storage_racks.created_at,
            storage_racks.updated_at
     FROM storage_racks
     LEFT JOIN users ON users.id = storage_racks.owner_user_id
     ORDER BY storage_racks.row_index ASC, storage_racks.column_index ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    freezerId: row.freezer_id,
    rowIndex: row.row_index,
    columnIndex: row.column_index,
    name: row.name,
    drawerCount: row.drawer_count,
    ownerUserId: row.owner_user_id,
    ownerUserName: row.owner_user_name,
    ownerLabel: row.owner_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

async function listStorageDrawers(db: Db): Promise<StorageDrawerRecord[]> {
  const rows = await db.all<Array<{
    id: string;
    rack_id: string;
    drawer_index: number;
    name: string;
    owner_user_id: number | null;
    owner_label: string | null;
    owner_user_name: string | null;
    created_at: string;
    updated_at: string;
  }>>(
    `SELECT storage_drawers.id,
            storage_drawers.rack_id,
            storage_drawers.drawer_index,
            storage_drawers.name,
            storage_drawers.owner_user_id,
            storage_drawers.owner_label,
            users.name AS owner_user_name,
            storage_drawers.created_at,
            storage_drawers.updated_at
     FROM storage_drawers
     LEFT JOIN users ON users.id = storage_drawers.owner_user_id
     ORDER BY storage_drawers.drawer_index ASC`
  );
  return rows.map((row) => ({
    id: row.id,
    rackId: row.rack_id,
    drawerIndex: row.drawer_index,
    name: row.name,
    ownerUserId: row.owner_user_id,
    ownerUserName: row.owner_user_name,
    ownerLabel: row.owner_label,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

async function fetchStorageAssignments(
  db: Db,
  registryIds?: number[]
): Promise<StorageAssignmentRecord[]> {
  if (Array.isArray(registryIds) && registryIds.length === 0) {
    return [];
  }
  const placeholders = registryIds && registryIds.length > 0 ? registryIds.map(() => "?").join(",") : "";
  const filter = registryIds && registryIds.length > 0 ? `WHERE storage_registry_assignments.registry_id IN (${placeholders})` : "";
  const rows = await db.all<Array<{
    registry_id: number;
    drawer_id: string;
    slot_index: number | null;
    notes: string | null;
    quantity_label: string | null;
    assigned_by: number | null;
    assigned_at: string;
    updated_at: string;
    freezer_id: string;
    freezer_name: string;
    row_index: number;
    rack_id: string;
    rack_name: string;
    column_index: number;
    drawer_name: string;
    drawer_index: number;
  }>>(
    `SELECT storage_registry_assignments.registry_id,
            storage_registry_assignments.drawer_id,
            storage_registry_assignments.slot_index,
            storage_registry_assignments.notes,
            storage_registry_assignments.quantity_label,
            storage_registry_assignments.assigned_by,
            storage_registry_assignments.assigned_at,
            storage_registry_assignments.updated_at,
            storage_freezers.id AS freezer_id,
            storage_freezers.name AS freezer_name,
            storage_racks.row_index,
            storage_racks.id AS rack_id,
            storage_racks.name AS rack_name,
            storage_racks.column_index,
            storage_drawers.name AS drawer_name,
            storage_drawers.drawer_index
     FROM storage_registry_assignments
     JOIN storage_drawers ON storage_drawers.id = storage_registry_assignments.drawer_id
     JOIN storage_racks ON storage_racks.id = storage_drawers.rack_id
     JOIN storage_freezers ON storage_freezers.id = storage_racks.freezer_id
     ${filter}
     ORDER BY storage_registry_assignments.updated_at DESC`,
    ...(registryIds && registryIds.length > 0 ? registryIds : [])
  );
  return rows.map((row) => ({
    registryId: row.registry_id,
    drawerId: row.drawer_id,
    slotIndex: row.slot_index ?? 0,
    notes: row.notes,
    quantityLabel: row.quantity_label,
    assignedByUserId: row.assigned_by,
    assignedAt: row.assigned_at,
    updatedAt: row.updated_at,
    freezerId: row.freezer_id,
    freezerName: row.freezer_name,
    rowIndex: row.row_index,
    rackId: row.rack_id,
    rackName: row.rack_name,
    columnIndex: row.column_index,
    drawerName: row.drawer_name,
    drawerIndex: row.drawer_index,
    locationLabel: buildStorageSlotLocationLabel({
      freezerName: row.freezer_name,
      rowIndex: row.row_index,
      columnIndex: row.column_index,
      drawerIndex: row.drawer_index,
      slotIndex: row.slot_index ?? 0
    })
  }));
}

async function listStorageDrawerSlots(
  db: Db,
  registryIds?: number[]
): Promise<StorageDrawerSlotRecord[]> {
  await ensureStorageDrawerCustomLabelsTable(db);
  const assignments = await fetchStorageAssignments(db, registryIds);
  const customLabels = await db.all<Array<{
    drawer_id: string;
    slot_index: number;
    label: string;
    updated_at: string;
  }>>(
    `SELECT drawer_id, slot_index, label, updated_at
     FROM storage_drawer_custom_labels
     ORDER BY drawer_id ASC, slot_index ASC`
  );
  const byKey = new Map<string, StorageDrawerSlotRecord>();
  customLabels.forEach((row) => {
    byKey.set(`${row.drawer_id}:${row.slot_index}`, {
      drawerId: row.drawer_id,
      slotIndex: row.slot_index,
      kind: "custom_label",
      registryId: null,
      customLabel: row.label,
      updatedAt: row.updated_at
    });
  });
  assignments.forEach((assignment) => {
    byKey.set(`${assignment.drawerId}:${assignment.slotIndex}`, {
      drawerId: assignment.drawerId,
      slotIndex: assignment.slotIndex,
      kind: "registry",
      registryId: assignment.registryId,
      customLabel: null,
      updatedAt: assignment.updatedAt
    });
  });
  return [...byKey.values()].sort((left, right) => {
    if (left.drawerId !== right.drawerId) return left.drawerId.localeCompare(right.drawerId);
    return left.slotIndex - right.slotIndex;
  });
}

function attachStorageAssignmentsToItems<T extends { id: number; metadata?: Record<string, unknown> | null }>(
  items: T[],
  assignments: StorageAssignmentRecord[]
) {
  const byRegistryId = new Map(assignments.map((assignment) => [assignment.registryId, assignment]));
  items.forEach((item) => {
    const assignment = byRegistryId.get(item.id) ?? null;
    (item as T & { storageAssignment?: StorageAssignmentRecord | null }).storageAssignment = assignment;
  });
  return items;
}

async function fetchAccessibleStorageRegistryItems(db: Db, user: AuthUser) {
  const rows =
    user.role === "admin"
      ? await db.all<any[]>(
          `SELECT registry_items.*
           FROM registry_items
           ORDER BY registry_items.kind COLLATE NOCASE ASC, registry_items.name COLLATE NOCASE ASC`
        )
      : await db.all<any[]>(
          `SELECT DISTINCT registry_items.*
           FROM registry_items
           LEFT JOIN registry_shares
             ON registry_shares.registry_id = registry_items.id
            AND registry_shares.user_id = ?
           WHERE registry_items.created_by = ?
              OR registry_shares.user_id = ?
              OR registry_items.is_public = 1
           ORDER BY registry_items.kind COLLATE NOCASE ASC, registry_items.name COLLATE NOCASE ASC`,
          user.id,
          user.id,
          user.id
        );
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    description: row.description,
    createdByUserId: row.created_by ?? null,
    createdAt: row.created_at,
    metadata: row.metadata_json ? safeParseJson(row.metadata_json) : null
  }));
}

async function fetchStorageOwnerOptions(db: Db) {
  return db.all<Array<{ id: number; name: string; email: string }>>(
    `SELECT id, name, email
     FROM users
     ORDER BY name COLLATE NOCASE ASC, email COLLATE NOCASE ASC`
  );
}

async function buildStorageOverview(db: Db, user: AuthUser) {
  const [freezers, racks, drawers, ownerOptions, registryItems] = await Promise.all([
    listStorageFreezers(db),
    listStorageRacks(db),
    listStorageDrawers(db),
    fetchStorageOwnerOptions(db),
    fetchAccessibleStorageRegistryItems(db, user)
  ]);
  const assignments = await fetchStorageAssignments(
    db,
    registryItems.map((item) => item.id)
  );
  const drawerSlots = await listStorageDrawerSlots(
    db,
    registryItems.map((item) => item.id)
  );
  attachStorageAssignmentsToItems(registryItems, assignments);
  return {
    freezers,
    racks,
    drawers,
    assignments,
    drawerSlots,
    registryItems,
    ownerOptions
  };
}

async function createStorageFreezerRecords(
  db: Db,
  user: AuthUser,
  input: { name: string; layoutPreset: StorageLayoutPreset; notes?: string | null }
) {
  const freezerName = input.name.trim();
  if (!freezerName) {
    throw new Error("Freezer name is required.");
  }
  const now = new Date().toISOString();
  const freezerId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(12).toString("hex");
  await db.run(
    `INSERT INTO storage_freezers (id, name, layout_preset, notes, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    freezerId,
    freezerName,
    input.layoutPreset,
    normalizeOptionalText(input.notes),
    user.id,
    now,
    now
  );
  const rowConfigs = getStorageRowConfigs(input.layoutPreset);
  for (const row of rowConfigs) {
    for (let columnIndex = 0; columnIndex < row.rackCount; columnIndex += 1) {
      const rackId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(12).toString("hex");
      await db.run(
        `INSERT INTO storage_racks (id, freezer_id, row_index, column_index, name, drawer_count, owner_user_id, owner_label, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
        rackId,
        freezerId,
        row.rowIndex,
        columnIndex,
        buildStorageRackName(row.rowIndex, columnIndex),
        row.drawersPerRack,
        now,
        now
      );
      for (let drawerIndex = 0; drawerIndex < row.drawersPerRack; drawerIndex += 1) {
        const drawerId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(12).toString("hex");
        await db.run(
          `INSERT INTO storage_drawers (id, rack_id, drawer_index, name, owner_user_id, owner_label, created_at, updated_at)
           VALUES (?, ?, ?, ?, NULL, NULL, ?, ?)`,
          drawerId,
          rackId,
          drawerIndex,
          buildStorageDrawerName(drawerIndex),
          now,
          now
        );
      }
    }
  }
  await logAudit(db, user, "storage.freezer.created", "storage_freezer", null, {
    freezerId,
    name: freezerName,
    layoutPreset: input.layoutPreset
  });
  return freezerId;
}

async function getStorageRackWithFreezer(db: Db, rackId: string) {
  return db.get<{
    id: string;
    freezer_id: string;
    freezer_name: string;
    row_index: number;
    column_index: number;
    name: string;
  }>(
    `SELECT storage_racks.id,
            storage_racks.freezer_id,
            storage_freezers.name AS freezer_name,
            storage_racks.row_index,
            storage_racks.column_index,
            storage_racks.name
     FROM storage_racks
     JOIN storage_freezers ON storage_freezers.id = storage_racks.freezer_id
     WHERE storage_racks.id = ?`,
    rackId
  );
}

async function getStorageDrawerWithRack(db: Db, drawerId: string) {
  return db.get<{
    drawer_id: string;
    drawer_name: string;
    drawer_index: number;
    rack_id: string;
    rack_name: string;
    row_index: number;
    column_index: number;
    freezer_id: string;
    freezer_name: string;
  }>(
    `SELECT storage_drawers.id AS drawer_id,
            storage_drawers.name AS drawer_name,
            storage_drawers.drawer_index,
            storage_racks.id AS rack_id,
            storage_racks.name AS rack_name,
            storage_racks.row_index,
            storage_racks.column_index,
            storage_freezers.id AS freezer_id,
            storage_freezers.name AS freezer_name
     FROM storage_drawers
     JOIN storage_racks ON storage_racks.id = storage_drawers.rack_id
     JOIN storage_freezers ON storage_freezers.id = storage_racks.freezer_id
     WHERE storage_drawers.id = ?`,
    drawerId
  );
}

async function setStorageNodeOwner(
  db: Db,
  input: {
    table: "storage_racks" | "storage_drawers";
    id: string;
    ownerUserId: number | null;
    ownerLabel: string | null;
  }
) {
  const now = new Date().toISOString();
  await db.run(
    `UPDATE ${input.table}
     SET owner_user_id = ?, owner_label = ?, updated_at = ?
     WHERE id = ?`,
    input.ownerUserId,
    normalizeOptionalText(input.ownerLabel),
    now,
    input.id
  );
}

async function assignRegistryItemToStorage(
  db: Db,
  user: AuthUser,
  input: {
    registryId: number;
    drawerId: string;
    slotIndex: number;
  }
) {
  await ensureStorageDrawerCustomLabelsTable(db);
  const drawer = await getStorageDrawerWithRack(db, input.drawerId);
  if (!drawer) {
    throw new Error("Storage drawer not found.");
  }
  const access = await getRegistryAccess(db, input.registryId, user);
  if (!access.exists) {
    throw new Error("Registry item not found.");
  }
  if (!canWriteRegistry(access)) {
    throw new Error("You do not have permission to assign that registry item.");
  }
  const now = new Date().toISOString();
  await db.run(
    `DELETE FROM storage_drawer_custom_labels
     WHERE drawer_id = ?
       AND slot_index = ?`,
    drawer.drawer_id,
    input.slotIndex
  );
  await db.run(
    `DELETE FROM storage_registry_assignments
     WHERE drawer_id = ?
       AND slot_index = ?
       AND registry_id != ?`,
    drawer.drawer_id,
    input.slotIndex,
    input.registryId
  );
  await db.run(
    `INSERT INTO storage_registry_assignments (registry_id, drawer_id, slot_index, notes, quantity_label, assigned_by, assigned_at, updated_at)
     VALUES (?, ?, ?, NULL, NULL, ?, ?, ?)
     ON CONFLICT(registry_id) DO UPDATE SET
       drawer_id = excluded.drawer_id,
       slot_index = excluded.slot_index,
       notes = NULL,
       quantity_label = NULL,
       assigned_by = excluded.assigned_by,
       updated_at = excluded.updated_at`,
    input.registryId,
    drawer.drawer_id,
    input.slotIndex,
    user.id,
    now,
    now
  );
  await logAudit(db, user, "storage.assignment.upserted", "registry", input.registryId, {
    drawerId: drawer.drawer_id,
    rackId: drawer.rack_id,
    freezerId: drawer.freezer_id,
    slotIndex: input.slotIndex,
    locationLabel: buildStorageSlotLocationLabel({
      freezerName: drawer.freezer_name,
      rowIndex: drawer.row_index,
      columnIndex: drawer.column_index,
      drawerIndex: drawer.drawer_index,
      slotIndex: input.slotIndex
    })
  });
}

async function upsertStorageCustomLabel(
  db: Db,
  user: AuthUser,
  input: {
    drawerId: string;
    slotIndex: number;
    label: string;
  }
) {
  await ensureStorageDrawerCustomLabelsTable(db);
  const drawer = await getStorageDrawerWithRack(db, input.drawerId);
  if (!drawer) {
    throw new Error("Storage drawer not found.");
  }
  const now = new Date().toISOString();
  await db.run(
    `DELETE FROM storage_registry_assignments
     WHERE drawer_id = ?
       AND slot_index = ?`,
    drawer.drawer_id,
    input.slotIndex
  );
  const existing = await db.get<{ id: string }>(
    `SELECT id
     FROM storage_drawer_custom_labels
     WHERE drawer_id = ?
       AND slot_index = ?`,
    drawer.drawer_id,
    input.slotIndex
  );
  const labelId = existing?.id ?? (crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(12).toString("hex"));
  await db.run(
    `INSERT INTO storage_drawer_custom_labels (id, drawer_id, slot_index, label, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(drawer_id, slot_index) DO UPDATE SET
       label = excluded.label,
       updated_at = excluded.updated_at`,
    labelId,
    drawer.drawer_id,
    input.slotIndex,
    input.label.trim(),
    user.id,
    now,
    now
  );
  await logAudit(db, user, "storage.custom_label.upserted", "storage_drawer", null, {
    drawerId: drawer.drawer_id,
    rackId: drawer.rack_id,
    freezerId: drawer.freezer_id,
    slotIndex: input.slotIndex,
    label: input.label.trim()
  });
}

async function clearStorageDrawerSlot(
  db: Db,
  user: AuthUser,
  input: {
    drawerId: string;
    slotIndex: number;
  }
) {
  await ensureStorageDrawerCustomLabelsTable(db);
  const drawer = await getStorageDrawerWithRack(db, input.drawerId);
  if (!drawer) {
    throw new Error("Storage drawer not found.");
  }
  await db.run(
    `DELETE FROM storage_registry_assignments
     WHERE drawer_id = ?
       AND slot_index = ?`,
    drawer.drawer_id,
    input.slotIndex
  );
  await db.run(
    `DELETE FROM storage_drawer_custom_labels
     WHERE drawer_id = ?
       AND slot_index = ?`,
    drawer.drawer_id,
    input.slotIndex
  );
  await logAudit(db, user, "storage.slot.cleared", "storage_drawer", null, {
    drawerId: drawer.drawer_id,
    rackId: drawer.rack_id,
    freezerId: drawer.freezer_id,
    slotIndex: input.slotIndex
  });
}

async function removeStorageAssignment(
  db: Db,
  user: AuthUser,
  registryId: number
) {
  const access = await getRegistryAccess(db, registryId, user);
  if (!access.exists) {
    throw new Error("Registry item not found.");
  }
  if (!canWriteRegistry(access)) {
    throw new Error("You do not have permission to update that registry item.");
  }
  await db.run("DELETE FROM storage_registry_assignments WHERE registry_id = ?", registryId);
  await logAudit(db, user, "storage.assignment.removed", "registry", registryId, {});
}

async function findNonOwnedRegistryIds(
  db: Db,
  userId: number,
  registryLinks: Array<{ registryId: number }>
) {
  const uniqueIds = Array.from(
    new Set(
      registryLinks
        .map((link) => Number(link.registryId))
        .filter((registryId) => Number.isInteger(registryId) && registryId > 0)
    )
  );
  if (uniqueIds.length === 0) {
    return [] as number[];
  }
  const placeholders = uniqueIds.map(() => "?").join(",");
  const ownedRows = await db.all<Array<{ id: number }>>(
    `SELECT id FROM registry_items WHERE created_by = ? AND id IN (${placeholders})`,
    userId,
    ...uniqueIds
  );
  const ownedIds = new Set(ownedRows.map((row) => row.id));
  return uniqueIds.filter((registryId) => !ownedIds.has(registryId));
}

type PaperDraft = {
  title: string;
  authors: string[];
  journal: string | null;
  year: number | null;
  doi: string | null;
  url: string | null;
  pdfUrl: string | null;
  abstract: string | null;
  source: string | null;
  externalId: string | null;
};

function normalizeDoi(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const stripped = trimmed.replace(/^https?:\/\/(dx\.)?doi\.org\//i, "");
  return stripped.toLowerCase();
}

function normalizeOptionalText(value: unknown) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function parsePaperYear(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    const normalized = Math.trunc(value);
    if (normalized >= 1500 && normalized <= 3000) return normalized;
    return null;
  }
  if (typeof value !== "string") return null;
  const match = value.match(/(19|20)\d{2}/);
  if (!match) return null;
  const parsed = Number.parseInt(match[0], 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizePaperAuthors(value: unknown): string[] {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value
      .map((author) => {
        if (typeof author === "string") return author.trim();
        if (author && typeof author === "object") {
          const asRecord = author as Record<string, unknown>;
          const first = normalizeOptionalText(asRecord.firstName ?? asRecord.first_name ?? asRecord.given);
          const last = normalizeOptionalText(asRecord.lastName ?? asRecord.last_name ?? asRecord.family);
          const single = normalizeOptionalText(asRecord.name);
          if (single) return single;
          if (first && last) return `${first} ${last}`;
          return first ?? last ?? "";
        }
        return "";
      })
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  if (typeof value === "string") {
    return value
      .split(/[;,]/)
      .map((entry) => entry.trim())
      .filter(Boolean);
  }
  return [];
}

function mapPaperRow(row: any): PaperRecord {
  const parsedAuthors = row.authors_json ? safeParseJson(row.authors_json) : [];
  return {
    id: row.id,
    title: row.title,
    authors: normalizePaperAuthors(parsedAuthors),
    journal: row.journal ?? null,
    year: typeof row.year === "number" ? row.year : row.year != null ? Number(row.year) : null,
    doi: normalizeDoi(row.doi),
    url: row.url ?? null,
    pdfUrl: row.pdf_url ?? null,
    abstract: row.abstract ?? null,
    source: row.source ?? null,
    externalId: row.external_id ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    linkedAt: row.linked_at ?? undefined,
    linkNotes: row.link_notes ?? null
  };
}

async function upsertPaperRecord(db: Db, user: AuthUser, input: PaperDraft): Promise<PaperRecord> {
  const now = new Date().toISOString();
  const normalized: PaperDraft = {
    title: input.title.trim(),
    authors: normalizePaperAuthors(input.authors),
    journal: normalizeOptionalText(input.journal),
    year: parsePaperYear(input.year),
    doi: normalizeDoi(input.doi),
    url: normalizeOptionalText(input.url),
    pdfUrl: normalizeOptionalText(input.pdfUrl),
    abstract: normalizeOptionalText(input.abstract),
    source: normalizeOptionalText(input.source),
    externalId: normalizeOptionalText(input.externalId)
  };
  if (!normalized.title) {
    throw new Error("Paper title is required.");
  }

  let existing: any | undefined;
  if (normalized.doi) {
    existing = await db.get<any>("SELECT * FROM papers WHERE lower(doi) = lower(?)", normalized.doi);
  }
  if (!existing && normalized.source && normalized.externalId) {
    existing = await db.get<any>(
      "SELECT * FROM papers WHERE source = ? AND external_id = ?",
      normalized.source,
      normalized.externalId
    );
  }

  if (existing) {
    const mergedAuthors = normalized.authors.length > 0 ? normalized.authors : normalizePaperAuthors(
      existing.authors_json ? safeParseJson(existing.authors_json) : []
    );
    const merged = {
      title: normalized.title || existing.title,
      authorsJson: JSON.stringify(mergedAuthors),
      journal: normalized.journal ?? existing.journal ?? null,
      year: normalized.year ?? existing.year ?? null,
      doi: normalized.doi ?? existing.doi ?? null,
      url: normalized.url ?? existing.url ?? null,
      pdfUrl: normalized.pdfUrl ?? existing.pdf_url ?? null,
      abstract: normalized.abstract ?? existing.abstract ?? null,
      source: normalized.source ?? existing.source ?? null,
      externalId: normalized.externalId ?? existing.external_id ?? null
    };
    await db.run(
      `UPDATE papers
       SET title = ?, authors_json = ?, journal = ?, year = ?, doi = ?, url = ?, pdf_url = ?, abstract = ?, source = ?, external_id = ?, updated_at = ?
       WHERE id = ?`,
      merged.title,
      merged.authorsJson,
      merged.journal,
      merged.year,
      merged.doi,
      merged.url,
      merged.pdfUrl,
      merged.abstract,
      merged.source,
      merged.externalId,
      now,
      existing.id
    );
    const row = await db.get<any>("SELECT * FROM papers WHERE id = ?", existing.id);
    return mapPaperRow(row);
  }

  const result = await db.run(
    `INSERT INTO papers
     (title, authors_json, journal, year, doi, url, pdf_url, abstract, source, external_id, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    normalized.title,
    JSON.stringify(normalized.authors),
    normalized.journal,
    normalized.year,
    normalized.doi,
    normalized.url,
    normalized.pdfUrl,
    normalized.abstract,
    normalized.source,
    normalized.externalId,
    user.id,
    now,
    now
  );
  const row = await db.get<any>("SELECT * FROM papers WHERE id = ?", Number(result.lastID));
  return mapPaperRow(row);
}

async function linkPaperToRegistry(
  db: Db,
  user: AuthUser,
  registryId: number,
  paperId: number,
  notes?: string | null
) {
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO registry_paper_links (registry_id, paper_id, notes, created_by, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(registry_id, paper_id) DO UPDATE SET notes = COALESCE(excluded.notes, registry_paper_links.notes)`,
    registryId,
    paperId,
    normalizeOptionalText(notes),
    user.id,
    now
  );
}

function extractDoi(text: string): string | null {
  const match = text.match(/10\.\d{4,9}\/[-._;()/:A-Z0-9]+/i);
  return match ? normalizeDoi(match[0]) : null;
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 12000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function integrationErrorDetails(error: unknown, fallback: string) {
  if (error instanceof IntegrationError) {
    return { status: error.statusCode, message: error.message };
  }
  return {
    status: 500,
    message: error instanceof Error ? error.message : fallback
  };
}

type CrossrefWorkMessage = {
  DOI?: string;
  title?: string[];
  author?: Array<{ given?: string; family?: string; name?: string }>;
  URL?: string;
  abstract?: string;
  "container-title"?: string[];
  published?: { "date-parts"?: number[][] };
  "published-print"?: { "date-parts"?: number[][] };
  "published-online"?: { "date-parts"?: number[][] };
  link?: Array<{ URL?: string; "content-type"?: string }>;
};

function extractCrossrefYear(message: CrossrefWorkMessage): number | null {
  const candidates = [message.published, message["published-print"], message["published-online"]];
  for (const candidate of candidates) {
    const year = candidate?.["date-parts"]?.[0]?.[0];
    if (typeof year === "number" && Number.isFinite(year)) return year;
  }
  return null;
}

async function fetchCrossrefByDoi(doi: string): Promise<PaperDraft | null> {
  const response = await fetchWithTimeout(`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
    headers: { Accept: "application/json" }
  });
  if (!response.ok) return null;
  const payload = (await response.json()) as { message?: CrossrefWorkMessage };
  const message = payload.message;
  if (!message || !Array.isArray(message.title) || message.title.length === 0) return null;
  const pdfLink =
    message.link?.find((entry) => (entry["content-type"] ?? "").toLowerCase().includes("pdf"))?.URL ?? null;
  return {
    title: message.title[0] ?? doi,
    authors: normalizePaperAuthors(message.author ?? []),
    journal: message["container-title"]?.[0] ?? null,
    year: extractCrossrefYear(message),
    doi: normalizeDoi(message.DOI ?? doi),
    url: normalizeOptionalText(message.URL),
    pdfUrl: normalizeOptionalText(pdfLink),
    abstract: normalizeOptionalText(message.abstract),
    source: "crossref",
    externalId: normalizeDoi(message.DOI ?? doi)
  };
}

function readMetaTag(html: string, key: string): string | null {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const namePattern = new RegExp(
    `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
    "i"
  );
  const contentPattern = new RegExp(
    `<meta[^>]+content=["']([^"']+)["'][^>]+(?:name|property)=["']${escaped}["'][^>]*>`,
    "i"
  );
  const match = html.match(namePattern) ?? html.match(contentPattern);
  return match?.[1]?.trim() ?? null;
}

function readMetaTags(html: string, key: string): string[] {
  const escaped = key.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(
    `<meta[^>]+(?:name|property)=["']${escaped}["'][^>]+content=["']([^"']+)["'][^>]*>`,
    "gi"
  );
  const values: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) !== null) {
    const value = match[1]?.trim();
    if (value) values.push(value);
  }
  return values;
}

async function resolvePaperFromInput(input: { doi?: string | null; url?: string | null }): Promise<PaperDraft | null> {
  const normalizedDoi = normalizeDoi(input.doi);
  if (normalizedDoi) {
    const crossref = await fetchCrossrefByDoi(normalizedDoi);
    if (crossref) return crossref;
  }

  const normalizedUrl = normalizeOptionalText(input.url);
  if (!normalizedUrl) return null;

  const inferredDoi = extractDoi(normalizedUrl);
  if (inferredDoi) {
    const crossref = await fetchCrossrefByDoi(inferredDoi);
    if (crossref) {
      crossref.url = crossref.url ?? normalizedUrl;
      return crossref;
    }
  }

  const htmlResponse = await fetchWithTimeout(normalizedUrl, {
    headers: {
      "User-Agent": "BenchOS/1.0 (+https://benchos.ai)",
      Accept: "text/html,application/xhtml+xml"
    }
  });
  if (!htmlResponse.ok) {
    if (htmlResponse.status === 403) {
      throw new Error("Source site blocked automated access. Provide DOI to import this paper.");
    }
    return null;
  }
  const html = await htmlResponse.text();
  if (/just a moment/i.test(html) && /__cf_chl/i.test(html)) {
    throw new Error("Source site requires an interactive browser challenge. Provide DOI to import this paper.");
  }
  const htmlDoi =
    normalizeDoi(readMetaTag(html, "citation_doi")) ??
    extractDoi(html) ??
    extractDoi(normalizedUrl);
  const crossref = htmlDoi ? await fetchCrossrefByDoi(htmlDoi) : null;
  const citationAuthors = readMetaTags(html, "citation_author");
  const title = readMetaTag(html, "citation_title") ?? readMetaTag(html, "og:title") ?? crossref?.title ?? null;
  if (!title) return null;
  const citationDate =
    readMetaTag(html, "citation_publication_date") ??
    readMetaTag(html, "citation_date") ??
    readMetaTag(html, "dc.date");
  return {
    title,
    authors: citationAuthors.length > 0 ? citationAuthors : crossref?.authors ?? [],
    journal:
      readMetaTag(html, "citation_journal_title") ??
      readMetaTag(html, "citation_conference_title") ??
      crossref?.journal ??
      null,
    year: parsePaperYear(citationDate) ?? crossref?.year ?? null,
    doi: htmlDoi ?? crossref?.doi ?? null,
    url: readMetaTag(html, "citation_public_url") ?? readMetaTag(html, "og:url") ?? crossref?.url ?? normalizedUrl,
    pdfUrl: readMetaTag(html, "citation_pdf_url") ?? crossref?.pdfUrl ?? null,
    abstract: readMetaTag(html, "description") ?? crossref?.abstract ?? null,
    source: "link",
    externalId: htmlDoi ?? normalizedUrl
  };
}

function getPaperMetadataFields(metadata: Record<string, unknown> | null | undefined) {
  const source = metadata && typeof metadata === "object" ? metadata : {};
  const paperTitle = normalizeOptionalText((source as any).paperTitle) ?? null;
  const paperPdfUrl = normalizeOptionalText((source as any).paperPdfUrl) ?? null;
  const paperUrl = normalizeOptionalText((source as any).paperUrl) ?? null;
  return { paperTitle, paperPdfUrl, paperUrl };
}

async function attachPaperPdfToRegistryIfPossible(
  db: Db,
  user: AuthUser,
  input: { registryId: number; metadata: Record<string, unknown> | null; fallbackName: string }
) {
  const { paperTitle, paperPdfUrl, paperUrl } = getPaperMetadataFields(input.metadata);
  const sourceUrl = paperPdfUrl ?? paperUrl;
  if (!sourceUrl) {
    return { attached: false, reason: "No PDF URL available." as const };
  }

  let response: Response;
  try {
    response = await fetchWithTimeout(sourceUrl, {
      headers: {
        "User-Agent": "BenchOS/1.0 (+https://benchos.ai)",
        Accept: "application/pdf,*/*"
      }
    }, 15000);
  } catch {
    return { attached: false, reason: "PDF download failed." as const };
  }
  if (!response.ok) {
    return { attached: false, reason: "PDF URL was not accessible." as const };
  }

  const contentType = (response.headers.get("content-type") || "").toLowerCase();
  if (!contentType.includes("pdf") && !/\.pdf(\?|$)/i.test(sourceUrl)) {
    return { attached: false, reason: "Source did not return a PDF file." as const };
  }

  const existingPdf = await db.get<{ id: number }>(
    "SELECT id FROM attachments WHERE entity_type = 'registry' AND entity_id = ? AND file_name = ? LIMIT 1",
    input.registryId,
    getSafeDownloadName(`${paperTitle || input.fallbackName}.pdf`)
  );
  if (existingPdf) {
    return { attached: false, reason: "PDF already attached." as const };
  }

  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0) {
    return { attached: false, reason: "Downloaded PDF was empty." as const };
  }

  const safeBase = getSafeDownloadName((paperTitle || input.fallbackName || "paper").slice(0, 120));
  const storedFilename = `${Date.now()}-${safeBase}.pdf`;
  const filePath = path.join(uploadDir, storedFilename);
  fs.writeFileSync(filePath, buffer);

  const createdAt = new Date().toISOString();
  await db.run(
    "INSERT INTO attachments (entity_type, entity_id, file_name, file_path, mime_type, size_bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    "registry",
    input.registryId,
    `${safeBase}.pdf`,
    storedFilename,
    "application/pdf",
    buffer.length,
    user.id,
    createdAt
  );
  await logAudit(db, user, "registry.paper.pdf_attached", "registry", input.registryId, {
    sourceUrl,
    fileName: `${safeBase}.pdf`
  });
  return { attached: true, reason: null };
}

function normalizeRegistryLinkDetails(details: Record<string, unknown> | undefined) {
  const normalized = { ...(details ?? {}) };
  const rawAliquotsUsed = (normalized as { aliquotsUsed?: unknown }).aliquotsUsed;
  if (rawAliquotsUsed == null || rawAliquotsUsed === "") {
    delete (normalized as { aliquotsUsed?: unknown }).aliquotsUsed;
    return normalized;
  }
  const parsed =
    typeof rawAliquotsUsed === "number"
      ? rawAliquotsUsed
      : typeof rawAliquotsUsed === "string"
        ? Number(rawAliquotsUsed)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) {
    delete (normalized as { aliquotsUsed?: unknown }).aliquotsUsed;
    return normalized;
  }
  normalized.aliquotsUsed = Math.round(parsed);
  return normalized;
}

function extractAliquotUsage(details: Record<string, unknown> | null | undefined) {
  const rawAliquotsUsed = details?.aliquotsUsed;
  if (rawAliquotsUsed == null || rawAliquotsUsed === "") return 0;
  const parsed =
    typeof rawAliquotsUsed === "number"
      ? rawAliquotsUsed
      : typeof rawAliquotsUsed === "string"
        ? Number(rawAliquotsUsed)
        : Number.NaN;
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.round(parsed);
}

function buildAliquotUsageByRegistry(
  links: Array<{
    registryId: number;
    linkType: "uses" | "produces";
    details?: Record<string, unknown>;
  }>
) {
  const usage = new Map<number, number>();
  links.forEach((link) => {
    if (link.linkType !== "uses") return;
    if (!Number.isInteger(link.registryId) || link.registryId <= 0) return;
    usage.set(link.registryId, extractAliquotUsage(link.details ?? {}));
  });
  return usage;
}

async function fetchEntryAliquotUsageByRegistry(
  db: Awaited<ReturnType<typeof getDb>>,
  entryId: number
) {
  const rows = await db.all<
    Array<{ registry_id: number; link_type: "uses" | "produces"; details_json: string | null }>
  >(
    "SELECT registry_id, link_type, details_json FROM entry_registry_links WHERE entry_id = ?",
    entryId
  );
  const links = rows.map((row) => ({
    registryId: row.registry_id,
    linkType: row.link_type,
    details: (row.details_json ? safeParseJson(row.details_json) : {}) as Record<string, unknown>
  }));
  return buildAliquotUsageByRegistry(links);
}

async function applyAliquotUsageDelta(
  db: Awaited<ReturnType<typeof getDb>>,
  user: AuthUser,
  entryId: number,
  previousUsageByRegistry: Map<number, number>,
  nextUsageByRegistry: Map<number, number>,
  nowIso: string
) {
  const registryIds = new Set<number>([
    ...Array.from(previousUsageByRegistry.keys()),
    ...Array.from(nextUsageByRegistry.keys())
  ]);
  for (const registryId of registryIds) {
    const previousUsage = previousUsageByRegistry.get(registryId) ?? 0;
    const nextUsage = nextUsageByRegistry.get(registryId) ?? 0;
    const delta = nextUsage - previousUsage;
    if (delta === 0) continue;

    const registry = await db.get<{ kind: string; metadata_json: string | null }>(
      "SELECT kind, metadata_json FROM registry_items WHERE id = ?",
      registryId
    );
    if (!registry) continue;
    if (registry.kind.toLowerCase() !== "protein preparation") continue;

    const metadataRaw = registry.metadata_json ? safeParseJson(registry.metadata_json) : {};
    const metadata =
      metadataRaw && typeof metadataRaw === "object" ? ({ ...metadataRaw } as Record<string, unknown>) : {};
    const currentAliquotsRaw = metadata.aliquotCount;
    const currentAliquots =
      typeof currentAliquotsRaw === "number"
        ? currentAliquotsRaw
        : typeof currentAliquotsRaw === "string"
          ? Number(currentAliquotsRaw)
          : 0;
    const safeCurrentAliquots = Number.isFinite(currentAliquots) ? Math.round(currentAliquots) : 0;
    const nextAliquots = safeCurrentAliquots - delta;
    if (nextAliquots < 0) {
      throw new Error(`Insufficient aliquots in protein preparation #${registryId}.`);
    }

    const usageTotalRaw = metadata.aliquotUsageTotal;
    const usageTotalParsed =
      typeof usageTotalRaw === "number"
        ? usageTotalRaw
        : typeof usageTotalRaw === "string"
          ? Number(usageTotalRaw)
          : 0;
    const usageTotal = Number.isFinite(usageTotalParsed) ? Math.round(usageTotalParsed) : 0;
    const nextUsageTotal = Math.max(0, usageTotal + delta);
    const historyRaw = metadata.aliquotUsageHistory;
    const history = Array.isArray(historyRaw) ? [...historyRaw] : [];
    history.push({
      at: nowIso,
      entryId,
      delta,
      previousUsage,
      nextUsage,
      beforeAliquotCount: safeCurrentAliquots,
      afterAliquotCount: nextAliquots
    });
    metadata.aliquotCount = nextAliquots;
    metadata.aliquotUsageTotal = nextUsageTotal;
    metadata.aliquotUsageHistory = history.slice(-200);

    await db.run(
      "UPDATE registry_items SET metadata_json = ? WHERE id = ?",
      JSON.stringify(metadata),
      registryId
    );
    await logAudit(db, user, "registry.aliquot_usage_updated", "registry", registryId, {
      entryId,
      delta,
      previousUsage,
      nextUsage,
      beforeAliquotCount: safeCurrentAliquots,
      afterAliquotCount: nextAliquots
    });
  }
}

async function fetchEntryRegistryLinks(
  db: Awaited<ReturnType<typeof getDb>>,
  entryIds: number[]
) {
  if (entryIds.length === 0) {
    return new Map<number, EntryRegistryLink[]>();
  }
  const placeholders = entryIds.map(() => "?").join(",");
  const rows = await db.all<any[]>(
    `SELECT entry_registry_links.*, registry_items.name AS registry_name, registry_items.kind AS registry_kind
     FROM entry_registry_links
     JOIN registry_items ON registry_items.id = entry_registry_links.registry_id
     WHERE entry_registry_links.entry_id IN (${placeholders})
     ORDER BY entry_registry_links.created_at ASC`,
    ...entryIds
  );
  const map = new Map<number, EntryRegistryLink[]>();
  rows.forEach((row) => {
    const link: EntryRegistryLink = {
      id: row.id,
      registryId: row.registry_id,
      registryName: row.registry_name,
      registryKind: row.registry_kind,
      linkType: row.link_type,
      details: row.details_json ? safeParseJson(row.details_json) : {}
    };
    const list = map.get(row.entry_id) ?? [];
    list.push(link);
    map.set(row.entry_id, list);
  });
  return map;
}

async function fetchRegistryEntryLinks(
  db: Awaited<ReturnType<typeof getDb>>,
  registryIds: number[],
  user: AuthUser
) {
  if (registryIds.length === 0) {
    return new Map<number, RegistryEntryLink[]>();
  }
  const placeholders = registryIds.map(() => "?").join(",");
  const params: Array<number | string> = [];
  const join =
    user.role === "admin"
      ? ""
      : "LEFT JOIN entry_shares ON entry_shares.entry_id = entries.id AND entry_shares.user_id = ?";
  if (user.role !== "admin") {
    params.push(user.id);
  }
  const where =
    user.role === "admin"
      ? `WHERE entry_registry_links.registry_id IN (${placeholders})`
      : `WHERE entry_registry_links.registry_id IN (${placeholders})
         AND (
           entries.created_by = ?
           OR entry_shares.user_id = ?
           OR LOWER(entries.project) = ?
           OR LOWER(entries.project) LIKE ?
         )`;
  params.push(...registryIds);
  if (user.role !== "admin") {
    params.push(
      user.id,
      user.id,
      NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase(),
      `${NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase()}/%`
    );
  }
  const rows = await db.all<any[]>(
    `SELECT entry_registry_links.*, entries.title AS entry_title, entries.created_at AS entry_date
     FROM entry_registry_links
     JOIN entries ON entries.id = entry_registry_links.entry_id
     ${join}
     ${where}
     ORDER BY entries.created_at DESC`,
    ...params
  );
  const map = new Map<number, RegistryEntryLink[]>();
  rows.forEach((row) => {
    const link: RegistryEntryLink = {
      id: row.id,
      entryId: row.entry_id,
      entryTitle: row.entry_title,
      linkType: row.link_type,
      details: row.details_json ? safeParseJson(row.details_json) : {},
      entryDate: row.entry_date
    };
    const list = map.get(row.registry_id) ?? [];
    list.push(link);
    map.set(row.registry_id, list);
  });
  return map;
}

function stripHtml(input: string) {
  return input
    .replace(/<style[\s\S]*?<\/style>/gi, "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function matchesNotebookEntrySearch(
  row: { title?: string | null; project?: string | null; tags?: string | null; content_html?: string | null },
  rawQuery: string
) {
  const tokens = rawQuery
    .toLowerCase()
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean);
  if (tokens.length === 0) return true;
  const haystack = [
    row.title ?? "",
    row.project ?? "",
    row.tags ?? "",
    stripHtml(row.content_html ?? "")
  ]
    .join(" ")
    .toLowerCase();
  return tokens.every((token) => haystack.includes(token));
}

function buildReadableEntriesBaseSelect(user: AuthUser) {
  return user.role === "admin"
    ? `SELECT entries.*, creator.email AS created_by_email, updater.email AS updated_by_email
       FROM entries
       LEFT JOIN users creator ON creator.id = entries.created_by_user_id
       LEFT JOIN users updater ON updater.id = entries.updated_by_user_id`
    : `SELECT DISTINCT entries.*, entry_shares.permission AS share_permission,
         creator.email AS created_by_email, updater.email AS updated_by_email
       FROM entries
       LEFT JOIN entry_shares ON entry_shares.entry_id = entries.id AND entry_shares.user_id = ?
       LEFT JOIN users creator ON creator.id = entries.created_by_user_id
       LEFT JOIN users updater ON updater.id = entries.updated_by_user_id`;
}

function appendReadableEntriesFilter(user: AuthUser, filters: string[], params: Array<string | number>) {
  if (user.role === "admin") return;
  params.push(user.id);
  filters.push(
    "(entries.created_by = ? OR entry_shares.user_id = ? OR LOWER(entries.project) = ? OR LOWER(entries.project) LIKE ?)"
  );
  params.push(
    user.id,
    user.id,
    NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase(),
    `${NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase()}/%`
  );
}

function normalizeNotebookEntryFilterPath(rawPath: string) {
  return joinNotebookPathSegments(splitNotebookPathSegments(rawPath));
}

function matchesNotebookProjectFilter(projectValue: string | null | undefined, rawFilter: string) {
  const normalizedFilter = normalizeNotebookEntryFilterPath(rawFilter);
  if (!normalizedFilter) return true;
  const normalizedProject = normalizeNotebookEntryFilterPath(String(projectValue ?? ""));
  if (!normalizedProject) return false;
  const filterLower = normalizedFilter.toLowerCase();
  const projectLower = normalizedProject.toLowerCase();
  return projectLower === filterLower || projectLower.startsWith(`${filterLower}/`);
}

function parseNotebookTagFilter(rawTagFilter: string) {
  return rawTagFilter
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean);
}

function matchesNotebookTagFilter(rowTags: string | null | undefined, rawTagFilter: string) {
  const requestedTags = parseNotebookTagFilter(rawTagFilter);
  if (requestedTags.length === 0) return true;
  const availableTags = new Set(
    String(rowTags ?? "")
      .split(",")
      .map((tag) => tag.trim().toLowerCase())
      .filter(Boolean)
  );
  return requestedTags.every((tag) => availableTags.has(tag));
}

function csvEscape(value: string | number | null | undefined) {
  const raw = value == null ? "" : String(value);
  if (raw.includes("\"") || raw.includes(",") || raw.includes("\n")) {
    return `"${raw.replace(/"/g, "\"\"")}"`;
  }
  return raw;
}

function parseCsvText(input: string) {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let inQuotes = false;

  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i] ?? "";
    const next = input[i + 1] ?? "";
    if (inQuotes) {
      if (ch === "\"" && next === "\"") {
        cell += "\"";
        i += 1;
        continue;
      }
      if (ch === "\"") {
        inQuotes = false;
        continue;
      }
      cell += ch;
      continue;
    }
    if (ch === "\"") {
      inQuotes = true;
      continue;
    }
    if (ch === ",") {
      row.push(cell);
      cell = "";
      continue;
    }
    if (ch === "\r") {
      if (next === "\n") i += 1;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    if (ch === "\n") {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
      continue;
    }
    cell += ch;
  }
  row.push(cell);
  if (row.length > 1 || row[0] !== "" || rows.length === 0) {
    rows.push(row);
  }
  return rows;
}

function normalizeImportHeader(value: string) {
  return value.trim();
}

function normalizeLooseName(value: string) {
  return value
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/\b(final|map|snapgene|copy|rev|revision|version|plasmid)\b/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const greekSymbolNameMap: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  ι: "iota",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  ν: "nu",
  ξ: "xi",
  ο: "omicron",
  π: "pi",
  ρ: "rho",
  σ: "sigma",
  ς: "sigma",
  τ: "tau",
  υ: "upsilon",
  φ: "phi",
  χ: "chi",
  ψ: "psi",
  ω: "omega"
};

const greekNameCompactAliasMap: Record<string, string[]> = {
  alpha: ["a"],
  beta: ["b"],
  gamma: ["g"],
  delta: ["d"],
  epsilon: ["e", "eps"],
  zeta: ["z"],
  eta: ["h"],
  theta: ["th"],
  iota: ["i"],
  kappa: ["k"],
  lambda: ["l"],
  mu: ["m"],
  nu: ["n"],
  xi: ["x"],
  omicron: ["o"],
  pi: ["p"],
  rho: ["r"],
  sigma: ["s"],
  tau: ["t"],
  upsilon: ["u"],
  phi: ["ph"],
  chi: ["ch"],
  psi: ["ps"],
  omega: ["o"]
};

function replaceGreekSymbolsWithNames(value: string) {
  return Array.from(value)
    .map((char) => greekSymbolNameMap[char] ?? char)
    .join("");
}

function expandLooseNameVariants(value: string) {
  const raw = replaceGreekSymbolsWithNames(value.toLowerCase());
  const base = normalizeLooseName(raw);
  if (!base) return [];

  const variants = new Set<string>([base]);
  const words = base.split(" ").filter(Boolean);
  if (words.length > 1) {
    variants.add(words.join(""));
  }

  for (let index = 0; index < words.length; index += 1) {
    const aliases = greekNameCompactAliasMap[words[index]];
    if (!aliases) continue;
    for (const alias of aliases) {
      const replaced = [...words];
      replaced[index] = alias;
      const spaced = replaced.join(" ").trim();
      if (spaced) variants.add(spaced);
      const compact = replaced.join("").trim();
      if (compact) variants.add(compact);
    }
  }

  return Array.from(variants);
}

function computeLevenshteinDistance(left: string, right: string) {
  const a = left.trim();
  const b = right.trim();
  if (!a) return b.length;
  if (!b) return a.length;
  const matrix = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

function computeNameSimilarity(left: string, right: string) {
  const normalizedLeft = normalizeLooseName(left);
  const normalizedRight = normalizeLooseName(right);
  if (!normalizedLeft || !normalizedRight) return 0;
  if (normalizedLeft === normalizedRight) return 1;
  const distance = computeLevenshteinDistance(normalizedLeft, normalizedRight);
  const longest = Math.max(normalizedLeft.length, normalizedRight.length);
  if (longest === 0) return 0;
  return Math.max(0, 1 - distance / longest);
}

function parseImportBoolean(value: string) {
  const normalized = value.trim().toLowerCase();
  if (!normalized) return { value: undefined as boolean | undefined, error: null };
  if (["true", "yes", "y", "1"].includes(normalized)) return { value: true, error: null };
  if (["false", "no", "n", "0"].includes(normalized)) return { value: false, error: null };
  return { value: undefined as boolean | undefined, error: `Expected a boolean but received "${value}".` };
}

function parseImportNumber(value: string) {
  const normalized = value.trim();
  if (!normalized) return { value: undefined as number | undefined, error: null };
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return { value: undefined as number | undefined, error: `Expected a number but received "${value}".` };
  }
  return { value: parsed, error: null };
}

function parseComplexMembers(value: string) {
  return value
    .split("|")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const [name = "", uniprotId = "", stoichiometryRaw = ""] = entry.split(":").map((part) => part.trim());
      const stoichiometry = stoichiometryRaw ? Number(stoichiometryRaw) : undefined;
      return {
        ...(name ? { name } : {}),
        ...(uniprotId ? { uniprotId } : {}),
        ...(Number.isFinite(stoichiometry) && stoichiometry && stoichiometry > 0 ? { stoichiometry } : {})
      };
    })
    .filter((entry) => Object.keys(entry).length > 0);
}

function removeUploadedFile(file: Express.Multer.File | undefined | null) {
  if (!file) return;
  const targetPath = path.join(uploadDir, file.filename);
  if (fs.existsSync(targetPath)) {
    try {
      fs.unlinkSync(targetPath);
    } catch {
      // ignore cleanup errors for temporary uploads
    }
  }
}

function buildEntryExportHtml(entry: {
  title: string;
  project?: string | null;
  tags?: string | null;
  content_html: string;
  updated_at: string;
  metadata?: Record<string, unknown> | null;
}) {
  const tags = entry.tags ? entry.tags.split(",").filter(Boolean).join(", ") : "";
  const metadata = entry.metadata && Object.keys(entry.metadata).length > 0 ? entry.metadata : null;
  const metadataComment = metadata ? `<!-- ENTRY_METADATA: ${JSON.stringify(metadata)} -->` : "";
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <title>${entry.title || "LabBook Entry"}</title>
    <style>
      * { box-sizing: border-box; }
      body { font-family: Arial, sans-serif; color: #111; margin: 40px; }
      h1 { font-size: 24px; margin-bottom: 6px; }
      .meta { font-size: 12px; color: #555; margin: 2px 0; }
      hr { border: none; border-top: 1px solid #ddd; margin: 16px 0; }
      h2 { font-size: 18px; margin-top: 18px; }
      h3 { font-size: 16px; margin-top: 14px; }
      p { font-size: 12px; line-height: 1.6; }
      ul, ol { font-size: 12px; line-height: 1.6; padding-left: 18px; }
      table { width: 100%; border-collapse: collapse; font-size: 11px; margin: 12px 0; }
      th, td { border: 1px solid #ddd; padding: 6px; text-align: left; }
      th { background: #f4f4f4; }
      blockquote { margin: 12px 0; padding: 8px 12px; border-left: 3px solid #2b7a6a; background: #f2f7f6; }
      img { max-width: 100%; }
      .registry-pill, .entry-pill { display: inline-block; padding: 2px 6px; border-radius: 999px; border: 1px solid #ddd; font-size: 11px; }
      .registry-pill { background: #e7f2ef; color: #2b7a6a; }
      .entry-pill { background: #f3ece2; color: #5b3a11; }
      pre { background: #1f1f1f; color: #f4f1ea; padding: 10px 12px; border-radius: 8px; font-size: 11px; overflow-x: auto; }
      code { font-family: ui-monospace, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace; }
    </style>
  </head>
  <body>
    <h1>${entry.title || "Untitled entry"}</h1>
    ${entry.project ? `<div class="meta">Project: ${entry.project}</div>` : ""}
    ${tags ? `<div class="meta">Tags: ${tags}</div>` : ""}
    <div class="meta">Updated: ${entry.updated_at}</div>
    <hr />
    <div class="content">
      ${metadataComment}
      ${entry.content_html || "<p>No content.</p>"}
    </div>
  </body>
</html>`;
}

async function resolveRegistryFieldValue(
  db: Awaited<ReturnType<typeof getDb>>,
  registryId: number,
  field: string
) {
  const row = await db.get<any>(
    "SELECT id, name, kind, description, metadata_json FROM registry_items WHERE id = ?",
    registryId
  );
  if (!row) return "";
  const meta = row.metadata_json ? safeParseJson(row.metadata_json) : {};

  // Support encodedProteins array access in templates:
  // - encodedProteins[0].molecularWeightDa
  // - encodedProteins.Rpb1.molarExtinctionCoeff
  // - totalTargetMW / totalTargetEpsilon / targetProteinCount
  const formatEncodedProteinValue = (value: any, prop: string) => {
    if (value == null) return "";
    if (prop === 'molecularWeightDa' || prop === 'cleavedMolecularWeightDa') return `${Math.round(Number(value))} Da`;
    if (prop === 'molarExtinctionCoeff' || prop === 'cleavedMolarExtinctionCoeff') return `${Math.round(Number(value))} M⁻¹cm⁻¹`;
    if (prop === 'sequenceLength' || prop === 'cleavedSequenceLength') return `${Number(value)} aa`;
    return String(value);
  };

  const encodedProteinsAny = (meta as any)?.encodedProteins;
  if (Array.isArray(encodedProteinsAny)) {
    const arrayMatch = field.match(/^encodedProteins\[(\d+)\]\.(.+)$/);
    if (arrayMatch) {
      const idx = Number(arrayMatch[1]);
      const propPath = arrayMatch[2];
      const protein = encodedProteinsAny[idx];
      if (!protein) return "";
      const value = propPath.split('.').reduce((acc: any, key: string) => (acc != null ? acc[key] : undefined), protein);
      const leafProp = propPath.split('.').slice(-1)[0] ?? propPath;
      return formatEncodedProteinValue(value, leafProp);
    }

    const nameMatch = field.match(/^encodedProteins\.([^.]+)\.(.+)$/);
    if (nameMatch) {
      const name = nameMatch[1];
      const propPath = nameMatch[2];
      const protein = encodedProteinsAny.find((p: any) => p?.name === name);
      if (!protein) return "";
      const value = propPath.split('.').reduce((acc: any, key: string) => (acc != null ? acc[key] : undefined), protein);
      const leafProp = propPath.split('.').slice(-1)[0] ?? propPath;
      return formatEncodedProteinValue(value, leafProp);
    }

    if (field === 'targetProteinCount') {
      return String(encodedProteinsAny.filter((p: any) => p?.isTarget).length);
    }

    if (field === 'totalTargetMW') {
      const total = encodedProteinsAny
        .filter((p: any) => p?.isTarget)
        .reduce((sum: number, p: any) => sum + (Number(p?.molecularWeightDa) || 0), 0);
      return `${Math.round(total)} Da`;
    }

    if (field === 'totalTargetEpsilon') {
      const total = encodedProteinsAny
        .filter((p: any) => p?.isTarget)
        .reduce((sum: number, p: any) => sum + (Number(p?.molarExtinctionCoeff) || 0), 0);
      return `${Math.round(total)} M⁻¹cm⁻¹`;
    }
  }

  switch (field) {
    case "name":
      return row.name;
    case "kind":
      return row.kind;
    case "description":
      return row.description ?? "";
    case "concentrationNgUl":
      return meta?.concentrationNgUl != null ? `${meta.concentrationNgUl} ng/uL` : "";
    case "concentrationMgMl":
      return meta?.concentrationMgMl != null ? `${meta.concentrationMgMl} mg/mL` : "";
    case "concentrationUm":
      return meta?.concentrationUm != null ? `${meta.concentrationUm} uM` : "";
    case "sampleConcentrationUm":
      return meta?.sampleConcentrationUm != null ? `${meta.sampleConcentrationUm} uM` : "";
    case "molecularWeightDa":
      return meta?.molecularWeightDa != null ? `${meta.molecularWeightDa} Da` : "";
    case "molarExtinctionCoeff":
      return meta?.molarExtinctionCoeff != null ? `${meta.molarExtinctionCoeff} M-1 cm-1` : "";
    case "aliquotSizeUl":
      return meta?.aliquotSizeUl != null ? `${meta.aliquotSizeUl} uL` : "";
    case "appliedVolumeUl":
      return meta?.appliedVolumeUl != null ? `${meta.appliedVolumeUl} uL` : "";
    case "blotTimeS":
      return meta?.blotTimeS != null ? `${meta.blotTimeS} s` : "";
    case "humidityPercent":
      return meta?.humidityPercent != null ? `${meta.humidityPercent} %` : "";
    case "temperatureC":
      return meta?.temperatureC != null ? `${meta.temperatureC} C` : "";
    case "pixelSizeA":
      return meta?.pixelSizeA != null ? `${meta.pixelSizeA} A` : "";
    case "doseEPerA2":
      return meta?.doseEPerA2 != null ? `${meta.doseEPerA2} e-/A^2` : "";
    case "sequenced":
      return meta?.sequenced ? "Yes" : "No";
    case "available":
      return meta?.available ? "Yes" : "No";
    case "proteinRefId": {
      const linkedId = meta?.proteinRefId;
      if (!linkedId) return "";
      const linked = await db.get<any>(
        "SELECT name, metadata_json FROM registry_items WHERE id = ?",
        linkedId
      );
      return linked?.name ? linked.name : `#${linkedId}`;
    }
    case "plasmidRefId": {
      const linkedId = meta?.plasmidRefId;
      if (!linkedId) return "";
      const linked = await db.get<any>(
        "SELECT name, metadata_json FROM registry_items WHERE id = ?",
        linkedId
      );
      if (!linked) return `#${linkedId}`;
      const linkedMeta = linked.metadata_json ? safeParseJson(linked.metadata_json) : {};
      return linkedMeta?.plasmidId ? `${linked.name} (${linkedMeta.plasmidId})` : linked.name;
    }
    case "sampleRefId": {
      const linkedId = meta?.sampleRefId;
      if (!linkedId) return "";
      const linked = await db.get<any>(
        "SELECT name FROM registry_items WHERE id = ?",
        linkedId
      );
      if (!linked) return `#${linkedId}`;
      return linked.name;
    }
    default:
      return meta?.[field] != null ? String(meta[field]) : "";
  }
}

async function renderTemplateHtml(
  db: Awaited<ReturnType<typeof getDb>>,
  html: string,
  variables: Record<
    string,
    string | number | boolean | { registryId: number; field: string }
  >
) {
  const pattern = /\{\{\s*([^}]+?)\s*\}\}/g;
  const matches = Array.from(html.matchAll(pattern));
  if (matches.length === 0) return html;
  let output = html;
  for (const match of matches) {
    const raw = match[0];
    const key = match[1]?.trim() ?? "";
    let resolved = "";
    const registryMatch = key.match(/^registry:(\d+):(.+)$/);
    if (registryMatch) {
      resolved = await resolveRegistryFieldValue(db, Number(registryMatch[1]), registryMatch[2]);
    } else if (Object.prototype.hasOwnProperty.call(variables, key)) {
      const value = variables[key];
      if (typeof value === "object" && value && "registryId" in value && "field" in value) {
        resolved = await resolveRegistryFieldValue(db, value.registryId, value.field);
      } else if (value != null) {
        resolved = String(value);
      }
    }
    output = output.replace(raw, resolved);
  }
  return output;
}

type TemplateRenderVariables = Record<
  string,
  string | number | boolean | { registryId: number; field: string }
>;

function coerceTemplateValueToScalar(value: unknown): string | number | boolean | null {
  if (value == null) return null;
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "object" && value && "registryId" in value) {
    const registryId = Number((value as any).registryId);
    return Number.isFinite(registryId) ? registryId : null;
  }
  try {
    return JSON.stringify(value);
  } catch {
    return null;
  }
}

function resolveRegistryIdFromTemplateValue(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  if (typeof value === "object" && value && "registryId" in value) {
    const registryId = Number((value as any).registryId);
    return Number.isFinite(registryId) ? registryId : null;
  }
  return null;
}

function splitDirectivePairs(raw: string): string[] {
  const pairs: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (!ch) continue;

    if (quote) {
      if (ch === "\\" && i + 1 < raw.length) {
        current += ch + raw[i + 1];
        i += 1;
        continue;
      }
      if (ch === quote) {
        quote = null;
        current += ch;
        continue;
      }
      current += ch;
      continue;
    }

    if (ch === '"' || ch === "'") {
      quote = ch;
      current += ch;
      continue;
    }

    if (ch === ",") {
      const trimmed = current.trim();
      if (trimmed) pairs.push(trimmed);
      current = "";
      continue;
    }

    current += ch;
  }
  const trimmed = current.trim();
  if (trimmed) pairs.push(trimmed);
  return pairs;
}

function parseDirectiveValue(raw: string, variables: TemplateRenderVariables): unknown {
  const trimmed = raw.trim();
  if (!trimmed) return "";

  const quoted =
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"));
  if (quoted) {
    const inner = trimmed.slice(1, -1);
    return inner.replace(/\\([\\"'])/g, "$1");
  }

  if (trimmed === "true") return true;
  if (trimmed === "false") return false;
  if (trimmed === "null") return null;

  const maybeNum = Number(trimmed);
  if (Number.isFinite(maybeNum) && trimmed !== "") return maybeNum;

  if (Object.prototype.hasOwnProperty.call(variables, trimmed)) {
    return variables[trimmed];
  }

  return trimmed;
}

function parseWidgetDirectiveParams(paramsRaw: string, variables: TemplateRenderVariables) {
  const params: Record<string, unknown> = {};
  splitDirectivePairs(paramsRaw)
    .map((pair) => pair.trim())
    .filter(Boolean)
    .forEach((pair) => {
      const idx = pair.indexOf("=");
      if (idx === -1) {
        params[pair] = true;
        return;
      }
      const key = pair.slice(0, idx).trim();
      const valueRaw = pair.slice(idx + 1).trim();
      params[key] = parseDirectiveValue(valueRaw, variables);
    });
  return params;
}

function parseWidgetDirectives(html: string, variables: TemplateRenderVariables) {
  const pattern = /\{\{\s*widget:([a-zA-Z0-9_]+)(?:\s*\|\s*([\s\S]*?))?\s*\}\}/g;
  const widgets: WidgetInput[] = [];

  const replaced = html.replace(pattern, (_match, typeRaw, paramsRaw) => {
    const id = widgets.length;
    const widget: WidgetInput = {
      id,
      type: String(typeRaw),
      measurements: {}
    };

    const params = typeof paramsRaw === "string" && paramsRaw.trim()
      ? parseWidgetDirectiveParams(paramsRaw, variables)
      : {};

    for (const [key, value] of Object.entries(params)) {
      if (key === "key") {
        const scalar = coerceTemplateValueToScalar(value);
        if (typeof scalar === "string" && scalar.trim()) widget.key = scalar.trim();
        continue;
      }

      if (key === "sourceVar") {
        const scalar = coerceTemplateValueToScalar(value);
        if (typeof scalar === "string" && scalar.trim()) {
          const resolved = resolveRegistryIdFromTemplateValue(variables[scalar.trim()]);
          if (resolved != null) {
            widget.source = { ...(widget.source ?? {}), registryId: resolved } as any;
          }
        } else {
          const resolved = resolveRegistryIdFromTemplateValue(value);
          if (resolved != null) {
            widget.source = { ...(widget.source ?? {}), registryId: resolved } as any;
          }
        }
        continue;
      }

      if (key.startsWith("source.")) {
        const prop = key.slice("source.".length);
        widget.source = { ...(widget.source ?? {}) } as any;
        if (prop === "registryId") {
          const resolved = resolveRegistryIdFromTemplateValue(value);
          if (resolved != null) (widget.source as any)[prop] = resolved;
        } else {
          (widget.source as any)[prop] = value as any;
        }
        continue;
      }

      if (key.startsWith("measurements.")) {
        const prop = key.slice("measurements.".length);
        (widget.measurements as any)[prop] = coerceTemplateValueToScalar(value);
        continue;
      }

      (widget.measurements as any)[key] = coerceTemplateValueToScalar(value);
    }

    widgets.push(widget);
    return `<div data-widget="${id}"></div>`;
  });

  return { html: replaced, widgets };
}

function extractWidgetsFromHtml(contentHtml: string): WidgetInput[] {
  if (!contentHtml || !contentHtml.includes("data-widget-json")) return [];

  const tagPattern = /<div\b[^>]*\bdata-widget-json=(["'])([\s\S]*?)\1[^>]*>/gi;
  const extracted = new Map<number, WidgetInput>();
  let match: RegExpExecArray | null;
  while ((match = tagPattern.exec(contentHtml)) != null) {
    const tag = match[0];
    const encoded = match[2] ?? "";
    if (!encoded) continue;
    try {
      const decodedJson = Buffer.from(encoded, "base64").toString("utf8");
      const parsed = safeParseJson(decodedJson);
      if (!parsed || typeof parsed !== "object") continue;

      const tagIdMatch = tag.match(/\bdata-widget=(["'])(\d+)\1/i);
      const decodedId = Number((parsed as any).id);
      const tagId = tagIdMatch ? Number(tagIdMatch[2]) : NaN;
      const fallbackId = Number.isFinite(tagId) ? tagId : Number.isFinite(decodedId) ? decodedId : NaN;
      if (!Number.isFinite(fallbackId)) continue;

      const normalized = widgetInputSchema.safeParse({
        ...(parsed as Record<string, unknown>),
        id: Math.round(fallbackId)
      });
      if (!normalized.success) continue;
      extracted.set(normalized.data.id ?? Math.round(fallbackId), normalized.data);
    } catch {
      // Ignore malformed widget payloads in HTML.
    }
  }
  return Array.from(extracted.values()).sort((left, right) => (left.id ?? 0) - (right.id ?? 0));
}

function resolveWidgetsForPersistence(contentHtml: string, widgets: WidgetInput[] | undefined): WidgetInput[] {
  const fromPayload = Array.isArray(widgets) ? widgets : [];
  if (fromPayload.length > 0) return fromPayload;
  const fromHtml = extractWidgetsFromHtml(contentHtml);
  return fromHtml.length > 0 ? fromHtml : fromPayload;
}

async function renderTemplateWithWidgets(
  db: Awaited<ReturnType<typeof getDb>>,
  html: string,
  variables: TemplateRenderVariables
) {
  const parsed = parseWidgetDirectives(html, variables);
  const renderedHtml = await renderTemplateHtml(db, parsed.html, variables);
  return { renderedHtml, widgets: parsed.widgets };
}

async function logAudit(
  db: Awaited<ReturnType<typeof getDb>>,
  user: AuthUser,
  action: string,
  entityType: string,
  entityId: number | null,
  details?: Record<string, unknown>
) {
  const now = new Date().toISOString();
  const payload = details ? JSON.stringify(details) : null;
  await db.run(
    "INSERT INTO audit_logs (action, entity_type, entity_id, details_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    action,
    entityType,
    entityId ?? null,
    payload,
    user.id,
    now
  );
}

const entrySchema = z.object({
  title: z.string().min(1),
  project: z.string().optional().nullable(),
  tags: z.array(z.string()).optional().default([]),
  contentHtml: z.string().min(1),
  metadata: z.record(z.unknown()).optional(),
  registryLinks: z
    .array(
      z.object({
        registryId: z.number().int().positive(),
        linkType: z.enum(["uses", "produces"]),
        details: z.record(z.unknown()).optional()
      })
    )
    .optional(),
  widgets: z.array(widgetInputSchema).optional(),
  agentId: z.string().optional().nullable()
});

const entryAppendSchema = z.object({
  appendHtml: z.string().min(1),
  agentId: z.string().optional().nullable()
});

const entryImportJobRequestSchema = z.object({
  project: z.string().trim().optional().nullable(),
  includeImages: z.boolean().optional().default(true),
  includeOriginalPdfAttachment: z.boolean().optional().default(true),
  runOcrFallback: z.boolean().optional().default(true)
});

const entryRegistryLinkPayloadSchema = z.object({
  registryId: z.number().int().positive(),
  linkType: z.enum(["uses", "produces"]),
  details: z.record(z.unknown()).optional()
});

const entryRestoreSchema = z.object({
  versionId: z.number().int().positive()
});

const notebookFolderCreateSchema = z.object({
  name: z.string().min(1),
  parentPath: z.string().optional()
});

const notebookFolderUpdateSchema = z
  .object({
    path: z.string().min(1),
    newName: z.string().min(1).optional(),
    newParentPath: z.string().min(1).optional()
  })
  .refine((value) => Boolean(value.newName || value.newParentPath), {
    message: "Provide newName or newParentPath."
  });

const notebookFolderDeleteSchema = z.object({
  path: z.string().min(1)
});

const registryTablePreferencesSchema = z.object({
  preferences: z.record(
    z.object({
      order: z.array(z.string()).default([]),
      hidden: z.array(z.string()).default([]),
      widths: z.record(z.number().finite().min(40).max(2000)).default({})
    })
  )
});

const entryMoveSchema = z.object({
  project: z.string().min(1)
});

const shareSchema = z.object({
  userEmail: z.string().email(),
  permission: z.enum(["read", "write"])
});

const registryShareSchema = z.object({
  userId: z.number().int().positive()
});

const paperCreateSchema = z.object({
  title: z.string().min(1),
  authors: z.array(z.string().min(1)).optional().default([]),
  journal: z.string().optional().nullable(),
  year: z.number().int().min(1500).max(3000).optional().nullable(),
  doi: z.string().optional().nullable(),
  url: z.string().url().optional().nullable(),
  pdfUrl: z.string().url().optional().nullable(),
  abstract: z.string().optional().nullable(),
  source: z.string().optional().nullable(),
  externalId: z.string().optional().nullable(),
  registryId: z.number().int().positive().optional(),
  notes: z.string().optional().nullable()
});

const paperLinkSchema = z.object({
  paperId: z.number().int().positive(),
  notes: z.string().optional().nullable()
});

const paperImportLinkSchema = z.object({
  url: z.string().url().optional(),
  doi: z.string().optional(),
  registryId: z.number().int().positive().optional(),
  notes: z.string().optional().nullable()
});

const registryPaperResolveSchema = z.object({
  url: z.string().url().optional(),
  doi: z.string().optional()
});

const zoteroImportSchema = z.object({
  libraryType: z.enum(["users", "groups"]).optional().default("users"),
  libraryId: z.string().min(1),
  apiKey: z.string().min(1),
  collectionKey: z.string().optional(),
  query: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional().default(25),
  registryId: z.number().int().positive().optional(),
  notes: z.string().optional().nullable()
});

const mendeleyImportSchema = z.object({
  accessToken: z.string().min(1),
  query: z.string().optional(),
  limit: z.number().int().min(1).max(100).optional().default(25),
  registryId: z.number().int().positive().optional(),
  notes: z.string().optional().nullable()
});

const templateSchema = z.object({
  name: z.string().min(1),
  project: z.string().optional().nullable(),
  contentHtml: z.string().min(1)
});

const templateRenderSchema = z.object({
  variables: z
    .record(
      z.union([
        z.string(),
        z.number(),
        z.boolean(),
        z.object({
          registryId: z.number().int().positive(),
          field: z.string().min(1)
        })
      ])
    )
    .optional()
    .default({})
});

const chatMessageSchema = z.object({
  role: z.enum(["user", "assistant", "system"]),
  content: z.string().min(1)
});

const chatRequestSchema = z.object({
  messages: z.array(chatMessageSchema).min(1),
  conversationId: z.coerce.number().int().positive().optional()
});

type ChatMessage = z.infer<typeof chatMessageSchema>;
type PersistedChatMessage = {
  role: "user" | "assistant";
  content: string;
  ui?: ChatMessageUi | null;
};

const chatHistoryQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(500).optional().default(200),
  conversationId: z.coerce.number().int().positive().optional()
});

const chatConversationCreateSchema = z.object({
  title: z.string().trim().max(120).optional()
});

const chatConversationUpdateSchema = z.object({
  title: z.string().trim().min(1).max(120)
});

const chatConversationActionSchema = z.object({
  conversationId: z.coerce.number().int().positive().optional()
});

const agentSharedSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  relativePath: z.string().optional(),
  contentMd: z.string().optional(),
  source: z.string().optional().nullable(),
  version: z.string().optional().nullable(),
  enabled: z.boolean().optional()
});

const agentSkillOverrideSchema = z.object({
  skillName: z.string().min(1),
  enabled: z.boolean()
});

const agentUserSkillSchema = z.object({
  name: z.string().min(1),
  description: z.string().min(1),
  relativePath: z.string().optional(),
  contentMd: z.string().optional()
});

const agentSkillShareRequestSchema = z.object({
  name: z.string().min(1),
  relativePath: z.string().optional(),
  note: z.string().max(2000).optional()
});

const agentSkillReviewDecisionSchema = z.object({
  note: z.string().max(2000).optional()
});

const agentSkillRestoreSchema = z.object({
  versionId: z.number().int().positive()
});

const agentFilePathSchema = z.object({
  path: z.string().optional().default("")
});

const agentFileWriteSchema = z.object({
  path: z.string().min(1),
  content: z.string()
});

const agentFileUploadSchema = z.object({
  path: z.string().optional().default("")
});

const agentFileMkdirSchema = z.object({
  path: z.string().min(1)
});

function getWorkspaceFileMimeType(filePath: string) {
  const extension = path.extname(filePath).toLowerCase();
  switch (extension) {
    case ".csv":
      return "text/csv; charset=utf-8";
    case ".gif":
      return "image/gif";
    case ".jpeg":
    case ".jpg":
      return "image/jpeg";
    case ".json":
      return "application/json; charset=utf-8";
    case ".md":
      return "text/markdown; charset=utf-8";
    case ".pdf":
      return "application/pdf";
    case ".png":
      return "image/png";
    case ".svg":
      return "image/svg+xml";
    case ".tsv":
      return "text/tab-separated-values; charset=utf-8";
    case ".txt":
      return "text/plain; charset=utf-8";
    case ".webp":
      return "image/webp";
    default:
      return "application/octet-stream";
  }
}

const agentCapabilityInstallSchema = z.object({
  capabilityName: z.string().min(1)
});

const agentExecJobCreateSchema = z.object({
  capabilityName: z.string().min(1),
  argv: z.array(z.string().min(1).max(2000)).min(1).max(64),
  workingDirectory: z.string().optional(),
  timeoutMs: z.coerce.number().int().min(1000).max(120000).optional()
});

const agentExecJobListSchema = z.object({
  limit: z.coerce.number().int().min(1).max(100).optional().default(20)
});

const agentWebFetchSchema = z.object({
  url: z.string().url()
});

const registryUniProtBackfillSchema = z.object({
  limit: z.coerce.number().int().min(1).max(5000).optional().default(500),
  ownerOnly: z.boolean().optional().default(false),
  dryRun: z.boolean().optional().default(false)
});

function parsePositiveInteger(value: string | undefined, fallback: number) {
  const parsed = Number.parseInt((value ?? "").trim(), 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return parsed;
}

const CHAT_SYSTEM_PROMPT = [
  "You are BenchOS, the lab assistant inside LabBook.",
  "You can help with LabBook entries, Lab Calendar experiments, and general questions.",
  "You MAY NOT modify this application's code, files, configuration, or server state outside LabBook/Calendar data.",
  "You MAY NOT take any action that changes the computer or website itself; only update LabBook entries or Lab Calendar data via the provided tools.",
  "If a user asks to change the app itself, explain that you cannot edit code and ask them to contact the developer.",
  "All write actions must be proposed first and only performed after explicit confirmation.",
  "When creating or editing entries, output clean HTML (use <p>, <ul>, <li>, <h2>).",
  "Be concise and ask clarifying questions when details are missing.",
  "Only suggest clickable follow-up buttons when you can name 2-5 concrete next replies.",
  "When you do, append exactly one hidden HTML comment in this format: <!-- LABBOOK_UI: {\"actions\":[{\"id\":\"short-id\",\"label\":\"Button label\",\"value\":\"Exact reply text\",\"variant\":\"primary\"}]} -->",
  "Do not use yes/no buttons unless the user is making a true binary approval decision.",
  "Do not emit any LABBOOK_UI comment for open-ended questions."
].join(" ");

const OPENAI_API_URL = "https://api.openai.com/v1/responses";
const OPENAI_DEFAULT_MODEL = process.env.OPENAI_MODEL ?? "gpt-5.4";
const CHAT_BACKEND = (process.env.LABBOOK_CHAT_BACKEND ?? "pi-agent").trim().toLowerCase();
const CHAT_CONTEXT_CHAR_BUDGET = parsePositiveInteger(process.env.LABBOOK_CHAT_CONTEXT_CHAR_BUDGET, 120000);
const WRITE_TOOL_NAMES = new Set([
  "labbook_create_entry",
  "labbook_update_entry",
  "labbook_append_entry",
  "calendar_create_experiment",
  "calendar_update_experiment",
  "calendar_delete_experiment",
  "calendar_sync_pull",
  "calendar_sync_push"
]);

type PendingAction = {
  id: string;
  responseId: string | null;
  toolCalls: ReturnType<typeof extractFunctionCalls>;
  createdAt: string;
  conversationId: number | null;
};

const pendingActions = new Map<string, PendingAction>();

function getPendingActionKey(userId: number, conversationId?: number | null) {
  return `${userId}:${Number.isInteger(conversationId) ? Number(conversationId) : "default"}`;
}

const toolDefinitions = [
  { type: "web_search" },
  {
    type: "function",
    name: "labbook_list_entries",
    description: "List LabBook entries with optional filters.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {
        q: { type: "string" },
        project: { type: "string" },
        tag: { type: "string", description: "Comma-separated tag filter." },
        from: { type: "string", description: "Start date (YYYY-MM-DD)." },
        to: { type: "string", description: "End date (YYYY-MM-DD)." },
        limit: { type: "integer", minimum: 1, maximum: 50 }
      }
    }
  },
  {
    type: "function",
    name: "labbook_get_entry",
    description: "Get a LabBook entry by id.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: { type: "integer", minimum: 1 }
      }
    }
  },
  {
    type: "function",
    name: "labbook_create_entry",
    description: "Create a new LabBook entry.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["title", "contentHtml"],
      properties: {
        title: { type: "string" },
        contentHtml: { type: "string", description: "HTML content for the entry." },
        project: { type: "string" },
        tags: { type: "array", items: { type: "string" } }
      }
    }
  },
  {
    type: "function",
    name: "labbook_update_entry",
    description: "Replace a LabBook entry by id.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["id", "title", "contentHtml"],
      properties: {
        id: { type: "integer", minimum: 1 },
        title: { type: "string" },
        contentHtml: { type: "string", description: "HTML content for the entry." },
        project: { type: "string" },
        tags: { type: "array", items: { type: "string" } }
      }
    }
  },
  {
    type: "function",
    name: "labbook_append_entry",
    description: "Append HTML to an existing LabBook entry by id.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["id", "appendHtml"],
      properties: {
        id: { type: "integer", minimum: 1 },
        appendHtml: { type: "string", description: "HTML to append to the entry." }
      }
    }
  },
  {
    type: "function",
    name: "calendar_list_experiments",
    description: "List Lab Calendar experiments.",
    parameters: {
      type: "object",
      additionalProperties: false,
      properties: {}
    }
  },
  {
    type: "function",
    name: "calendar_create_experiment",
    description: "Create a Lab Calendar experiment.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["experiment"],
      properties: {
        experiment: {
          type: "object",
          additionalProperties: true,
          properties: {
            title: { type: "string" },
            status: { type: "string" },
            project: { type: "string" },
            startDate: { type: "string" },
            endDate: { type: "string" },
            timeline: { type: "array", items: { type: "object" } }
          }
        }
      }
    }
  },
  {
    type: "function",
    name: "calendar_update_experiment",
    description: "Update a Lab Calendar experiment by id.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["id", "experiment"],
      properties: {
        id: { type: "string" },
        experiment: { type: "object", additionalProperties: true }
      }
    }
  },
  {
    type: "function",
    name: "calendar_delete_experiment",
    description: "Delete a Lab Calendar experiment by id.",
    parameters: {
      type: "object",
      additionalProperties: false,
      required: ["id"],
      properties: {
        id: { type: "string" }
      }
    }
  },
  {
    type: "function",
    name: "calendar_sync_pull",
    description: "Sync Lab Calendar from LabBook.",
    parameters: { type: "object", additionalProperties: false, properties: {} }
  },
  {
    type: "function",
    name: "calendar_sync_push",
    description: "Sync Lab Calendar to LabBook.",
    parameters: { type: "object", additionalProperties: false, properties: {} }
  }
];

function getFetch() {
  const fetcher = (globalThis as any).fetch as undefined | ((input: any, init?: any) => Promise<any>);
  if (!fetcher) {
    throw new Error("Fetch API not available in this runtime.");
  }
  return fetcher;
}

async function fetchJson(url: string, options: { method?: string; headers?: Record<string, string>; body?: string }) {
  const fetcher = getFetch();
  const response = await fetcher(url, options);
  const text = await response.text();
  if (!response.ok) {
    throw new Error(text || `Request failed (${response.status})`);
  }
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function extractAssistantText(response: any) {
  if (typeof response?.output_text === "string") {
    return response.output_text.trim();
  }
  const output = Array.isArray(response?.output) ? response.output : [];
  const chunks: string[] = [];
  for (const item of output) {
    if (item?.type === "message" && item.role === "assistant" && Array.isArray(item.content)) {
      for (const part of item.content) {
        if (part?.type === "output_text" && typeof part.text === "string") {
          chunks.push(part.text);
        }
      }
    }
  }
  return chunks.join("").trim();
}

type OpenAIFunctionCall = {
  callId: string;
  name: string;
  arguments?: string;
};

function extractFunctionCalls(response: any) {
  const output: unknown[] = Array.isArray(response?.output) ? response.output : [];
  return output
    .filter((item): item is Record<string, unknown> => {
      if (!item || typeof item !== "object") return false;
      const candidate = item as Record<string, unknown>;
      return (
        candidate.type === "function_call" &&
        typeof candidate.name === "string" &&
        candidate.name.length > 0
      );
    })
    .map((item): OpenAIFunctionCall => ({
      callId:
        typeof item.call_id === "string"
          ? item.call_id
          : typeof item.id === "string" || typeof item.id === "number"
            ? String(item.id)
            : "",
      name: item.name as string,
      arguments: typeof item.arguments === "string" ? item.arguments : undefined
    }))
    .filter((item) => item.callId.length > 0);
}

type EntryListFilters = {
  q?: string;
  project?: string;
  tag?: string;
  from?: string;
  to?: string;
  limit?: number;
};

async function listEntriesForUser(db: Db, user: AuthUser, filters: EntryListFilters) {
  const activeFilters: string[] = [];
  const params: Array<string | number> = [];
  const query = filters.q?.trim() ?? "";
  const project = filters.project?.trim() ?? "";
  const tag = filters.tag?.trim() ?? "";
  const from = filters.from?.trim() ?? "";
  const to = filters.to?.trim() ?? "";
  const limit = Math.min(Math.max(filters.limit ?? 20, 1), 50);

  const baseSelect =
    user.role === "admin"
      ? `SELECT entries.* FROM entries`
      : `SELECT DISTINCT entries.*, entry_shares.permission AS share_permission
         FROM entries
         LEFT JOIN entry_shares ON entry_shares.entry_id = entries.id AND entry_shares.user_id = ?`;

  if (user.role !== "admin") {
    params.push(user.id);
    activeFilters.push(
      "(entries.created_by = ? OR entry_shares.user_id = ? OR LOWER(entries.project) = ? OR LOWER(entries.project) LIKE ?)"
    );
    params.push(
      user.id,
      user.id,
      NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase(),
      `${NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase()}/%`
    );
  }

  if (query) {
    const like = `%${query}%`;
    activeFilters.push("(entries.title LIKE ? OR entries.content_html LIKE ? OR entries.tags LIKE ? OR entries.project LIKE ?)");
    params.push(like, like, like, like);
  }
  if (project) {
    activeFilters.push("entries.project LIKE ?");
    params.push(`%${project}%`);
  }
  if (tag) {
    tag
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean)
      .forEach((value) => {
        activeFilters.push("entries.tags LIKE ?");
        params.push(`%${value}%`);
      });
  }

  const parseDate = (value: string, endOfDay: boolean) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    if (endOfDay) {
      date.setHours(23, 59, 59, 999);
    } else {
      date.setHours(0, 0, 0, 0);
    }
    return date.toISOString();
  };
  if (from) {
    const fromIso = parseDate(from, false);
    if (fromIso) {
      activeFilters.push("entries.updated_at >= ?");
      params.push(fromIso);
    }
  }
  if (to) {
    const toIso = parseDate(to, true);
    if (toIso) {
      activeFilters.push("entries.updated_at <= ?");
      params.push(toIso);
    }
  }

  const whereClause = activeFilters.length ? `WHERE ${activeFilters.join(" AND ")}` : "";
  const rows = await db.all<any[]>(
    `${baseSelect} ${whereClause} ORDER BY entries.updated_at DESC LIMIT ?`,
    ...params,
    limit
  );

  return rows.map((row) => ({
    id: row.id,
    title: row.title,
    project: row.project,
    tags: row.tags ? row.tags.split(",").filter(Boolean) : [],
    updatedAt: row.updated_at
  }));
}

async function getEntryForUser(db: Db, user: AuthUser, id: number) {
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) throw new Error("Entry not found.");
  if (!canReadEntry(access)) throw new Error("Forbidden.");
  const row = await db.get<any>(
    `SELECT entries.*, creator.email AS created_by_email, updater.email AS updated_by_email
     FROM entries
     LEFT JOIN users creator ON creator.id = entries.created_by_user_id
     LEFT JOIN users updater ON updater.id = entries.updated_by_user_id
     WHERE entries.id = ?`,
    id
  );
  if (!row) throw new Error("Entry not found.");
  return {
    id: row.id,
    title: row.title,
    project: row.project,
    tags: row.tags ? row.tags.split(",").filter(Boolean) : [],
    contentHtml: row.content_html,
    updatedAt: row.updated_at
  };
}

async function createEntryForUser(db: Db, user: AuthUser, payload: any) {
  const parsed = entrySchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("Invalid entry payload.");
  }
  const now = new Date().toISOString();
  const tags = parsed.data.tags?.join(",") ?? "";
  const metadata = parsed.data.metadata ?? {};
  const metadataJson = JSON.stringify(metadata);
  const agentId = parsed.data.agentId ?? "benchaid-chat";
  const registryLinks = parsed.data.registryLinks ?? [];
  const nextUsageByRegistry = buildAliquotUsageByRegistry(registryLinks);
  const widgetsInput = resolveWidgetsForPersistence(parsed.data.contentHtml, parsed.data.widgets);
  const nonOwnedRegistryIds = await findNonOwnedRegistryIds(db, user.id, registryLinks);
  if (nonOwnedRegistryIds.length > 0) {
    throw new Error("Registry links can only reference your own registry items.");
  }
  const populatedWidgets = await autoPopulateWidgets(widgetsInput, registryLinks, db);
  let computedWidgets: unknown[] = [];
  try {
    computedWidgets = await computeWidgets(db, populatedWidgets);
  } catch {
    computedWidgets = [];
  }
  const widgetsJson = JSON.stringify(computedWidgets);
  const normalizedProject = await normalizeProjectPathForOwner(
    db,
    user.id,
    parsed.data.project,
    user.name,
    user.id
  );
  await ensureNotebookFolderPath(db, user.id, normalizedProject, user.id);
  let id = 0;
  await db.run("BEGIN");
  try {
    const result = await db.run(
      "INSERT INTO entries (title, project, tags, content_html, widgets_json, metadata_json, created_by, created_by_user_id, created_by_agent, updated_by_user_id, updated_by_agent, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      user.id,
      agentId,
      user.id,
      agentId,
      now,
      now
    );
    id = Number(result.lastID);
    await db.run(
      "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      now
    );
    if (registryLinks.length > 0) {
      for (const link of registryLinks) {
        const detailsJson = JSON.stringify(normalizeRegistryLinkDetails(link.details));
        await db.run(
          `INSERT INTO entry_registry_links (entry_id, registry_id, link_type, details_json, created_at, created_by_user_id, created_by_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(entry_id, registry_id, link_type) DO UPDATE SET
             details_json = excluded.details_json,
             created_at = excluded.created_at,
             created_by_user_id = excluded.created_by_user_id,
             created_by_agent = excluded.created_by_agent`,
          id,
          link.registryId,
          link.linkType,
          detailsJson,
          now,
          user.id,
          agentId
        );
      }
    }
    if (nextUsageByRegistry.size > 0) {
      await applyAliquotUsageDelta(db, user, id, new Map<number, number>(), nextUsageByRegistry, now);
    }
    await logAudit(db, user, "entry.created", "entry", id, {
      title: parsed.data.title,
      project: normalizedProject,
      agentId
    });
    await db.run("COMMIT");
  } catch (error) {
    try {
      await db.run("ROLLBACK");
    } catch {
      // no-op
    }
    throw error;
  }
  return { id, title: parsed.data.title };
}

async function updateEntryForUser(db: Db, user: AuthUser, id: number, payload: any) {
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) throw new Error("Entry not found.");
  if (!canWriteEntry(access)) throw new Error("Forbidden.");
  if (access.isLocked) throw new Error("Entry is locked.");
  const parsed = entrySchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("Invalid entry payload.");
  }
  const now = new Date().toISOString();
  const tags = parsed.data.tags?.join(",") ?? "";
  const existingRow = await db.get<{ metadata_json: string | null; widgets_json: string | null }>(
    "SELECT metadata_json, widgets_json FROM entries WHERE id = ?",
    id
  );
  const metadata =
    parsed.data.metadata !== undefined
      ? parsed.data.metadata
      : existingRow?.metadata_json
        ? safeParseJson(existingRow.metadata_json)
        : {};
  const metadataJson = JSON.stringify(metadata ?? {});

  const registryLinks = parsed.data.registryLinks ?? [];
  const nonOwnedRegistryIds = await findNonOwnedRegistryIds(db, user.id, registryLinks);
  if (nonOwnedRegistryIds.length > 0) {
    throw new Error("Registry links can only reference your own registry items.");
  }
  let previousUsageByRegistry = new Map<number, number>();
  let nextUsageByRegistry = new Map<number, number>();
  if (parsed.data.registryLinks !== undefined) {
    previousUsageByRegistry = await fetchEntryAliquotUsageByRegistry(db, id);
    nextUsageByRegistry = buildAliquotUsageByRegistry(registryLinks);
  }
  let computedWidgets: unknown[] = [];
  const widgetsInput = resolveWidgetsForPersistence(parsed.data.contentHtml, parsed.data.widgets);
  if (parsed.data.widgets !== undefined || widgetsInput.length > 0) {
    const populatedWidgets = await autoPopulateWidgets(widgetsInput, registryLinks, db);
    try {
      computedWidgets = await computeWidgets(db, populatedWidgets);
    } catch {
      computedWidgets = [];
    }
  } else {
    computedWidgets = parseWidgetsJson(existingRow?.widgets_json);
  }
  const widgetsJson = JSON.stringify(computedWidgets);
  const agentId = parsed.data.agentId ?? "benchaid-chat";
  const ownerUserId = (await getEntryOwnerUserId(db, id)) ?? user.id;
  const ownerName =
    (
      await db.get<{ name: string }>("SELECT name FROM users WHERE id = ?", ownerUserId)
    )?.name ?? user.name;
  const normalizedProject = await normalizeProjectPathForOwner(
    db,
    ownerUserId,
    parsed.data.project,
    ownerName,
    user.id
  );
  await ensureNotebookFolderPath(db, ownerUserId, normalizedProject, user.id);
  await db.run("BEGIN");
  try {
    await db.run(
      "UPDATE entries SET title = ?, project = ?, tags = ?, content_html = ?, widgets_json = ?, metadata_json = ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      agentId,
      now,
      id
    );
    await db.run(
      "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      now
    );
    if (parsed.data.registryLinks !== undefined) {
      await db.run("DELETE FROM entry_registry_links WHERE entry_id = ?", id);
      for (const link of parsed.data.registryLinks) {
        const detailsJson = JSON.stringify(normalizeRegistryLinkDetails(link.details));
        await db.run(
          `INSERT INTO entry_registry_links (entry_id, registry_id, link_type, details_json, created_at, created_by_user_id, created_by_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(entry_id, registry_id, link_type) DO UPDATE SET
             details_json = excluded.details_json,
             created_at = excluded.created_at,
             created_by_user_id = excluded.created_by_user_id,
             created_by_agent = excluded.created_by_agent`,
          id,
          link.registryId,
          link.linkType,
          detailsJson,
          now,
          user.id,
          agentId
        );
      }
      await applyAliquotUsageDelta(
        db,
        user,
        id,
        previousUsageByRegistry,
        nextUsageByRegistry,
        now
      );
    }
    await logAudit(db, user, "entry.updated", "entry", id, {
      title: parsed.data.title,
      project: normalizedProject,
      agentId
    });
    await db.run("COMMIT");
  } catch (error) {
    try {
      await db.run("ROLLBACK");
    } catch {
      // no-op
    }
    throw error;
  }
  return { id, title: parsed.data.title };
}

async function appendEntryForUser(db: Db, user: AuthUser, id: number, payload: any) {
  const parsed = entryAppendSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error("Invalid append payload.");
  }
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) throw new Error("Entry not found.");
  if (!canWriteEntry(access)) throw new Error("Forbidden.");
  if (access.isLocked) throw new Error("Entry is locked.");
  const now = new Date().toISOString();
  const agentId = parsed.data.agentId ?? "benchaid-chat";
  await db.run(
    "UPDATE entries SET content_html = content_html || ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
    parsed.data.appendHtml,
    user.id,
    agentId,
    now,
    id
  );
  await db.run(
    "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) SELECT id, title, project, tags, content_html, widgets_json, metadata_json, ?, ? FROM entries WHERE id = ?",
    user.id,
    now,
    id
  );
  await logAudit(db, user, "entry.appended", "entry", id, {
    appendLength: parsed.data.appendHtml.length,
    agentId
  });
  return { id };
}

function cleanupExpiredEntryImportJobs() {
  const now = Date.now();
  for (const [jobId, job] of entryImportJobs.entries()) {
    const finishedAt = job.finishedAt ? new Date(job.finishedAt).getTime() : 0;
    if (finishedAt > 0 && now - finishedAt > ENTRY_IMPORT_JOB_TTL_MS) {
      entryImportJobs.delete(jobId);
    }
  }
}

async function processEntryImportJob(jobId: string) {
  const job = entryImportJobs.get(jobId);
  if (!job) return;
  updateImportJob(job, {
    status: "running",
    startedAt: new Date().toISOString(),
    message: "Preparing import..."
  });
  const db = await getDb();
  for (let index = 0; index < job.sourceFiles.length; index += 1) {
    const sourceFile = job.sourceFiles[index];
    const sourcePath = path.join(uploadDir, sourceFile.storedName);
    const entryFile = job.files[index];
    if (!entryFile) continue;
    const targetProject = resolveImportProjectPath(job.options.project, sourceFile.relativeDir);
    const sourceLabel = sourceFile.relativeDir ? `${sourceFile.relativeDir}/${sourceFile.originalName}` : sourceFile.originalName;
    updateImportJob(job, { message: `Importing ${sourceLabel}...` });
    updateImportJobFile(job, index, {
      stage: "extracting",
      message: "Extracting text and images...",
      startedAt: new Date().toISOString(),
      warnings: []
    });

    let createdEntryId: number | null = null;
    let attachedOriginalPdf = false;
    let extractionTempDir: string | null = null;
    const warnings: EntryImportWarning[] = [];

    try {
      if (!fs.existsSync(sourcePath)) {
        throw new Error("Uploaded source file was not found.");
      }
      if (!/\.pdf$/i.test(sourceFile.originalName)) {
        throw new Error("Only PDF files are supported.");
      }

      const extraction = runPdfImportExtraction(sourcePath, { runOcrFallback: job.options.runOcrFallback });
      extractionTempDir = extraction.tempDir;
      extraction.warnings.forEach((warning) => warnings.push({ code: "extract_warning", message: warning }));
      let importedText = trimImportedText(extraction.text);
      if (importedText.length >= ENTRY_IMPORT_MAX_TEXT_CHARS) {
        warnings.push({
          code: "text_truncated",
          message: `Text was truncated to ${ENTRY_IMPORT_MAX_TEXT_CHARS.toLocaleString()} characters.`
        });
      }

      updateImportJobFile(job, index, {
        stage: "creating_entry",
        message: "Creating notebook entry..."
      });

      const title = deriveImportedEntryTitle(sourceFile.originalName, extraction.title, extraction.lines);
      const baseMetadata: Record<string, unknown> = {
        import: {
          source: "pdf",
          sourceFileName: sourceFile.originalName,
          sourceRelativeDir: sourceFile.relativeDir,
          pageCount: extraction.pageCount,
          importedAt: new Date().toISOString(),
          warnings: warnings.map((warning) => warning.message)
        }
      };

      const createdEntry = await createEntryForUser(db, job.user, {
        title,
        project: targetProject,
        tags: ["imported"],
        contentHtml: buildImportedEntryHtml({
          sourceName: sourceFile.originalName,
          text: importedText,
          lines: extraction.lines,
          tables: extraction.tables,
          inlineImages: []
        }),
        metadata: baseMetadata,
        agentId: "pdf-import"
      });
      createdEntryId = createdEntry.id;

      updateImportJobFile(job, index, {
        stage: "attaching_assets",
        entryId: createdEntryId,
        message: "Attaching imported files..."
      });

      if (job.options.includeOriginalPdfAttachment) {
        await createAttachmentRecord(db, job.user, {
          entryId: createdEntryId,
          fileName: sourceFile.originalName,
          filePath: sourceFile.storedName,
          mimeType: sourceFile.mimeType || "application/pdf",
          sizeBytes: sourceFile.sizeBytes
        });
        attachedOriginalPdf = true;
      } else {
        try {
          fs.unlinkSync(sourcePath);
        } catch {
          // no-op
        }
      }

      const inlineImages: ImportedInlineImage[] = [];
      let extractedImages = 0;

      if (job.options.includeImages) {
        const limitedImages = extraction.images.slice(0, ENTRY_IMPORT_MAX_IMAGE_COUNT);
        if (extraction.images.length > ENTRY_IMPORT_MAX_IMAGE_COUNT) {
          warnings.push({
            code: "image_limit",
            message: `Only the first ${ENTRY_IMPORT_MAX_IMAGE_COUNT} extracted images were imported.`
          });
        }

        for (const image of limitedImages) {
          if (!fs.existsSync(image.path)) continue;
          const copied = copyIntoUploadDir(image.path, image.fileName || "imported-image.png");
          const caption = image.page ? `Imported image from page ${image.page}` : `Imported image ${inlineImages.length + 1}`;
          await createAttachmentRecord(db, job.user, {
            entryId: createdEntryId,
            fileName: image.fileName || path.basename(copied.storedName),
            filePath: copied.storedName,
            mimeType: image.mimeType || guessMimeTypeFromFileName(image.fileName || copied.storedName),
            sizeBytes: copied.sizeBytes
          });
          inlineImages.push({
            src: `/uploads/${copied.storedName}`,
            caption,
            page: Math.max(1, image.page ?? 1),
            y: image.y ?? null
          });
          extractedImages += 1;
        }
      }

      const metadata = {
        ...baseMetadata,
        import: {
          ...(baseMetadata.import as Record<string, unknown>),
          warnings: warnings.map((warning) => warning.message),
          extractedImageCount: inlineImages.length
        }
      };

      await updateEntryForUser(db, job.user, createdEntryId, {
        title,
        project: targetProject,
        tags: ["imported"],
        contentHtml: buildImportedEntryHtml({
          sourceName: sourceFile.originalName,
          text: importedText,
          lines: extraction.lines,
          tables: extraction.tables,
          inlineImages
        }),
        metadata,
        agentId: "pdf-import"
      });

      await logAudit(db, job.user, "entry.imported.pdf", "entry", createdEntryId, {
        sourceFile: sourceFile.originalName,
        pageCount: extraction.pageCount,
        imageCount: inlineImages.length
      });

      updateImportJobFile(job, index, {
        stage: "completed",
        message: "Import complete.",
        entryId: createdEntryId,
        warnings,
        extractedImages,
        finishedAt: new Date().toISOString()
      });
      job.completedFiles += 1;
      job.updatedAt = new Date().toISOString();
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import failed.";
      if (!attachedOriginalPdf) {
        try {
          if (fs.existsSync(sourcePath)) {
            fs.unlinkSync(sourcePath);
          }
        } catch {
          // no-op
        }
      }
      updateImportJobFile(job, index, {
        stage: "failed",
        message,
        entryId: createdEntryId,
        warnings,
        finishedAt: new Date().toISOString()
      });
      job.failedFiles += 1;
      job.updatedAt = new Date().toISOString();
    } finally {
      if (extractionTempDir) {
        try {
          fs.rmSync(extractionTempDir, { recursive: true, force: true });
        } catch {
          // no-op
        }
      }
    }
  }

  const isAllFailed = job.failedFiles > 0 && job.completedFiles === 0;
  updateImportJob(job, {
    status: isAllFailed ? "failed" : "completed",
    message:
      job.failedFiles > 0
        ? `Imported ${job.completedFiles} file(s), ${job.failedFiles} failed.`
        : `Imported ${job.completedFiles} file(s).`,
    finishedAt: new Date().toISOString()
  });
  cleanupExpiredEntryImportJobs();
}

async function runOpenAiRequest(payload: Record<string, unknown>) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) {
    throw new Error("Missing OPENAI_API_KEY on the server.");
  }
  return fetchJson(OPENAI_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(payload)
  });
}

async function runChatTurn(messages: ChatMessage[]) {
  return runOpenAiRequest({
    model: OPENAI_DEFAULT_MODEL,
    instructions: CHAT_SYSTEM_PROMPT,
    input: messages,
    tools: toolDefinitions
  });
}

async function executeToolCalls(toolCalls: ReturnType<typeof extractFunctionCalls>, user: AuthUser) {
  const db = await getDb();
  return Promise.all(
    toolCalls.map(async (call) => {
      let args: any = {};
      if (call.arguments) {
        try {
          args = JSON.parse(call.arguments);
        } catch {
          args = {};
        }
      }
      try {
        let output: unknown = { error: "Tool not available." };
        switch (call.name) {
          case "labbook_list_entries":
            if (!requireScope(user, "entries:read")) {
              output = { error: "Forbidden." };
            } else {
              output = await listEntriesForUser(db, user, args ?? {});
            }
            break;
          case "labbook_get_entry":
            if (!requireScope(user, "entries:read")) {
              output = { error: "Forbidden." };
            } else {
              output = await getEntryForUser(db, user, Number(args?.id));
            }
            break;
          case "labbook_create_entry":
            if (!requireScope(user, "entries:write")) {
              output = { error: "Forbidden." };
            } else {
              output = await createEntryForUser(db, user, args ?? {});
            }
            break;
          case "labbook_update_entry":
            if (!requireScope(user, "entries:write")) {
              output = { error: "Forbidden." };
            } else {
              output = await updateEntryForUser(db, user, Number(args?.id), args ?? {});
            }
            break;
          case "labbook_append_entry":
            if (!requireScope(user, "entries:write")) {
              output = { error: "Forbidden." };
            } else {
              output = await appendEntryForUser(db, user, Number(args?.id), args ?? {});
            }
            break;
          case "calendar_list_experiments":
            output = await listCalendarExperimentsForUser(db, user.id);
            break;
          case "calendar_create_experiment":
            output = await calendarCreateExperiment(user, args?.experiment ?? {});
            break;
          case "calendar_update_experiment":
            output = await calendarUpdateExperiment(db, user.id, String(args?.id ?? ""), args?.experiment ?? {});
            break;
          case "calendar_delete_experiment":
            output = await calendarDeleteExperiment(db, user.id, String(args?.id ?? ""));
            break;
          case "calendar_sync_pull":
            output = await calendarSyncPull(db, user);
            break;
          case "calendar_sync_push":
            output = await calendarSyncPush(db, user);
            break;
          default:
            output = { error: "Unknown tool." };
        }
        return {
          type: "function_call_output",
          call_id: call.callId,
          output: JSON.stringify(output)
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : "Tool execution failed.";
        return {
          type: "function_call_output",
          call_id: call.callId,
          output: JSON.stringify({ error: message })
        };
      }
    })
  );
}

function parseConfirmation(content: string | undefined | null) {
  const value = (content ?? "").trim();
  if (!value) return null;
  const match = value.match(/^(confirm)\s*:?\s*([a-z0-9-]+)?$/i);
  if (match) {
    return { type: "confirm" as const, id: match[2] ?? null };
  }
  const cancelMatch = value.match(/^(cancel)\s*:?\s*([a-z0-9-]+)?$/i);
  if (cancelMatch) {
    return { type: "cancel" as const, id: cancelMatch[2] ?? null };
  }
  return null;
}

function buildAssistantMessage(
  content: string,
  storedUi?: ChatMessageUi | null,
  explicitUi?: ChatMessageUi | null
): PersistedChatMessage {
  const trimmed = String(content ?? "").trim();
  const extracted = extractEmbeddedChatMessageUi(trimmed);
  const baseUi = sanitizeAssistantChatMessageUi(extracted.content, combineChatMessageUi(storedUi, explicitUi, extracted.ui));
  const derivedUi = deriveChatMessageUi("assistant", extracted.content);
  const mergedUi = sanitizeAssistantChatMessageUi(extracted.content, combineChatMessageUi(
    baseUi,
    baseUi?.actions?.length ? { artifacts: derivedUi?.artifacts } : derivedUi
  ));
  return mergedUi
    ? {
        role: "assistant",
        content: extracted.content,
        ui: mergedUi
      }
    : {
        role: "assistant",
        content: extracted.content
      };
}

type ChatConversationRow = {
  id: number;
  user_id: number;
  title: string;
  created_at: string;
  updated_at: string;
};

type ChatConversationSummaryRow = {
  id: number;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number | null;
  last_message_content: string | null;
};

function normalizeChatConversationTitle(value: string | undefined | null, fallback = "New chat") {
  const collapsed = String(value ?? "")
    .replace(/\s+/g, " ")
    .trim();
  if (!collapsed) return fallback;
  return collapsed.slice(0, 120);
}

function isPlaceholderChatConversationTitle(value: string | undefined | null) {
  return /^(new chat|general)(?:\s+\d+)?$/i.test(normalizeChatConversationTitle(value));
}

function deriveChatConversationTitle(userContent: string | undefined | null) {
  const lines = String(userContent ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const meaningfulLine =
    lines.find((line) => !/^context files uploaded to workspace/i.test(line)) ?? lines[0] ?? "";
  const collapsed = meaningfulLine.replace(/\s+/g, " ").trim();
  return normalizeChatConversationTitle(collapsed.slice(0, 72), "New chat");
}

function toChatConversationSummary(row: ChatConversationSummaryRow) {
  const lastMessagePreview = String(row.last_message_content ?? "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160) || null;
  return {
    id: row.id,
    title: normalizeChatConversationTitle(row.title),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    messageCount: Number(row.message_count ?? 0),
    lastMessagePreview
  };
}

async function getChatConversationById(db: Db, userId: number, conversationId: number): Promise<ChatConversationRow | null> {
  return (
    (await db.get<ChatConversationRow>(
    `SELECT id, user_id, title, created_at, updated_at
     FROM chat_conversations
     WHERE id = ? AND user_id = ?`,
    conversationId,
    userId
    )) ?? null
  );
}

async function createChatConversationRecord(db: Db, userId: number, title?: string | null): Promise<ChatConversationRow> {
  const now = new Date().toISOString();
  const normalizedTitle = normalizeChatConversationTitle(title, "New chat");
  const created = await db.run(
    `INSERT INTO chat_conversations (user_id, title, created_at, updated_at)
     VALUES (?, ?, ?, ?)`,
    userId,
    normalizedTitle,
    now,
    now
  );
  return {
    id: Number(created.lastID ?? 0),
    user_id: userId,
    title: normalizedTitle,
    created_at: now,
    updated_at: now
  };
}

async function ensureChatConversation(db: Db, userId: number, conversationId?: number | null): Promise<ChatConversationRow> {
  if (Number.isInteger(conversationId) && Number(conversationId) > 0) {
    const conversation = await getChatConversationById(db, userId, Number(conversationId));
    if (!conversation) {
      throw new Error("Chat conversation not found.");
    }
    return conversation;
  }

  const existing = await db.get<ChatConversationRow>(
    `SELECT id, user_id, title, created_at, updated_at
     FROM chat_conversations
     WHERE user_id = ?
     ORDER BY updated_at DESC, id DESC
     LIMIT 1`,
    userId
  );
  if (existing) {
    return existing;
  }
  return createChatConversationRecord(db, userId);
}

async function listChatConversations(db: Db, userId: number) {
  await ensureChatConversation(db, userId);
  const rows = await db.all<ChatConversationSummaryRow[]>(
    `SELECT c.id,
            c.title,
            c.created_at,
            c.updated_at,
            counts.message_count,
            last_message.content AS last_message_content
     FROM chat_conversations c
     LEFT JOIN (
       SELECT conversation_id, COUNT(*) AS message_count
       FROM chat_history_messages
       WHERE user_id = ?
       GROUP BY conversation_id
     ) counts
       ON counts.conversation_id = c.id
     LEFT JOIN chat_history_messages last_message
       ON last_message.id = (
         SELECT h.id
         FROM chat_history_messages h
         WHERE h.user_id = ?
           AND h.conversation_id = c.id
         ORDER BY h.id DESC
         LIMIT 1
       )
     WHERE c.user_id = ?
     ORDER BY c.updated_at DESC, c.id DESC`,
    userId,
    userId,
    userId
  );
  return rows.map(toChatConversationSummary);
}

async function getChatConversationSummaryById(db: Db, userId: number, conversationId: number) {
  const row =
    (await db.get<ChatConversationSummaryRow>(
      `SELECT c.id,
              c.title,
              c.created_at,
              c.updated_at,
              counts.message_count,
              last_message.content AS last_message_content
       FROM chat_conversations c
       LEFT JOIN (
         SELECT conversation_id, COUNT(*) AS message_count
         FROM chat_history_messages
         WHERE user_id = ?
         GROUP BY conversation_id
       ) counts
         ON counts.conversation_id = c.id
       LEFT JOIN chat_history_messages last_message
         ON last_message.id = (
           SELECT h.id
           FROM chat_history_messages h
           WHERE h.user_id = ?
             AND h.conversation_id = c.id
           ORDER BY h.id DESC
           LIMIT 1
         )
       WHERE c.user_id = ?
         AND c.id = ?`,
      userId,
      userId,
      userId,
      conversationId
    )) ?? null;
  return row ? toChatConversationSummary(row) : null;
}

async function listChatHistory(
  db: Db,
  userId: number,
  conversationId: number | null | undefined,
  limit: number
): Promise<PersistedChatMessage[]> {
  const conversation = await ensureChatConversation(db, userId, conversationId);
  const rows = await db.all<Array<{ role: string; content: string; ui_json: string | null }>>(
    `SELECT role, content, ui_json
     FROM chat_history_messages
     WHERE user_id = ?
       AND conversation_id = ?
     ORDER BY id DESC
     LIMIT ?`,
    userId,
    conversation.id,
    limit
  );
  const mapped: PersistedChatMessage[] = rows
    .reverse()
    .map((row): PersistedChatMessage => {
      const role = row.role === "assistant" ? "assistant" : "user";
      const content = String(row.content ?? "");
      if (role !== "assistant") {
        return { role, content };
      }
      return buildAssistantMessage(content, parseStoredChatMessageUi(row.ui_json));
    });
  return mapped.filter((row) => row.content.trim().length > 0);
}

async function persistChatTurn(
  db: Db,
  userId: number,
  conversationId: number | null | undefined,
  userContent: string | undefined | null,
  assistantMessage: PersistedChatMessage | string | undefined | null
) {
  const conversation = await ensureChatConversation(db, userId, conversationId);
  const now = new Date().toISOString();
  const normalized: PersistedChatMessage[] = [];
  const userText = String(userContent ?? "").trim();
  const existingMessageCount = await db.get<{ count: number }>(
    `SELECT COUNT(*) AS count
     FROM chat_history_messages
     WHERE user_id = ?
       AND conversation_id = ?`,
    userId,
    conversation.id
  );
  if (userText.length > 0 && (existingMessageCount?.count ?? 0) === 0 && isPlaceholderChatConversationTitle(conversation.title)) {
    await db.run(
      `UPDATE chat_conversations
       SET title = ?, updated_at = ?
       WHERE id = ?`,
      deriveChatConversationTitle(userText),
      now,
      conversation.id
    );
  }
  if (userText.length > 0) {
    normalized.push({ role: "user", content: userText });
  }

  if (typeof assistantMessage === "string") {
    const assistantText = assistantMessage.trim();
    if (assistantText.length > 0) {
      normalized.push(buildAssistantMessage(assistantText));
    }
  } else {
    const assistantText = String(assistantMessage?.content ?? "").trim();
    if (assistantText.length > 0) {
      normalized.push(
        assistantMessage?.role === "assistant"
          ? buildAssistantMessage(assistantText, assistantMessage.ui ?? null)
          : { role: "assistant", content: assistantText }
      );
    }
  }
  for (const message of normalized) {
    await db.run(
      `INSERT INTO chat_history_messages (user_id, conversation_id, role, content, ui_json, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      userId,
      conversation.id,
      message.role,
      message.content,
      message.role === "assistant" && message.ui ? JSON.stringify(message.ui) : null,
      now
    );
  }
  if (normalized.length > 0) {
    await db.run(
      `UPDATE chat_conversations
       SET updated_at = ?
       WHERE id = ?`,
      now,
      conversation.id
    );
  }
}

async function safePersistChatTurn(
  db: Db,
  userId: number,
  conversationId: number | null | undefined,
  userContent: string | undefined | null,
  assistantMessage: PersistedChatMessage | string | undefined | null
) {
  try {
    await persistChatTurn(db, userId, conversationId, userContent, assistantMessage);
  } catch (error) {
    console.error("Failed to persist chat turn", error);
  }
}

async function runChatWithTools(messages: ChatMessage[], user: AuthUser, conversationId?: number | null) {
  const response = await runChatTurn(messages);
  const toolCalls = extractFunctionCalls(response);
  if (!toolCalls.length) {
    return { text: extractAssistantText(response), responseId: response?.id ?? null };
  }

  const needsConfirm = toolCalls.some((call) => WRITE_TOOL_NAMES.has(call.name));
  if (needsConfirm) {
    const pendingId = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(8).toString("hex");
    pendingActions.set(getPendingActionKey(user.id, conversationId), {
      id: pendingId,
      responseId: response?.id ?? null,
      toolCalls,
      createdAt: new Date().toISOString(),
      conversationId: Number.isInteger(conversationId) ? Number(conversationId) : null
    });
    const summary = toolCalls.map((call) => `- ${call.name}`).join("\n");
    const message = [
      "I can perform these updates:",
      summary || "- (no actions)",
      `Reply "confirm ${pendingId}" to proceed, or "cancel ${pendingId}" to skip.`
    ].join("\n");
    return { text: message, responseId: response?.id ?? null };
  }

  const toolOutputs = await executeToolCalls(toolCalls, user);
  const followUp = await runOpenAiRequest({
    model: OPENAI_DEFAULT_MODEL,
    instructions: CHAT_SYSTEM_PROMPT,
    input: toolOutputs,
    previous_response_id: response?.id,
    tools: toolDefinitions
  });
  return { text: extractAssistantText(followUp), responseId: followUp?.id ?? null };
}

const complexMemberSchema = z.object({
  name: z.string().optional(),
  uniprotId: z.string().optional(),
  stoichiometry: z.number().positive().optional(),
});

const registrySchema = z.object({
  name: z.string().min(1),
  kind: z.string().min(1),
  description: z.string().optional().nullable(),
  isPublic: z.boolean().optional(),
  metadata: z
    .object({
      domains: z
        .array(
          z.object({
            id: z.string().optional(),
            name: z.string().optional(),
            start: z.number().int().positive(),
            end: z.number().int().positive(),
            color: z.string().optional(),
            description: z.string().optional(),
            status: z.string().optional(),
          })
        )
        .optional(),
      tracks: z
        .array(
          z.object({
            id: z.string().optional(),
            label: z.string().optional(),
            color: z.string().optional(),
            items: z
              .array(
                z.object({
                  id: z.string().optional(),
                  position: z.number().nonnegative().optional(),
                  start: z.number().int().positive().optional(),
                  end: z.number().int().positive().optional(),
                  label: z.string().optional(),
                  color: z.string().optional(),
                  description: z.string().optional(),
                })
              )
              .optional(),
          })
        )
        .optional(),
      constructs: z
        .array(
          z.object({
            id: z.string().optional(),
            label: z.string().optional(),
            range: z.string().optional(),
            system: z.string().optional(),
            status: z.string().optional(),
            color: z.string().optional(),
          })
        )
        .optional(),
      keyResidues: z
        .array(
          z.object({
            id: z.string().optional(),
            position: z.number().nonnegative().optional(),
            start: z.number().int().positive().optional(),
            end: z.number().int().positive().optional(),
            label: z.string().optional(),
            color: z.string().optional(),
            description: z.string().optional(),
          })
        )
        .optional(),
      mutations: z
        .array(
          z.object({
            id: z.string().optional(),
            position: z.number().nonnegative().optional(),
            start: z.number().int().positive().optional(),
            end: z.number().int().positive().optional(),
            label: z.string().optional(),
            color: z.string().optional(),
            description: z.string().optional(),
          })
        )
        .optional(),
      crosslinks: z
        .array(
          z.object({
            id: z.string().optional(),
            position: z.number().nonnegative().optional(),
            start: z.number().int().positive().optional(),
            end: z.number().int().positive().optional(),
            label: z.string().optional(),
            color: z.string().optional(),
            description: z.string().optional(),
          })
        )
        .optional(),
      interactions: z
        .array(
          z.object({
            id: z.string().optional(),
            position: z.number().nonnegative().optional(),
            start: z.number().int().positive().optional(),
            end: z.number().int().positive().optional(),
            label: z.string().optional(),
            color: z.string().optional(),
            description: z.string().optional(),
          })
        )
        .optional(),
      plasmidId: z.string().optional(),
      benchosId: z.string().optional(),
      insert: z.string().optional(),
      backbone: z.string().optional(),
      resistance: z.string().optional(),
      status: z.string().optional(),
      location: z.string().optional(),
      primers: z.string().optional(),
      concentrationNgUl: z.number().optional(),
      sequenced: z.boolean().optional(),
      sequenceAA: z.string().optional(),
      sequence: z.string().optional(),
      proteinChains: z
        .array(
          z.object({
            name: z.string().min(1),
            sequence: z.string().min(1)
          })
        )
        .optional(),
      uniprotId: z.string().optional(),
      complexMembers: z.array(complexMemberSchema).optional(),
      // NEW: encoded proteins extracted from GenBank attachments
      encodedProteins: z.array(encodedProteinSchema).optional(),
      proteinsExtractedAt: z.string().optional(),
      proteinsExtractedFrom: z.string().optional(),
      comments: z.string().optional(),
      aliquotLabel: z.string().optional(),
      proteinName: z.string().optional(),
      concentrationMgMl: z.number().optional(),
      concentrationUm: z.number().optional(),
      a260a280: z.number().optional(),
      volumeMl: z.number().optional(),
      totalMg: z.number().optional(),
      totalNmol: z.number().optional(),
      molecularWeightDa: z.number().optional(),
      molarExtinctionCoeff: z.number().optional(),
      storageBuffer: z.string().optional(),
      aliquotSizeUl: z.number().optional(),
      proteinRefId: z.number().optional(),
      plasmidRefId: z.number().optional(),
      expressionSystem: z.string().optional(),
      species: z.string().optional(),
      available: z.boolean().optional(),
      preppedBy: z.string().optional(),
      preppedOn: z.string().optional(),
      aliquotCount: z.number().optional(),
      aliquotUsageTotal: z.number().optional(),
      aliquotUsageHistory: z
        .array(
          z.object({
            at: z.string().optional(),
            entryId: z.number().int().positive().optional(),
            delta: z.number().int().optional(),
            previousUsage: z.number().int().optional(),
            nextUsage: z.number().int().optional(),
            beforeAliquotCount: z.number().int().optional(),
            afterAliquotCount: z.number().int().optional()
          })
        )
        .optional(),
      expressionPlasmidRefId: z.number().optional(),
      expressionStrain: z.string().optional(),
      virusRefId: z.number().optional(),
      virusVolume: z.number().optional(),
      startDate: z.string().optional(),
      harvestDate: z.string().optional(),
      volumePerFlaskL: z.number().optional(),
      media: z.string().optional(),
      totalVolumeL: z.number().optional(),
      iptgMm: z.number().optional(),
      odInduction: z.number().optional(),
      temperature: z.number().optional(),
      inductionTime: z.string().optional(),
      aliquot: z.string().optional(),
      yfpAtHarvest: z.string().optional(),
      purified: z.boolean().optional(),
      expressionComment: z.string().optional(),
      primerId: z.string().optional(),
      primerType: z.string().optional(),
      primerSequence: z.string().optional(),
      primerLength: z.number().optional(),
      primerMw: z.number().optional(),
      primerGcContent: z.number().optional(),
      primerTm: z.number().optional(),
      primerCompany: z.string().optional(),
      primerPurification: z.string().optional(),
      primerScaleUmol: z.number().optional(),
      primerYieldUg: z.number().optional(),
      primerYieldNmol: z.number().optional(),
      primerConcentrationUm: z.number().optional(),
      primerConcentrationNgUl: z.number().optional(),
      primerComment: z.string().optional(),
      substrateType: z
        .enum([
          "plasmid",
          "linear_dna",
          "pcr_product",
          "transcription_bubble",
          "mismatch_bubble",
          "replication_fork"
        ])
        .optional(),
      sequenceTopology: z.enum(["linear", "circular"]).optional(),
      sequenceMoleculeType: z.enum(["dsDNA", "ssDNA", "RNA", "protein"]).optional(),
      sequenceConstructs: z
        .array(
          z.object({
            id: z.string().optional(),
            type: z
              .enum(["transcription_bubble", "mismatch_bubble", "replication_fork"])
              .optional(),
            label: z.string().optional(),
            bubble: z
              .object({
                start: z.number().int().nonnegative(),
                end: z.number().int().positive(),
              })
              .optional(),
            templateStrand: z.union([z.literal(1), z.literal(-1)]).optional(),
            rnaSequence: z.string().optional(),
            rnaStartInBubble: z.number().int().nonnegative().optional(),
            direction: z.union([z.literal(1), z.literal(-1)]).optional(),
            topStrandOverride: z.string().optional(),
            bottomStrandOverride: z.string().optional(),
            topStrand: z.string().optional(),
            bottomStrand: z.string().optional(),
            leadingColor: z.string().optional(),
            laggingColor: z.string().optional(),
            primers: z
              .array(
                z.object({
                  sequence: z.string(),
                  strand: z.enum(["leading", "lagging"]),
                  isRNA: z.boolean(),
                  renderStart: z.number().int().nonnegative().optional(),
                  color: z.string().optional(),
                })
              )
              .optional(),
          })
        )
        .optional(),
      gridId: z.string().optional(),
      gridProject: z.string().optional(),
      gridType: z.string().optional(),
      gridMaterial: z.string().optional(),
      gridMeshSize: z.string().optional(),
      gridHoleSize: z.string().optional(),
      gridThickness: z.string().optional(),
      gridLotNumber: z.string().optional(),
      gridStorageLocation: z.string().optional(),
      gridStatus: z.string().optional(),
      sampleRefId: z.number().optional(),
      sampleConcentration: z.string().optional(),
      sampleConcentrationUm: z.number().optional(),
      sampleBuffer: z.string().optional(),
      sampleAdditives: z.string().optional(),
      appliedVolumeUl: z.union([z.string(), z.number()]).optional(),
      blotTimeS: z.number().optional(),
      blotForce: z.string().optional(),
      humidityPercent: z.number().optional(),
      temperatureC: z.number().optional(),
      plungeMedium: z.string().optional(),
      glowDischarge: z.string().optional(),
      iceQuality: z.string().optional(),
      microscope: z.string().optional(),
      sessionId: z.string().optional(),
      magnification: z.number().optional(),
      pixelSizeA: z.number().optional(),
      defocusRange: z.string().optional(),
      doseEPerA2: z.number().optional(),
      moviesCollected: z.number().optional(),
      screeningNotes: z.string().optional(),
      bestAreas: z.string().optional(),
      issues: z.string().optional(),
      linkedDatasets: z.string().optional(),
      linkedReports: z.string().optional(),
      paperTitle: z.string().optional(),
      paperAuthors: z.string().optional(),
      paperJournal: z.string().optional(),
      paperYear: z.number().int().min(1500).max(3000).optional(),
      paperDoi: z.string().optional(),
      paperUrl: z.string().optional(),
      paperPdfUrl: z.string().optional(),
      paperAbstract: z.string().optional(),
      parentRegistryIds: z.array(z.number().int().positive()).optional(),
      parentLinks: z
        .array(
          z.object({
            parentRegistryId: z.number().int().positive(),
            relation: z.string().optional()
          })
        )
        .optional(),
      parentRelation: z.string().optional(),
      sourceEntryId: z.number().optional(),
      sourceWidgetId: z.number().optional()
    })
    .optional()
    .nullable()
});

const registryPatchSchema = z.object({
  name: z.string().min(1).optional(),
  kind: z.string().min(1).optional(),
  description: z.string().optional().nullable(),
  isPublic: z.boolean().optional(),
  metadata: registrySchema.shape.metadata.optional()
});

const plasmidMetadataSchema = z.object({
  plasmidId: z.string().regex(/^p[A-Z]{2,4}\d{4}$/, "ID must be p + initials + 4 digits").optional(),
  benchosId: z.string().regex(/^pBenchOS\d{5}$/, "ID must be pBenchOS followed by 5 digits").optional(),
  insert: z.string().optional(),
  backbone: z.string().optional(),
  resistance: z.string().optional(),
  status: z.string().optional(),
  location: z.string().optional(),
  primers: z.string().optional(),
  concentrationNgUl: z.number().positive().optional(),
  sequenced: z.boolean().optional(),  sequenceAA: z.string().optional(),
  uniprotId: z.string().optional(),
  domains: z
    .array(
      z.object({
        id: z.string().optional(),
        name: z.string().optional(),
        start: z.number().int().positive(),
        end: z.number().int().positive(),
        color: z.string().optional(),
        description: z.string().optional(),
        status: z.string().optional(),
      })
    )
    .optional(),
  tracks: z
    .array(
      z.object({
        id: z.string().optional(),
        label: z.string().optional(),
        color: z.string().optional(),
        items: z
          .array(
            z.object({
              id: z.string().optional(),
              position: z.number().nonnegative().optional(),
              start: z.number().int().positive().optional(),
              end: z.number().int().positive().optional(),
              label: z.string().optional(),
              color: z.string().optional(),
              description: z.string().optional(),
            })
          )
          .optional(),
      })
    )
    .optional(),
  constructs: z
    .array(
      z.object({
        id: z.string().optional(),
        label: z.string().optional(),
        range: z.string().optional(),
        system: z.string().optional(),
        status: z.string().optional(),
        color: z.string().optional(),
      })
    )
    .optional(),
  keyResidues: z
    .array(
      z.object({
        id: z.string().optional(),
        position: z.number().nonnegative().optional(),
        start: z.number().int().positive().optional(),
        end: z.number().int().positive().optional(),
        label: z.string().optional(),
        color: z.string().optional(),
        description: z.string().optional(),
      })
    )
    .optional(),
  mutations: z
    .array(
      z.object({
        id: z.string().optional(),
        position: z.number().nonnegative().optional(),
        start: z.number().int().positive().optional(),
        end: z.number().int().positive().optional(),
        label: z.string().optional(),
        color: z.string().optional(),
        description: z.string().optional(),
      })
    )
    .optional(),
  crosslinks: z
    .array(
      z.object({
        id: z.string().optional(),
        position: z.number().nonnegative().optional(),
        start: z.number().int().positive().optional(),
        end: z.number().int().positive().optional(),
        label: z.string().optional(),
        color: z.string().optional(),
        description: z.string().optional(),
      })
    )
    .optional(),
  interactions: z
    .array(
      z.object({
        id: z.string().optional(),
        position: z.number().nonnegative().optional(),
        start: z.number().int().positive().optional(),
        end: z.number().int().positive().optional(),
        label: z.string().optional(),
        color: z.string().optional(),
        description: z.string().optional(),
      })
    )
    .optional(),
  // NEW: encoded proteins extracted from GenBank attachments
  encodedProteins: z.array(encodedProteinSchema).optional(),
  proteinsExtractedAt: z.string().optional(),
  proteinsExtractedFrom: z.string().optional(),
  parentRegistryIds: z.array(z.number().int().positive()).optional(),
  parentLinks: z
    .array(
      z.object({
        parentRegistryId: z.number().int().positive(),
        relation: z.string().optional()
      })
    )
    .optional(),
  parentRelation: z.string().optional(),
  comments: z.string().optional()
});

const primerMetadataSchema = z.object({
  primerId: z.string().regex(/^LF\d{4}$/, "ID must be LF followed by 4 digits").optional(),
  primerType: z.string().optional(),
  primerSequence: z.string().optional(),
  primerLength: z.number().nonnegative().optional(),
  primerMw: z.number().nonnegative().optional(),
  primerGcContent: z.number().nonnegative().optional(),
  primerTm: z.number().nonnegative().optional(),
  primerCompany: z.string().optional(),
  primerPurification: z.string().optional(),
  primerScaleUmol: z.number().nonnegative().optional(),
  primerYieldUg: z.number().nonnegative().optional(),
  primerYieldNmol: z.number().nonnegative().optional(),
  primerConcentrationUm: z.number().nonnegative().optional(),
  primerConcentrationNgUl: z.number().nonnegative().optional(),
  parentRegistryIds: z.array(z.number().int().positive()).optional(),
  parentLinks: z
    .array(
      z.object({
        parentRegistryId: z.number().int().positive(),
        relation: z.string().optional()
      })
    )
    .optional(),
  parentRelation: z.string().optional(),
  primerComment: z.string().optional()
});

type RegistryImportColumnType = "string" | "number" | "boolean";

type RegistryImportColumnDefinition = {
  column: string;
  label: string;
  type: RegistryImportColumnType;
  metadataKey?: string;
  description?: string;
};

type RegistryImportTemplateDefinition = {
  kind: string;
  label: string;
  fileName: string;
  columns: RegistryImportColumnDefinition[];
  supportsMapUploads?: boolean;
};

const registryImportBaseColumns: RegistryImportColumnDefinition[] = [
  { column: "name", label: "Name", type: "string", description: "Required registry entry name." },
  { column: "description", label: "Description", type: "string" },
  { column: "isPublic", label: "Public", type: "boolean" }
];

const registryImportTemplates: RegistryImportTemplateDefinition[] = [
  {
    kind: "Protein",
    label: "Protein",
    fileName: "protein.csv",
    columns: registryImportBaseColumns.concat([
      { column: "sequence", label: "Sequence", type: "string", metadataKey: "sequence" }
    ])
  },
  {
    kind: "Primers",
    label: "Primers",
    fileName: "primers.csv",
    columns: registryImportBaseColumns.concat([
      { column: "primerId", label: "Primer ID", type: "string", metadataKey: "primerId" },
      { column: "primerType", label: "Primer Type", type: "string", metadataKey: "primerType" },
      { column: "primerSequence", label: "Primer Sequence", type: "string", metadataKey: "primerSequence" },
      { column: "primerLength", label: "Primer Length", type: "number", metadataKey: "primerLength" },
      { column: "primerMw", label: "Primer MW", type: "number", metadataKey: "primerMw" },
      { column: "primerGcContent", label: "Primer GC Content", type: "number", metadataKey: "primerGcContent" },
      { column: "primerTm", label: "Primer Tm", type: "number", metadataKey: "primerTm" },
      { column: "primerCompany", label: "Primer Company", type: "string", metadataKey: "primerCompany" },
      { column: "primerPurification", label: "Primer Purification", type: "string", metadataKey: "primerPurification" },
      { column: "primerScaleUmol", label: "Primer Scale (umol)", type: "number", metadataKey: "primerScaleUmol" },
      { column: "primerYieldUg", label: "Primer Yield (ug)", type: "number", metadataKey: "primerYieldUg" },
      { column: "primerYieldNmol", label: "Primer Yield (nmol)", type: "number", metadataKey: "primerYieldNmol" },
      { column: "primerConcentrationUm", label: "Primer Concentration (uM)", type: "number", metadataKey: "primerConcentrationUm" },
      { column: "primerConcentrationNgUl", label: "Primer Concentration (ng/uL)", type: "number", metadataKey: "primerConcentrationNgUl" },
      { column: "primerComment", label: "Primer Comment", type: "string", metadataKey: "primerComment" }
    ])
  },
  {
    kind: "Plasmid",
    label: "Plasmid",
    fileName: "plasmid.csv",
    supportsMapUploads: true,
    columns: registryImportBaseColumns.concat([
      { column: "plasmidId", label: "Plasmid ID", type: "string", metadataKey: "plasmidId" },
      { column: "benchosId", label: "BenchOS ID", type: "string", metadataKey: "benchosId" },
      { column: "insert", label: "Insert", type: "string", metadataKey: "insert" },
      { column: "backbone", label: "Backbone", type: "string", metadataKey: "backbone" },
      { column: "resistance", label: "Resistance", type: "string", metadataKey: "resistance" },
      { column: "status", label: "Status", type: "string", metadataKey: "status" },
      { column: "location", label: "Location", type: "string", metadataKey: "location" },
      { column: "primers", label: "Primers", type: "string", metadataKey: "primers" },
      { column: "concentrationNgUl", label: "Concentration (ng/uL)", type: "number", metadataKey: "concentrationNgUl" },
      { column: "sequenced", label: "Sequenced", type: "boolean", metadataKey: "sequenced" },
      { column: "sequenceAA", label: "Sequence (AA)", type: "string", metadataKey: "sequenceAA" },
      { column: "uniprotId", label: "UniProt ID", type: "string", metadataKey: "uniprotId" },
      { column: "comments", label: "Comments", type: "string", metadataKey: "comments" },
      { column: "mapFileName", label: "Map File Name", type: "string", description: "Optional exact plasmid map filename override." }
    ])
  },
  {
    kind: "Expression",
    label: "Expression",
    fileName: "expression.csv",
    columns: registryImportBaseColumns.concat([
      { column: "expressionPlasmidName", label: "Expression Plasmid Name", type: "string", description: "Matches an existing plasmid by registry name." },
      { column: "expressionPlasmidIdLookup", label: "Expression Plasmid ID", type: "string", description: "Matches an existing plasmid by plasmid ID." },
      { column: "virusName", label: "Virus Name", type: "string", description: "Matches an existing registry entry by name." },
      { column: "expressionStrain", label: "Expression Strain", type: "string", metadataKey: "expressionStrain" },
      { column: "virusVolume", label: "Virus Volume", type: "number", metadataKey: "virusVolume" },
      { column: "startDate", label: "Start Date", type: "string", metadataKey: "startDate" },
      { column: "harvestDate", label: "Harvest Date", type: "string", metadataKey: "harvestDate" },
      { column: "volumePerFlaskL", label: "Volume per Flask (L)", type: "number", metadataKey: "volumePerFlaskL" },
      { column: "media", label: "Media", type: "string", metadataKey: "media" },
      { column: "totalVolumeL", label: "Total Volume (L)", type: "number", metadataKey: "totalVolumeL" },
      { column: "iptgMm", label: "IPTG (mM)", type: "number", metadataKey: "iptgMm" },
      { column: "odInduction", label: "OD Induction", type: "number", metadataKey: "odInduction" },
      { column: "temperature", label: "Temperature", type: "number", metadataKey: "temperature" },
      { column: "inductionTime", label: "Induction Time", type: "string", metadataKey: "inductionTime" },
      { column: "aliquot", label: "Aliquot", type: "string", metadataKey: "aliquot" },
      { column: "yfpAtHarvest", label: "YFP at Harvest", type: "string", metadataKey: "yfpAtHarvest" },
      { column: "purified", label: "Purified", type: "boolean", metadataKey: "purified" },
      { column: "expressionComment", label: "Expression Comment", type: "string", metadataKey: "expressionComment" },
      { column: "location", label: "Location", type: "string", metadataKey: "location" }
    ])
  },
  {
    kind: "Protein preparation",
    label: "Protein preparation",
    fileName: "protein-preparation.csv",
    columns: registryImportBaseColumns.concat([
      { column: "aliquotLabel", label: "Aliquot Label", type: "string", metadataKey: "aliquotLabel" },
      { column: "proteinName", label: "Protein Name", type: "string", metadataKey: "proteinName" },
      { column: "proteinRefName", label: "Theoretical Protein Name", type: "string", description: "Matches an existing Protein registry entry by name." },
      { column: "concentrationMgMl", label: "Concentration (mg/mL)", type: "number", metadataKey: "concentrationMgMl" },
      { column: "concentrationUm", label: "Concentration (uM)", type: "number", metadataKey: "concentrationUm" },
      { column: "a260a280", label: "A260/A280", type: "number", metadataKey: "a260a280" },
      { column: "volumeMl", label: "Volume (mL)", type: "number", metadataKey: "volumeMl" },
      { column: "totalMg", label: "Total mg", type: "number", metadataKey: "totalMg" },
      { column: "totalNmol", label: "Total nmol", type: "number", metadataKey: "totalNmol" },
      { column: "molecularWeightDa", label: "Molecular Weight (Da)", type: "number", metadataKey: "molecularWeightDa" },
      { column: "molarExtinctionCoeff", label: "Molar Extinction Coeff", type: "number", metadataKey: "molarExtinctionCoeff" },
      { column: "storageBuffer", label: "Storage Buffer", type: "string", metadataKey: "storageBuffer" },
      { column: "aliquotSizeUl", label: "Aliquot Size (uL)", type: "number", metadataKey: "aliquotSizeUl" },
      { column: "plasmidName", label: "Plasmid Name", type: "string", description: "Matches an existing plasmid by registry name." },
      { column: "plasmidIdLookup", label: "Plasmid ID", type: "string", description: "Matches an existing plasmid by plasmid ID." },
      { column: "expressionSystem", label: "Expression System", type: "string", metadataKey: "expressionSystem" },
      { column: "species", label: "Species", type: "string", metadataKey: "species" },
      { column: "uniprotId", label: "UniProt ID", type: "string", metadataKey: "uniprotId" },
      { column: "available", label: "Available", type: "boolean", metadataKey: "available" },
      { column: "preppedBy", label: "Prepped By", type: "string", metadataKey: "preppedBy" },
      { column: "preppedOn", label: "Prepped On", type: "string", metadataKey: "preppedOn" },
      { column: "aliquotCount", label: "Aliquot Count", type: "number", metadataKey: "aliquotCount" },
      { column: "location", label: "Location", type: "string", metadataKey: "location" }
    ])
  },
  {
    kind: "Cryo-EM Grid",
    label: "Cryo-EM Grid",
    fileName: "cryo-em-grid.csv",
    columns: registryImportBaseColumns.concat([
      { column: "gridId", label: "Grid ID", type: "string", metadataKey: "gridId" },
      { column: "gridProject", label: "Grid Project", type: "string", metadataKey: "gridProject" },
      { column: "gridType", label: "Grid Type", type: "string", metadataKey: "gridType" },
      { column: "gridMaterial", label: "Grid Material", type: "string", metadataKey: "gridMaterial" },
      { column: "gridMeshSize", label: "Grid Mesh Size", type: "string", metadataKey: "gridMeshSize" },
      { column: "gridHoleSize", label: "Grid Hole Size", type: "string", metadataKey: "gridHoleSize" },
      { column: "gridThickness", label: "Grid Thickness", type: "string", metadataKey: "gridThickness" },
      { column: "gridLotNumber", label: "Grid Lot Number", type: "string", metadataKey: "gridLotNumber" },
      { column: "gridStorageLocation", label: "Grid Storage Location", type: "string", metadataKey: "gridStorageLocation" },
      { column: "gridStatus", label: "Grid Status", type: "string", metadataKey: "gridStatus" },
      { column: "sampleName", label: "Sample Name", type: "string", description: "Matches an existing protein preparation by name." },
      { column: "sampleConcentration", label: "Sample Concentration", type: "string", metadataKey: "sampleConcentration" },
      { column: "sampleConcentrationUm", label: "Sample Concentration (uM)", type: "number", metadataKey: "sampleConcentrationUm" },
      { column: "sampleBuffer", label: "Sample Buffer", type: "string", metadataKey: "sampleBuffer" },
      { column: "sampleAdditives", label: "Sample Additives", type: "string", metadataKey: "sampleAdditives" },
      { column: "appliedVolumeUl", label: "Applied Volume (uL)", type: "string", metadataKey: "appliedVolumeUl" },
      { column: "blotTimeS", label: "Blot Time (s)", type: "number", metadataKey: "blotTimeS" },
      { column: "blotForce", label: "Blot Force", type: "string", metadataKey: "blotForce" },
      { column: "humidityPercent", label: "Humidity (%)", type: "number", metadataKey: "humidityPercent" },
      { column: "temperatureC", label: "Temperature (C)", type: "number", metadataKey: "temperatureC" },
      { column: "plungeMedium", label: "Plunge Medium", type: "string", metadataKey: "plungeMedium" },
      { column: "glowDischarge", label: "Glow Discharge", type: "string", metadataKey: "glowDischarge" },
      { column: "iceQuality", label: "Ice Quality", type: "string", metadataKey: "iceQuality" },
      { column: "microscope", label: "Microscope", type: "string", metadataKey: "microscope" },
      { column: "sessionId", label: "Session ID", type: "string", metadataKey: "sessionId" },
      { column: "magnification", label: "Magnification", type: "number", metadataKey: "magnification" },
      { column: "pixelSizeA", label: "Pixel Size (A)", type: "number", metadataKey: "pixelSizeA" },
      { column: "defocusRange", label: "Defocus Range", type: "string", metadataKey: "defocusRange" },
      { column: "doseEPerA2", label: "Dose (e-/A^2)", type: "number", metadataKey: "doseEPerA2" },
      { column: "moviesCollected", label: "Movies Collected", type: "number", metadataKey: "moviesCollected" },
      { column: "screeningNotes", label: "Screening Notes", type: "string", metadataKey: "screeningNotes" },
      { column: "bestAreas", label: "Best Areas", type: "string", metadataKey: "bestAreas" },
      { column: "issues", label: "Issues", type: "string", metadataKey: "issues" },
      { column: "linkedDatasets", label: "Linked Datasets", type: "string", metadataKey: "linkedDatasets" },
      { column: "linkedReports", label: "Linked Reports", type: "string", metadataKey: "linkedReports" }
    ])
  },
  {
    kind: "Papers",
    label: "Papers",
    fileName: "papers.csv",
    columns: registryImportBaseColumns.concat([
      { column: "paperTitle", label: "Paper Title", type: "string", metadataKey: "paperTitle" },
      { column: "paperAuthors", label: "Paper Authors", type: "string", metadataKey: "paperAuthors" },
      { column: "paperJournal", label: "Paper Journal", type: "string", metadataKey: "paperJournal" },
      { column: "paperYear", label: "Paper Year", type: "number", metadataKey: "paperYear" },
      { column: "paperDoi", label: "Paper DOI", type: "string", metadataKey: "paperDoi" },
      { column: "paperUrl", label: "Paper URL", type: "string", metadataKey: "paperUrl" },
      { column: "paperPdfUrl", label: "Paper PDF URL", type: "string", metadataKey: "paperPdfUrl" },
      { column: "paperAbstract", label: "Paper Abstract", type: "string", metadataKey: "paperAbstract" }
    ])
  },
  {
    kind: "Cell line",
    label: "Cell line",
    fileName: "cell-line.csv",
    columns: registryImportBaseColumns
  },
  {
    kind: "Instrument",
    label: "Instrument",
    fileName: "instrument.csv",
    columns: registryImportBaseColumns
  }
];

function getRegistryImportTemplate(kind: string) {
  return registryImportTemplates.find((template) => template.kind === kind) ?? null;
}

function detectRegistryImportTemplateFromHeaders(headers: string[]) {
  const normalizedHeaders = headers.map((header) => normalizeImportHeader(header)).filter(Boolean);
  for (const template of registryImportTemplates) {
    const templateHeaders = template.columns.map((column) => column.column);
    if (templateHeaders.length !== normalizedHeaders.length) continue;
    const exactMatch = templateHeaders.every((header, index) => header === normalizedHeaders[index]);
    if (exactMatch) return template;
  }
  return null;
}

function getRegistryImportTemplateFilePath(template: RegistryImportTemplateDefinition) {
  return path.join(registryImportTemplateDir, template.fileName);
}

const equipmentCalendarCreateItemSchema = z.object({
  name: z.string().trim().min(1),
  location: z.string().trim().min(1),
  manufacturer: z.string().trim().min(1),
  sortOrder: z.number().finite().optional(),
  isAvailable: z.boolean().optional(),
  unavailableReason: z.string().optional()
}).superRefine((value, ctx) => {
  if (value.isAvailable === false && !String(value.unavailableReason ?? "").trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Provide a reason when equipment is unavailable.",
      path: ["unavailableReason"]
    });
  }
});

const equipmentCalendarUpdateItemSchema = equipmentCalendarCreateItemSchema;

const equipmentCalendarCreateBookingSchema = z
  .object({
    title: z.string().trim(),
    date: z.string().trim().regex(CALENDAR_DATE_ONLY),
    start: z.string().trim().regex(CALENDAR_TIME_ONLY),
    end: z.string().trim().regex(CALENDAR_TIME_ONLY),
    equipmentIds: z.array(z.string().trim().min(1)).min(1),
    notes: z.string().optional()
  })
  .superRefine((value, ctx) => {
    if (value.start >= value.end) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "End time must be later than start time.",
        path: ["end"]
      });
    }
  });

const equipmentCalendarCreateBookingsSchema = z.object({
  bookings: z.array(equipmentCalendarCreateBookingSchema).min(1)
});

const equipmentCalendarUpdateBookingSchema = z.object({
  booking: z
    .object({
      title: z.string().trim().optional(),
      date: z.string().trim().regex(CALENDAR_DATE_ONLY).optional(),
      start: z.string().trim().regex(CALENDAR_TIME_ONLY).optional(),
      end: z.string().trim().regex(CALENDAR_TIME_ONLY).optional(),
      equipmentIds: z.array(z.string().trim().min(1)).min(1).optional(),
      notes: z.string().optional()
    })
    .superRefine((value, ctx) => {
      if (value.start && value.end && value.start >= value.end) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "End time must be later than start time.",
          path: ["end"]
        });
      }
    })
});

const cryoContainerTypeSchema = z.enum([
  "dewar",
  "puck_cane",
  "puck",
  "grid_box",
  "grid_box_12",
  "microscope_session",
  "session_load",
  "microscope"
]);

const cryoGridStatusSchema = z.enum([
  "made",
  "clipped",
  "in_facility",
  "discarded"
]);

const cryoContainerWriteSchema = z.object({
  name: z.string().trim().min(1),
  type: cryoContainerTypeSchema,
  parentContainerId: z.string().trim().min(1).nullable().optional(),
  slotPosition: z.string().trim().min(1).nullable().optional(),
  locationLabel: z.string().trim().nullable().optional(),
  capacity: z.number().int().positive().nullable().optional(),
  owner: z.string().trim().max(160).nullable().optional(),
  color: z.string().trim().max(64).nullable().optional(),
  sessionDate: z.string().trim().max(32).nullable().optional(),
  microscopeContainerId: z.string().trim().min(1).nullable().optional(),
  instrumentRegistryId: z.number().int().positive().nullable().optional()
});

const cryoGridCreateSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().nullable().optional(),
  containerId: z.string().trim().min(1).nullable().optional(),
  slotPosition: z.string().trim().min(1).nullable().optional(),
  status: cryoGridStatusSchema.optional(),
  metadata: z.record(z.unknown()).nullable().optional(),
  isPublic: z.boolean().optional()
});

const cryoGridTransferSchema = z.object({
  containerId: z.string().trim().min(1).nullable().optional(),
  slotPosition: z.string().trim().min(1).nullable().optional(),
  notes: z.string().trim().nullable().optional()
});

const cryoGridStatusUpdateSchema = z.object({
  status: cryoGridStatusSchema,
  notes: z.string().trim().nullable().optional()
});

const cryoGridMetadataPatchSchema = z.object({
  metadata: z.record(z.unknown())
});

const cryoGridCollectionRunWriteSchema = z.object({
  microscopeContainerId: z.string().trim().min(1).nullable().optional(),
  microscopeName: z.string().trim().max(160).nullable().optional(),
  sessionId: z.string().trim().max(160).nullable().optional(),
  magnification: z.number().nullable().optional(),
  pixelSizeA: z.number().nullable().optional(),
  defocusRange: z.string().trim().max(160).nullable().optional(),
  doseEPerA2: z.number().nullable().optional(),
  doseEPerPixPerS: z.number().nullable().optional(),
  exposureTimeS: z.number().nullable().optional(),
  fractions: z.number().int().nullable().optional(),
  frames: z.number().int().nullable().optional(),
  moviesCollected: z.number().int().nullable().optional(),
  notes: z.string().trim().nullable().optional()
});

const storageLayoutPresetSchema = z.enum(["mixed_5_6", "all_5"]);

const storageFreezerCreateSchema = z.object({
  name: z.string().trim().min(1),
  layoutPreset: storageLayoutPresetSchema,
  notes: z.string().trim().max(2000).nullable().optional()
});

const storageFreezerUpdateSchema = z.object({
  name: z.string().trim().min(1),
  notes: z.string().trim().max(2000).nullable().optional()
});

const storageOwnerUpdateSchema = z.object({
  ownerUserId: z.number().int().positive().nullable().optional(),
  ownerLabel: z.string().trim().max(160).nullable().optional()
});

const storageAssignmentWriteSchema = z.object({
  registryId: z.number().int().positive(),
  drawerId: z.string().trim().min(1),
  slotIndex: z.number().int().min(0).max(31)
});

const storageCustomLabelWriteSchema = z.object({
  drawerId: z.string().trim().min(1),
  slotIndex: z.number().int().min(0).max(31),
  label: z.string().trim().min(1).max(160)
});

app.get("/api/cryo/overview", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  try {
    const overview = await buildCryoTrackerOverview(db, user);
    res.json(overview);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load cryo tracker.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/cryo/containers", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = cryoContainerWriteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const containers = await listCryoContainers(db);
    const containersById = new Map(containers.map((container) => [container.id, container]));
    const microscopeContainerId =
      parsed.data.type === "microscope_session"
        ? normalizeOptionalText(parsed.data.microscopeContainerId)
        : null;
    const instrumentRegistryId = parsed.data.instrumentRegistryId ?? null;
    const owner =
      parsed.data.type === "puck" || parsed.data.type === "microscope_session"
        ? normalizeOptionalText(parsed.data.owner)
        : null;
    const color =
      parsed.data.type === "puck" || parsed.data.type === "puck_cane"
        ? normalizeOptionalText(parsed.data.color) ?? DEFAULT_CRYO_CONTAINER_COLOR
        : null;
    const sessionDate =
      parsed.data.type === "microscope_session"
        ? normalizeOptionalText(parsed.data.sessionDate)
        : null;
    if (microscopeContainerId) {
      const microscopeContainer = containersById.get(microscopeContainerId);
      if (!microscopeContainer || microscopeContainer.type !== "microscope") {
        return res.status(404).json({ error: "Linked microscope was not found." });
      }
    }
    if (instrumentRegistryId) {
      const access = await getRegistryAccess(db, instrumentRegistryId, user);
      if (!access.exists || !canReadRegistry(access)) {
        return res.status(404).json({ error: "Linked instrument was not found." });
      }
    }
    validateCryoContainerParent(parsed.data.type, parsed.data.parentContainerId ?? null, containersById);
    const parentContainer = parsed.data.parentContainerId
      ? containersById.get(parsed.data.parentContainerId) ?? null
      : null;
    const siblingContainers = containers.filter(
      (container) => container.parentContainerId === (parsed.data.parentContainerId ?? null)
    );
    const slotPosition = chooseCryoContainerSlotPosition(
      parentContainer,
      siblingContainers,
      parsed.data.slotPosition ?? null
    );
    await ensureCryoContainerSlotAvailable(
      db,
      parsed.data.parentContainerId ?? null,
      slotPosition
    );
    const sortOrder = siblingContainers.reduce((max, container) => Math.max(max, container.sortOrder ?? 0), 0) + 1;
    const now = new Date().toISOString();
    const id = crypto.randomUUID ? crypto.randomUUID() : crypto.randomBytes(12).toString("hex");
    await db.run(
      `INSERT INTO cryo_containers
       (id, name, type, parent_container_id, slot_position, location_label, capacity, owner, color, session_date, microscope_container_id, instrument_registry_id, sort_order, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      id,
      parsed.data.name.trim(),
      parsed.data.type,
      parsed.data.parentContainerId ?? null,
      slotPosition,
      parsed.data.parentContainerId ? null : normalizeOptionalText(parsed.data.locationLabel),
      parsed.data.capacity ?? defaultCryoContainerCapacity(parsed.data.type),
      owner,
      color,
      sessionDate,
      microscopeContainerId,
      instrumentRegistryId,
      sortOrder,
      user.id,
      now,
      now
    );
    await logAudit(db, user, "cryo.container.created", "cryo_container", null, {
      id,
      name: parsed.data.name.trim(),
      type: parsed.data.type
    });
    res.json({ id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create cryo container.";
    res.status(400).json({ error: message });
  }
});

app.put("/api/cryo/containers/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = cryoContainerWriteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const containerId = String(req.params.id ?? "").trim();
  if (!containerId) {
    return res.status(400).json({ error: "Invalid id." });
  }

  try {
    const existing = await db.get<{
      id: string;
      name: string;
      type: string;
      parent_container_id: string | null;
      slot_position: string | null;
      color: string | null;
      session_date: string | null;
      microscope_container_id: string | null;
      sort_order: number | null;
    }>(
      `SELECT id, name, type, parent_container_id, slot_position, color, session_date, microscope_container_id, sort_order
       FROM cryo_containers
       WHERE id = ?`,
      containerId
    );
    if (!existing) {
      return res.status(404).json({ error: "Container not found." });
    }
    if (parsed.data.type !== existing.type) {
      return res.status(400).json({ error: "Changing container type is not supported." });
    }
    const containers = await listCryoContainers(db);
    const containersById = new Map(containers.map((container) => [container.id, container]));
    const microscopeContainerId =
      parsed.data.type === "microscope_session"
        ? normalizeOptionalText(parsed.data.microscopeContainerId) ??
          normalizeOptionalText(existing.microscope_container_id)
        : null;
    const instrumentRegistryId = parsed.data.instrumentRegistryId ?? null;
    const owner =
      parsed.data.type === "puck" || parsed.data.type === "microscope_session"
        ? normalizeOptionalText(parsed.data.owner)
        : null;
    const color =
      parsed.data.type === "puck" || parsed.data.type === "puck_cane"
        ? normalizeOptionalText(parsed.data.color) ??
          normalizeOptionalText(existing.color) ??
          DEFAULT_CRYO_CONTAINER_COLOR
        : null;
    const sessionDate =
      parsed.data.type === "microscope_session"
        ? normalizeOptionalText(parsed.data.sessionDate) ??
          normalizeOptionalText(existing.session_date)
        : null;
    if (microscopeContainerId) {
      const microscopeContainer = containersById.get(microscopeContainerId);
      if (!microscopeContainer || microscopeContainer.type !== "microscope") {
        return res.status(404).json({ error: "Linked microscope was not found." });
      }
    }
    if (instrumentRegistryId) {
      const access = await getRegistryAccess(db, instrumentRegistryId, user);
      if (!access.exists || !canReadRegistry(access)) {
        return res.status(404).json({ error: "Linked instrument was not found." });
      }
    }
    validateCryoContainerParent(
      parsed.data.type,
      parsed.data.parentContainerId ?? null,
      containersById,
      containerId
    );
    const destinationParentId = parsed.data.parentContainerId ?? null;
    const destinationParent = destinationParentId
      ? containersById.get(destinationParentId) ?? null
      : null;
    const siblingContainers = containers.filter(
      (container) => container.parentContainerId === destinationParentId && container.id !== containerId
    );
    const slotPosition = chooseCryoContainerSlotPosition(
      destinationParent,
      siblingContainers,
      parsed.data.slotPosition ?? null,
      containerId,
      destinationParentId === existing.parent_container_id ? existing.slot_position ?? null : null
    );
    await ensureCryoContainerSlotAvailable(db, destinationParentId, slotPosition, containerId);
    const sortOrder =
      destinationParentId === existing.parent_container_id
        ? existing.sort_order ?? 0
        : siblingContainers.reduce((max, container) => Math.max(max, container.sortOrder ?? 0), 0) + 1;
    const now = new Date().toISOString();
    await db.run(
      `UPDATE cryo_containers
       SET name = ?,
           parent_container_id = ?,
           slot_position = ?,
           location_label = ?,
           capacity = ?,
           owner = ?,
           color = ?,
           session_date = ?,
           microscope_container_id = ?,
           instrument_registry_id = ?,
           sort_order = ?,
           updated_at = ?
       WHERE id = ?`,
      parsed.data.name.trim(),
      destinationParentId,
      slotPosition,
      destinationParentId ? null : normalizeOptionalText(parsed.data.locationLabel),
      parsed.data.capacity ?? defaultCryoContainerCapacity(parsed.data.type),
      owner,
      color,
      sessionDate,
      microscopeContainerId,
      instrumentRegistryId,
      sortOrder,
      now,
      containerId
    );
    await logAudit(db, user, "cryo.container.updated", "cryo_container", null, {
      id: containerId,
      name: parsed.data.name.trim()
    });
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update cryo container.";
    res.status(400).json({ error: message });
  }
});

app.delete("/api/cryo/containers/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const containerId = String(req.params.id ?? "").trim();
  if (!containerId) {
    return res.status(400).json({ error: "Invalid id." });
  }

  try {
    const existing = await db.get<{ id: string; name: string }>(
      "SELECT id, name FROM cryo_containers WHERE id = ?",
      containerId
    );
    if (!existing) {
      return res.status(404).json({ error: "Container not found." });
    }
    const childContainer = await db.get<{ id: string }>(
      "SELECT id FROM cryo_containers WHERE parent_container_id = ? LIMIT 1",
      containerId
    );
    if (childContainer) {
      return res.status(400).json({ error: "Move or remove child containers first." });
    }
    const occupied = await db.get<{ registry_id: number }>(
      "SELECT registry_id FROM cryo_grid_state WHERE container_id = ? LIMIT 1",
      containerId
    );
    if (occupied) {
      return res.status(400).json({ error: "Move grids out of this container before deleting it." });
    }
    const sessionLoadHistory = await db.get<{ id: number }>(
      "SELECT id FROM cryo_session_load_entries WHERE load_container_id = ? LIMIT 1",
      containerId
    );
    if (sessionLoadHistory) {
      return res.status(400).json({ error: "This session load already has recorded history and cannot be deleted." });
    }
    await db.run("DELETE FROM cryo_containers WHERE id = ?", containerId);
    await logAudit(db, user, "cryo.container.deleted", "cryo_container", null, {
      id: containerId,
      name: existing.name
    });
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete cryo container.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/cryo/grids", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = cryoGridCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const containers = await listCryoContainers(db);
    const containersById = new Map(containers.map((container) => [container.id, container]));
    const destinationContainer = parsed.data.containerId
      ? containersById.get(parsed.data.containerId) ?? null
      : null;
    validateCryoSlotAssignment(destinationContainer, parsed.data.slotPosition ?? null);
    const status = parsed.data.status ?? "made";
    const locationLabel = buildCryoLocationLabel(
      containersById,
      destinationContainer?.id ?? null,
      parsed.data.slotPosition ?? null
    );
    const initialMetadata = stripUndefinedRecord({
      ...((parsed.data.metadata && typeof parsed.data.metadata === "object"
        ? parsed.data.metadata
        : {}) as Record<string, unknown>),
      gridStatus: status,
      gridStorageLocation: locationLabel ?? undefined
    });

    await db.run("BEGIN");
    try {
      const registryResult = await createRegistryItemRecord(db, user, {
        name: parsed.data.name.trim(),
        kind: "Cryo-EM Grid",
        description: normalizeOptionalText(parsed.data.description),
        isPublic: Boolean(parsed.data.isPublic),
        metadata: initialMetadata
      });
      await ensureCryoSlotAvailable(
        db,
        destinationContainer?.id ?? null,
        parsed.data.slotPosition ?? null,
        registryResult.id
      );
      const now = new Date().toISOString();
      await upsertCryoGridState(
        db,
        registryResult.id,
        {
          containerId: destinationContainer?.id ?? null,
          slotPosition: parsed.data.slotPosition ?? null,
          status
        },
        user.id,
        now
      );
      await recordCryoSessionLoadTransfer(
        db,
        registryResult.id,
        null,
        destinationContainer,
        parsed.data.slotPosition ?? null,
        null,
        user.id,
        now,
        containersById
      );
      await appendCryoGridEvent(db, {
        registryId: registryResult.id,
        eventType: "created",
        toContainerId: destinationContainer?.id ?? null,
        toSlotPosition: parsed.data.slotPosition ?? null,
        status,
        metadata: initialMetadata,
        userId: user.id,
        createdAt: now
      });
      await db.run("COMMIT");
      res.json({ id: registryResult.id });
    } catch (error) {
      try {
        await db.run("ROLLBACK");
      } catch {
        // no-op
      }
      throw error;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create cryo grid.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/cryo/grids/:id/transfer", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryId = Number(req.params.id);
  if (!Number.isFinite(registryId)) {
    return res.status(400).json({ error: "Invalid id." });
  }
  const parsed = cryoGridTransferSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const access = await getRegistryAccess(db, registryId, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Cryo grid not found." });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryRow = await db.get<{ id: number; kind: string }>(
    "SELECT id, kind FROM registry_items WHERE id = ?",
    registryId
  );
  if (!registryRow || registryRow.kind !== "Cryo-EM Grid") {
    return res.status(404).json({ error: "Cryo grid not found." });
  }

  try {
    const containers = await listCryoContainers(db);
    const containersById = new Map(containers.map((container) => [container.id, container]));
    const destinationContainer = parsed.data.containerId
      ? containersById.get(parsed.data.containerId) ?? null
      : null;
    validateCryoSlotAssignment(destinationContainer, parsed.data.slotPosition ?? null);
    const existingState = (await fetchCryoGridStateMap(db, [registryId])).get(registryId) ?? null;
    await ensureCryoSlotAvailable(
      db,
      destinationContainer?.id ?? null,
      parsed.data.slotPosition ?? null,
      registryId
    );
    const locationLabel = buildCryoLocationLabel(
      containersById,
      destinationContainer?.id ?? null,
      parsed.data.slotPosition ?? null
    );
    const nextStatus = normalizeCryoGridStatus(existingState?.status ?? "made");
    const now = new Date().toISOString();
    await db.run("BEGIN");
    try {
      await upsertCryoGridState(
        db,
        registryId,
        {
          containerId: destinationContainer?.id ?? null,
          slotPosition: parsed.data.slotPosition ?? null,
          status: nextStatus
        },
        user.id,
        now
      );
      await recordCryoSessionLoadTransfer(
        db,
        registryId,
        existingState,
        destinationContainer,
        parsed.data.slotPosition ?? null,
        normalizeOptionalText(parsed.data.notes),
        user.id,
        now,
        containersById
      );
      await mergeRegistryMetadataPatch(db, registryId, {
        gridStorageLocation: locationLabel ?? undefined,
        gridStatus: nextStatus
      });
      await appendCryoGridEvent(db, {
        registryId,
        eventType: "transfer",
        fromContainerId: existingState?.containerId ?? null,
        fromSlotPosition: existingState?.slotPosition ?? null,
        toContainerId: destinationContainer?.id ?? null,
        toSlotPosition: parsed.data.slotPosition ?? null,
        status: nextStatus,
        notes: normalizeOptionalText(parsed.data.notes),
        userId: user.id,
        createdAt: now
      });
      await logAudit(db, user, "cryo.grid.transferred", "registry", registryId, {
        toContainerId: destinationContainer?.id ?? null,
        toSlotPosition: normalizeCryoSlotPosition(parsed.data.slotPosition)
      });
      await db.run("COMMIT");
      res.json({ ok: true });
    } catch (error) {
      try {
        await db.run("ROLLBACK");
      } catch {
        // no-op
      }
      throw error;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to transfer cryo grid.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/cryo/grids/:id/status", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryId = Number(req.params.id);
  if (!Number.isFinite(registryId)) {
    return res.status(400).json({ error: "Invalid id." });
  }
  const parsed = cryoGridStatusUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const access = await getRegistryAccess(db, registryId, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Cryo grid not found." });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryRow = await db.get<{ id: number; kind: string }>(
    "SELECT id, kind FROM registry_items WHERE id = ?",
    registryId
  );
  if (!registryRow || registryRow.kind !== "Cryo-EM Grid") {
    return res.status(404).json({ error: "Cryo grid not found." });
  }

  try {
    const containers = await listCryoContainers(db);
    const containersById = new Map(containers.map((container) => [container.id, container]));
    const existingState = (await fetchCryoGridStateMap(db, [registryId])).get(registryId) ?? null;
    const currentLocationLabel = buildCryoLocationLabel(
      containersById,
      existingState?.containerId ?? null,
      existingState?.slotPosition ?? null
    );
    const now = new Date().toISOString();
    await db.run("BEGIN");
    try {
      await upsertCryoGridState(
        db,
        registryId,
        {
          containerId: existingState?.containerId ?? null,
          slotPosition: existingState?.slotPosition ?? null,
          status: parsed.data.status
        },
        user.id,
        now
      );
      await mergeRegistryMetadataPatch(db, registryId, {
        gridStatus: parsed.data.status,
        gridStorageLocation: currentLocationLabel ?? undefined
      });
      await appendCryoGridEvent(db, {
        registryId,
        eventType: "status",
        fromContainerId: existingState?.containerId ?? null,
        fromSlotPosition: existingState?.slotPosition ?? null,
        toContainerId: existingState?.containerId ?? null,
        toSlotPosition: existingState?.slotPosition ?? null,
        status: parsed.data.status,
        notes: normalizeOptionalText(parsed.data.notes),
        userId: user.id,
        createdAt: now
      });
      await logAudit(db, user, "cryo.grid.status_updated", "registry", registryId, {
        status: parsed.data.status
      });
      await db.run("COMMIT");
      res.json({ ok: true });
    } catch (error) {
      try {
        await db.run("ROLLBACK");
      } catch {
        // no-op
      }
      throw error;
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update cryo grid status.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/cryo/grids/:id/metadata", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryId = Number(req.params.id);
  if (!Number.isFinite(registryId)) {
    return res.status(400).json({ error: "Invalid id." });
  }
  const parsed = cryoGridMetadataPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const access = await getRegistryAccess(db, registryId, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Cryo grid not found." });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryRow = await db.get<{ id: number; kind: string }>(
    "SELECT id, kind FROM registry_items WHERE id = ?",
    registryId
  );
  if (!registryRow || registryRow.kind !== "Cryo-EM Grid") {
    return res.status(404).json({ error: "Cryo grid not found." });
  }

  try {
    const nextMetadata = await mergeRegistryMetadataPatch(db, registryId, parsed.data.metadata);
    await appendCryoGridEvent(db, {
      registryId,
      eventType: "metadata",
      metadata: parsed.data.metadata,
      userId: user.id,
      createdAt: new Date().toISOString()
    });
    await logAudit(db, user, "cryo.grid.metadata_updated", "registry", registryId, {
      metadataKeys: Object.keys(parsed.data.metadata),
      hasSampleRefId: Boolean(asPositiveRegistryId(nextMetadata?.sampleRefId))
    });
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update cryo grid metadata.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/cryo/grids/:id/collection-runs", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryId = Number(req.params.id);
  if (!Number.isFinite(registryId)) {
    return res.status(400).json({ error: "Invalid id." });
  }
  const parsed = cryoGridCollectionRunWriteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const access = await getRegistryAccess(db, registryId, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Cryo grid not found." });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryRow = await db.get<{ id: number; kind: string }>(
    "SELECT id, kind FROM registry_items WHERE id = ?",
    registryId
  );
  if (!registryRow || registryRow.kind !== "Cryo-EM Grid") {
    return res.status(404).json({ error: "Cryo grid not found." });
  }

  const microscopeContainerId = normalizeOptionalText(parsed.data.microscopeContainerId);
  if (microscopeContainerId) {
    const microscopeContainer = await db.get<{ id: string; type: string }>(
      "SELECT id, type FROM cryo_containers WHERE id = ?",
      microscopeContainerId
    );
    if (!microscopeContainer || microscopeContainer.type !== "microscope") {
      return res.status(404).json({ error: "Linked microscope was not found." });
    }
  }

  const now = new Date().toISOString();
  const result = await db.run(
    `INSERT INTO cryo_grid_collection_runs
     (registry_id, microscope_container_id, microscope_name, session_id, magnification, pixel_size_a, defocus_range, dose_e_per_a2, dose_e_per_pix_per_s, exposure_time_s, fractions, frames, movies_collected, notes, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    registryId,
    microscopeContainerId,
    normalizeOptionalText(parsed.data.microscopeName),
    normalizeOptionalText(parsed.data.sessionId),
    parsed.data.magnification ?? null,
    parsed.data.pixelSizeA ?? null,
    normalizeOptionalText(parsed.data.defocusRange),
    parsed.data.doseEPerA2 ?? null,
    parsed.data.doseEPerPixPerS ?? null,
    parsed.data.exposureTimeS ?? null,
    parsed.data.fractions ?? null,
    parsed.data.frames ?? null,
    parsed.data.moviesCollected ?? null,
    normalizeOptionalText(parsed.data.notes),
    user.id,
    now,
    now
  );
  await appendCryoGridEvent(db, {
    registryId,
    eventType: "collection_run",
    metadata: stripUndefinedRecord({
      collectionRunId: Number(result.lastID ?? 0),
      microscopeContainerId: microscopeContainerId ?? undefined,
      microscopeName: normalizeOptionalText(parsed.data.microscopeName) ?? undefined,
      sessionId: normalizeOptionalText(parsed.data.sessionId) ?? undefined
    }),
    userId: user.id,
    createdAt: now
  });
  await logAudit(db, user, "cryo.grid.collection_run_created", "registry", registryId, {
    collectionRunId: Number(result.lastID ?? 0)
  });
  res.json({ id: Number(result.lastID ?? 0) });
});

app.put("/api/cryo/collection-runs/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const runId = Number(req.params.id);
  if (!Number.isFinite(runId)) {
    return res.status(400).json({ error: "Invalid id." });
  }
  const parsed = cryoGridCollectionRunWriteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const existingRun = await db.get<{ id: number; registry_id: number }>(
    "SELECT id, registry_id FROM cryo_grid_collection_runs WHERE id = ?",
    runId
  );
  if (!existingRun) {
    return res.status(404).json({ error: "Collection run not found." });
  }
  const access = await getRegistryAccess(db, existingRun.registry_id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Cryo grid not found." });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const microscopeContainerId = normalizeOptionalText(parsed.data.microscopeContainerId);
  if (microscopeContainerId) {
    const microscopeContainer = await db.get<{ id: string; type: string }>(
      "SELECT id, type FROM cryo_containers WHERE id = ?",
      microscopeContainerId
    );
    if (!microscopeContainer || microscopeContainer.type !== "microscope") {
      return res.status(404).json({ error: "Linked microscope was not found." });
    }
  }

  const now = new Date().toISOString();
  await db.run(
    `UPDATE cryo_grid_collection_runs
     SET microscope_container_id = ?,
         microscope_name = ?,
         session_id = ?,
         magnification = ?,
         pixel_size_a = ?,
         defocus_range = ?,
         dose_e_per_a2 = ?,
         dose_e_per_pix_per_s = ?,
         exposure_time_s = ?,
         fractions = ?,
         frames = ?,
         movies_collected = ?,
         notes = ?,
         updated_at = ?
     WHERE id = ?`,
    microscopeContainerId,
    normalizeOptionalText(parsed.data.microscopeName),
    normalizeOptionalText(parsed.data.sessionId),
    parsed.data.magnification ?? null,
    parsed.data.pixelSizeA ?? null,
    normalizeOptionalText(parsed.data.defocusRange),
    parsed.data.doseEPerA2 ?? null,
    parsed.data.doseEPerPixPerS ?? null,
    parsed.data.exposureTimeS ?? null,
    parsed.data.fractions ?? null,
    parsed.data.frames ?? null,
    parsed.data.moviesCollected ?? null,
    normalizeOptionalText(parsed.data.notes),
    now,
    runId
  );
  await appendCryoGridEvent(db, {
    registryId: existingRun.registry_id,
    eventType: "collection_run",
    metadata: { collectionRunId: runId, action: "updated" },
    userId: user.id,
    createdAt: now
  });
  const run = await db.get<{
    id: number;
    registry_id: number;
    microscope_container_id: string | null;
    microscope_name: string | null;
    session_id: string | null;
    magnification: number | null;
    pixel_size_a: number | null;
    defocus_range: string | null;
    dose_e_per_a2: number | null;
    dose_e_per_pix_per_s: number | null;
    exposure_time_s: number | null;
    fractions: number | null;
    frames: number | null;
    movies_collected: number | null;
    notes: string | null;
    created_by: number | null;
    created_at: string;
    updated_at: string;
  }>(
    `SELECT id, registry_id, microscope_container_id, microscope_name, session_id, magnification, pixel_size_a, defocus_range, dose_e_per_a2, dose_e_per_pix_per_s, exposure_time_s, fractions, frames, movies_collected, notes, created_by, created_at, updated_at
     FROM cryo_grid_collection_runs
     WHERE id = ?`,
    runId
  );
  res.json({
    run: run
      ? {
          id: run.id,
          registryId: run.registry_id,
          microscopeContainerId: run.microscope_container_id,
          microscopeName: run.microscope_name,
          sessionId: run.session_id,
          magnification: run.magnification,
          pixelSizeA: run.pixel_size_a,
          defocusRange: run.defocus_range,
          doseEPerA2: run.dose_e_per_a2,
          doseEPerPixPerS: run.dose_e_per_pix_per_s,
          exposureTimeS: run.exposure_time_s,
          fractions: run.fractions,
          frames: run.frames,
          moviesCollected: run.movies_collected,
          notes: run.notes,
          createdByUserId: run.created_by,
          createdAt: run.created_at,
          updatedAt: run.updated_at
        }
      : null
  });
});

app.delete("/api/cryo/collection-runs/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const runId = Number(req.params.id);
  if (!Number.isFinite(runId)) {
    return res.status(400).json({ error: "Invalid id." });
  }
  const existingRun = await db.get<{ id: number; registry_id: number }>(
    "SELECT id, registry_id FROM cryo_grid_collection_runs WHERE id = ?",
    runId
  );
  if (!existingRun) {
    return res.status(404).json({ error: "Collection run not found." });
  }
  const access = await getRegistryAccess(db, existingRun.registry_id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Cryo grid not found." });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  await db.run("DELETE FROM cryo_grid_collection_runs WHERE id = ?", runId);
  await appendCryoGridEvent(db, {
    registryId: existingRun.registry_id,
    eventType: "collection_run",
    metadata: { collectionRunId: runId, action: "deleted" },
    userId: user.id,
    createdAt: new Date().toISOString()
  });
  res.json({ ok: true });
});

app.get("/api/storage/overview", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  try {
    const overview = await buildStorageOverview(db, user);
    res.json(overview);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load storage overview.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/storage/freezers", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Only administrators can create freezers." });
  }
  const parsed = storageFreezerCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const id = await createStorageFreezerRecords(db, user, parsed.data);
    res.json({ id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create freezer.";
    res.status(400).json({ error: message });
  }
});

app.put("/api/storage/freezers/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Only administrators can edit freezers." });
  }
  const parsed = storageFreezerUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const freezerId = String(req.params.id ?? "").trim();
  if (!freezerId) {
    return res.status(400).json({ error: "Invalid freezer id." });
  }
  const existing = await db.get<{ id: string }>("SELECT id FROM storage_freezers WHERE id = ?", freezerId);
  if (!existing) {
    return res.status(404).json({ error: "Freezer not found." });
  }
  const now = new Date().toISOString();
  await db.run(
    `UPDATE storage_freezers
     SET name = ?, notes = ?, updated_at = ?
     WHERE id = ?`,
    parsed.data.name.trim(),
    normalizeOptionalText(parsed.data.notes),
    now,
    freezerId
  );
  await logAudit(db, user, "storage.freezer.updated", "storage_freezer", null, {
    freezerId,
    name: parsed.data.name.trim()
  });
  res.json({ ok: true });
});

app.delete("/api/storage/freezers/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Only administrators can delete freezers." });
  }
  const freezerId = String(req.params.id ?? "").trim();
  if (!freezerId) {
    return res.status(400).json({ error: "Invalid freezer id." });
  }
  const existing = await db.get<{ id: string; name: string }>(
    "SELECT id, name FROM storage_freezers WHERE id = ?",
    freezerId
  );
  if (!existing) {
    return res.status(404).json({ error: "Freezer not found." });
  }
  const occupied = await db.get<{ registry_id: number }>(
    `SELECT storage_registry_assignments.registry_id
     FROM storage_registry_assignments
     JOIN storage_drawers ON storage_drawers.id = storage_registry_assignments.drawer_id
     JOIN storage_racks ON storage_racks.id = storage_drawers.rack_id
     WHERE storage_racks.freezer_id = ?
     LIMIT 1`,
    freezerId
  );
  if (occupied) {
    return res.status(400).json({ error: "Remove drawer assignments before deleting this freezer." });
  }
  await db.run(
    `DELETE FROM storage_drawer_custom_labels
     WHERE drawer_id IN (
       SELECT storage_drawers.id
       FROM storage_drawers
       JOIN storage_racks ON storage_racks.id = storage_drawers.rack_id
       WHERE storage_racks.freezer_id = ?
     )`,
    freezerId
  );
  await db.run(
    `DELETE FROM storage_drawers
     WHERE rack_id IN (SELECT id FROM storage_racks WHERE freezer_id = ?)`,
    freezerId
  );
  await db.run("DELETE FROM storage_racks WHERE freezer_id = ?", freezerId);
  await db.run("DELETE FROM storage_freezers WHERE id = ?", freezerId);
  await logAudit(db, user, "storage.freezer.deleted", "storage_freezer", null, {
    freezerId,
    name: existing.name
  });
  res.json({ ok: true });
});

app.put("/api/storage/racks/:id/owner", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Only administrators can assign rack owners." });
  }
  const parsed = storageOwnerUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const rackId = String(req.params.id ?? "").trim();
  const rack = await getStorageRackWithFreezer(db, rackId);
  if (!rack) {
    return res.status(404).json({ error: "Rack not found." });
  }
  await setStorageNodeOwner(db, {
    table: "storage_racks",
    id: rackId,
    ownerUserId: parsed.data.ownerUserId ?? null,
    ownerLabel: parsed.data.ownerLabel ?? null
  });
  await logAudit(db, user, "storage.rack.owner_updated", "storage_rack", null, {
    rackId,
    freezerId: rack.freezer_id,
    ownerUserId: parsed.data.ownerUserId ?? null,
    ownerLabel: normalizeOptionalText(parsed.data.ownerLabel)
  });
  res.json({ ok: true });
});

app.put("/api/storage/drawers/:id/owner", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = storageOwnerUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const drawerId = String(req.params.id ?? "").trim();
  const drawer = await getStorageDrawerWithRack(db, drawerId);
  if (!drawer) {
    return res.status(404).json({ error: "Drawer not found." });
  }
  await setStorageNodeOwner(db, {
    table: "storage_drawers",
    id: drawerId,
    ownerUserId: parsed.data.ownerUserId ?? null,
    ownerLabel: parsed.data.ownerLabel ?? null
  });
  await logAudit(db, user, "storage.drawer.owner_updated", "storage_drawer", null, {
    drawerId,
    rackId: drawer.rack_id,
    freezerId: drawer.freezer_id,
    ownerUserId: parsed.data.ownerUserId ?? null,
    ownerLabel: normalizeOptionalText(parsed.data.ownerLabel)
  });
  res.json({ ok: true });
});

app.post("/api/storage/assignments", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = storageAssignmentWriteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    await assignRegistryItemToStorage(db, user, parsed.data);
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to assign registry item.";
    res.status(400).json({ error: message });
  }
});

app.put("/api/storage/drawers/:id/slots/:slotIndex/custom-label", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const drawerId = String(req.params.id ?? "").trim();
  const slotIndex = Number(req.params.slotIndex);
  const parsed = storageCustomLabelWriteSchema.safeParse({
    drawerId,
    slotIndex,
    label: req.body?.label
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    await upsertStorageCustomLabel(db, user, parsed.data);
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save custom slot label.";
    res.status(400).json({ error: message });
  }
});

app.delete("/api/storage/drawers/:id/slots/:slotIndex", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const drawerId = String(req.params.id ?? "").trim();
  const slotIndex = Number(req.params.slotIndex);
  if (!drawerId || !Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex > 31) {
    return res.status(400).json({ error: "Invalid storage slot." });
  }
  try {
    await clearStorageDrawerSlot(db, user, { drawerId, slotIndex });
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to clear storage slot.";
    res.status(400).json({ error: message });
  }
});

app.delete("/api/storage/assignments/:registryId", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryId = Number(req.params.registryId);
  if (!Number.isFinite(registryId)) {
    return res.status(400).json({ error: "Invalid registry id." });
  }
  try {
    await removeStorageAssignment(db, user, registryId);
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to remove storage assignment.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.get("/api/profile", (_req, res) => {
  res.json(getClientProfile());
});

app.get("/api/home/upgrades", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const items = loadDailyHomeUpgradesFromGit();
  res.json({
    generatedOn: new Date().toISOString(),
    items
  });
});

app.get("/api/theme", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  res.json(loadCalendarThemeForUser(user.id));
});

app.post("/api/theme", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const themeId = typeof req.body?.themeId === "string" ? req.body.themeId : "sage";
  const customTheme =
    req.body?.customTheme && typeof req.body.customTheme === "object" ? req.body.customTheme : null;
  saveCalendarThemeForUser(user.id, { themeId, customTheme });
  res.json({ ok: true });
});

app.get("/api/registry/table-preferences", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const preferences = await loadRegistryTablePreferencesForUser(db, user.id);
    res.json({ preferences });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load registry table preferences.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/registry/table-preferences", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const parsed = registryTablePreferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    await saveRegistryTablePreferencesForUser(db, user.id, parsed.data.preferences);
    res.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save registry table preferences.";
    res.status(500).json({ error: message });
  }
});

app.get("/api/calendar/experiments", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const experiments = await listCalendarExperimentsForUser(db, user.id);
    res.json(experiments);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load experiments";
    res.status(500).json({ error: message });
  }
});

app.post("/api/calendar/experiments", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const result = await calendarCreateExperiment(user, req.body?.experiment ?? {});
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create experiment";
    res.status(400).json({ error: message });
  }
});

app.post("/api/calendar/series/bulk", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarBulkUpsertSeries(db, user, req.body ?? {});
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save series";
    res.status(400).json({ error: message });
  }
});

app.put("/api/calendar/experiments/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarUpdateExperiment(db, user.id, req.params.id, req.body?.experiment ?? {});
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update experiment";
    res.status(404).json({ error: message });
  }
});

app.delete("/api/calendar/experiments/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarDeleteExperiment(db, user.id, req.params.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete experiment";
    res.status(404).json({ error: message });
  }
});

app.post("/api/calendar/sync/pull", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarSyncPull(db, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sync failed";
    res.status(500).json({ error: message });
  }
});

app.post("/api/calendar/sync/push", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarSyncPush(db, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sync failed";
    res.status(500).json({ error: message });
  }
});

app.get("/api/equipment-calendar", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  res.json(loadEquipmentCalendarStore());
});

app.get("/api/equipment-calendar/displays/:equipmentRef.png", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;

  const store = loadEquipmentCalendarStore();
  const equipmentRef = String(req.params.equipmentRef ?? "").trim();
  if (!equipmentRef) {
    return res.status(400).json({ error: "Missing equipment reference." });
  }
  if (!resolveEquipmentDisplayItem(store, equipmentRef)) {
    return res.status(404).json({ error: "Equipment not found." });
  }

  const date = typeof req.query?.date === "string" ? req.query.date.trim() : undefined;
  const at = typeof req.query?.at === "string" ? req.query.at.trim() : undefined;

  try {
    const png = renderEquipmentDisplayPng(store, {
      equipmentRef,
      date,
      at,
      timeZone: EQUIPMENT_DISPLAY_TIME_ZONE
    });
    res.setHeader("Content-Type", "image/png");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Content-Disposition", `inline; filename="${equipmentRef.replace(/[^a-z0-9-]/gi, "-").toLowerCase() || "equipment"}-${date || "today"}.png"`);
    res.send(png);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to render equipment display.";
    res.status(message === "Equipment not found." ? 404 : 400).json({ error: message });
  }
});

app.post("/api/equipment-calendar/displays/:equipmentRef/publish", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const store = loadEquipmentCalendarStore();
  const equipmentRef = String(req.params.equipmentRef ?? "").trim();
  if (!equipmentRef) {
    return res.status(400).json({ error: "Missing equipment reference." });
  }
  if (!resolveEquipmentDisplayItem(store, equipmentRef)) {
    return res.status(404).json({ error: "Equipment not found." });
  }

  const date = typeof req.query?.date === "string" ? req.query.date.trim() : undefined;
  const at = typeof req.query?.at === "string" ? req.query.at.trim() : undefined;
  const publishCurrentAlias =
    date == null || date === "" ? true : date === getDisplayTodayDate(EQUIPMENT_DISPLAY_TIME_ZONE);
  const blobDisabledReason = getEquipmentDisplayBlobDisabledReason();
  if (blobDisabledReason) {
    return res.status(503).json({ error: blobDisabledReason });
  }

  try {
    const published = await publishEquipmentDisplayToBlob(store, {
      equipmentRef,
      date,
      at,
      timeZone: EQUIPMENT_DISPLAY_TIME_ZONE,
      prefix: EQUIPMENT_DISPLAY_BLOB_PREFIX,
      publishCurrentAlias
    });
    res.json({
      ok: true,
      ...published
    });
  } catch (error) {
    const { disabled, message } = handleEquipmentDisplayBlobPublishError(error);
    res.status(disabled ? 503 : message === "Equipment not found." ? 404 : 400).json({ error: message });
  }
});

app.post("/api/equipment-calendar/users", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  res.status(410).json({ error: "Manual equipment-calendar users are deprecated. Bookings now use authenticated users." });
});

app.post("/api/equipment-calendar/equipment", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = equipmentCalendarCreateItemSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = createEquipmentCalendarItem(parsed.data, user.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create equipment";
    res.status(400).json({ error: message });
  }
});

app.put("/api/equipment-calendar/equipment/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = equipmentCalendarUpdateItemSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = updateEquipmentCalendarItem(req.params.id, parsed.data);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update equipment";
    res.status(message === "Equipment not found." ? 404 : 400).json({ error: message });
  }
});

app.delete("/api/equipment-calendar/equipment/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  try {
    const result = deleteEquipmentCalendarItem(req.params.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete equipment";
    res.status(message === "Equipment not found." ? 404 : 400).json({ error: message });
  }
});

app.get("/api/equipment-calendar/admin/undo", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.json({ action: loadEquipmentCalendarUndoAction() });
});

app.post("/api/equipment-calendar/admin/undo", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  try {
    const result = undoEquipmentCalendarAdminAction();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to undo admin equipment action";
    res.status(409).json({ error: message });
  }
});

app.post("/api/equipment-calendar/bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const normalizedPayload = normalizeEquipmentBookingPayload(req.body, user.id);
  const parsed = equipmentCalendarCreateBookingsSchema.safeParse(normalizedPayload);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = createEquipmentCalendarBookings(parsed.data.bookings, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create bookings";
    res.status(error instanceof EquipmentCalendarFeedbackRequiredError ? 409 : 400).json({ error: message });
  }
});

app.put("/api/equipment-calendar/bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const parsed = equipmentCalendarUpdateBookingSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = updateEquipmentCalendarBooking(req.params.id, parsed.data.booking, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update booking";
    res.status(error instanceof EquipmentCalendarPermissionError ? 403 : 400).json({ error: message });
  }
});

app.delete("/api/equipment-calendar/bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawScope = typeof req.query?.scope === "string" ? req.query.scope : undefined;
  const scope: EquipmentCalendarDeleteScope = rawScope === "series" ? "series" : "single";
  if (rawScope && rawScope !== "single" && rawScope !== "series") {
    return res.status(400).json({ error: "Invalid delete scope." });
  }
  try {
    const result = deleteEquipmentCalendarBooking(req.params.id, user, scope);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete booking";
    if (error instanceof EquipmentCalendarPermissionError) {
      res.status(403).json({ error: message });
    } else {
      res.status(404).json({ error: message });
    }
  }
});

// Backward-compatible aliases for calendar/equipment APIs used by older agents/prompts.
app.get("/api/lab-calendar", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const experiments = await listCalendarExperimentsForUser(db, user.id);
    res.json(experiments);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load experiments";
    res.status(500).json({ error: message });
  }
});

app.get("/api/lab-calendar/experiments", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const experiments = await listCalendarExperimentsForUser(db, user.id);
    res.json(experiments);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load experiments";
    res.status(500).json({ error: message });
  }
});

app.post("/api/lab-calendar/experiments", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const result = await calendarCreateExperiment(user, req.body?.experiment ?? req.body ?? {});
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create experiment";
    res.status(400).json({ error: message });
  }
});

app.post("/api/lab-calendar/series/bulk", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarBulkUpsertSeries(db, user, req.body ?? {});
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to save series";
    res.status(400).json({ error: message });
  }
});

app.put("/api/lab-calendar/experiments/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarUpdateExperiment(db, user.id, req.params.id, req.body?.experiment ?? req.body ?? {});
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update experiment";
    res.status(404).json({ error: message });
  }
});

app.delete("/api/lab-calendar/experiments/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarDeleteExperiment(db, user.id, req.params.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete experiment";
    res.status(404).json({ error: message });
  }
});

app.post("/api/lab-calendar/sync/pull", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarSyncPull(db, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sync failed";
    res.status(500).json({ error: message });
  }
});

app.post("/api/lab-calendar/sync/push", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarSyncPush(db, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Sync failed";
    res.status(500).json({ error: message });
  }
});

app.get("/api/equipment", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const store = loadEquipmentCalendarStore();
  res.json(store.equipment);
});

app.post("/api/equipment", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = equipmentCalendarCreateItemSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = createEquipmentCalendarItem(parsed.data, user.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create equipment";
    res.status(400).json({ error: message });
  }
});

app.put("/api/equipment/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = equipmentCalendarUpdateItemSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = updateEquipmentCalendarItem(req.params.id, parsed.data);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update equipment";
    res.status(message === "Equipment not found." ? 404 : 400).json({ error: message });
  }
});

app.delete("/api/equipment/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  try {
    const result = deleteEquipmentCalendarItem(req.params.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete equipment";
    res.status(message === "Equipment not found." ? 404 : 400).json({ error: message });
  }
});

app.get("/api/equipment/admin/undo", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.json({ action: loadEquipmentCalendarUndoAction() });
});

app.post("/api/equipment/admin/undo", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  try {
    const result = undoEquipmentCalendarAdminAction();
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to undo admin equipment action";
    res.status(409).json({ error: message });
  }
});

app.get("/api/equipment-calendar/bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const store = loadEquipmentCalendarStore();
  res.json(store.bookings);
});

app.get("/api/equipment-calendar/pending-feedback", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const store = loadEquipmentCalendarStore();
  res.json({ booking: findPendingFeedbackBookingForUser(store, user.id) });
});

app.get("/api/equipment/bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const store = loadEquipmentCalendarStore();
  res.json(store.bookings);
});

app.get("/api/bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const store = loadEquipmentCalendarStore();
  res.json(store.bookings);
});

app.post("/api/bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const normalizedPayload = normalizeEquipmentBookingPayload(req.body, user.id);
  const parsed = equipmentCalendarCreateBookingsSchema.safeParse(normalizedPayload);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = createEquipmentCalendarBookings(parsed.data.bookings, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create bookings";
    res.status(error instanceof EquipmentCalendarFeedbackRequiredError ? 409 : 400).json({ error: message });
  }
});

app.post("/api/equipment/bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const normalizedPayload = normalizeEquipmentBookingPayload(req.body, user.id);
  const parsed = equipmentCalendarCreateBookingsSchema.safeParse(normalizedPayload);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = createEquipmentCalendarBookings(parsed.data.bookings, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create bookings";
    res.status(error instanceof EquipmentCalendarFeedbackRequiredError ? 409 : 400).json({ error: message });
  }
});

app.put("/api/bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawBooking =
    req.body && typeof req.body === "object" && req.body.booking && typeof req.body.booking === "object"
      ? req.body.booking
      : req.body;
  const parsed = equipmentCalendarUpdateBookingSchema.safeParse({ booking: rawBooking });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = updateEquipmentCalendarBooking(req.params.id, parsed.data.booking, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update booking";
    res.status(error instanceof EquipmentCalendarPermissionError ? 403 : 400).json({ error: message });
  }
});

app.put("/api/equipment/bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawBooking =
    req.body && typeof req.body === "object" && req.body.booking && typeof req.body.booking === "object"
      ? req.body.booking
      : req.body;
  const parsed = equipmentCalendarUpdateBookingSchema.safeParse({ booking: rawBooking });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = updateEquipmentCalendarBooking(req.params.id, parsed.data.booking, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update booking";
    res.status(error instanceof EquipmentCalendarPermissionError ? 403 : 400).json({ error: message });
  }
});

app.delete("/api/bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawScope = typeof req.query?.scope === "string" ? req.query.scope : undefined;
  const scope: EquipmentCalendarDeleteScope = rawScope === "series" ? "series" : "single";
  if (rawScope && rawScope !== "single" && rawScope !== "series") {
    return res.status(400).json({ error: "Invalid delete scope." });
  }
  try {
    const result = deleteEquipmentCalendarBooking(req.params.id, user, scope);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete booking";
    if (error instanceof EquipmentCalendarPermissionError) {
      res.status(403).json({ error: message });
    } else {
      res.status(404).json({ error: message });
    }
  }
});

app.delete("/api/equipment/bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawScope = typeof req.query?.scope === "string" ? req.query.scope : undefined;
  const scope: EquipmentCalendarDeleteScope = rawScope === "series" ? "series" : "single";
  if (rawScope && rawScope !== "single" && rawScope !== "series") {
    return res.status(400).json({ error: "Invalid delete scope." });
  }
  try {
    const result = deleteEquipmentCalendarBooking(req.params.id, user, scope);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete booking";
    if (error instanceof EquipmentCalendarPermissionError) {
      res.status(403).json({ error: message });
    } else {
      res.status(404).json({ error: message });
    }
  }
});

app.get("/api/calendar-events", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const experiments = await listCalendarExperimentsForUser(db, user.id);
    res.json(experiments);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load calendar events";
    res.status(500).json({ error: message });
  }
});

app.post("/api/calendar-events", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const eventInput =
    req.body && typeof req.body === "object" && req.body.event && typeof req.body.event === "object"
      ? req.body.event
      : req.body?.experiment ?? req.body ?? {};
  try {
    const result = await calendarCreateExperiment(user, eventInput);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create calendar event";
    res.status(400).json({ error: message });
  }
});

app.put("/api/calendar-events/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const eventInput =
    req.body && typeof req.body === "object" && req.body.event && typeof req.body.event === "object"
      ? req.body.event
      : req.body?.experiment ?? req.body ?? {};
  try {
    const db = await getDb();
    const result = await calendarUpdateExperiment(db, user.id, req.params.id, eventInput);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update calendar event";
    res.status(404).json({ error: message });
  }
});

app.delete("/api/calendar-events/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await calendarDeleteExperiment(db, user.id, req.params.id);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete calendar event";
    res.status(404).json({ error: message });
  }
});

app.get("/api/schedule", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  try {
    const db = await getDb();
    const experiments = await listCalendarExperimentsForUser(db, user.id);
    const equipmentStore = loadEquipmentCalendarStore();
    res.json({
      experiments: experiments.experiments,
      bookings: equipmentStore.bookings,
      equipment: equipmentStore.equipment
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to load schedule";
    res.status(500).json({ error: message });
  }
});

app.get("/api/resource-bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const store = loadEquipmentCalendarStore();
  res.json(store.bookings);
});

app.post("/api/resource-bookings", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const normalizedPayload = normalizeEquipmentBookingPayload(req.body, user.id);
  const parsed = equipmentCalendarCreateBookingsSchema.safeParse(normalizedPayload);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = createEquipmentCalendarBookings(parsed.data.bookings, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create bookings";
    res.status(error instanceof EquipmentCalendarFeedbackRequiredError ? 409 : 400).json({ error: message });
  }
});

app.put("/api/resource-bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawBooking =
    req.body && typeof req.body === "object" && req.body.booking && typeof req.body.booking === "object"
      ? req.body.booking
      : req.body;
  const parsed = equipmentCalendarUpdateBookingSchema.safeParse({ booking: rawBooking });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = updateEquipmentCalendarBooking(req.params.id, parsed.data.booking, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update booking";
    res.status(error instanceof EquipmentCalendarPermissionError ? 403 : 400).json({ error: message });
  }
});

app.delete("/api/resource-bookings/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawScope = typeof req.query?.scope === "string" ? req.query.scope : undefined;
  const scope: EquipmentCalendarDeleteScope = rawScope === "series" ? "series" : "single";
  if (rawScope && rawScope !== "single" && rawScope !== "series") {
    return res.status(400).json({ error: "Invalid delete scope." });
  }
  try {
    const result = deleteEquipmentCalendarBooking(req.params.id, user, scope);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete booking";
    if (error instanceof EquipmentCalendarPermissionError) {
      res.status(403).json({ error: message });
    } else {
      res.status(404).json({ error: message });
    }
  }
});

app.get("/api/equipment-calendar/events", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const store = loadEquipmentCalendarStore();
  res.json(store.bookings);
});

app.post("/api/equipment-calendar/events", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const normalizedPayload = normalizeEquipmentBookingPayload(req.body, user.id);
  const parsed = equipmentCalendarCreateBookingsSchema.safeParse(normalizedPayload);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = createEquipmentCalendarBookings(parsed.data.bookings, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to create equipment events";
    res.status(error instanceof EquipmentCalendarFeedbackRequiredError ? 409 : 400).json({ error: message });
  }
});

app.put("/api/equipment-calendar/events/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawBooking =
    req.body && typeof req.body === "object" && req.body.booking && typeof req.body.booking === "object"
      ? req.body.booking
      : req.body;
  const parsed = equipmentCalendarUpdateBookingSchema.safeParse({ booking: rawBooking });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const result = updateEquipmentCalendarBooking(req.params.id, parsed.data.booking, user);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to update equipment event";
    res.status(error instanceof EquipmentCalendarPermissionError ? 403 : 400).json({ error: message });
  }
});

app.delete("/api/equipment-calendar/events/:id", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const rawScope = typeof req.query?.scope === "string" ? req.query.scope : undefined;
  const scope: EquipmentCalendarDeleteScope = rawScope === "series" ? "series" : "single";
  if (rawScope && rawScope !== "single" && rawScope !== "series") {
    return res.status(400).json({ error: "Invalid delete scope." });
  }
  try {
    const result = deleteEquipmentCalendarBooking(req.params.id, user, scope);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Failed to delete equipment event";
    if (error instanceof EquipmentCalendarPermissionError) {
      res.status(403).json({ error: message });
    } else {
      res.status(404).json({ error: message });
    }
  }
});

app.get("/api/widgets/types", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  res.json({ types: widgetTypes });
});

app.post("/api/widgets/compute", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const parsed = widgetComputeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  try {
    const widget = await computeWidget(db, parsed.data);
    res.json(widget);
  } catch (error) {
    if (error instanceof WidgetComputationError) {
      return res.status(error.status).json({
        error: "widget_computation_failed",
        details: error.details
      });
    }
    res.status(500).json({ error: "widget_computation_failed" });
  }
});

const a280ToolRequestSchema = z.object({
  a280: z.number().finite().min(0),
  dilutionFactor: z.number().positive().max(1_000_000).default(1),
  pathLength: z.number().positive().max(100).default(1),
  epsilon: z.number().positive().max(1_000_000_000),
  molecularWeightDa: z.number().positive().max(100_000_000),
});

const BUFFER_LABEL_PRINTER_BASE_URL =
  (process.env.BUFFER_LABEL_PRINTER_BASE_URL ?? "http://192.0.2.10:8010").trim().replace(/\/+$/, "");

const bufferLabelPrinterPrintSchema = z.object({
  printer: z.string().trim().min(1),
  template: z.string().trim().min(1),
  copies: z.number().int().min(1).max(20),
  standardBuffer: z.string().trim().optional(),
  ghs: z.string().trim().optional(),
  name: z.string().trim().min(1),
  composition: z.string().trim().optional(),
  ph: z.string().trim().optional(),
  date: z.string().trim().optional(),
  initials: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  freeform: z.string().optional(),
  freeformAutoScale: z.boolean().optional().default(true)
});

type BufferLabelPrinterConfigPayload = {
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
  printersData: Record<string, Record<string, unknown>>;
  templatesData: Record<string, Record<string, unknown>>;
};

let bufferLabelPrinterConfigCache:
  | {
      fetchedAt: number;
      payload: BufferLabelPrinterConfigPayload;
    }
  | null = null;

function extractJsonScriptTag(html: string, id: string) {
  const pattern = new RegExp(
    `<script[^>]+id=["']${id}["'][^>]*>([\\s\\S]*?)<\\/script>`,
    "i"
  );
  const match = pattern.exec(html);
  if (!match?.[1]) {
    throw new Error(`Missing ${id} from buffer label printer page.`);
  }
  const parsed = safeParseJson(match[1].trim());
  if (!parsed || typeof parsed !== "object") {
    throw new Error(`Invalid ${id} payload from buffer label printer page.`);
  }
  return parsed as Record<string, unknown>;
}

function normalizeNestedRecordMap(value: Record<string, unknown>) {
  const result: Record<string, Record<string, unknown>> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      result[key] = entry as Record<string, unknown>;
    }
  }
  return result;
}

async function fetchBufferLabelPrinterConfigPayload() {
  const now = Date.now();
  if (bufferLabelPrinterConfigCache && now - bufferLabelPrinterConfigCache.fetchedAt < 5 * 60 * 1000) {
    return bufferLabelPrinterConfigCache.payload;
  }
  const response = await fetch(`${BUFFER_LABEL_PRINTER_BASE_URL}/`);
  if (!response.ok) {
    throw new Error(`Buffer label printer config request failed: ${response.status}`);
  }
  const html = await response.text();
  const payload: BufferLabelPrinterConfigPayload = {
    bufferData: extractJsonScriptTag(html, "buffer-data") as BufferLabelPrinterConfigPayload["bufferData"],
    ghsData: extractJsonScriptTag(html, "ghs-data") as BufferLabelPrinterConfigPayload["ghsData"],
    printersData: normalizeNestedRecordMap(extractJsonScriptTag(html, "printers-data")),
    templatesData: normalizeNestedRecordMap(extractJsonScriptTag(html, "templates-data"))
  };
  bufferLabelPrinterConfigCache = { fetchedAt: now, payload };
  return payload;
}

app.get("/api/tools/buffer-label-printer/config", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const payload = await fetchBufferLabelPrinterConfigPayload();
    res.json(payload);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load buffer label printer config.";
    res.status(502).json({ error: message });
  }
});

app.post("/api/tools/buffer-label-printer/print", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = bufferLabelPrinterPrintSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid label printer input." });
  }
  try {
    const formData = new FormData();
    formData.append("printer", parsed.data.printer);
    formData.append("template", parsed.data.template);
    formData.append("copies", String(parsed.data.copies));
    formData.append("standard_buffer", parsed.data.standardBuffer ?? "");
    formData.append("ghs", parsed.data.ghs ?? "");
    formData.append("name", parsed.data.name);
    formData.append("composition", parsed.data.composition ?? "");
    formData.append("ph", parsed.data.ph ?? "");
    formData.append("date", parsed.data.date ?? "");
    formData.append("initials", parsed.data.initials ?? "");
    formData.append("notes", parsed.data.notes ?? "");
    formData.append("freeform", parsed.data.freeform ?? "");
    if (parsed.data.freeformAutoScale) {
      formData.append("freeform_auto_scale", "on");
    }
    const response = await fetch(`${BUFFER_LABEL_PRINTER_BASE_URL}/print`, {
      method: "POST",
      body: formData
    });
    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>;
    if (!response.ok) {
      return res.status(502).json({
        error: typeof payload.error === "string" ? payload.error : `Print request failed: ${response.status}`
      });
    }
    res.json({
      ok: Boolean(payload.ok),
      message: typeof payload.message === "string" ? payload.message : "Printed."
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to print label.";
    res.status(502).json({ error: message });
  }
});

app.post("/api/tools/protein-parameters/run", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = proteinParametersToolRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error:
        parsed.error.issues[0]?.message ?? "Invalid protein parameters input.",
    });
  }

  try {
    const db = await getDb();
    const result = await runProteinParametersTool(db, user, parsed.data);
    res.json(result);
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Unable to run protein parameters tool.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/tools/a280/calculate", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = a280ToolRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({
      error: parsed.error.issues[0]?.message ?? "Invalid A280 calculator input.",
    });
  }

  const result = computeA280(parsed.data);
  res.json({
    input: parsed.data,
    ...result,
  });
});

app.post("/api/tools/grafix/simulate", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = grafixToolRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0]?.message ?? "Invalid GraFix simulator input." });
  }

  try {
    const db = await getDb();
    const result = await runGraFixTool(db, user, parsed.data);
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to run GraFix simulator.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/tools/bigbac/run", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = bigBacToolRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid BigBac input." });
  }

  try {
    const result = await runBigBacAssembler(parsed.data);
    res.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to run BigBac assembler.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/tools/plasmid/create", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = plasmidCreatorToolRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid plasmid input." });
  }

  try {
    const result = await runPlasmidCreatorTool(parsed.data);
    res.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to create plasmid.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/tools/pcr/calculate", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = pcrCalculatorToolRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid PCR input." });
  }

  try {
    const result = runPcrCalculatorTool(parsed.data);
    res.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to calculate PCR volumes.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/tools/buffer/calculate", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = bufferCalculatorToolRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res
      .status(400)
      .json({ error: parsed.error.issues[0]?.message ?? "Invalid buffer input." });
  }

  try {
    const result = runBufferCalculatorTool(parsed.data);
    res.json(result);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unable to calculate buffer recipe.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/tools/primer-designer/run", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  try {
    const payload = parsePrimerDesignerToolBody(req.body as Record<string, unknown>);
    const db = await getDb();
    const result = await runPrimerDesignerTool(db, user, payload);
    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.issues[0]?.message ?? "Invalid primer designer input." });
    }
    const message = error instanceof Error ? error.message : "Unable to run Primer Designer.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/tools/chromatogram/run", upload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const uploadedFilePath = req.file?.path ?? null;
  const cleanupUpload = () => {
    if (!uploadedFilePath) return;
    try {
      if (fs.existsSync(uploadedFilePath)) {
        fs.unlinkSync(uploadedFilePath);
      }
    } catch {
      // Best-effort cleanup for temporary tool uploads.
    }
  };

  const user = requireUser(authedReq, res);
  if (!user) {
    cleanupUpload();
    return;
  }
  if (!req.file) {
    cleanupUpload();
    return res.status(400).json({ error: "Upload a .res or .zip chromatogram file." });
  }

  try {
    const options = parseChromatogramToolForm(req.body as Record<string, unknown>);
    const db = await getDb();
    const result = await runChromatogramTool(
      db,
      user,
      {
        originalName: req.file.originalname,
        content: fs.readFileSync(req.file.path)
      },
      options
    );
    res.json(result);
  } catch (error) {
    if (error instanceof z.ZodError) {
      return res.status(400).json({ error: error.issues[0]?.message ?? "Invalid chromatogram input." });
    }
    const message = error instanceof Error ? error.message : "Unable to run chromatogram tool.";
    res.status(400).json({ error: message });
  } finally {
    cleanupUpload();
  }
});

app.post("/api/tools/chromatogram/inspect", upload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const uploadedFilePath = req.file?.path;
  const cleanupUpload = () => {
    if (!uploadedFilePath) return;
    try {
      if (fs.existsSync(uploadedFilePath)) {
        fs.unlinkSync(uploadedFilePath);
      }
    } catch {
      // Best-effort cleanup for temporary tool uploads.
    }
  };

  const user = requireUser(authedReq, res);
  if (!user) {
    cleanupUpload();
    return;
  }
  if (!req.file) {
    cleanupUpload();
    return res.status(400).json({ error: "Upload a .res or .zip chromatogram file." });
  }

  try {
    const db = await getDb();
    const result = await inspectChromatogramTool(db, user, {
      originalName: req.file.originalname,
      content: fs.readFileSync(req.file.path)
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to inspect chromatogram file.";
    res.status(400).json({ error: message });
  } finally {
    cleanupUpload();
  }
});

const signupRequestCreateSchema = z.object({
  email: z.string().email(),
  name: z.string().trim().min(1),
  initials: z.string().regex(/^[A-Za-z]{2,4}$/, "Initials must be 2-4 letters"),
  roles: z.array(z.enum(USER_ROLE_TAG_VALUES)).optional().default([])
});

const signupRequestDecisionSchema = z.object({
  decisionNote: z.string().trim().max(500).optional()
});

const feedbackSubmissionSchema = z.object({
  subject: z.string().trim().min(1).max(160),
  message: z.string().trim().min(1).max(4000),
  category: z.string().trim().max(80).optional(),
  anonymous: z.boolean().optional().default(false)
});

type SignupRequestRow = {
  id: number;
  name: string;
  initials: string;
  email: string;
  roles_json: string | null;
  status: "pending" | "approved" | "denied";
  decision_note: string | null;
  reviewed_by_user_id: number | null;
  approved_user_id: number | null;
  requested_at: string;
  reviewed_at: string | null;
  reviewed_by_name?: string | null;
};

function mapSignupRequestRow(row: SignupRequestRow) {
  const roles = normalizeRoleTags(safeParseJson(row.roles_json ?? "[]") ?? []);
  return {
    id: row.id,
    name: row.name,
    initials: row.initials,
    email: row.email,
    roles,
    status: row.status,
    decisionNote: row.decision_note,
    reviewedByUserId: row.reviewed_by_user_id,
    reviewedByName: row.reviewed_by_name ?? null,
    approvedUserId: row.approved_user_id,
    requestedAt: row.requested_at,
    reviewedAt: row.reviewed_at
  };
}

app.post("/api/auth/signup-request", async (req, res) => {
  const parsed = signupRequestCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const db = await getDb();
  const normalizedEmail = normalizeEmailAddress(parsed.data.email);
  const normalizedName = parsed.data.name.trim();
  const normalizedInitials = parsed.data.initials.toUpperCase();
  const normalizedRoles = normalizeRoleTags(parsed.data.roles);

  const existingUser = await db.get<{ id: number }>(
    "SELECT id FROM users WHERE LOWER(email) = LOWER(?)",
    normalizedEmail
  );
  if (existingUser) {
    return res.status(400).json({ error: "An account already exists for this email. Please sign in or reset your password." });
  }

  const pendingRequest = await db.get<{ id: number }>(
    "SELECT id FROM signup_requests WHERE LOWER(email) = LOWER(?) AND status = 'pending'",
    normalizedEmail
  );
  if (pendingRequest) {
    return res.status(400).json({ error: "A signup request for this email is already pending." });
  }

  const now = new Date().toISOString();
  const result = await db.run(
    `INSERT INTO signup_requests (name, initials, email, roles_json, status, requested_at)
     VALUES (?, ?, ?, ?, 'pending', ?)`,
    normalizedName,
    normalizedInitials,
    normalizedEmail,
    JSON.stringify(normalizedRoles),
    now
  );

  await db.run(
    "INSERT INTO audit_logs (action, entity_type, entity_id, details_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    "signup_request.submitted",
    "signup_request",
    Number(result.lastID),
    JSON.stringify({
      email: normalizedEmail,
      name: normalizedName,
      roles: normalizedRoles
    }),
    null,
    now
  );

  try {
    await sendSignupRequestNotificationEmails(
      db,
      {
        email: normalizedEmail,
        name: normalizedName,
        initials: normalizedInitials,
        roles: normalizedRoles
      },
      inferBaseUrlFromRequest(req)
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown delivery error";
    console.error(`[auth] signup-request notification delivery failed for ${normalizedEmail}: ${message}`);
  }

  return res.json({ ok: true, message: SIGNUP_REQUEST_SUCCESS_MESSAGE });
});

app.get("/api/auth/signup-requests", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const statusFilter = typeof req.query.status === "string" ? req.query.status.trim().toLowerCase() : "";
  const validStatuses = new Set(["pending", "approved", "denied"]);
  const db = await getDb();
  const rows =
    statusFilter && validStatuses.has(statusFilter)
      ? await db.all<Array<SignupRequestRow>>(
          `SELECT signup_requests.*,
                  reviewer.name AS reviewed_by_name
           FROM signup_requests
           LEFT JOIN users reviewer ON reviewer.id = signup_requests.reviewed_by_user_id
           WHERE signup_requests.status = ?
           ORDER BY signup_requests.requested_at DESC`,
          statusFilter
        )
      : await db.all<Array<SignupRequestRow>>(
          `SELECT signup_requests.*,
                  reviewer.name AS reviewed_by_name
           FROM signup_requests
           LEFT JOIN users reviewer ON reviewer.id = signup_requests.reviewed_by_user_id
           ORDER BY CASE signup_requests.status
             WHEN 'pending' THEN 0
             WHEN 'denied' THEN 1
             ELSE 2
           END,
           signup_requests.requested_at DESC`
        );
  return res.json(rows.map(mapSignupRequestRow));
});

app.post("/api/auth/signup-requests/:id/approve", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const requestId = Number(req.params.id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ error: "Invalid signup request id." });
  }

  const db = await getDb();
  const requestRow = await db.get<SignupRequestRow>(
    "SELECT * FROM signup_requests WHERE id = ?",
    requestId
  );
  if (!requestRow) {
    return res.status(404).json({ error: "Signup request not found." });
  }
  if (requestRow.status !== "pending") {
    return res.status(400).json({ error: `Signup request is already ${requestRow.status}.` });
  }
  const requestedRoles = normalizeRoleTags(safeParseJson(requestRow.roles_json ?? "[]") ?? []);
  const nextRole = primaryRoleFromRoleTags(requestedRoles);

  const existingUser = await db.get<{ id: number }>(
    "SELECT id FROM users WHERE LOWER(email) = LOWER(?)",
    requestRow.email
  );
  if (existingUser) {
    return res.status(409).json({ error: "A user with this email already exists." });
  }

  const temporaryPassword = generateTemporaryPassword();
  const passwordHash = await bcrypt.hash(temporaryPassword, 10);
  const now = new Date().toISOString();
  const userResult = await db.run(
    "INSERT INTO users (email, name, initials, password_hash, role, roles_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    requestRow.email,
    requestRow.name,
    requestRow.initials.toUpperCase(),
    passwordHash,
    nextRole,
    JSON.stringify(requestedRoles),
    now
  );
  const approvedUserId = Number(userResult.lastID);
  await ensureNotebookUserRootFolder(db, approvedUserId, requestRow.name, user.id);
  await ensureNotebookTemplateUserFolder(db, approvedUserId, requestRow.name, user.id);
  await db.run(
    `UPDATE signup_requests
     SET status = 'approved',
         reviewed_at = ?,
         reviewed_by_user_id = ?,
         approved_user_id = ?,
         decision_note = NULL
     WHERE id = ?`,
    now,
    user.id,
    approvedUserId,
    requestId
  );
  await logAudit(db, user, "signup_request.approved", "signup_request", requestId, {
    email: requestRow.email,
    approvedUserId,
    roles: requestedRoles
  });
  await logAudit(db, user, "user.created", "user", approvedUserId, {
    email: requestRow.email,
    name: requestRow.name,
    source: "signup_request",
    signupRequestId: requestId,
    roles: requestedRoles
  });

  try {
    await sendSignupApprovalEmail({
      email: requestRow.email,
      name: requestRow.name,
      temporaryPassword,
      baseUrl: inferBaseUrlFromRequest(req)
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown delivery error";
    console.error(`[auth] signup approval delivery failed for ${requestRow.email}: ${message}`);
    if (process.env.NODE_ENV !== "production") {
      return res.json({ ok: true, warning: `User approved, but approval email failed: ${message}` });
    }
    return res.json({
      ok: true,
      warning: "User approved, but approval email delivery failed. Please contact the user directly."
    });
  }

  return res.json({ ok: true });
});

app.post("/api/auth/signup-requests/:id/deny", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const requestId = Number(req.params.id);
  if (!Number.isInteger(requestId) || requestId <= 0) {
    return res.status(400).json({ error: "Invalid signup request id." });
  }

  const parsed = signupRequestDecisionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const db = await getDb();
  const requestRow = await db.get<SignupRequestRow>(
    "SELECT * FROM signup_requests WHERE id = ?",
    requestId
  );
  if (!requestRow) {
    return res.status(404).json({ error: "Signup request not found." });
  }
  if (requestRow.status !== "pending") {
    return res.status(400).json({ error: `Signup request is already ${requestRow.status}.` });
  }

  const decisionNote = parsed.data.decisionNote?.trim() || null;
  const now = new Date().toISOString();
  await db.run(
    `UPDATE signup_requests
     SET status = 'denied',
         reviewed_at = ?,
         reviewed_by_user_id = ?,
         decision_note = ?,
         approved_user_id = NULL
     WHERE id = ?`,
    now,
    user.id,
    decisionNote,
    requestId
  );
  await logAudit(db, user, "signup_request.denied", "signup_request", requestId, {
    email: requestRow.email,
    decisionNote
  });

  try {
    await sendSignupDenialEmail({
      email: requestRow.email,
      name: requestRow.name,
      decisionNote
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown delivery error";
    console.error(`[auth] signup denial delivery failed for ${requestRow.email}: ${message}`);
    if (process.env.NODE_ENV !== "production") {
      return res.json({ ok: true, warning: `Request denied, but denial email failed: ${message}` });
    }
    return res.json({
      ok: true,
      warning: "Request denied, but denial email delivery failed. Please contact the requester directly."
    });
  }

  return res.json({ ok: true });
});

app.post("/api/auth/login", async (req, res) => {
  const parsed = z
    .object({ email: z.string().email(), password: z.string().min(1) })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const user = await db.get<any>(
    "SELECT id, email, name, password_hash, role, roles_json FROM users WHERE email = ?",
    parsed.data.email
  );
  if (!user) {
    return res.status(401).json({ error: "Invalid credentials" });
  }
  const ok = await bcrypt.compare(parsed.data.password, user.password_hash);
  if (!ok) {
    return res.status(401).json({ error: "Invalid credentials" });
  }
  const roles = normalizeRoleTags(safeParseJson(user.roles_json ?? "[]") ?? []);
  const payload: AuthUser = {
    id: user.id,
    email: user.email,
    name: user.name,
    role: primaryRoleFromRoleTags(roles.length > 0 ? roles : user.role === "admin" ? ["Admin"] : []),
    roles
  };
  try {
    await recycleAgentContainerForUser(db, user.id);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`[agent] login recycle failed for user ${user.id}: ${message}`);
  }
  const token = jwt.sign(payload, jwtSecret, { expiresIn: "7d" });
  res.json({ token, user: payload });
});

app.post("/api/auth/forgot-password", async (req, res) => {
  const parsed = z
    .object({ email: z.string().email() })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const normalizedEmail = parsed.data.email.trim().toLowerCase();
  const cooldown = markForgotPasswordRequest(normalizedEmail);
  if (!cooldown.allowed) {
    return res.status(429).json({
      error: `Please wait ${Math.ceil(cooldown.retryAfterMs / 1000)}s before requesting another password reset.`
    });
  }

  const db = await getDb();
  const user = await db.get<{ id: number; email: string; name: string; password_hash: string }>(
    "SELECT id, email, name, password_hash FROM users WHERE LOWER(email) = LOWER(?)",
    normalizedEmail
  );
  if (!user) {
    return res.json({ ok: true, message: FORGOT_PASSWORD_SUCCESS_MESSAGE });
  }

  const temporaryPassword = generateTemporaryPassword();
  const nextPasswordHash = await bcrypt.hash(temporaryPassword, 10);
  await db.run("UPDATE users SET password_hash = ? WHERE id = ?", nextPasswordHash, user.id);
  try {
    await sendPasswordResetEmail({
      email: user.email,
      name: user.name,
      temporaryPassword
    });
  } catch (error) {
    await db.run("UPDATE users SET password_hash = ? WHERE id = ?", user.password_hash, user.id);
    const message = error instanceof Error ? error.message : "Unknown delivery error";
    console.error(`[auth] forgot-password delivery failed for ${user.email}: ${message}`);
    if (process.env.NODE_ENV !== "production") {
      return res.status(503).json({ error: `Password reset email failed: ${message}` });
    }
    return res.status(503).json({ error: "Password reset is temporarily unavailable. Please contact an administrator." });
  }

  const now = new Date().toISOString();
  await db.run(
    "INSERT INTO audit_logs (action, entity_type, entity_id, details_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    "user.password_reset_temp_issued",
    "user",
    user.id,
    JSON.stringify({ email: user.email }),
    null,
    now
  );

  return res.json({ ok: true, message: FORGOT_PASSWORD_SUCCESS_MESSAGE });
});

app.post("/api/auth/forgot-password/test-email", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const parsed = z
    .object({ email: z.string().email().optional() })
    .safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const targetEmail = (parsed.data.email ?? user.email).trim();
  try {
    await sendPasswordResetTestEmail({
      email: targetEmail,
      requestedBy: user.email
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown delivery error";
    console.error(`[auth] forgot-password test delivery failed for ${targetEmail}: ${message}`);
    if (process.env.NODE_ENV !== "production") {
      return res.status(503).json({ error: `Password reset test email failed: ${message}` });
    }
    return res.status(503).json({ error: "Password reset test email is temporarily unavailable." });
  }

  const db = await getDb();
  await logAudit(db, user, "user.password_reset_test_email_sent", "user", user.id, {
    to: targetEmail
  });

  return res.json({ ok: true, message: `Test email sent to ${targetEmail}.` });
});

app.post("/api/auth/register", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = z
    .object({
      email: z.string().email(),
      name: z.string().min(1),
      initials: z.string().regex(/^[A-Za-z]{2,4}$/, "Initials must be 2-4 letters"),
      password: z.string().min(6)
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const existing = await db.get("SELECT id FROM users WHERE email = ?", parsed.data.email);
  if (existing) {
    return res.status(400).json({ error: "Email already exists" });
  }
  const now = new Date().toISOString();
  const passwordHash = await bcrypt.hash(parsed.data.password, 10);
  const result = await db.run(
    "INSERT INTO users (email, name, initials, password_hash, role, roles_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    parsed.data.email,
    parsed.data.name,
    parsed.data.initials.toUpperCase(),
    passwordHash,
    "user",
    "[]",
    now
  );
  await ensureNotebookUserRootFolder(db, Number(result.lastID), parsed.data.name, user.id);
  await ensureNotebookTemplateUserFolder(db, Number(result.lastID), parsed.data.name, user.id);
  await logAudit(db, user, "user.created", "user", Number(result.lastID), {
    email: parsed.data.email,
    name: parsed.data.name
  });
  res.json({ id: Number(result.lastID) });
});

app.post("/api/auth/change-password", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = z
    .object({
      currentPassword: z.string().min(1),
      newPassword: z.string().min(6)
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  if (parsed.data.currentPassword === parsed.data.newPassword) {
    return res.status(400).json({ error: "New password must be different from current password." });
  }
  const db = await getDb();
  const current = await db.get<{ id: number; password_hash: string }>(
    "SELECT id, password_hash FROM users WHERE id = ?",
    user.id
  );
  if (!current) {
    return res.status(404).json({ error: "User not found" });
  }
  const matches = await bcrypt.compare(parsed.data.currentPassword, current.password_hash);
  if (!matches) {
    return res.status(400).json({ error: "Current password is incorrect." });
  }
  const passwordHash = await bcrypt.hash(parsed.data.newPassword, 10);
  await db.run(
    "UPDATE users SET password_hash = ? WHERE id = ?",
    passwordHash,
    user.id
  );
  await logAudit(db, user, "user.password_changed", "user", user.id);
  res.json({ ok: true });
});

app.post("/api/feedback", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = feedbackSubmissionSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const db = await getDb();
  try {
    await sendFeedbackNotificationEmails(
      db,
      {
        subject: parsed.data.subject,
        message: parsed.data.message,
        category: parsed.data.category?.trim() || null,
        anonymous: Boolean(parsed.data.anonymous)
      },
      user
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown delivery error";
    console.error(`[feedback] delivery failed for user ${user.id}: ${message}`);
    if (process.env.NODE_ENV !== "production") {
      return res.status(503).json({ error: `Feedback email failed: ${message}` });
    }
    return res.status(503).json({ error: "Feedback email is temporarily unavailable." });
  }

  await logAudit(db, user, "feedback.submitted", "feedback", null, {
    category: parsed.data.category?.trim() || null,
    anonymous: Boolean(parsed.data.anonymous),
    subject: parsed.data.subject
  });
  res.json({ ok: true, message: "Feedback sent to admins." });
});

app.post("/api/api-keys", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = z
    .object({
      name: z.string().min(1),
      userEmail: z.string().email(),
      scopes: z.array(z.string()).min(1)
    })
    .safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const allowedScopes = new Set([
    "entries:read",
    "entries:write",
    "registry:read",
    "registry:write"
  ]);
  if (!parsed.data.scopes.every((scope) => allowedScopes.has(scope))) {
    return res.status(400).json({ error: "Invalid scopes" });
  }
  const db = await getDb();
  const targetUser = await db.get<any>(
    "SELECT id, email, name FROM users WHERE email = ?",
    parsed.data.userEmail
  );
  if (!targetUser) {
    return res.status(404).json({ error: "User not found" });
  }
  const token = `key_${crypto.randomBytes(24).toString("hex")}`;
  const keyHash = crypto.createHash("sha256").update(token).digest("hex");
  const now = new Date().toISOString();
  const result = await db.run(
    "INSERT INTO api_keys (name, key_hash, scopes_json, user_id, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    parsed.data.name,
    keyHash,
    JSON.stringify(parsed.data.scopes),
    targetUser.id,
    user.id,
    now
  );
  await logAudit(db, user, "api_key.created", "api_key", Number(result.lastID), {
    name: parsed.data.name,
    userEmail: parsed.data.userEmail,
    scopes: parsed.data.scopes
  });
  res.json({
    id: Number(result.lastID),
    token,
    name: parsed.data.name,
    userEmail: targetUser.email,
    scopes: parsed.data.scopes,
    createdAt: now
  });
});

app.get("/api/me", async (req: AuthedRequest, res) => {
  const user = requireUser(req, res);
  if (!user) return;
  const db = await getDb();
  const currentUser = await hydrateCurrentUser(db, user);
  req.user = currentUser;
  res.json({ user: currentUser });
});

const notionSearchRequestSchema = z.object({
  query: z.string().trim().min(1),
  type: z.enum(["page", "database"]).optional(),
  limit: z.number().int().min(1).max(100).optional()
});

const notionDatabaseQueryRequestSchema = z.object({
  filter: z.unknown().optional(),
  sorts: z.unknown().optional(),
  limit: z.number().int().min(1).max(100).optional(),
  startCursor: z.string().trim().min(1).optional()
});

const snapgeneWorkspaceParseSchema = z.object({
  path: z.string().trim().min(1)
});

const plasmidsaurusDownloadRequestSchema = z.object({
  relativeOutputDir: z.string().trim().min(1).optional().default("downloads/plasmidsaurus"),
  includeResults: z.boolean().optional().default(true),
  includeReads: z.boolean().optional().default(true)
});

const quartzyInventoryUpdateRequestSchema = z.object({
  quantity: z.string().trim().min(1)
});

const quartzyOrderCreateRequestSchema = z.object({
  labId: z.string().trim().min(1).optional(),
  typeId: z.string().trim().min(1),
  name: z.string().trim().min(1),
  vendorName: z.string().trim().min(1),
  catalogNumber: z.string().trim().min(1),
  priceAmount: z.string().trim().min(1),
  priceCurrency: z.string().trim().min(1),
  quantity: z.number().int().positive(),
  vendorProductId: z.string().trim().min(1).optional(),
  requiredBefore: z.string().trim().min(1).optional(),
  notes: z.string().trim().min(1).optional()
});

const quartzyOrderUpdateRequestSchema = z.object({
  status: z.string().trim().min(1)
});

const codonOptimizeRequestSchema = z.object({
  sequence: z.string().trim().min(1).optional(),
  accession: z.string().trim().min(1).optional(),
  residues: z.string().trim().min(1).optional(),
  name: z.string().trim().min(1).optional(),
  organism: z.string().trim().min(1).optional(),
  vector: z.string().trim().min(1).optional()
}).superRefine((value, ctx) => {
  if (!value.sequence && !value.accession) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide sequence or accession." });
  }
  if (!value.organism && !value.vector) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide organism or vector." });
  }
});

const twistOrderRequestSchema = z.object({
  mode: z.enum(["gene", "gene-block"]),
  sequence: z.string().trim().min(1),
  name: z.string().trim().min(1),
  vectorId: z.string().trim().min(1).optional(),
  insertionPointId: z.string().trim().min(1).optional(),
  recipientAddressId: z.string().trim().min(1),
  firstName: z.string().trim().min(1),
  lastName: z.string().trim().min(1),
  phone: z.string().trim().min(1),
  paymentMethodId: z.string().trim().min(1).optional(),
  noPo: z.boolean().optional(),
  quoteOnly: z.boolean().optional(),
  confirm: z.boolean().optional(),
  projectName: z.string().trim().min(1).optional(),
  externalId: z.string().trim().min(1).optional(),
  adaptersOn: z.boolean().optional(),
  dnaScale: z.string().trim().min(1).optional(),
  deliveryFormat: z.string().trim().min(1).optional(),
  bufferCode: z.string().trim().min(1).optional(),
  normalization: z.number().positive().optional(),
  glycerolStock: z.boolean().optional(),
  poReference: z.string().trim().min(1).optional()
}).superRefine((value, ctx) => {
  if (value.mode === "gene" && (!value.vectorId || !value.insertionPointId)) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Gene orders require vectorId and insertionPointId." });
  }
});

const zebraRenderRequestBaseSchema = z.object({
  text: z.string().trim().min(1).optional(),
  subtext: z.string().optional(),
  barcode: z.string().optional(),
  style: z.enum(["standard", "tube"]).optional(),
  copies: z.number().int().positive().max(99).optional(),
  zpl: z.string().trim().min(1).optional()
});

const zebraRenderRequestSchema = zebraRenderRequestBaseSchema.superRefine((value, ctx) => {
  if (!value.text && !value.zpl) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide text or zpl." });
  }
});

const zebraPrintRequestSchema = zebraRenderRequestBaseSchema.extend({
  confirm: z.boolean().optional(),
  ip: z.string().trim().min(1).optional(),
  port: z.number().int().positive().optional()
}).superRefine((value, ctx) => {
  if (!value.text && !value.zpl) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Provide text or zpl." });
  }
});

app.post("/api/integrations/snapgene/parse-workspace", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const parsed = snapgeneWorkspaceParseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const workspacePath = parsed.data.path;
  if (!/\.dna$/i.test(workspacePath)) {
    return res.status(400).json({ error: "Only SnapGene .dna files are supported." });
  }

  try {
    const file = readWorkspaceBinaryFile(user as Parameters<typeof readWorkspaceBinaryFile>[0], workspacePath);
    const tempPath = path.join(os.tmpdir(), `snapgene-${crypto.randomBytes(8).toString("hex")}.dna`);
    fs.writeFileSync(tempPath, file.content);
    try {
      const data = parseSnapgeneJson(tempPath);
      const encodedProteins = processSnapGeneData(data, { includeBackbone: true });
      const primerSuggestions = buildSnapGenePrimerSuggestions(data);
      const targetProteins = encodedProteins.filter((protein) => protein.isTarget);
      const pool = targetProteins.length > 0 ? targetProteins : encodedProteins;
      const primaryTarget =
        pool.length > 0
          ? pool.slice().sort((a, b) => (b.sequenceLength || b.sequenceAA.length) - (a.sequenceLength || a.sequenceAA.length))[0]
          : null;

      await logAudit(await getDb(), user, "integration.snapgene.parsed_workspace", "agent_file", null, {
        path: workspacePath
      });

      res.json({
        ok: true,
        path: file.path,
        encodedProteins,
        targetProteins,
        targetProteinCount: targetProteins.length,
        primaryTarget,
        primerSuggestions,
        suggestions: primaryTarget
          ? {
              name: pickPreferredProteinName([primaryTarget.gene, primaryTarget.product, primaryTarget.name], [data.name, workspacePath]),
              insert: pickPreferredProteinName([primaryTarget.gene, primaryTarget.product, primaryTarget.name], [data.name, workspacePath]),
              sequenceAA: primaryTarget.sequenceAA
            }
          : {}
      });
    } finally {
      if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    }
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to parse SnapGene workspace file.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/notion/search", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const parsed = notionSearchRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const payload = await notionSearch(parsed.data.query, {
      type: parsed.data.type,
      limit: parsed.data.limit
    });
    await logAudit(await getDb(), user, "integration.notion.search", "integration", null, {
      query: parsed.data.query,
      type: parsed.data.type ?? null,
      limit: parsed.data.limit ?? null
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to search Notion.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/notion/page/:pageId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  try {
    const payload = await notionGetPage(req.params.pageId);
    await logAudit(await getDb(), user, "integration.notion.page", "integration", null, {
      pageId: req.params.pageId
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to load Notion page.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/notion/read/:pageId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const depth = Number.parseInt(String(req.query.depth ?? "3"), 10);
  try {
    const payload = await notionReadPage(req.params.pageId, Number.isFinite(depth) ? depth : 3);
    await logAudit(await getDb(), user, "integration.notion.read", "integration", null, {
      pageId: req.params.pageId,
      depth: Number.isFinite(depth) ? depth : 3
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to read Notion page.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/notion/databases", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  try {
    const payload = await notionListDatabases();
    await logAudit(await getDb(), user, "integration.notion.databases", "integration", null);
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to list Notion databases.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/notion/databases/:databaseId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  try {
    const payload = await notionGetDatabase(req.params.databaseId);
    await logAudit(await getDb(), user, "integration.notion.database", "integration", null, {
      databaseId: req.params.databaseId
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to load Notion database.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/notion/databases/:databaseId/query", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const parsed = notionDatabaseQueryRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const payload = await notionQueryDatabase(req.params.databaseId, parsed.data);
    await logAudit(await getDb(), user, "integration.notion.query_database", "integration", null, {
      databaseId: req.params.databaseId
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to query Notion database.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/plasmidsaurus/items", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const includeShared = String(req.query.shared ?? "true").trim().toLowerCase() !== "false";
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  try {
    const items = await plasmidsaurusListItems({ includeShared, status });
    await logAudit(await getDb(), user, "integration.plasmidsaurus.list", "integration", null, {
      includeShared,
      status: status ?? null
    });
    res.json({ items });
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to list Plasmidsaurus items.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/plasmidsaurus/items/:itemCode", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  try {
    const [item, downloads] = await Promise.all([
      plasmidsaurusGetItem(req.params.itemCode),
      plasmidsaurusGetDownloadLinks(req.params.itemCode)
    ]);
    await logAudit(await getDb(), user, "integration.plasmidsaurus.info", "integration", null, {
      itemCode: req.params.itemCode
    });
    res.json({ item, downloads });
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to load Plasmidsaurus item.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/plasmidsaurus/items/:itemCode/download", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const parsed = plasmidsaurusDownloadRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const itemCode = req.params.itemCode.trim();
    const downloads = await plasmidsaurusGetDownloadLinks(itemCode);
    const destinationRoot = path.posix.join(parsed.data.relativeOutputDir, itemCode);
    const writtenFiles: Array<{ kind: string; path: string; sizeBytes: number; modifiedAt: string }> = [];

    if (parsed.data.includeResults) {
      const link = downloads.results && typeof (downloads.results as Record<string, unknown>).link === "string"
        ? String((downloads.results as Record<string, unknown>).link)
        : "";
      if (link) {
        const file = await downloadExternalFile(link);
        const output = writeWorkspaceBinaryFile(
          user as Parameters<typeof writeWorkspaceBinaryFile>[0],
          path.posix.join(destinationRoot, `${itemCode}_results.zip`),
          file.content
        );
        writtenFiles.push({ kind: "results", ...output });
      }
    }

    if (parsed.data.includeReads) {
      const link = downloads.reads && typeof (downloads.reads as Record<string, unknown>).link === "string"
        ? String((downloads.reads as Record<string, unknown>).link)
        : "";
      if (link) {
        const file = await downloadExternalFile(link);
        const output = writeWorkspaceBinaryFile(
          user as Parameters<typeof writeWorkspaceBinaryFile>[0],
          path.posix.join(destinationRoot, `${itemCode}_reads.zip`),
          file.content
        );
        writtenFiles.push({ kind: "reads", ...output });
      }
    }

    await logAudit(await getDb(), user, "integration.plasmidsaurus.download", "agent_file", null, {
      itemCode,
      destinationRoot,
      fileCount: writtenFiles.length
    });

    res.json({
      ok: true,
      itemCode,
      destinationRoot,
      files: writtenFiles,
      downloads
    });
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to download Plasmidsaurus files.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/health", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  try {
    const payload = await quartzyHealth();
    await logAudit(await getDb(), user, "integration.quartzy.health", "integration", null);
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to contact Quartzy.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/user", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  try {
    const payload = await quartzyUser();
    await logAudit(await getDb(), user, "integration.quartzy.user", "integration", null);
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to load Quartzy user.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/labs", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const page = Number.parseInt(String(req.query.page ?? "0"), 10);
  try {
    const payload = await quartzyLabs({
      organizationId: typeof req.query.organizationId === "string" ? req.query.organizationId : undefined,
      page: Number.isFinite(page) ? page : undefined
    });
    await logAudit(await getDb(), user, "integration.quartzy.labs", "integration", null, {
      organizationId: typeof req.query.organizationId === "string" ? req.query.organizationId : null
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to list Quartzy labs.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/labs/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  try {
    const payload = await quartzyLab(req.params.id);
    await logAudit(await getDb(), user, "integration.quartzy.lab", "integration", null, { id: req.params.id });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to load Quartzy lab.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/inventory", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const page = Number.parseInt(String(req.query.page ?? "0"), 10);
  try {
    const payload = await quartzyInventory({
      labId: typeof req.query.labId === "string" ? req.query.labId : undefined,
      page: Number.isFinite(page) ? page : undefined
    });
    await logAudit(await getDb(), user, "integration.quartzy.inventory", "integration", null, {
      labId: typeof req.query.labId === "string" ? req.query.labId : null
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to list Quartzy inventory.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/inventory/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  try {
    const payload = await quartzyInventoryItem(req.params.id);
    await logAudit(await getDb(), user, "integration.quartzy.inventory_item", "integration", null, {
      id: req.params.id
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to load Quartzy inventory item.");
    res.status(details.status).json({ error: details.message });
  }
});

app.put("/api/integrations/quartzy/inventory/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const parsed = quartzyInventoryUpdateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const payload = await quartzyUpdateInventoryItem(req.params.id, parsed.data.quantity);
    await logAudit(await getDb(), user, "integration.quartzy.inventory_updated", "integration", null, {
      id: req.params.id,
      quantity: parsed.data.quantity
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to update Quartzy inventory item.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/order-requests", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const page = Number.parseInt(String(req.query.page ?? "0"), 10);
  try {
    const payload = await quartzyOrderRequests({
      labId: typeof req.query.labId === "string" ? req.query.labId : undefined,
      page: Number.isFinite(page) ? page : undefined,
      created: String(req.query.created ?? "").trim().toLowerCase() === "true",
      status: typeof req.query.status === "string" ? req.query.status : undefined
    });
    await logAudit(await getDb(), user, "integration.quartzy.order_requests", "integration", null);
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to list Quartzy order requests.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/order-requests/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  try {
    const payload = await quartzyOrderRequest(req.params.id);
    await logAudit(await getDb(), user, "integration.quartzy.order_request", "integration", null, {
      id: req.params.id
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to load Quartzy order request.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/quartzy/order-requests", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const parsed = quartzyOrderCreateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const payload = await quartzyCreateOrderRequest({
      lab_id: parsed.data.labId,
      type_id: parsed.data.typeId,
      name: parsed.data.name,
      vendor_name: parsed.data.vendorName,
      catalog_number: parsed.data.catalogNumber,
      price: {
        amount: parsed.data.priceAmount,
        currency: parsed.data.priceCurrency
      },
      quantity: parsed.data.quantity,
      ...(parsed.data.vendorProductId ? { vendor_product_id: parsed.data.vendorProductId } : {}),
      ...(parsed.data.requiredBefore ? { required_before: parsed.data.requiredBefore } : {}),
      ...(parsed.data.notes ? { notes: parsed.data.notes } : {})
    });
    await logAudit(await getDb(), user, "integration.quartzy.order_request_created", "integration", null, {
      name: parsed.data.name,
      vendorName: parsed.data.vendorName,
      quantity: parsed.data.quantity
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to create Quartzy order request.");
    res.status(details.status).json({ error: details.message });
  }
});

app.put("/api/integrations/quartzy/order-requests/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const parsed = quartzyOrderUpdateRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const payload = await quartzyUpdateOrderRequest(req.params.id, parsed.data.status);
    await logAudit(await getDb(), user, "integration.quartzy.order_request_updated", "integration", null, {
      id: req.params.id,
      status: parsed.data.status
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to update Quartzy order request.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/quartzy/types", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const page = Number.parseInt(String(req.query.page ?? "0"), 10);
  try {
    const payload = await quartzyTypes({
      labId: typeof req.query.labId === "string" ? req.query.labId : undefined,
      name: typeof req.query.name === "string" ? req.query.name : undefined,
      page: Number.isFinite(page) ? page : undefined
    });
    await logAudit(await getDb(), user, "integration.quartzy.types", "integration", null);
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to list Quartzy types.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/codon-optimize", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const parsed = codonOptimizeRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const payload = await codonOptimize(parsed.data);
    await logAudit(await getDb(), user, "integration.codon_optimize", "integration", null, {
      name: payload.name,
      organism: payload.organism,
      inputLength: payload.inputLength,
      optimizedLength: payload.optimizedLength
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to codon optimize sequence.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/integrations/twist/vectors", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  try {
    const payload = await twistListVectors();
    await logAudit(await getDb(), user, "integration.twist.vectors", "integration", null);
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to list Twist vectors.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/twist/orders", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;

  const parsed = twistOrderRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const payload = await twistCreateOrder(parsed.data);
    await logAudit(await getDb(), user, "integration.twist.order", "integration", null, {
      mode: parsed.data.mode,
      name: parsed.data.name,
      quoteOnly: Boolean(parsed.data.quoteOnly),
      orderCreated: !parsed.data.quoteOnly
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to create Twist quote or order.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/zebra/render", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const parsed = zebraRenderRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const payload = zebraRender(parsed.data);
    await logAudit(await getDb(), user, "integration.zebra.render", "integration", null, {
      style: parsed.data.style ?? "standard",
      copies: payload.copies
    });
    res.json(payload);
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to render Zebra label.");
    res.status(details.status).json({ error: details.message });
  }
});

app.post("/api/integrations/zebra/print", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const parsed = zebraPrintRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const rendered = zebraRender(parsed.data);
    const payload = await zebraPrint({
      zpl: rendered.zpl,
      confirm: parsed.data.confirm,
      ip: parsed.data.ip,
      port: parsed.data.port
    });
    await logAudit(await getDb(), user, "integration.zebra.print", "integration", null, {
      style: parsed.data.style ?? "standard",
      copies: rendered.copies,
      ip: payload.ip,
      port: payload.port
    });
    res.json({ ...payload, zpl: rendered.zpl });
  } catch (error) {
    const details = integrationErrorDetails(error, "Unable to print Zebra label.");
    res.status(details.status).json({ error: details.message });
  }
});

app.get("/api/users", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const db = await getDb();
  const rows = await db.all<Array<{ id: number; email: string; name: string; role: "admin" | "user"; roles_json: string | null }>>(
    "SELECT id, email, name, role, roles_json FROM users ORDER BY name COLLATE NOCASE ASC, email ASC"
  );
  res.json(
    rows.map((row) => {
      const roles = normalizeRoleTags(safeParseJson(row.roles_json ?? "[]") ?? []);
      return {
        id: row.id,
        email: row.email,
        name: row.name,
        role: primaryRoleFromRoleTags(roles.length > 0 ? roles : row.role === "admin" ? ["Admin"] : []),
        roles
      };
    })
  );
});

app.post("/api/page-usage", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = pageUsageSegmentSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const segmentStartedAtMs = Date.parse(parsed.data.segmentStartedAt);
  const segmentEndedAtMs = Date.parse(parsed.data.segmentEndedAt);
  if (!Number.isFinite(segmentStartedAtMs) || !Number.isFinite(segmentEndedAtMs) || segmentEndedAtMs < segmentStartedAtMs) {
    return res.status(400).json({ error: "Invalid page usage segment timing." });
  }

  const db = await getDb();
  await db.run(
    `INSERT INTO page_usage_segments
       (user_id, page, session_id, segment_started_at, segment_ended_at, active_seconds, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    user.id,
    parsed.data.page,
    parsed.data.sessionId,
    parsed.data.segmentStartedAt,
    parsed.data.segmentEndedAt,
    parsed.data.activeSeconds,
    new Date().toISOString()
  );

  return res.json({ ok: true });
});

app.get("/api/admin/page-usage", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const rawDays = typeof req.query.days === "string" ? Number(req.query.days) : 30;
  const days = Number.isFinite(rawDays) ? Math.min(365, Math.max(1, Math.round(rawDays))) : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const db = await getDb();
  const rows = await db.all<
    Array<{
      user_id: number;
      user_name: string;
      user_email: string;
      page: PageUsagePage;
      session_id: string;
      active_seconds: number;
      segment_started_at: string;
      segment_ended_at: string;
    }>
  >(
    `SELECT
       page_usage_segments.user_id,
       users.name AS user_name,
       users.email AS user_email,
       page_usage_segments.page,
       page_usage_segments.session_id,
       page_usage_segments.active_seconds,
       page_usage_segments.segment_started_at,
       page_usage_segments.segment_ended_at
     FROM page_usage_segments
     JOIN users ON users.id = page_usage_segments.user_id
     WHERE page_usage_segments.segment_ended_at >= ?
     ORDER BY page_usage_segments.segment_ended_at DESC`,
    since
  );

  return res.json({
    summary: summarizePageUsage(
      rows.map((row) => ({
        userId: row.user_id,
        userName: row.user_name,
        userEmail: row.user_email,
        page: row.page,
        sessionId: row.session_id,
        activeSeconds: Number(row.active_seconds) || 0,
        segmentStartedAt: row.segment_started_at,
        segmentEndedAt: row.segment_ended_at
      })),
      days
    )
  });
});

app.post("/api/tool-usage", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;

  const parsed = toolUsageEventSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const db = await getDb();
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO tool_usage_events
       (user_id, tool_id, launched_at, created_at)
     VALUES (?, ?, ?, ?)`,
    user.id,
    parsed.data.toolId,
    now,
    now
  );

  return res.json({ ok: true });
});

app.get("/api/admin/tool-usage", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const rawDays = typeof req.query.days === "string" ? Number(req.query.days) : 30;
  const days = Number.isFinite(rawDays) ? Math.min(365, Math.max(1, Math.round(rawDays))) : 30;
  const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const db = await getDb();
  const rows = await db.all<
    Array<{
      user_id: number;
      user_name: string;
      user_email: string;
      tool_id: string;
      launched_at: string;
    }>
  >(
    `SELECT
       tool_usage_events.user_id,
       users.name AS user_name,
       users.email AS user_email,
       tool_usage_events.tool_id,
       tool_usage_events.launched_at
     FROM tool_usage_events
     JOIN users ON users.id = tool_usage_events.user_id
     WHERE tool_usage_events.launched_at >= ?
     ORDER BY tool_usage_events.launched_at DESC`,
    since
  );

  return res.json({
    summary: summarizeToolUsage(
      rows.map((row) => ({
        userId: row.user_id,
        userName: row.user_name,
        userEmail: row.user_email,
        toolId: row.tool_id,
        launchedAt: row.launched_at
      })),
      days
    )
  });
});

async function handleUserRolesUpdate(req: express.Request, res: express.Response) {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: "Invalid user id." });
  }

  const parsed = z.object({ roles: z.array(z.enum(USER_ROLE_TAG_VALUES)).default([]) }).safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const nextRoles = normalizeRoleTags(parsed.data.roles);
  const nextPrimaryRole = primaryRoleFromRoleTags(nextRoles);
  const db = await getDb();
  const existing = await db.get<{ id: number; email: string; name: string }>(
    "SELECT id, email, name FROM users WHERE id = ?",
    userId
  );
  if (!existing) {
    return res.status(404).json({ error: "User not found." });
  }

  await db.run(
    "UPDATE users SET role = ?, roles_json = ? WHERE id = ?",
    nextPrimaryRole,
    JSON.stringify(nextRoles),
    userId
  );
  await logAudit(db, user, "user.roles_updated", "user", userId, {
    email: existing.email,
    name: existing.name,
    roles: nextRoles
  });

  return res.json({
    ok: true,
    user: {
      id: existing.id,
      email: existing.email,
      name: existing.name,
      role: nextPrimaryRole,
      roles: nextRoles
    }
  });
}

app.patch("/api/users/:id/roles", handleUserRolesUpdate);
app.post("/api/users/:id/roles", handleUserRolesUpdate);

app.delete("/api/users/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }

  const userId = Number(req.params.id);
  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ error: "Invalid user id." });
  }
  if (user.id === userId) {
    return res.status(400).json({ error: "You cannot remove the current user." });
  }

  const db = await getDb();
  const existing = await db.get<{ id: number; email: string; name: string; role: "admin" | "user"; roles_json: string | null }>(
    "SELECT id, email, name, role, roles_json FROM users WHERE id = ?",
    userId
  );
  if (!existing) {
    return res.status(404).json({ error: "User not found." });
  }

  const existingRoles = normalizeRoleTags(safeParseJson(existing.roles_json ?? "[]") ?? []);
  const existingPrimaryRole = primaryRoleFromRoleTags(
    existingRoles.length > 0 ? existingRoles : existing.role === "admin" ? ["Admin"] : []
  );
  if (existingPrimaryRole === "admin") {
    const allUsers = await db.all<Array<{ id: number; role: "admin" | "user"; roles_json: string | null }>>(
      "SELECT id, role, roles_json FROM users"
    );
    const adminCount = allUsers.filter((row) => {
      const roles = normalizeRoleTags(safeParseJson(row.roles_json ?? "[]") ?? []);
      return primaryRoleFromRoleTags(roles.length > 0 ? roles : row.role === "admin" ? ["Admin"] : []) === "admin";
    }).length;
    if (adminCount <= 1) {
      return res.status(400).json({ error: "You cannot remove the last admin user." });
    }
  }

  const now = new Date().toISOString();

  try {
    await db.exec("BEGIN TRANSACTION");
    await db.run("DELETE FROM user_email_aliases WHERE user_id = ?", userId);
    await db.run("UPDATE signup_requests SET reviewed_by_user_id = NULL WHERE reviewed_by_user_id = ?", userId);
    await db.run("UPDATE signup_requests SET approved_user_id = NULL WHERE approved_user_id = ?", userId);
    await db.run(
      `UPDATE notebook_folders
       SET owner_user_id = CASE WHEN owner_user_id = ? THEN NULL ELSE owner_user_id END,
           created_by_user_id = CASE WHEN created_by_user_id = ? THEN NULL ELSE created_by_user_id END,
           updated_at = ?
       WHERE owner_user_id = ? OR created_by_user_id = ?`,
      userId,
      userId,
      now,
      userId,
      userId
    );
    await db.run(
      `UPDATE entries
       SET created_by = CASE WHEN created_by = ? THEN NULL ELSE created_by END,
           created_by_user_id = CASE WHEN created_by_user_id = ? THEN NULL ELSE created_by_user_id END,
           updated_by_user_id = CASE WHEN updated_by_user_id = ? THEN NULL ELSE updated_by_user_id END,
           locked_by = CASE WHEN locked_by = ? THEN NULL ELSE locked_by END
       WHERE created_by = ? OR created_by_user_id = ? OR updated_by_user_id = ? OR locked_by = ?`,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId,
      userId
    );
    await db.run("UPDATE entry_versions SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("DELETE FROM entry_shares WHERE user_id = ? OR created_by = ?", userId, userId);
    await db.run("UPDATE audit_logs SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("DELETE FROM page_usage_segments WHERE user_id = ?", userId);
    await db.run("DELETE FROM api_keys WHERE user_id = ? OR created_by = ?", userId, userId);
    await db.run("DELETE FROM agent_instances WHERE user_id = ?", userId);
    await db.run("UPDATE agent_shared_skills SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("DELETE FROM agent_user_skill_overrides WHERE user_id = ?", userId);
    await db.run("DELETE FROM agent_skill_share_requests WHERE requesting_user_id = ?", userId);
    await db.run("UPDATE agent_skill_share_requests SET reviewed_by_user_id = NULL WHERE reviewed_by_user_id = ?", userId);
    await db.run("UPDATE agent_shared_skill_versions SET archived_by = NULL WHERE archived_by = ?", userId);
    await db.run("DELETE FROM agent_user_capability_installs WHERE user_id = ?", userId);
    await db.run("UPDATE agent_user_capability_installs SET installed_by = NULL WHERE installed_by = ?", userId);
    await db.run("DELETE FROM agent_exec_jobs WHERE user_id = ?", userId);
    await db.run("DELETE FROM agent_chat_runs WHERE user_id = ?", userId);
    await db.run("DELETE FROM chat_history_messages WHERE user_id = ?", userId);
    await db.run("DELETE FROM chat_conversations WHERE user_id = ?", userId);
    await db.run("DELETE FROM slack_user_links WHERE labbook_user_id = ?", userId);
    await db.run("UPDATE attachments SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("UPDATE templates SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("DELETE FROM template_shares WHERE user_id = ? OR created_by = ?", userId, userId);
    await db.run("UPDATE registry_items SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("DELETE FROM registry_shares WHERE user_id = ? OR created_by = ?", userId, userId);
    await db.run("UPDATE papers SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("DELETE FROM registry_paper_links WHERE created_by = ?", userId);
    await db.run("UPDATE entry_registry_links SET created_by_user_id = NULL WHERE created_by_user_id = ?", userId);
    await db.run("UPDATE cryo_containers SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("UPDATE cryo_grid_state SET updated_by = NULL WHERE updated_by = ?", userId);
    await db.run("UPDATE cryo_grid_events SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("UPDATE cryo_session_load_entries SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("UPDATE cryo_grid_collection_runs SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("UPDATE storage_freezers SET created_by = NULL WHERE created_by = ?", userId);
    await db.run(
      `UPDATE storage_racks
       SET owner_label = CASE WHEN owner_user_id = ? THEN NULL ELSE owner_label END,
           owner_user_id = CASE WHEN owner_user_id = ? THEN NULL ELSE owner_user_id END,
           updated_at = ?
       WHERE owner_user_id = ?`,
      userId,
      userId,
      now,
      userId
    );
    await db.run(
      `UPDATE storage_drawers
       SET owner_label = CASE WHEN owner_user_id = ? THEN NULL ELSE owner_label END,
           owner_user_id = CASE WHEN owner_user_id = ? THEN NULL ELSE owner_user_id END,
           updated_at = ?
       WHERE owner_user_id = ?`,
      userId,
      userId,
      now,
      userId
    );
    await db.run("UPDATE storage_registry_assignments SET assigned_by = NULL WHERE assigned_by = ?", userId);
    await db.run("UPDATE storage_drawer_custom_labels SET created_by = NULL WHERE created_by = ?", userId);
    await db.run("DELETE FROM users WHERE id = ?", userId);
    await db.exec("COMMIT");
  } catch (error) {
    await db.exec("ROLLBACK");
    console.error("[users] delete failed", error);
    return res.status(500).json({ error: "Unable to remove user." });
  }

  await logAudit(db, user, "user.deleted", "user", userId, {
    email: existing.email,
    name: existing.name,
    roles: existingRoles
  });
  return res.json({ ok: true });
});

app.get("/api/notebook/folders", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const db = await getDb();
  await ensureNotebookTemplatesRootFolder(db, user.id);
  await ensureNotebookTemplatesSharedFolder(db, user.id);
  const allUsers = await db.all<Array<{ id: number; name: string }>>("SELECT id, name FROM users ORDER BY id ASC");
  for (const row of allUsers) {
    await ensureNotebookUserRootFolder(db, row.id, row.name, user.id);
    await ensureNotebookTemplateUserFolder(db, row.id, row.name, user.id);
  }
  const rows = await db.all<Array<{ path: string; owner_user_id: number | null }>>(
    "SELECT path, owner_user_id FROM notebook_folders ORDER BY path COLLATE NOCASE ASC"
  );
  res.json(
    rows
      .map((row) => ({
        path: row.path,
        ownerUserId: row.owner_user_id,
        depth: notebookPathDepth(row.path)
      }))
      .sort((a, b) => {
        if (a.depth !== b.depth) return a.depth - b.depth;
        return a.path.localeCompare(b.path);
      })
  );
});

app.post("/api/notebook/folders", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = notebookFolderCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const ownerRoot = await ensureNotebookUserRootFolder(db, user.id, user.name, user.id);
  const ownerTemplateRoot = await ensureNotebookTemplateUserFolder(db, user.id, user.name, user.id);
  const ownerRootLower = ownerRoot.toLowerCase();
  const ownerTemplateRootLower = ownerTemplateRoot.toLowerCase();
  const parentPath = parsed.data.parentPath
    ? joinNotebookPathSegments(splitNotebookPathSegments(parsed.data.parentPath))
    : ownerRoot;
  const normalizedParent = parentPath || ownerRoot;
  const parentLower = normalizedParent.toLowerCase();
  const inOwnerRoot = parentLower === ownerRootLower || parentLower.startsWith(`${ownerRootLower}/`);
  const inTemplateRoot =
    parentLower === ownerTemplateRootLower || parentLower.startsWith(`${ownerTemplateRootLower}/`);
  if (!inOwnerRoot && !inTemplateRoot) {
    return res.status(403).json({ error: "Folders can only be created in your own user space." });
  }
  const nameSegments = splitNotebookPathSegments(parsed.data.name);
  if (nameSegments.length === 0) {
    return res.status(400).json({ error: "Folder name is required." });
  }
  const fullPath = joinNotebookPathSegments([...splitNotebookPathSegments(normalizedParent), ...nameSegments]);
  await ensureNotebookFolderPath(db, user.id, fullPath, user.id);
  await logAudit(db, user, "notebook.folder.created", "notebook_folder", null, {
    path: fullPath
  });
  res.json({ ok: true, path: fullPath, ownerUserId: user.id });
});

app.patch("/api/notebook/folders", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = notebookFolderUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const sourcePath = joinNotebookPathSegments(splitNotebookPathSegments(parsed.data.path));
  if (!sourcePath) {
    return res.status(400).json({ error: "Invalid source path." });
  }
  try {
    await assertCanManageFolder(db, user, sourcePath);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Forbidden";
    return res.status(message === "Folder not found." ? 404 : 403).json({ error: message });
  }

  const currentSegments = splitNotebookPathSegments(sourcePath);
  const currentName = currentSegments[currentSegments.length - 1];
  const targetName = parsed.data.newName ? sanitizeNotebookPathSegment(parsed.data.newName) : currentName;
  const targetParentPath = parsed.data.newParentPath
    ? joinNotebookPathSegments(splitNotebookPathSegments(parsed.data.newParentPath))
    : joinNotebookPathSegments(currentSegments.slice(0, -1));
  if (!targetName || !targetParentPath) {
    return res.status(400).json({ error: "Invalid destination path." });
  }
  const destinationPath = joinNotebookPathSegments([...splitNotebookPathSegments(targetParentPath), targetName]);
  try {
    const movedPath = await moveNotebookFolderPath(db, user, sourcePath, destinationPath);
    res.json({ ok: true, path: movedPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to move folder.";
    const status = /not found/i.test(message) ? 404 : /forbidden/i.test(message) ? 403 : 400;
    res.status(status).json({ error: message });
  }
});

app.delete("/api/notebook/folders", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = notebookFolderDeleteSchema.safeParse({
    path: typeof req.query.path === "string" ? req.query.path : ""
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const folderPath = joinNotebookPathSegments(splitNotebookPathSegments(parsed.data.path));
  if (!folderPath) {
    return res.status(400).json({ error: "Invalid folder path." });
  }
  let folder;
  try {
    folder = await assertCanManageFolder(db, user, folderPath);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Forbidden";
    return res.status(message === "Folder not found." ? 404 : 403).json({ error: message });
  }

  const blockingEntries = await db.get<{ count: number }>(
    "SELECT COUNT(*) AS count FROM entries WHERE project = ? OR project LIKE ?",
    folderPath,
    `${folderPath}/%`
  );
  if ((blockingEntries?.count ?? 0) > 0) {
    return res.status(400).json({ error: "Folder contains entries. Move entries before deleting." });
  }

  if (user.role !== "admin" && folder.owner_user_id !== user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const deleted = await db.run(
    "DELETE FROM notebook_folders WHERE path = ? OR path LIKE ?",
    folderPath,
    `${folderPath}/%`
  );
  await logAudit(db, user, "notebook.folder.deleted", "notebook_folder", null, {
    path: folderPath,
    removedRows: deleted.changes ?? 0
  });
  res.json({ ok: true, removedRows: deleted.changes ?? 0 });
});

app.get("/api/chat/conversations", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const db = await getDb();
    const conversations = await listChatConversations(db, user.id);
    return res.json({ conversations });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to fetch chat conversations.";
    return res.status(500).json({ error: message });
  }
});

app.post("/api/chat/conversations", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = chatConversationCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const conversation = await createChatConversationRecord(db, user.id, parsed.data.title);
    const summary = toChatConversationSummary({
      id: conversation.id,
      title: conversation.title,
      created_at: conversation.created_at,
      updated_at: conversation.updated_at,
      message_count: 0,
      last_message_content: null
    });
    await logAudit(db, user, "chat.conversation.created", "chat_conversation", conversation.id, {
      title: summary.title
    });
    return res.json({ conversation: summary });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create chat conversation.";
    return res.status(500).json({ error: message });
  }
});

app.patch("/api/chat/conversations/:conversationId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsedParams = chatConversationActionSchema.safeParse({
    conversationId: req.params.conversationId
  });
  if (!parsedParams.success) {
    return res.status(400).json({ error: parsedParams.error.flatten() });
  }
  const parsedBody = chatConversationUpdateSchema.safeParse(req.body);
  if (!parsedBody.success) {
    return res.status(400).json({ error: parsedBody.error.flatten() });
  }
  try {
    const db = await getDb();
    const conversation = await ensureChatConversation(db, user.id, parsedParams.data.conversationId);
    const normalizedTitle = normalizeChatConversationTitle(parsedBody.data.title, conversation.title);
    await db.run(
      `UPDATE chat_conversations
       SET title = ?
       WHERE id = ?`,
      normalizedTitle,
      conversation.id
    );
    const summary = await getChatConversationSummaryById(db, user.id, conversation.id);
    await logAudit(db, user, "chat.conversation.renamed", "chat_conversation", conversation.id, {
      title: normalizedTitle
    });
    return res.json({
      conversation:
        summary ??
        toChatConversationSummary({
          id: conversation.id,
          title: normalizedTitle,
          created_at: conversation.created_at,
          updated_at: conversation.updated_at,
          message_count: 0,
          last_message_content: null
        })
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to rename chat conversation.";
    const statusCode = /not found/i.test(message) ? 404 : 500;
    return res.status(statusCode).json({ error: message });
  }
});

app.delete("/api/chat/conversations/:conversationId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsedParams = chatConversationActionSchema.safeParse({
    conversationId: req.params.conversationId
  });
  if (!parsedParams.success) {
    return res.status(400).json({ error: parsedParams.error.flatten() });
  }
  try {
    const db = await getDb();
    const conversation = await ensureChatConversation(db, user.id, parsedParams.data.conversationId);
    let deletedMessages = 0;
    await db.run("BEGIN");
    try {
      const deleted = await db.run(
        `DELETE FROM chat_history_messages
         WHERE user_id = ?
           AND conversation_id = ?`,
        user.id,
        conversation.id
      );
      deletedMessages = deleted.changes ?? 0;
      await db.run(
        `DELETE FROM chat_conversations
         WHERE user_id = ?
           AND id = ?`,
        user.id,
        conversation.id
      );
      await db.run("COMMIT");
    } catch (error) {
      try {
        await db.run("ROLLBACK");
      } catch {
        // no-op
      }
      throw error;
    }
    pendingActions.delete(getPendingActionKey(user.id, conversation.id));
    await resetAgentSessionStateForUser(db, user.id, conversation.id);
    await logAudit(db, user, "chat.conversation.deleted", "chat_conversation", conversation.id, {
      title: conversation.title,
      removedRows: deletedMessages
    });
    return res.json({ ok: true, deletedCount: deletedMessages, conversationId: conversation.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete chat conversation.";
    const statusCode = /not found/i.test(message) ? 404 : 500;
    return res.status(statusCode).json({ error: message });
  }
});

app.post("/api/chat", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = chatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const messages = parsed.data.messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role,
      content: message.content.trim()
    }))
    .filter((message) => message.content);
  if (messages.length === 0) {
    return res.status(400).json({ error: "No messages provided." });
  }
  const db = await getDb();
  let conversation: ChatConversationRow;
  try {
    conversation = await ensureChatConversation(db, user.id, parsed.data.conversationId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat conversation not found.";
    return res.status(404).json({ error: message });
  }
  const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");

  if (CHAT_BACKEND !== "legacy-openai") {
    if (!lastUserMessage) {
      return res.status(400).json({ error: "No user message provided." });
    }
    try {
      const result = await runAgentChatTurn(db, user, lastUserMessage.content, {
        agentToken: createAgentTokenForUser(user),
        conversationId: conversation.id
      });
      const raw = result.raw && typeof result.raw === "object" ? (result.raw as Record<string, unknown>) : {};
      const assistantMessage = buildAssistantMessage(result.content, null, parseChatMessageUi(raw.ui));
      await safePersistChatTurn(db, user.id, conversation.id, lastUserMessage.content, assistantMessage);
      await logAudit(db, user, "agent.chat.turn", "agent", null, {
        backend: CHAT_BACKEND,
        promptChars: lastUserMessage.content.length,
        messageCount: messages.length,
        conversationId: conversation.id
      });
      const contextUsedChars = messages.reduce((sum, message) => sum + message.content.length, 0);
      const contextBudgetChars = CHAT_CONTEXT_CHAR_BUDGET;
      const contextRemainingChars = Math.max(0, contextBudgetChars - contextUsedChars);
      const contextRemainingPercent = Math.max(
        0,
        Math.min(100, Math.round((contextRemainingChars / Math.max(1, contextBudgetChars)) * 100))
      );
      const contextTracker = {
        backend: CHAT_BACKEND,
        model: result.model ?? (typeof raw.model === "string" ? raw.model : null),
        modelTier: result.modelTier ?? (typeof raw.modelTier === "string" ? raw.modelTier : null),
        sessionId: result.sessionId ?? (typeof raw.sessionId === "string" ? raw.sessionId : null),
        cliPath: typeof raw.cliPath === "string" ? raw.cliPath : null,
        enforcedCliOnly: Boolean(raw.enforcedCliOnly),
        diagnostics: raw.diagnostics ?? null,
        promptChars: lastUserMessage.content.length,
        messageCount: messages.length,
        contextUsedChars,
        contextBudgetChars,
        contextRemainingChars,
        contextRemainingPercent,
        updatedAt: new Date().toISOString()
      };
      return res.json({ message: assistantMessage, contextTracker, conversationId: conversation.id });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chat failed.";
      return res.status(500).json({ error: message });
    }
  }

  const confirmation = parseConfirmation(lastUserMessage?.content ?? "");
  const pendingKey = getPendingActionKey(user.id, conversation.id);
  const pending = pendingActions.get(pendingKey) ?? null;
  if (confirmation && pending) {
    if (confirmation.id && confirmation.id !== pending.id) {
      const content = `Pending action id does not match. Reply "confirm ${pending.id}" or "cancel ${pending.id}".`;
      await safePersistChatTurn(db, user.id, conversation.id, lastUserMessage?.content, content);
      return res.json({
        message: {
          role: "assistant",
          content
        },
        conversationId: conversation.id
      });
    }
    if (confirmation.type === "cancel") {
      pendingActions.delete(pendingKey);
      const content = "Canceled the pending update.";
      const assistantMessage = buildAssistantMessage(content);
      await safePersistChatTurn(db, user.id, conversation.id, lastUserMessage?.content, assistantMessage);
      return res.json({ message: assistantMessage, conversationId: conversation.id });
    }
    pendingActions.delete(pendingKey);
    try {
      const toolOutputs = await executeToolCalls(pending.toolCalls, user);
      const followUp = await runOpenAiRequest({
        model: OPENAI_DEFAULT_MODEL,
        instructions: CHAT_SYSTEM_PROMPT,
        input: toolOutputs,
        previous_response_id: pending.responseId,
        tools: toolDefinitions
      });
      const content = extractAssistantText(followUp) || "Done.";
      const assistantMessage = buildAssistantMessage(content);
      await safePersistChatTurn(db, user.id, conversation.id, lastUserMessage?.content, assistantMessage);
      return res.json({ message: assistantMessage, conversationId: conversation.id });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Chat failed.";
      return res.status(500).json({ error: message });
    }
  }
  if (pending && confirmation === null) {
    pendingActions.delete(pendingKey);
  }
  try {
    const result = await runChatWithTools(messages, user, conversation.id);
    const content = result.text || "Done.";
    const assistantMessage = buildAssistantMessage(content);
    await safePersistChatTurn(db, user.id, conversation.id, lastUserMessage?.content, assistantMessage);
    res.json({ message: assistantMessage, conversationId: conversation.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat failed.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/chat/stream", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = chatRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const messages = parsed.data.messages
    .filter((message) => message.role !== "system")
    .map((message) => ({
      role: message.role,
      content: message.content.trim()
    }))
    .filter((message) => message.content);
  if (messages.length === 0) {
    return res.status(400).json({ error: "No messages provided." });
  }
  const lastUserMessage = [...messages].reverse().find((message) => message.role === "user");
  if (!lastUserMessage) {
    return res.status(400).json({ error: "No user message provided." });
  }

  const db = await getDb();
  let conversation: ChatConversationRow;
  try {
    conversation = await ensureChatConversation(db, user.id, parsed.data.conversationId);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat conversation not found.";
    return res.status(404).json({ error: message });
  }
  res.status(200);
  res.setHeader("Content-Type", "application/x-ndjson; charset=utf-8");
  res.setHeader("Cache-Control", "no-cache, no-transform");
  res.setHeader("Connection", "keep-alive");
  if (typeof res.flushHeaders === "function") {
    res.flushHeaders();
  }

  const streamAbortController = new AbortController();
  let streamCompleted = false;
  const heartbeat = setInterval(() => {
    if (res.destroyed || res.writableEnded) return;
    res.write(`${JSON.stringify({ type: "ping", at: new Date().toISOString() })}\n`);
  }, 15_000);
  res.on("close", () => {
    if (!streamCompleted) {
      streamAbortController.abort();
    }
  });

  try {
    const result = await streamAgentChatTurn(db, user, lastUserMessage.content, {
      agentToken: createAgentTokenForUser(user),
      conversationId: conversation.id,
      signal: streamAbortController.signal,
      onEvent: (event) => {
        if (res.destroyed || res.writableEnded) return;
        if (event.type === "delta") {
          res.write(`${JSON.stringify(event)}\n`);
          return;
        }
        if (event.type === "done") {
          const eventUi =
            event.message && typeof event.message === "object" && "ui" in event.message
              ? parseChatMessageUi((event.message as { ui?: unknown }).ui)
              : null;
          const assistantMessage = buildAssistantMessage(event.message.content, null, eventUi);
          const contextUsedChars = messages.reduce((sum, message) => sum + message.content.length, 0);
          const contextBudgetChars = CHAT_CONTEXT_CHAR_BUDGET;
          const contextRemainingChars = Math.max(0, contextBudgetChars - contextUsedChars);
          const contextRemainingPercent = Math.max(
            0,
            Math.min(100, Math.round((contextRemainingChars / Math.max(1, contextBudgetChars)) * 100))
          );
          const tracker = {
            backend: CHAT_BACKEND,
            ...event.contextTracker,
            promptChars: lastUserMessage.content.length,
            messageCount: messages.length,
            contextUsedChars,
            contextBudgetChars,
            contextRemainingChars,
            contextRemainingPercent,
            updatedAt: new Date().toISOString()
          };
          res.write(
            `${JSON.stringify({
              type: "done",
              message: assistantMessage,
              contextTracker: tracker,
              conversationId: conversation.id
            })}\n`
          );
        }
        if (event.type === "error") {
          res.write(`${JSON.stringify(event)}\n`);
        }
      }
    });

    const raw = result.raw && typeof result.raw === "object" ? (result.raw as Record<string, unknown>) : {};
    await safePersistChatTurn(
      db,
      user.id,
      conversation.id,
      lastUserMessage.content,
      buildAssistantMessage(result.content, null, parseChatMessageUi(raw.ui))
    );
    await logAudit(db, user, "agent.chat.turn", "agent", null, {
      backend: CHAT_BACKEND,
      promptChars: lastUserMessage.content.length,
      messageCount: messages.length,
      streamed: true,
      conversationId: conversation.id
    });
    streamCompleted = true;
    res.end();
  } catch (error) {
    const message = error instanceof Error ? error.message : "Chat failed.";
    streamCompleted = true;
    if (!res.destroyed && !res.writableEnded) {
      res.write(`${JSON.stringify({ type: "error", error: message })}\n`);
      res.end();
    }
  } finally {
    clearInterval(heartbeat);
  }
});

app.get("/api/chat/history", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = chatHistoryQuerySchema.safeParse({
    limit: typeof req.query.limit === "string" ? req.query.limit : undefined,
    conversationId: typeof req.query.conversationId === "string" ? req.query.conversationId : undefined
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const conversation = await ensureChatConversation(db, user.id, parsed.data.conversationId);
    const messages = await listChatHistory(db, user.id, conversation.id, parsed.data.limit);
    return res.json({ messages, conversationId: conversation.id });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to fetch chat history.";
    const statusCode = /not found/i.test(message) ? 404 : 500;
    return res.status(statusCode).json({ error: message });
  }
});

app.delete("/api/chat/history", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = chatConversationActionSchema.safeParse({
    conversationId:
      typeof req.body?.conversationId === "number" || typeof req.body?.conversationId === "string"
        ? req.body.conversationId
        : typeof req.query.conversationId === "string"
          ? req.query.conversationId
          : undefined
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    if (parsed.data.conversationId) {
      const conversation = await ensureChatConversation(db, user.id, parsed.data.conversationId);
      const deleted = await db.run(
        `DELETE FROM chat_history_messages
         WHERE user_id = ?
           AND conversation_id = ?`,
        user.id,
        conversation.id
      );
      const now = new Date().toISOString();
      await db.run(
        `UPDATE chat_conversations
         SET updated_at = ?
         WHERE id = ?`,
        now,
        conversation.id
      );
      pendingActions.delete(getPendingActionKey(user.id, conversation.id));
      await resetAgentSessionStateForUser(db, user.id, conversation.id);
      await logAudit(db, user, "chat.history.cleared", "chat_conversation", conversation.id, {
        removedRows: deleted.changes ?? 0
      });
      return res.json({ ok: true, deletedCount: deleted.changes ?? 0, conversationId: conversation.id });
    }

    const deleted = await db.run("DELETE FROM chat_history_messages WHERE user_id = ?", user.id);
    for (const key of Array.from(pendingActions.keys())) {
      if (key.startsWith(`${user.id}:`)) {
        pendingActions.delete(key);
      }
    }
    await resetAgentSessionStateForUser(db, user.id);
    await logAudit(db, user, "chat.history.cleared", "chat", null, {
      removedRows: deleted.changes ?? 0
    });
    return res.json({ ok: true, deletedCount: deleted.changes ?? 0 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to clear chat history.";
    const statusCode = /not found/i.test(message) ? 404 : 500;
    return res.status(statusCode).json({ error: message });
  }
});

app.get("/api/agent/status", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const db = await getDb();
    const status = await getAgentStatus(db, user);
    res.json(status);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to fetch agent status.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/agent/provision", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const db = await getDb();
    const result = await ensureAgentEnvironment(db, user);
    await logAudit(db, user, "agent.provisioned", "agent", null, {
      containerName: result.containerName,
      running: result.running
    });
    res.json({ ok: true, ...result });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Agent provisioning failed.";
    res.status(500).json({ error: message });
  }
});

app.get("/api/agent/capabilities", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const db = await getDb();
    const capabilities = await listCapabilityPacksForUser(db, user);
    res.json({ capabilities });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list capability packs.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/agent/capabilities/install", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentCapabilityInstallSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const capability = await installCapabilityPackForUser(db, user, parsed.data.capabilityName);
    await logAudit(db, user, "agent.capability.installed", "agent_capability", null, {
      capabilityName: capability.name
    });
    res.json({ capability });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to install capability pack.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/agent/exec/jobs", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentExecJobListSchema.safeParse({
    limit: typeof req.query.limit === "string" ? req.query.limit : undefined
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const jobs = await listExecJobsForUser(db, user, parsed.data.limit);
    res.json({ jobs });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list execution jobs.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/agent/exec/jobs", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentExecJobCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const job = await submitExecJob(db, user, parsed.data);
    await logAudit(db, user, "agent.exec.submitted", "agent_exec_job", job.id, {
      capabilityName: job.capabilityName,
      command: job.command,
      status: job.status
    });
    res.json({ job });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to execute sandbox job.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/agent/web/allowlist", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const db = await getDb();
    const entries = await listWebAllowlistEntries(db);
    res.json({ entries });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list web allowlist.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/agent/web/fetch", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentWebFetchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const result = await fetchAllowlistedWebContent(db, user, parsed.data.url);
    await logAudit(db, user, "agent.web.fetch", "agent_web_fetch", null, {
      url: result.url,
      finalUrl: result.finalUrl,
      hostPattern: result.hostPattern,
      status: result.status
    });
    res.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to fetch allowlisted URL.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/agent/skills", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const db = await getDb();
    const catalog = await listSkillCatalogForUser(db, user);
    res.json(catalog);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list skills.";
    res.status(500).json({ error: message });
  }
});

app.post("/api/agent/skills/user", async (_req, res) => {
  res.status(403).json({ error: "Website skill editing is disabled. Create and run private skills inside the agent sandbox." });
});

app.put("/api/agent/skills/user", async (_req, res) => {
  res.status(403).json({ error: "Website skill editing is disabled. Create and run private skills inside the agent sandbox." });
});

app.post("/api/agent/skills/user/validate", async (_req, res) => {
  res.status(403).json({ error: "Website skill validation is disabled. Validate and test skills inside the agent sandbox." });
});

app.delete("/api/agent/skills/user", async (_req, res) => {
  res.status(403).json({ error: "Website skill deletion is disabled. Manage private skills inside the agent sandbox." });
});

app.post("/api/agent/skills/shared", async (_req, res) => {
  res.status(403).json({ error: "Shared skills must be updated manually on the host and synced via the admin CLI." });
});

app.get("/api/agent/skills/shared/versions", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const skillName = typeof req.query.skillName === "string" ? req.query.skillName : "";
  if (!skillName.trim()) {
    return res.status(400).json({ error: "skillName is required." });
  }
  try {
    const db = await getDb();
    const versions = await listSharedSkillVersions(db, user, skillName);
    res.json({ versions });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list shared skill versions.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/agent/skills/shared/content", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const relativePath = typeof req.query.relativePath === "string" ? req.query.relativePath : "";
  if (!relativePath.trim()) {
    return res.status(400).json({ error: "relativePath is required." });
  }
  try {
    const content = readSharedSkillContent(relativePath);
    res.json(content);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read shared skill content.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/agent/skills/shared/restore", async (req, res) => {
  res.status(403).json({ error: "Shared skill restore is host-admin only. Use the admin CLI." });
});

app.post("/api/agent/skills/override", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentSkillOverrideSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const skill = await setUserSkillOverride(db, user, parsed.data.skillName, parsed.data.enabled);
    await logAudit(db, user, "agent.skill.override", "agent_skill", null, {
      name: skill.name,
      enabled: skill.effectiveEnabled
    });
    res.json({ skill });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update skill override.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/agent/skills/share-request", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentSkillShareRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  if (user.actor !== "agent") {
    return res.status(403).json({ error: "Share requests must be submitted from inside the agent sandbox." });
  }
  try {
    const db = await getDb();
    const request = await submitSkillShareRequest(db, user, parsed.data);
    await logAudit(db, user, "agent.skill.share_requested", "agent_skill", null, {
      requestId: request.id,
      name: request.skillName,
      relativePath: request.relativePath,
      note: request.note
    });
    res.json({ request });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to submit share request.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/agent/skills/share-requests", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  try {
    const db = await getDb();
    const catalog = await listSkillCatalogForUser(db, user);
    res.json({ shareRequests: catalog.shareRequests });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list share requests.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/agent/skills/share-requests/:id/approve", async (req, res) => {
  res.status(403).json({ error: "Share-request approval is host-admin only. Use the admin CLI after manually updating shared skills." });
});

app.post("/api/agent/skills/share-requests/:id/reject", async (req, res) => {
  res.status(403).json({ error: "Share-request rejection is host-admin only. Use the admin CLI." });
});

app.get("/api/agent/files", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentFilePathSchema.safeParse({
    path: typeof req.query.path === "string" ? req.query.path : ""
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const listing = listWorkspaceFiles(user, parsed.data.path);
    res.json(listing);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to list sandbox files.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/agent/files/content", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentFilePathSchema.safeParse({
    path: typeof req.query.path === "string" ? req.query.path : ""
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const file = readWorkspaceFile(user, parsed.data.path);
    res.json(file);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read sandbox file.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/agent/files/blob", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentFilePathSchema.safeParse({
    path: typeof req.query.path === "string" ? req.query.path : ""
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const file = readWorkspaceBinaryFile(user, parsed.data.path);
    res.setHeader("Content-Type", getWorkspaceFileMimeType(file.path));
    res.setHeader("Cache-Control", "private, max-age=60");
    res.setHeader("Content-Length", String(file.sizeBytes));
    res.send(file.content);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read sandbox file.";
    res.status(400).json({ error: message });
  }
});

app.put("/api/agent/files/content", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentFileWriteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const file = writeWorkspaceFile(user, parsed.data.path, parsed.data.content);
    const db = await getDb();
    await logAudit(db, user, "agent.file.write", "agent_file", null, {
      path: file.path,
      sizeBytes: file.sizeBytes
    });
    res.json(file);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to write sandbox file.";
    res.status(400).json({ error: message });
  }
});

app.post("/api/agent/files/upload", agentWorkspaceUpload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentFileUploadSchema.safeParse({
    path: typeof req.body?.path === "string" ? req.body.path : ""
  });
  if (!parsed.success) {
    if (req.file?.filename) {
      const tempPath = path.join(uploadDir, req.file.filename);
      try {
        fs.unlinkSync(tempPath);
      } catch {
        // no-op
      }
    }
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  if (!req.file?.filename) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const tempPath = path.join(uploadDir, req.file.filename);
  const fallbackPath = req.file.originalname || req.file.filename;
  const targetPath = (parsed.data.path || fallbackPath).trim();

  try {
    const content = fs.readFileSync(tempPath);
    const file = writeWorkspaceBinaryFile(user, targetPath, content);
    const db = await getDb();
    await logAudit(db, user, "agent.file.upload", "agent_file", null, {
      path: file.path,
      sizeBytes: file.sizeBytes
    });
    res.json(file);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to upload sandbox file.";
    res.status(400).json({ error: message });
  } finally {
    try {
      fs.unlinkSync(tempPath);
    } catch {
      // no-op
    }
  }
});

app.post("/api/agent/files/mkdir", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentFileMkdirSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const dir = createWorkspaceDirectory(user, parsed.data.path);
    const db = await getDb();
    await logAudit(db, user, "agent.file.mkdir", "agent_file", null, {
      path: dir.path
    });
    res.json(dir);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to create directory.";
    res.status(400).json({ error: message });
  }
});

app.delete("/api/agent/files", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  const parsed = agentFilePathSchema.safeParse({
    path: typeof req.query.path === "string" ? req.query.path : ""
  });
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  if (!parsed.data.path.trim()) {
    return res.status(400).json({ error: "Path is required." });
  }
  try {
    const deleted = deleteWorkspacePath(user, parsed.data.path);
    const db = await getDb();
    await logAudit(db, user, "agent.file.delete", "agent_file", null, {
      path: deleted.path
    });
    res.json({ ok: true, ...deleted });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to delete path.";
    res.status(400).json({ error: message });
  }
});

app.get("/api/entries", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const filters: string[] = [];
  const params: Array<string | number> = [];
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const project = typeof req.query.project === "string" ? req.query.project.trim() : "";
  const tag = typeof req.query.tag === "string" ? req.query.tag.trim() : "";
  const from = typeof req.query.from === "string" ? req.query.from.trim() : "";
  const to = typeof req.query.to === "string" ? req.query.to.trim() : "";
  const usesRegistry = typeof req.query.usesRegistry === "string" ? Number(req.query.usesRegistry) : null;
  const producesRegistry =
    typeof req.query.producesRegistry === "string" ? Number(req.query.producesRegistry) : null;

  const baseSelect = buildReadableEntriesBaseSelect(user);
  appendReadableEntriesFilter(user, filters, params);
  if (project) {
    const normalizedProject = normalizeNotebookEntryFilterPath(project);
    if (normalizedProject) {
      filters.push("(LOWER(entries.project) = ? OR LOWER(entries.project) LIKE ?)");
      params.push(normalizedProject.toLowerCase(), `${normalizedProject.toLowerCase()}/%`);
    }
  }
  if (tag && parseNotebookTagFilter(tag).length > 0) {
    filters.push("entries.tags IS NOT NULL AND entries.tags != ''");
  }
  const parseDate = (value: string, endOfDay: boolean) => {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return null;
    if (endOfDay) {
      date.setHours(23, 59, 59, 999);
    } else {
      date.setHours(0, 0, 0, 0);
    }
    return date.toISOString();
  };
  if (from) {
    const fromIso = parseDate(from, false);
    if (fromIso) {
      filters.push("entries.updated_at >= ?");
      params.push(fromIso);
    }
  }
  if (to) {
    const toIso = parseDate(to, true);
    if (toIso) {
      filters.push("entries.updated_at <= ?");
      params.push(toIso);
    }
  }
  if (Number.isFinite(usesRegistry)) {
    filters.push(
      "EXISTS (SELECT 1 FROM entry_registry_links erl WHERE erl.entry_id = entries.id AND erl.registry_id = ? AND erl.link_type = 'uses')"
    );
    params.push(usesRegistry as number);
  }
  if (Number.isFinite(producesRegistry)) {
    filters.push(
      "EXISTS (SELECT 1 FROM entry_registry_links erl WHERE erl.entry_id = entries.id AND erl.registry_id = ? AND erl.link_type = 'produces')"
    );
    params.push(producesRegistry as number);
  }

  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const rows = await db.all<any[]>(
    `${baseSelect} ${whereClause} ORDER BY entries.updated_at DESC`,
    ...params
  );
  const visibleRows = rows.filter((row) => {
    if (project && !matchesNotebookProjectFilter(row.project, project)) {
      return false;
    }
    if (tag && !matchesNotebookTagFilter(row.tags, tag)) {
      return false;
    }
    if (query && !matchesNotebookEntrySearch(row, query)) {
      return false;
    }
    return true;
  });
  const registryLinksMap = await fetchEntryRegistryLinks(
    db,
    visibleRows.map((row) => row.id)
  );
  const entries = visibleRows.map((row) => {
    const isSharedTemplateEntry = isNotebookTemplatesSharedPath(row.project);
    return {
      id: row.id,
      title: row.title,
      project: row.project,
      tags: row.tags ? row.tags.split(",").filter(Boolean) : [],
      contentHtml: row.content_html,
      widgets: parseWidgetsJson(row.widgets_json),
      metadata: row.metadata_json ? safeParseJson(row.metadata_json) : {},
      registryLinks: registryLinksMap.get(row.id) ?? [],
      isLocked: Boolean(row.is_locked),
      lockedBy: row.locked_by ?? null,
      lockedAt: row.locked_at ?? null,
      sharedPermission:
        row.share_permission ??
        (user.role === "admin" || row.created_by === user.id ? null : isSharedTemplateEntry ? "read" : null),
      canEdit: user.role === "admin" ? true : row.created_by === user.id || row.share_permission === "write",
      createdByUserId: row.created_by_user_id ?? row.created_by ?? null,
      createdByUserEmail: row.created_by_email ?? null,
      createdByAgent: row.created_by_agent ?? null,
      updatedByUserId: row.updated_by_user_id ?? row.created_by ?? null,
      updatedByUserEmail: row.updated_by_email ?? null,
      updatedByAgent: row.updated_by_agent ?? null,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  });
  res.json(entries);
});

app.get("/api/entries/tags", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const filters: string[] = [];
  const params: Array<string | number> = [];
  const baseSelect = buildReadableEntriesBaseSelect(user);
  appendReadableEntriesFilter(user, filters, params);
  const whereClause = filters.length ? `WHERE ${filters.join(" AND ")}` : "";
  const rows = await db.all<Array<{ tags: string | null }>>(`${baseSelect} ${whereClause}`, ...params);

  const seen = new Map<string, string>();
  rows.forEach((row) => {
    String(row.tags ?? "")
      .split(",")
      .map((tag) => tag.trim())
      .filter(Boolean)
      .forEach((tag) => {
        const key = tag.toLowerCase();
        if (!seen.has(key)) {
          seen.set(key, tag);
        }
      });
  });

  res.json(Array.from(seen.values()).sort((left, right) => left.localeCompare(right, undefined, { sensitivity: "base" })));
});

app.get("/api/entries/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const row = await db.get<any>(
    `SELECT entries.*, creator.email AS created_by_email, updater.email AS updated_by_email
     FROM entries
     LEFT JOIN users creator ON creator.id = entries.created_by_user_id
     LEFT JOIN users updater ON updater.id = entries.updated_by_user_id
     WHERE entries.id = ?`,
    id
  );
  if (!row) {
    return res.status(404).json({ error: "Not found" });
  }
  const registryLinksMap = await fetchEntryRegistryLinks(db, [id]);
  res.json({
    id: row.id,
    title: row.title,
    project: row.project,
    tags: row.tags ? row.tags.split(",").filter(Boolean) : [],
    contentHtml: row.content_html,
    widgets: parseWidgetsJson(row.widgets_json),
    metadata: row.metadata_json ? safeParseJson(row.metadata_json) : {},
    registryLinks: registryLinksMap.get(id) ?? [],
    isLocked: Boolean(row.is_locked),
    lockedBy: row.locked_by ?? null,
    lockedAt: row.locked_at ?? null,
    sharedPermission: access.owner ? null : access.permission,
    canEdit: user.role === "admin" ? true : row.created_by === user.id || access.permission === "write",
    createdByUserId: row.created_by_user_id ?? row.created_by ?? null,
    createdByUserEmail: row.created_by_email ?? null,
    createdByAgent: row.created_by_agent ?? null,
    updatedByUserId: row.updated_by_user_id ?? row.created_by ?? null,
    updatedByUserEmail: row.updated_by_email ?? null,
    updatedByAgent: row.updated_by_agent ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at
  });
});

app.post("/api/entries", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = entrySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const now = new Date().toISOString();
  const tags = parsed.data.tags?.join(",") ?? "";
  const metadata = parsed.data.metadata ?? {};
  const metadataJson = JSON.stringify(metadata);
  const agentId = getAgentIdFromRequest(req, parsed.data.agentId ?? null);
  const registryLinks = parsed.data.registryLinks ?? [];
  const nextUsageByRegistry = buildAliquotUsageByRegistry(registryLinks);
  const widgetsInput = resolveWidgetsForPersistence(parsed.data.contentHtml, parsed.data.widgets);
  const db = await getDb();
  const nonOwnedRegistryIds = await findNonOwnedRegistryIds(db, user.id, registryLinks);
  if (nonOwnedRegistryIds.length > 0) {
    return res.status(403).json({ error: "Registry links can only reference your own registry items." });
  }

  // Auto-populate widgets from linked registry items
  const populatedWidgets = await autoPopulateWidgets(widgetsInput, registryLinks, db);

  let computedWidgets: unknown[] = [];
  try {
    computedWidgets = await computeWidgets(db, populatedWidgets);
  } catch (error) {
    if (error instanceof WidgetComputationError) {
      return res.status(error.status).json({
        error: "widget_computation_failed",
        details: error.details
      });
    }
    return res.status(500).json({ error: "widget_computation_failed" });
  }
  const widgetsJson = JSON.stringify(computedWidgets);
  const normalizedProject = await normalizeProjectPathForOwner(
    db,
    user.id,
    parsed.data.project,
    user.name,
    user.id
  );
  await ensureNotebookFolderPath(db, user.id, normalizedProject, user.id);
  let id = 0;
  try {
    await db.run("BEGIN");
    const result = await db.run(
      "INSERT INTO entries (title, project, tags, content_html, widgets_json, metadata_json, created_by, created_by_user_id, created_by_agent, updated_by_user_id, updated_by_agent, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      user.id,
      agentId,
      user.id,
      agentId,
      now,
      now
    );
    id = Number(result.lastID);
    await db.run(
      "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      now
    );
    if (registryLinks.length > 0) {
      for (const link of registryLinks) {
        const detailsJson = JSON.stringify(normalizeRegistryLinkDetails(link.details));
        await db.run(
          `INSERT INTO entry_registry_links (entry_id, registry_id, link_type, details_json, created_at, created_by_user_id, created_by_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(entry_id, registry_id, link_type) DO UPDATE SET
             details_json = excluded.details_json,
             created_at = excluded.created_at,
             created_by_user_id = excluded.created_by_user_id,
             created_by_agent = excluded.created_by_agent`,
          id,
          link.registryId,
          link.linkType,
          detailsJson,
          now,
          user.id,
          agentId
        );
      }
    }
    if (nextUsageByRegistry.size > 0) {
      await applyAliquotUsageDelta(db, user, id, new Map<number, number>(), nextUsageByRegistry, now);
    }
    await logAudit(db, user, "entry.created", "entry", id, {
      title: parsed.data.title,
      project: normalizedProject,
      agentId
    });
    await db.run("COMMIT");
  } catch (error) {
    try {
      await db.run("ROLLBACK");
    } catch {
      // no-op
    }
    if (error instanceof Error && error.message.startsWith("Insufficient aliquots")) {
      return res.status(400).json({ error: error.message });
    }
    console.error("Failed to create entry:", error);
    return res.status(500).json({ error: "Failed to create entry." });
  }
  try {
    syncCalendarStoresFromEntryMetadata({
      entryId: id,
      ownerUserId: user.id,
      ownerName: user.name,
      title: parsed.data.title,
      project: normalizedProject,
      tags: parsed.data.tags ?? [],
      metadata,
      updatedAt: now
    });
  } catch (error) {
    console.error("Failed to sync calendar metadata from created entry:", error);
  }
  res.json({ id, metadata });
});

app.put("/api/entries/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const parsed = entrySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const now = new Date().toISOString();
  const tags = parsed.data.tags?.join(",") ?? "";
  const existingRow = await db.get<{ metadata_json: string | null; widgets_json: string | null }>(
    "SELECT metadata_json, widgets_json FROM entries WHERE id = ?",
    id
  );
  const metadata =
    parsed.data.metadata !== undefined
      ? parsed.data.metadata
      : existingRow?.metadata_json
        ? safeParseJson(existingRow.metadata_json)
        : {};
  const metadataJson = JSON.stringify(metadata ?? {});

  const registryLinks = parsed.data.registryLinks ?? [];
  const nonOwnedRegistryIds = await findNonOwnedRegistryIds(db, user.id, registryLinks);
  if (nonOwnedRegistryIds.length > 0) {
    return res.status(403).json({ error: "Registry links can only reference your own registry items." });
  }
  let previousUsageByRegistry = new Map<number, number>();
  let nextUsageByRegistry = new Map<number, number>();
  if (parsed.data.registryLinks !== undefined) {
    previousUsageByRegistry = await fetchEntryAliquotUsageByRegistry(db, id);
    nextUsageByRegistry = buildAliquotUsageByRegistry(registryLinks);
  }

  let computedWidgets: unknown[] = [];
  const widgetsInput = resolveWidgetsForPersistence(parsed.data.contentHtml, parsed.data.widgets);
  if (parsed.data.widgets !== undefined || widgetsInput.length > 0) {
    // Auto-populate widgets from linked registry items
    const populatedWidgets = await autoPopulateWidgets(widgetsInput, registryLinks, db);
    try {
      computedWidgets = await computeWidgets(db, populatedWidgets);
    } catch (error) {
      if (error instanceof WidgetComputationError) {
        return res.status(error.status).json({
          error: "widget_computation_failed",
          details: error.details
        });
      }
      return res.status(500).json({ error: "widget_computation_failed" });
    }
  } else {
    computedWidgets = parseWidgetsJson(existingRow?.widgets_json);
  }
  const widgetsJson = JSON.stringify(computedWidgets);

  const agentId = getAgentIdFromRequest(req, parsed.data.agentId ?? null);
  const ownerUserId = (await getEntryOwnerUserId(db, id)) ?? user.id;
  const ownerName =
    (
      await db.get<{ name: string }>("SELECT name FROM users WHERE id = ?", ownerUserId)
    )?.name ?? user.name;
  const normalizedProject = await normalizeProjectPathForOwner(
    db,
    ownerUserId,
    parsed.data.project,
    ownerName,
    user.id
  );
  await ensureNotebookFolderPath(db, ownerUserId, normalizedProject, user.id);
  try {
    await db.run("BEGIN");
    await db.run(
      "UPDATE entries SET title = ?, project = ?, tags = ?, content_html = ?, widgets_json = ?, metadata_json = ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      agentId,
      now,
      id
    );
    await db.run(
      "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
      id,
      parsed.data.title,
      normalizedProject,
      tags,
      parsed.data.contentHtml,
      widgetsJson,
      metadataJson,
      user.id,
      now
    );
    if (parsed.data.registryLinks !== undefined) {
      await db.run("DELETE FROM entry_registry_links WHERE entry_id = ?", id);
      for (const link of parsed.data.registryLinks) {
        const detailsJson = JSON.stringify(normalizeRegistryLinkDetails(link.details));
        await db.run(
          `INSERT INTO entry_registry_links (entry_id, registry_id, link_type, details_json, created_at, created_by_user_id, created_by_agent)
           VALUES (?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(entry_id, registry_id, link_type) DO UPDATE SET
             details_json = excluded.details_json,
             created_at = excluded.created_at,
             created_by_user_id = excluded.created_by_user_id,
             created_by_agent = excluded.created_by_agent`,
          id,
          link.registryId,
          link.linkType,
          detailsJson,
          now,
          user.id,
          agentId
        );
      }
      await applyAliquotUsageDelta(
        db,
        user,
        id,
        previousUsageByRegistry,
        nextUsageByRegistry,
        now
      );
    }
    await logAudit(db, user, "entry.updated", "entry", id, {
      title: parsed.data.title,
      project: normalizedProject,
      agentId
    });
    await db.run("COMMIT");
  } catch (error) {
    try {
      await db.run("ROLLBACK");
    } catch {
      // no-op
    }
    if (error instanceof Error && error.message.startsWith("Insufficient aliquots")) {
      return res.status(400).json({ error: error.message });
    }
    console.error("Failed to update entry:", error);
    return res.status(500).json({ error: "Failed to update entry." });
  }
  try {
    syncCalendarStoresFromEntryMetadata({
      entryId: id,
      ownerUserId,
      ownerName,
      title: parsed.data.title,
      project: normalizedProject,
      tags: parsed.data.tags ?? [],
      metadata,
      updatedAt: now
    });
  } catch (error) {
    console.error("Failed to sync calendar metadata from updated entry:", error);
  }
  res.json({ ok: true });
});

app.post("/api/entries/:id/move", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = entryMoveSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const ownerUserId = (await getEntryOwnerUserId(db, id)) ?? user.id;
  const ownerName =
    (
      await db.get<{ name: string }>("SELECT name FROM users WHERE id = ?", ownerUserId)
    )?.name ?? user.name;
  const normalizedProject = await normalizeProjectPathForOwner(
    db,
    ownerUserId,
    parsed.data.project,
    ownerName,
    user.id
  );
  await ensureNotebookFolderPath(db, ownerUserId, normalizedProject, user.id);
  const now = new Date().toISOString();
  const agentId = getAgentIdFromRequest(req, "folder-move");
  await db.run(
    "UPDATE entries SET project = ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
    normalizedProject,
    user.id,
    agentId,
    now,
    id
  );
  await db.run(
    `INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at)
     SELECT id, title, project, tags, content_html, widgets_json, metadata_json, ?, ? FROM entries WHERE id = ?`,
    user.id,
    now,
    id
  );
  await logAudit(db, user, "entry.moved", "entry", id, {
    project: normalizedProject,
    agentId
  });
  res.json({ ok: true, project: normalizedProject });
});

const widgetCreateRegistrySchema = z.object({
  confirm: z.boolean().optional(),
  nameOverride: z.string().optional()
});

app.post("/api/entries/:id/widgets/:widgetId/create-registry", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write") || !requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const widgetId = Number(req.params.widgetId);
  if (!Number.isFinite(id) || !Number.isFinite(widgetId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = widgetCreateRegistrySchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const entry = await db.get<{
    title: string;
    project: string | null;
    tags: string | null;
    content_html: string;
    widgets_json: string | null;
    metadata_json: string | null;
  }>("SELECT title, project, tags, content_html, widgets_json, metadata_json FROM entries WHERE id = ?", id);
  if (!entry) {
    return res.status(404).json({ error: "Not found" });
  }
  const widgetsInput = parseWidgetsJson(entry.widgets_json) as WidgetInput[];
  let computedWidgets: Widget[] = [];
  try {
    computedWidgets = await computeWidgets(db, widgetsInput);
  } catch (error) {
    if (error instanceof WidgetComputationError) {
      return res.status(error.status).json({
        error: "widget_computation_failed",
        details: error.details
      });
    }
    return res.status(500).json({ error: "widget_computation_failed" });
  }
  const target = computedWidgets.find((widget) => Number(widget.id) === widgetId);
  if (!target) {
    return res.status(404).json({ error: "Widget not found" });
  }
  if (target.createdRegistryId) {
    return res.status(409).json({ error: "Registry entry already created for this widget." });
  }
  if (target.type !== "resultsSummary" && target.type !== "proteinPrepSummary") {
    return res.status(400).json({ error: "Widget type does not support registry creation." });
  }

  const measurements: any = target.measurements ?? {};
  const outputs: any = target.outputs ?? {};
  const from: any = target.computedFrom ?? {};

  const overrideName =
    typeof parsed.data.nameOverride === "string" ? parsed.data.nameOverride.trim() : "";
  const proteinName = String(
    overrideName ||
      measurements.proteinName ||
      from.proteinName ||
      from.registryName ||
      target.key ||
      "Protein prep"
  ).trim();

  const volumeMl = asNumber(measurements.volumeMl ?? measurements.volume ?? outputs.volumeMl ?? outputs.volume);
  const concentrationMgMl = asNumber(
    measurements.concentrationMgMl ?? outputs.concentrationMgMl ?? outputs.mgMl
  );
  const concentrationUm = asNumber(
    measurements.concentrationUm ?? outputs.concentrationUm ?? outputs.uM
  );
  const aliquotSizeUl = asNumber(measurements.aliquotSizeUl ?? measurements.aliquotSize ?? outputs.aliquotSizeUl);
  const aliquotCount = asNumber(measurements.aliquotCount ?? outputs.aliquotCount);
  let totalMg = asNumber(outputs.totalMg ?? outputs.totalMass);
  if (totalMg == null && concentrationMgMl != null && volumeMl != null) {
    totalMg = concentrationMgMl * volumeMl;
  }
  const totalNmol = asNumber(outputs.totalNmol);
  const molecularWeightDa = asNumber(
    measurements.molecularWeightDa ?? outputs.molecularWeightDa ?? from.molecularWeightDa
  );
  const molarExtinctionCoeff = asNumber(
    measurements.molarExtinctionCoeff ??
      measurements.extinctionCoeff ??
      outputs.molarExtinctionCoeff ??
      outputs.extinctionCoeff ??
      from.molarExtinctionCoeff ??
      from.extinctionCoeff
  );

  const metadata: Record<string, unknown> = {
    proteinName,
    concentrationMgMl: concentrationMgMl ?? undefined,
    concentrationUm: concentrationUm ?? undefined,
    volumeMl: volumeMl ?? undefined,
    aliquotSizeUl: aliquotSizeUl ?? undefined,
    aliquotCount: aliquotCount ?? undefined,
    totalMg: totalMg ?? undefined,
    totalNmol: totalNmol ?? undefined,
    molecularWeightDa: molecularWeightDa ?? undefined,
    molarExtinctionCoeff: molarExtinctionCoeff ?? undefined,
    plasmidRefId: target.source?.registryId ?? from.registryId ?? undefined,
    expressionPlasmidRefId: target.source?.registryId ?? from.registryId ?? undefined,
    sourceEntryId: id,
    sourceWidgetId: widgetId
  };
  const widgetRegistryUniProtPrefill = await inferRegistryUniProtPrefill({
    name: proteinName || "Protein preparation",
    kind: "Protein preparation",
    description: `Created from entry #${id} widget #${widgetId}`,
    metadata
  });
  if (widgetRegistryUniProtPrefill.id) {
    metadata.uniprotId = widgetRegistryUniProtPrefill.id;
  }

  const registryPayload = {
    name: proteinName || "Protein preparation",
    kind: "Protein preparation",
    description: `Created from entry #${id} widget #${widgetId}`,
    metadata
  };

  const registryParsed = registrySchema.safeParse(registryPayload);
  if (!registryParsed.success) {
    return res.status(400).json({ error: registryParsed.error.flatten() });
  }

  const now = new Date().toISOString();
  const metadataJson = registryParsed.data.metadata ? JSON.stringify(registryParsed.data.metadata) : null;
  const registryResult = await db.run(
    "INSERT INTO registry_items (name, kind, description, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    registryParsed.data.name,
    registryParsed.data.kind,
    registryParsed.data.description ?? null,
    metadataJson,
    user.id,
    now
  );
  const registryId = Number(registryResult.lastID);

  await logAudit(db, user, "registry.created", "registry", registryId, {
    name: registryParsed.data.name,
    kind: registryParsed.data.kind,
    entryId: id,
    widgetId
  });

  const linkDetailsJson = JSON.stringify(normalizeRegistryLinkDetails({ sourceWidgetId: widgetId }));
  const agentId = getAgentIdFromRequest(req, null);
  await db.run(
    `INSERT INTO entry_registry_links (entry_id, registry_id, link_type, details_json, created_at, created_by_user_id, created_by_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(entry_id, registry_id, link_type) DO UPDATE SET
       details_json = excluded.details_json,
       created_at = excluded.created_at,
       created_by_user_id = excluded.created_by_user_id,
       created_by_agent = excluded.created_by_agent`,
    id,
    registryId,
    "produces",
    linkDetailsJson,
    now,
    user.id,
    agentId
  );

  const updatedWidgets = computedWidgets.map((widget) => {
    if (Number(widget.id) !== widgetId) return widget;
    return {
      ...widget,
      createdRegistryId: registryId,
      createdAt: now
    };
  });

  const widgetsJson = JSON.stringify(updatedWidgets);
  await db.run(
    "UPDATE entries SET widgets_json = ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
    widgetsJson,
    user.id,
    agentId,
    now,
    id
  );
  await db.run(
    "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    entry.title,
    entry.project ?? null,
    entry.tags ?? "",
    entry.content_html,
    widgetsJson,
    entry.metadata_json ?? null,
    user.id,
    now
  );
  await logAudit(db, user, "entry.widget_registry_created", "entry", id, {
    registryId,
    widgetId,
    agentId
  });

  res.json({
    success: true,
    registryItem: {
      id: registryId,
      name: registryParsed.data.name,
      kind: registryParsed.data.kind
    },
    widget: updatedWidgets.find((widget) => Number(widget.id) === widgetId) ?? null
  });
});

app.post("/api/entries/:id/append", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = entryAppendSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const now = new Date().toISOString();
  const agentId = getAgentIdFromRequest(req, parsed.data.agentId ?? null);
  await db.run(
    "UPDATE entries SET content_html = content_html || ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
    parsed.data.appendHtml,
    user.id,
    agentId,
    now,
    id
  );
  await db.run(
    "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) SELECT id, title, project, tags, content_html, widgets_json, metadata_json, ?, ? FROM entries WHERE id = ?",
    user.id,
    now,
    id
  );
  await logAudit(db, user, "entry.appended", "entry", id, {
    appendLength: parsed.data.appendHtml.length,
    agentId
  });
  res.json({ ok: true });
});

app.get("/api/entries/:id/links", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const registryLinksMap = await fetchEntryRegistryLinks(db, [id]);
  res.json(registryLinksMap.get(id) ?? []);
});

app.post("/api/entries/:id/links", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = entryRegistryLinkPayloadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const nonOwnedRegistryIds = await findNonOwnedRegistryIds(db, user.id, [{ registryId: parsed.data.registryId }]);
  if (nonOwnedRegistryIds.length > 0) {
    return res.status(403).json({ error: "Registry links can only reference your own registry items." });
  }
  const now = new Date().toISOString();
  const agentId = getAgentIdFromRequest(req, null);
  const detailsJson = JSON.stringify(normalizeRegistryLinkDetails(parsed.data.details));
  await db.run(
    `INSERT INTO entry_registry_links (entry_id, registry_id, link_type, details_json, created_at, created_by_user_id, created_by_agent)
     VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(entry_id, registry_id, link_type) DO UPDATE SET
       details_json = excluded.details_json,
       created_at = excluded.created_at,
       created_by_user_id = excluded.created_by_user_id,
       created_by_agent = excluded.created_by_agent`,
    id,
    parsed.data.registryId,
    parsed.data.linkType,
    detailsJson,
    now,
    user.id,
    agentId
  );
  const linkRow = await db.get<{ id: number }>(
    "SELECT id FROM entry_registry_links WHERE entry_id = ? AND registry_id = ? AND link_type = ?",
    id,
    parsed.data.registryId,
    parsed.data.linkType
  );
  await logAudit(db, user, "entry.linked", "entry", id, {
    registryId: parsed.data.registryId,
    linkType: parsed.data.linkType,
    agentId
  });
  res.json({ id: linkRow?.id ?? null });
});

app.delete("/api/entries/:id/links/:linkId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const linkId = Number(req.params.linkId);
  if (!Number.isFinite(id) || !Number.isFinite(linkId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const link = await db.get<{ id: number; registry_id: number; link_type: string }>(
    "SELECT id, registry_id, link_type FROM entry_registry_links WHERE id = ? AND entry_id = ?",
    linkId,
    id
  );
  if (!link) {
    return res.status(404).json({ error: "Link not found" });
  }
  await db.run("DELETE FROM entry_registry_links WHERE id = ?", linkId);
  await logAudit(db, user, "entry.unlinked", "entry", id, {
    registryId: link.registry_id,
    linkType: link.link_type
  });
  res.json({ ok: true });
});

app.delete("/api/entries/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const row = await db.get<{ created_by: number | null; is_locked: number | null }>(
    "SELECT created_by, is_locked FROM entries WHERE id = ?",
    id
  );
  if (!row) {
    return res.status(404).json({ error: "Not found" });
  }
  if (row.created_by !== user.id) {
    return res.status(403).json({ error: "Only the entry creator can delete this entry." });
  }
  if (Boolean(row.is_locked)) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const attachments = await db.all<{ file_path: string }[]>(
    "SELECT file_path FROM attachments WHERE entity_type = 'entry' AND entity_id = ?",
    id
  );
  await db.run("DELETE FROM attachments WHERE entity_type = 'entry' AND entity_id = ?", id);
  await db.run("DELETE FROM entry_shares WHERE entry_id = ?", id);
  await db.run("DELETE FROM entry_versions WHERE entry_id = ?", id);
  await db.run("DELETE FROM entry_registry_links WHERE entry_id = ?", id);
  await db.run("DELETE FROM entries WHERE id = ?", id);
  await logAudit(db, user, "entry.deleted", "entry", id, {});
  attachments.forEach((file) => {
    const filePath = path.join(uploadDir, file.file_path);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  });
  res.json({ ok: true });
});

app.post("/api/entries/:id/lock", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.json({ ok: true });
  }
  const now = new Date().toISOString();
  await db.run(
    "UPDATE entries SET is_locked = 1, locked_by = ?, locked_at = ? WHERE id = ?",
    user.id,
    now,
    id
  );
  await logAudit(db, user, "entry.locked", "entry", id, {});
  res.json({ ok: true });
});

app.post("/api/entries/:id/unlock", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (!access.isLocked) {
    return res.json({ ok: true });
  }
  await db.run("UPDATE entries SET is_locked = 0, locked_by = NULL, locked_at = NULL WHERE id = ?", id);
  await logAudit(db, user, "entry.unlocked", "entry", id, {});
  res.json({ ok: true });
});

app.get("/api/entries/:id/shares", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!access.owner) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const shares = await db.all<any[]>(
    `SELECT entry_shares.*, users.email as user_email, users.name as user_name
     FROM entry_shares
     JOIN users ON users.id = entry_shares.user_id
     WHERE entry_shares.entry_id = ?
     ORDER BY entry_shares.created_at DESC`,
    id
  );
  res.json(
    shares.map((row) => ({
      id: row.id,
      userId: row.user_id,
      userEmail: row.user_email,
      userName: row.user_name,
      permission: row.permission,
      createdAt: row.created_at
    }))
  );
});

app.post("/api/entries/:id/share", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = shareSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!access.owner) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const targetUser = await db.get<{ id: number; email: string; name: string }>(
    "SELECT id, email, name FROM users WHERE email = ?",
    parsed.data.userEmail
  );
  if (!targetUser) {
    return res.status(404).json({ error: "User not found" });
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO entry_shares (entry_id, user_id, permission, created_by, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(entry_id, user_id) DO UPDATE SET permission = excluded.permission`,
    id,
    targetUser.id,
    parsed.data.permission,
    user.id,
    now
  );
  const shareRow = await db.get<{ id: number }>(
    "SELECT id FROM entry_shares WHERE entry_id = ? AND user_id = ?",
    id,
    targetUser.id
  );
  await logAudit(db, user, "entry.shared", "entry", id, {
    userEmail: parsed.data.userEmail,
    permission: parsed.data.permission
  });
  res.json({ id: shareRow?.id ?? null });
});

app.delete("/api/entries/:id/shares/:shareId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const shareId = Number(req.params.shareId);
  if (!Number.isFinite(id) || !Number.isFinite(shareId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!access.owner) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const share = await db.get<{ user_id: number }>(
    "SELECT user_id FROM entry_shares WHERE id = ? AND entry_id = ?",
    shareId,
    id
  );
  if (!share) {
    return res.status(404).json({ error: "Share not found" });
  }
  await db.run("DELETE FROM entry_shares WHERE id = ?", shareId);
  await logAudit(db, user, "entry.unshared", "entry", id, { shareId });
  res.json({ ok: true });
});

app.get("/api/entries/:id/versions", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const entry = await db.get<{ created_by: number | null; is_locked: number | null }>(
    "SELECT created_by, is_locked FROM entries WHERE id = ?",
    id
  );
  if (!entry) {
    return res.status(404).json({ error: "Not found" });
  }
  if (user.role !== "admin" && entry.created_by !== user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const versions = await db.all<any[]>(
    "SELECT id, entry_id, title, project, tags, created_by, created_at FROM entry_versions WHERE entry_id = ? ORDER BY created_at DESC",
    id
  );
  res.json(versions.map((row) => ({
    id: row.id,
    entryId: row.entry_id,
    title: row.title,
    project: row.project,
    tags: row.tags ? row.tags.split(",").filter(Boolean) : [],
    createdBy: row.created_by,
    createdAt: row.created_at
  })));
});

app.post("/api/entries/:id/restore", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = entryRestoreSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const version = await db.get<any>(
    "SELECT title, project, tags, content_html, widgets_json, metadata_json FROM entry_versions WHERE id = ? AND entry_id = ?",
    parsed.data.versionId,
    id
  );
  if (!version) {
    return res.status(404).json({ error: "Version not found" });
  }
  const now = new Date().toISOString();
  const agentId = getAgentIdFromRequest(req, null);
  const ownerUserId = (await getEntryOwnerUserId(db, id)) ?? user.id;
  const ownerName =
    (
      await db.get<{ name: string }>("SELECT name FROM users WHERE id = ?", ownerUserId)
    )?.name ?? user.name;
  const normalizedProject = await normalizeProjectPathForOwner(
    db,
    ownerUserId,
    version.project,
    ownerName,
    user.id
  );
  await ensureNotebookFolderPath(db, ownerUserId, normalizedProject, user.id);
  await db.run(
    "UPDATE entries SET title = ?, project = ?, tags = ?, content_html = ?, widgets_json = ?, metadata_json = ?, updated_by_user_id = ?, updated_by_agent = ?, updated_at = ? WHERE id = ?",
    version.title,
    normalizedProject,
    version.tags,
    version.content_html,
    version.widgets_json ?? JSON.stringify([]),
    version.metadata_json ?? JSON.stringify({}),
    user.id,
    agentId,
    now,
    id
  );
  await db.run(
    "INSERT INTO entry_versions (entry_id, title, project, tags, content_html, widgets_json, metadata_json, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
    id,
    version.title,
    normalizedProject,
    version.tags,
    version.content_html,
    version.widgets_json ?? JSON.stringify([]),
    version.metadata_json ?? JSON.stringify({}),
    user.id,
    now
  );
  await logAudit(db, user, "entry.restored", "entry", id, {
    versionId: parsed.data.versionId,
    agentId
  });
  res.json({ ok: true });
});

app.get("/api/entries/:id/export/html", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const entry = await db.get<any>(
    "SELECT title, project, tags, content_html, widgets_json, metadata_json, created_at, updated_at FROM entries WHERE id = ?",
    id
  );
  if (!entry) {
    return res.status(404).json({ error: "Not found" });
  }
  const widgets = parseWidgetsJson(entry.widgets_json);
  const contentHtmlWithWidgets = injectWidgetsIntoHtml(entry.content_html, widgets as any);
  const html = buildEntryExportHtml({
    ...entry,
    content_html: contentHtmlWithWidgets,
    metadata: entry.metadata_json ? safeParseJson(entry.metadata_json) : null
  });
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Disposition", `inline; filename="labbook-entry-${id}.html"`);
  res.send(html);
});

app.post("/api/entries/import/jobs", importUpload.array("files"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (files.length === 0) {
    return res.status(400).json({ error: "At least one PDF file is required." });
  }
  const rawBody = (req.body ?? {}) as Record<string, unknown>;
  const relativeDirs = formStringArray(rawBody.relativeDirs);
  const parsedBody = entryImportJobRequestSchema.safeParse({
    project: typeof rawBody.project === "string" ? rawBody.project : null,
    includeImages: parseBooleanFormValue(rawBody.includeImages, true),
    includeOriginalPdfAttachment: parseBooleanFormValue(rawBody.includeOriginalPdfAttachment, true),
    runOcrFallback: parseBooleanFormValue(rawBody.runOcrFallback, true)
  });
  if (!parsedBody.success) {
    removeStoredUploadFiles(files.map((file) => file.filename));
    return res.status(400).json({ error: parsedBody.error.flatten() });
  }

  const invalidFile = files.find((file) => !/\.pdf$/i.test(file.originalname));
  if (invalidFile) {
    removeStoredUploadFiles(files.map((file) => file.filename));
    return res.status(400).json({ error: `Only PDF files are supported (${invalidFile.originalname}).` });
  }

  cleanupExpiredEntryImportJobs();
  const nowIso = new Date().toISOString();
  const jobId = crypto.randomUUID();
  const options = parsedBody.data;
  const project = options.project?.trim() || null;
  const sourceFiles = files.map((file, index) => ({
    originalName: file.originalname,
    storedName: file.filename,
    mimeType: file.mimetype,
    sizeBytes: file.size,
    relativeDir: normalizeImportRelativeDirectory(relativeDirs[index] ?? "")
  }));
  const job: EntryImportJobInternal = {
    id: jobId,
    user,
    status: "queued",
    message: "Queued for import.",
    createdAt: nowIso,
    updatedAt: nowIso,
    startedAt: null,
    finishedAt: null,
    project,
    totalFiles: sourceFiles.length,
    completedFiles: 0,
    failedFiles: 0,
    files: sourceFiles.map((file) => ({
      fileName: file.originalName,
      sizeBytes: file.sizeBytes,
      stage: "queued",
      message: "Queued",
      entryId: null,
      warnings: [],
      extractedImages: 0,
      startedAt: null,
      finishedAt: null
    })),
    options: {
      project,
      includeImages: options.includeImages,
      includeOriginalPdfAttachment: options.includeOriginalPdfAttachment,
      runOcrFallback: options.runOcrFallback
    },
    sourceFiles
  };
  entryImportJobs.set(jobId, job);

  setImmediate(() => {
    void processEntryImportJob(jobId).catch((error) => {
      const active = entryImportJobs.get(jobId);
      if (!active) return;
      const message = error instanceof Error ? error.message : "Import job failed unexpectedly.";
      updateImportJob(active, {
        status: "failed",
        message,
        finishedAt: new Date().toISOString()
      });
    });
  });

  res.json({ jobId, job: snapshotImportJob(job) });
});

app.get("/api/entries/import/jobs/:jobId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  cleanupExpiredEntryImportJobs();
  const jobId = String(req.params.jobId || "").trim();
  if (!jobId) {
    return res.status(400).json({ error: "Invalid job id" });
  }
  const job = entryImportJobs.get(jobId);
  if (!job) {
    return res.status(404).json({ error: "Import job not found." });
  }
  if (user.role !== "admin" && job.user.id !== user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.json({ job: snapshotImportJob(job) });
});

app.get("/api/templates", async (_req, res) => {
  const req = _req as AuthedRequest;
  const user = await requireUserOrKey(req, res);
  if (!user) return;
  const db = await getDb();
  const templates =
    user.role === "admin"
      ? await db.all<any[]>("SELECT * FROM templates ORDER BY COALESCE(project, ''), name ASC")
      : await db.all<any[]>(
          `SELECT DISTINCT templates.*, template_shares.permission AS share_permission
           FROM templates
           LEFT JOIN template_shares ON template_shares.template_id = templates.id AND template_shares.user_id = ?
           WHERE templates.created_by = ? OR template_shares.user_id = ?
           ORDER BY COALESCE(templates.project, ''), templates.name ASC`,
          user.id,
          user.id,
          user.id
        );
  res.json(templates.map((row) => ({
    id: row.id,
    name: row.name,
    project: row.project ?? null,
    contentHtml: row.content_html,
    createdAt: row.created_at ?? null,
    updatedAt: row.updated_at ?? null,
    createdByUserId: row.created_by ?? null,
    canEdit: user.role === "admin" || row.created_by === user.id || row.share_permission === "write",
    canShare: user.role === "admin" || row.created_by === user.id,
    sharedPermission: row.share_permission ?? null
  })));
});

app.post("/api/templates", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const parsed = templateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const now = new Date().toISOString();
  const result = await db.run(
    "INSERT INTO templates (name, project, content_html, created_by, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
    parsed.data.name,
    parsed.data.project?.trim() || null,
    parsed.data.contentHtml,
    user.id,
    now,
    now
  );
  await logAudit(db, user, "template.created", "template", Number(result.lastID), {
    name: parsed.data.name,
    project: parsed.data.project?.trim() || null
  });
  res.json({ id: Number(result.lastID) });
});

app.put("/api/templates/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = templateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const template =
    user.role === "admin"
      ? await db.get<{ id: number; created_by: number | null; share_permission: string | null }>(
          "SELECT id, created_by, NULL AS share_permission FROM templates WHERE id = ?",
          id
        )
      : await db.get<{ id: number; created_by: number | null; share_permission: string | null }>(
          `SELECT templates.id, templates.created_by, template_shares.permission AS share_permission
           FROM templates
           LEFT JOIN template_shares ON template_shares.template_id = templates.id AND template_shares.user_id = ?
           WHERE templates.id = ?`,
          user.id,
          id
        );
  if (!template) {
    return res.status(404).json({ error: "Not found" });
  }
  if (user.role !== "admin") {
    const canWrite = template.created_by === user.id || template.share_permission === "write";
    if (!canWrite) {
      return res.status(403).json({ error: "Forbidden" });
    }
  }
  await db.run(
    "UPDATE templates SET name = ?, project = ?, content_html = ?, updated_at = ? WHERE id = ?",
    parsed.data.name,
    parsed.data.project?.trim() || null,
    parsed.data.contentHtml,
    new Date().toISOString(),
    id
  );
  await logAudit(db, user, "template.updated", "template", id, {
    name: parsed.data.name,
    project: parsed.data.project?.trim() || null
  });
  res.json({ ok: true });
});

app.post("/api/templates/:id/render", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = templateRenderSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const template =
    user.role === "admin"
      ? await db.get<any>("SELECT content_html FROM templates WHERE id = ?", id)
      : await db.get<any>(
          `SELECT templates.content_html
           FROM templates
           LEFT JOIN template_shares ON template_shares.template_id = templates.id AND template_shares.user_id = ?
           WHERE templates.id = ? AND (templates.created_by = ? OR template_shares.user_id = ?)`,
          user.id,
          id,
          user.id,
          user.id
        );
  if (!template) {
    return res.status(404).json({ error: "Not found" });
  }
  const result = await renderTemplateWithWidgets(db, template.content_html, parsed.data.variables);
  res.json(result);
});

app.get("/api/templates/:id/shares", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const template = await db.get<{ created_by: number | null }>(
    "SELECT created_by FROM templates WHERE id = ?",
    id
  );
  if (!template) {
    return res.status(404).json({ error: "Not found" });
  }
  if (user.role !== "admin" && template.created_by !== user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const shares = await db.all<any[]>(
    `SELECT template_shares.*, users.email as user_email, users.name as user_name
     FROM template_shares
     JOIN users ON users.id = template_shares.user_id
     WHERE template_shares.template_id = ?
     ORDER BY template_shares.created_at DESC`,
    id
  );
  res.json(
    shares.map((row) => ({
      id: row.id,
      userId: row.user_id,
      userEmail: row.user_email,
      userName: row.user_name,
      permission: row.permission,
      createdAt: row.created_at
    }))
  );
});

app.post("/api/templates/:id/share", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = shareSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const template = await db.get<{ created_by: number | null }>(
    "SELECT created_by FROM templates WHERE id = ?",
    id
  );
  if (!template) {
    return res.status(404).json({ error: "Not found" });
  }
  if (user.role !== "admin" && template.created_by !== user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const targetUser = await db.get<{ id: number; email: string }>(
    "SELECT id, email FROM users WHERE email = ?",
    parsed.data.userEmail
  );
  if (!targetUser) {
    return res.status(404).json({ error: "User not found" });
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO template_shares (template_id, user_id, permission, created_by, created_at)
     VALUES (?, ?, ?, ?, ?)
     ON CONFLICT(template_id, user_id) DO UPDATE SET permission = excluded.permission`,
    id,
    targetUser.id,
    parsed.data.permission,
    user.id,
    now
  );
  const shareRow = await db.get<{ id: number }>(
    "SELECT id FROM template_shares WHERE template_id = ? AND user_id = ?",
    id,
    targetUser.id
  );
  await logAudit(db, user, "template.shared", "template", id, {
    userEmail: parsed.data.userEmail,
    permission: parsed.data.permission
  });
  res.json({ id: shareRow?.id ?? null });
});

app.delete("/api/templates/:id/shares/:shareId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  const id = Number(req.params.id);
  const shareId = Number(req.params.shareId);
  if (!Number.isFinite(id) || !Number.isFinite(shareId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const template = await db.get<{ created_by: number | null }>(
    "SELECT created_by FROM templates WHERE id = ?",
    id
  );
  if (!template) {
    return res.status(404).json({ error: "Not found" });
  }
  if (user.role !== "admin" && template.created_by !== user.id) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const share = await db.get<{ user_id: number }>(
    "SELECT user_id FROM template_shares WHERE id = ? AND template_id = ?",
    shareId,
    id
  );
  if (!share) {
    return res.status(404).json({ error: "Share not found" });
  }
  await db.run("DELETE FROM template_shares WHERE id = ?", shareId);
  await logAudit(db, user, "template.unshared", "template", id, { shareId });
  res.json({ ok: true });
});

app.get("/api/registry/:id/shares", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!access.owner) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const shares = await db.all<any[]>(
    `SELECT registry_shares.*, users.email as user_email, users.name as user_name
     FROM registry_shares
     JOIN users ON users.id = registry_shares.user_id
     WHERE registry_shares.registry_id = ?
     ORDER BY registry_shares.created_at DESC`,
    id
  );
  res.json(
    shares.map((row) => ({
      id: row.id,
      userId: row.user_id,
      userEmail: row.user_email,
      userName: row.user_name,
      permission: "read",
      createdAt: row.created_at
    }))
  );
});

app.post("/api/registry/:id/share", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = registryShareSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!access.owner) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const targetUser = await db.get<{ id: number; email: string }>(
    "SELECT id, email FROM users WHERE id = ?",
    parsed.data.userId
  );
  if (!targetUser) {
    return res.status(404).json({ error: "User not found" });
  }
  const now = new Date().toISOString();
  await db.run(
    `INSERT INTO registry_shares (registry_id, user_id, created_by, created_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(registry_id, user_id) DO NOTHING`,
    id,
    targetUser.id,
    user.id,
    now
  );
  const shareRow = await db.get<{ id: number }>(
    "SELECT id FROM registry_shares WHERE registry_id = ? AND user_id = ?",
    id,
    targetUser.id
  );
  await logAudit(db, user, "registry.shared", "registry", id, {
    userId: targetUser.id,
    userEmail: targetUser.email
  });
  res.json({ id: shareRow?.id ?? null });
});

app.delete("/api/registry/:id/shares/:shareId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const shareId = Number(req.params.shareId);
  if (!Number.isFinite(id) || !Number.isFinite(shareId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!access.owner) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const share = await db.get<{ user_id: number }>(
    "SELECT user_id FROM registry_shares WHERE id = ? AND registry_id = ?",
    shareId,
    id
  );
  if (!share) {
    return res.status(404).json({ error: "Share not found" });
  }
  await db.run("DELETE FROM registry_shares WHERE id = ?", shareId);
  await logAudit(db, user, "registry.unshared", "registry", id, { shareId });
  res.json({ ok: true });
});

app.get("/api/registry/:id/papers", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists || !canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }
  const rows = await db.all<any[]>(
    `SELECT papers.*, registry_paper_links.created_at AS linked_at, registry_paper_links.notes AS link_notes
     FROM registry_paper_links
     JOIN papers ON papers.id = registry_paper_links.paper_id
     WHERE registry_paper_links.registry_id = ?
     ORDER BY COALESCE(papers.year, 0) DESC, papers.updated_at DESC`,
    id
  );
  res.json(rows.map((row) => mapPaperRow(row)));
});

app.post("/api/registry/:id/papers/link", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = paperLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const paper = await db.get<{ id: number }>("SELECT id FROM papers WHERE id = ?", parsed.data.paperId);
  if (!paper) {
    return res.status(404).json({ error: "Paper not found" });
  }
  await linkPaperToRegistry(db, user, id, parsed.data.paperId, parsed.data.notes);
  await logAudit(db, user, "registry.paper.linked", "registry", id, { paperId: parsed.data.paperId });
  res.json({ ok: true });
});

app.delete("/api/registry/:id/papers/:paperId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const paperId = Number(req.params.paperId);
  if (!Number.isFinite(id) || !Number.isFinite(paperId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const linked = await db.get<{ id: number }>(
    "SELECT id FROM registry_paper_links WHERE registry_id = ? AND paper_id = ?",
    id,
    paperId
  );
  if (!linked) {
    return res.status(404).json({ error: "Link not found" });
  }
  await db.run("DELETE FROM registry_paper_links WHERE registry_id = ? AND paper_id = ?", id, paperId);
  await logAudit(db, user, "registry.paper.unlinked", "registry", id, { paperId });
  res.json({ ok: true });
});

app.post("/api/papers", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = paperCreateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const paper = await upsertPaperRecord(db, user, {
    title: parsed.data.title,
    authors: parsed.data.authors,
    journal: parsed.data.journal ?? null,
    year: parsed.data.year ?? null,
    doi: parsed.data.doi ?? null,
    url: parsed.data.url ?? null,
    pdfUrl: parsed.data.pdfUrl ?? null,
    abstract: parsed.data.abstract ?? null,
    source: parsed.data.source ?? "manual",
    externalId: parsed.data.externalId ?? null
  });
  if (parsed.data.registryId) {
    const access = await getRegistryAccess(db, parsed.data.registryId, user);
    if (!access.exists) {
      return res.status(404).json({ error: "Registry item not found" });
    }
    if (!canWriteRegistry(access)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    await linkPaperToRegistry(db, user, parsed.data.registryId, paper.id, parsed.data.notes);
  }
  await logAudit(db, user, "paper.upserted", "paper", paper.id, {
    registryId: parsed.data.registryId ?? null
  });
  res.json(paper);
});

app.post("/api/papers/import/link", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = paperImportLinkSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  if (!parsed.data.url && !parsed.data.doi) {
    return res.status(400).json({ error: "Provide a URL or DOI." });
  }
  let paperDraft: PaperDraft | null = null;
  try {
    paperDraft = await resolvePaperFromInput({ url: parsed.data.url, doi: parsed.data.doi });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paper import failed.";
    return res.status(400).json({ error: message });
  }
  if (!paperDraft) {
    return res.status(404).json({ error: "No paper metadata found for this input." });
  }

  const db = await getDb();
  const paper = await upsertPaperRecord(db, user, paperDraft);
  if (parsed.data.registryId) {
    const access = await getRegistryAccess(db, parsed.data.registryId, user);
    if (!access.exists) {
      return res.status(404).json({ error: "Registry item not found" });
    }
    if (!canWriteRegistry(access)) {
      return res.status(403).json({ error: "Forbidden" });
    }
    await linkPaperToRegistry(db, user, parsed.data.registryId, paper.id, parsed.data.notes);
  }
  await logAudit(db, user, "paper.imported.link", "paper", paper.id, {
    registryId: parsed.data.registryId ?? null,
    url: parsed.data.url ?? null,
    doi: parsed.data.doi ?? null
  });
  res.json({ paper });
});

app.post("/api/registry/papers/resolve", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = registryPaperResolveSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  if (!parsed.data.url && !parsed.data.doi) {
    return res.status(400).json({ error: "Provide a paper URL or DOI." });
  }
  try {
    const draft = await resolvePaperFromInput({
      url: parsed.data.url ?? null,
      doi: parsed.data.doi ?? null
    });
    if (!draft) {
      return res.status(404).json({ error: "No paper metadata found for this input." });
    }
    res.json({
      title: draft.title,
      authors: draft.authors,
      journal: draft.journal,
      year: draft.year,
      doi: draft.doi,
      url: draft.url,
      pdfUrl: draft.pdfUrl,
      abstract: draft.abstract
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Paper resolution failed.";
    return res.status(400).json({ error: message });
  }
});

app.post("/api/papers/import/zotero", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = zoteroImportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { libraryType, libraryId, apiKey, collectionKey, query, limit, registryId, notes } = parsed.data;

  const pathPrefix = collectionKey
    ? `${libraryType}/${encodeURIComponent(libraryId)}/collections/${encodeURIComponent(collectionKey)}/items`
    : `${libraryType}/${encodeURIComponent(libraryId)}/items`;
  const params = new URLSearchParams({
    format: "json",
    limit: String(limit)
  });
  if (query?.trim()) params.set("q", query.trim());
  const zoteroUrl = `https://api.zotero.org/${pathPrefix}?${params.toString()}`;

  let rawItems: any[] = [];
  try {
    const response = await fetchWithTimeout(zoteroUrl, {
      headers: {
        "Zotero-API-Key": apiKey,
        Accept: "application/json"
      }
    });
    if (!response.ok) {
      const body = await response.text();
      return res.status(response.status).json({ error: `Zotero import failed: ${body || response.statusText}` });
    }
    const payload = (await response.json()) as any[];
    rawItems = Array.isArray(payload) ? payload : [];
  } catch (error) {
    const message = error instanceof Error ? error.message : "Zotero import failed.";
    return res.status(400).json({ error: message });
  }

  const db = await getDb();
  if (registryId) {
    const access = await getRegistryAccess(db, registryId, user);
    if (!access.exists) return res.status(404).json({ error: "Registry item not found" });
    if (!canWriteRegistry(access)) return res.status(403).json({ error: "Forbidden" });
  }

  const imported: PaperRecord[] = [];
  for (const item of rawItems) {
    const data = item?.data ?? {};
    if (!data || typeof data !== "object") continue;
    const itemType = String((data as { itemType?: unknown }).itemType ?? "");
    if (itemType === "attachment" || itemType === "note") continue;
    const title = normalizeOptionalText((data as { title?: unknown }).title);
    if (!title) continue;
    const paper = await upsertPaperRecord(db, user, {
      title,
      authors: normalizePaperAuthors((data as { creators?: unknown }).creators),
      journal: normalizeOptionalText(
        (data as { publicationTitle?: unknown; proceedingsTitle?: unknown; journalAbbreviation?: unknown })
          .publicationTitle ??
          (data as any).proceedingsTitle ??
          (data as any).journalAbbreviation
      ),
      year: parsePaperYear((data as { date?: unknown }).date),
      doi: normalizeDoi((data as { DOI?: unknown }).DOI),
      url: normalizeOptionalText((data as { url?: unknown }).url),
      pdfUrl: null,
      abstract: normalizeOptionalText((data as { abstractNote?: unknown }).abstractNote),
      source: "zotero",
      externalId: normalizeOptionalText(item?.key)
    });
    if (registryId) {
      await linkPaperToRegistry(db, user, registryId, paper.id, notes);
    }
    imported.push(paper);
  }

  await logAudit(db, user, "paper.imported.zotero", "registry", registryId ?? null, {
    importedCount: imported.length,
    libraryType,
    libraryId
  });
  res.json({ items: imported });
});

app.post("/api/papers/import/mendeley", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = mendeleyImportSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { accessToken, query, limit, registryId, notes } = parsed.data;
  const params = new URLSearchParams({ limit: String(limit), view: "all" });
  if (query?.trim()) params.set("query", query.trim());
  const mendeleyUrl = `https://api.mendeley.com/documents?${params.toString()}`;

  let rawItems: any[] = [];
  try {
    const response = await fetchWithTimeout(mendeleyUrl, {
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: "application/json"
      }
    });
    if (!response.ok) {
      const body = await response.text();
      return res.status(response.status).json({ error: `Mendeley import failed: ${body || response.statusText}` });
    }
    const payload = (await response.json()) as any[];
    rawItems = Array.isArray(payload) ? payload : [];
  } catch (error) {
    const message = error instanceof Error ? error.message : "Mendeley import failed.";
    return res.status(400).json({ error: message });
  }

  const db = await getDb();
  if (registryId) {
    const access = await getRegistryAccess(db, registryId, user);
    if (!access.exists) return res.status(404).json({ error: "Registry item not found" });
    if (!canWriteRegistry(access)) return res.status(403).json({ error: "Forbidden" });
  }

  const imported: PaperRecord[] = [];
  for (const doc of rawItems) {
    const title = normalizeOptionalText(doc?.title);
    if (!title) continue;
    const firstPdf = Array.isArray(doc?.files)
      ? doc.files.find((file: any) => normalizeOptionalText(file?.download_url))
      : null;
    const paper = await upsertPaperRecord(db, user, {
      title,
      authors: normalizePaperAuthors(doc?.authors),
      journal: normalizeOptionalText(doc?.source),
      year: parsePaperYear(doc?.year),
      doi: normalizeDoi(doc?.doi),
      url: normalizeOptionalText(doc?.websites?.[0] ?? doc?.link),
      pdfUrl: normalizeOptionalText(firstPdf?.download_url),
      abstract: normalizeOptionalText(doc?.abstract),
      source: "mendeley",
      externalId: normalizeOptionalText(doc?.id)
    });
    if (registryId) {
      await linkPaperToRegistry(db, user, registryId, paper.id, notes);
    }
    imported.push(paper);
  }

  await logAudit(db, user, "paper.imported.mendeley", "registry", registryId ?? null, {
    importedCount: imported.length
  });
  res.json({ items: imported });
});

app.get("/api/registry", async (_req, res) => {
  const req = _req as AuthedRequest;
  const authedUser = await requireUserOrKey(req, res);
  if (!authedUser) return;
  const db = await getDb();
  const user = await hydrateCurrentUser(db, authedUser);
  req.user = user;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const query = typeof req.query.q === "string" ? req.query.q.trim() : "";
  const kind = typeof req.query.kind === "string" ? req.query.kind.trim() : "";
  const usedInEntry =
    typeof req.query.usedInEntry === "string" ? Number(req.query.usedInEntry) : null;
  const producedByEntry =
    typeof req.query.producedByEntry === "string" ? Number(req.query.producedByEntry) : null;
  const hasAttachments =
    req.query.hasAttachments === "true" || req.query.hasAttachments === "1";
  const includeEntryLinks =
    req.query.includeEntryLinks === "true" || req.query.includeEntryLinks === "1";
  const ownerOnly =
    req.query.ownerOnly === "true" || req.query.ownerOnly === "1";
  const includePublic =
    req.query.includePublic === "true" || req.query.includePublic === "1";
  const limitRaw = typeof req.query.limit === "string" ? Number(req.query.limit) : 50;
  const offsetRaw = typeof req.query.offset === "string" ? Number(req.query.offset) : 0;
  const limit = Number.isFinite(limitRaw) && limitRaw > 0 ? Math.min(limitRaw, 200) : 50;
  const offset = Number.isFinite(offsetRaw) && offsetRaw >= 0 ? offsetRaw : 0;
  const baseFilters: string[] = [];
  const baseParams: Array<string | number> = [];
  const shouldJoinShares = !ownerOnly && user.role !== "admin";
  const from = shouldJoinShares
    ? "FROM registry_items LEFT JOIN registry_shares ON registry_shares.registry_id = registry_items.id AND registry_shares.user_id = ?"
    : "FROM registry_items";
  if (shouldJoinShares) {
    baseParams.push(user.id);
    baseFilters.push(
      includePublic
        ? "(registry_items.created_by = ? OR registry_shares.user_id = ? OR registry_items.is_public = 1)"
        : "(registry_items.created_by = ? OR registry_shares.user_id = ?)"
    );
    baseParams.push(user.id, user.id);
  }
  if (ownerOnly) {
    baseFilters.push("registry_items.created_by = ?");
    baseParams.push(user.id);
  }
  if (query) {
    const like = `%${query}%`;
    baseFilters.push("(name LIKE ? OR kind LIKE ? OR description LIKE ? OR metadata_json LIKE ?)");
    baseParams.push(like, like, like, like);
  }
  if (Number.isFinite(usedInEntry)) {
    baseFilters.push(
      "EXISTS (SELECT 1 FROM entry_registry_links erl WHERE erl.registry_id = registry_items.id AND erl.entry_id = ? AND erl.link_type = 'uses')"
    );
    baseParams.push(usedInEntry as number);
  }
  if (Number.isFinite(producedByEntry)) {
    baseFilters.push(
      "EXISTS (SELECT 1 FROM entry_registry_links erl WHERE erl.registry_id = registry_items.id AND erl.entry_id = ? AND erl.link_type = 'produces')"
    );
    baseParams.push(producedByEntry as number);
  }
  if (hasAttachments) {
    baseFilters.push(
      "EXISTS (SELECT 1 FROM attachments a WHERE a.entity_type = 'registry' AND a.entity_id = registry_items.id)"
    );
  }
  const listFilters = kind ? [...baseFilters, "registry_items.kind = ?"] : [...baseFilters];
  const listParams = kind ? [...baseParams, kind] : [...baseParams];
  const baseWhere = baseFilters.length > 0 ? `WHERE ${baseFilters.join(" AND ")}` : "";
  const where = listFilters.length > 0 ? `WHERE ${listFilters.join(" AND ")}` : "";
  const rows = await db.all<any[]>(
    `SELECT DISTINCT registry_items.* ${from} ${where} ORDER BY registry_items.created_at DESC LIMIT ? OFFSET ?`,
    ...listParams,
    limit,
    offset
  );
  const countRow = await db.get<{ count: number }>(
    `SELECT COUNT(DISTINCT registry_items.id) as count ${from} ${where}`,
    ...listParams
  );
  const kindCountRows = await db.all<Array<{ kind: string | null; count: number }>>(
    `SELECT registry_items.kind as kind, COUNT(DISTINCT registry_items.id) as count ${from} ${baseWhere} GROUP BY registry_items.kind`,
    ...baseParams
  );
  const items: RegistryResponseItem[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    description: row.description,
    metadata: row.metadata_json ? safeParseJson(row.metadata_json) : null,
    isPublic: Boolean(row.is_public),
    sharedPermission: user.role === "admin" || row.created_by === user.id ? null : "read",
    canEdit: user.role === "admin" ? true : row.created_by === user.id,
    createdByUserId: row.created_by ?? null,
    createdAt: row.created_at
  }));
  const storageAssignments = await fetchStorageAssignments(
    db,
    items.map((item) => item.id)
  );
  attachStorageAssignmentsToItems(items, storageAssignments);
  if (includeEntryLinks) {
    const linksMap = await fetchRegistryEntryLinks(
      db,
      items.map((item) => item.id),
      user
    );
    items.forEach((item) => {
      item.entryLinks = linksMap.get(item.id) ?? [];
    });
  }
  const kindCounts = kindCountRows.reduce<Record<string, number>>((acc, row) => {
    const key = String(row.kind ?? "").trim();
    if (!key) return acc;
    acc[key] = Number(row.count ?? 0);
    return acc;
  }, {});
  res.json({ items, total: countRow?.count ?? 0, kindCounts });
});

app.get("/api/registry/import/templates", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  res.json({
    templates: registryImportTemplates.map((template) => ({
      kind: template.kind,
      label: template.label,
      supportsMapUploads: Boolean(template.supportsMapUploads),
      columns: template.columns
    }))
  });
});

app.get("/api/registry/import/templates/:kind.csv", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const kind = String(req.params.kind ?? "");
  const template = getRegistryImportTemplate(kind);
  if (!template) {
    return res.status(404).json({ error: "Unknown registry template." });
  }
  const filePath = getRegistryImportTemplateFilePath(template);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Template file not found." });
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${template.fileName}"`
  );
  res.sendFile(filePath);
});

app.get("/api/registry/import/template/:kind", async (req, res) => {
  req.params.kind = String(req.params.kind ?? "");
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const kind = String(req.params.kind ?? "");
  const template = getRegistryImportTemplate(kind);
  if (!template) {
    return res.status(404).json({ error: "Unknown registry template." });
  }
  const filePath = getRegistryImportTemplateFilePath(template);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Template file not found." });
  }
  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", `attachment; filename="${template.fileName}"`);
  res.sendFile(filePath);
});

app.post(
  "/api/registry/import/preview",
  registryImportUpload.fields([
    { name: "template", maxCount: 1 },
    { name: "maps", maxCount: 200 }
  ]),
  async (req, res) => {
    const authedReq = req as AuthedRequest;
    const user = await requireUserOrKey(authedReq, res);
    if (!user) return;
    if (!requireScope(user, "registry:write")) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const filesByField = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const templateFile = filesByField.template?.[0] ?? null;
    const mapFiles = filesByField.maps ?? [];
    if (!templateFile) {
      mapFiles.forEach((file) => removeUploadedFile(file));
      return res.status(400).json({ error: "Upload a CSV template file." });
    }

    try {
      const csvText = fs.readFileSync(path.join(uploadDir, templateFile.filename), "utf8");
      const parsedRows = parseCsvText(csvText);
      const headerRow = parsedRows[0]?.map((value) => normalizeImportHeader(value)) ?? [];
      if (!headerRow.includes("name")) {
        return res.status(400).json({ error: "Template file must include a name column." });
      }
      const template = getRegistryImportTemplate(String(req.body.kind ?? "")) ?? detectRegistryImportTemplateFromHeaders(headerRow);
      if (!template) {
        return res.status(400).json({ error: "Unable to detect registry template from CSV headers." });
      }
      const rowMaps = parsedRows
        .slice(1)
        .filter((row) => row.some((value) => value.trim() !== ""))
        .map((row) => {
          const rowMap: Record<string, string> = {};
          headerRow.forEach((header, index) => {
            rowMap[header] = row[index] ?? "";
          });
          return rowMap;
        });
      const db = await getDb();
      const lookupItems = await listAccessibleRegistryLookupItems(db, user);
      const previewRows = buildRegistryImportPreviewRows(template, rowMaps, lookupItems, mapFiles);
      populateRegistryImportMapSequences(previewRows, mapFiles);
      markRegistryImportSequenceDuplicates(previewRows, lookupItems);
      res.json({
        kind: template.kind,
        label: template.label,
        supportsMapUploads: Boolean(template.supportsMapUploads),
        columns: template.columns,
        availableMapFiles: mapFiles.map((file) => file.originalname),
        rows: previewRows.map((row) => ({
          rowIndex: row.rowIndex,
          name: row.name,
          kind: row.payload.kind,
          errors: row.errors,
          warnings: row.warnings,
          mapSuggestion: row.mapSuggestion
        })),
        summary: {
          totalRows: previewRows.length,
          validRows: previewRows.filter((row) => row.errors.length === 0).length,
          invalidRows: previewRows.filter((row) => row.errors.length > 0).length,
          suggestedMapRows: previewRows.filter((row) => row.mapSuggestion != null).length
        }
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to preview registry import.";
      res.status(400).json({ error: message });
    } finally {
      [templateFile, ...mapFiles].forEach((file) => removeUploadedFile(file));
    }
  }
);

app.post(
  "/api/registry/import/commit",
  registryImportUpload.fields([
    { name: "template", maxCount: 1 },
    { name: "maps", maxCount: 200 }
  ]),
  async (req, res) => {
    const authedReq = req as AuthedRequest;
    const user = await requireUserOrKey(authedReq, res);
    if (!user) return;
    if (!requireScope(user, "registry:write")) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const filesByField = (req.files ?? {}) as Record<string, Express.Multer.File[]>;
    const templateFile = filesByField.template?.[0] ?? null;
    const mapFiles = filesByField.maps ?? [];
    if (!templateFile) {
      mapFiles.forEach((file) => removeUploadedFile(file));
      return res.status(400).json({ error: "Upload a CSV template file." });
    }

    const selectedMapNamesRaw = String(req.body.mapSelections ?? "{}");
    let selectedMapNames: Record<string, string> = {};
    try {
      const parsed = safeParseJson(selectedMapNamesRaw);
      if (parsed && typeof parsed === "object") {
        selectedMapNames = Object.fromEntries(
          Object.entries(parsed as Record<string, unknown>).filter((entry): entry is [string, string] => typeof entry[1] === "string")
        );
      }
    } catch {
      selectedMapNames = {};
    }

    const retainedUploadedFileNames = new Set<string>();
    try {
      const csvText = fs.readFileSync(path.join(uploadDir, templateFile.filename), "utf8");
      const parsedRows = parseCsvText(csvText);
      const headerRow = parsedRows[0]?.map((value) => normalizeImportHeader(value)) ?? [];
      if (!headerRow.includes("name")) {
        return res.status(400).json({ error: "Template file must include a name column." });
      }
      const template = getRegistryImportTemplate(String(req.body.kind ?? "")) ?? detectRegistryImportTemplateFromHeaders(headerRow);
      if (!template) {
        return res.status(400).json({ error: "Unable to detect registry template from CSV headers." });
      }
      const rowMaps = parsedRows
        .slice(1)
        .filter((row) => row.some((value) => value.trim() !== ""))
        .map((row) => {
          const rowMap: Record<string, string> = {};
          headerRow.forEach((header, index) => {
            rowMap[header] = row[index] ?? "";
          });
          return rowMap;
        });

      const db = await getDb();
      const lookupItems = await listAccessibleRegistryLookupItems(db, user);
      const previewRows = buildRegistryImportPreviewRows(template, rowMaps, lookupItems, mapFiles);
      populateRegistryImportMapSequences(previewRows, mapFiles, selectedMapNames);
      markRegistryImportSequenceDuplicates(previewRows, lookupItems);

      const items: Array<{ rowIndex: number; id: number; name: string; kind: string; mapAttached: string | null }> = [];
      const sequenceCheckItems = [...lookupItems];
      const failures: Array<{ rowIndex: number; name: string; errors: string[] }> = [];

      for (const row of previewRows) {
        if (row.errors.length > 0) {
          failures.push({ rowIndex: row.rowIndex, name: row.name, errors: row.errors });
          continue;
        }
        try {
          const created = await createRegistryItemRecord(
            db,
            user,
            row.payload as z.infer<typeof registrySchema>,
            sequenceCheckItems
          );
          sequenceCheckItems.push({
            id: created.id,
            name: row.payload.name,
            kind: row.payload.kind,
            metadata: row.payload.metadata ?? null
          });
          let mapAttached: string | null = null;
          const selectedMapName = selectedMapNames[String(row.rowIndex)]?.trim() || "";
          if (selectedMapName) {
            const selectedMapFile = mapFiles.find((file) => file.originalname === selectedMapName) ?? null;
            if (selectedMapFile) {
              await createRegistryAttachmentRecord(db, user, created.id, selectedMapFile);
              retainedUploadedFileNames.add(selectedMapFile.filename);
              mapAttached = selectedMapFile.originalname;
            }
          }
          items.push({
            rowIndex: row.rowIndex,
            id: created.id,
            name: row.payload.name,
            kind: row.payload.kind,
            mapAttached
          });
        } catch (error) {
          const message = error instanceof Error ? error.message : "Import failed.";
          failures.push({ rowIndex: row.rowIndex, name: row.name, errors: [message] });
        }
      }

      await logAudit(db, user, "registry.imported", "registry", null, {
        kind: template.kind,
        createdCount: items.length,
        failedCount: failures.length
      });

      res.json({
        kind: template.kind,
        createdCount: items.length,
        failedCount: failures.length,
        items,
        failures
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to import registry CSV.";
      res.status(400).json({ error: message });
    } finally {
      removeUploadedFile(templateFile);
      mapFiles.forEach((file) => {
        if (retainedUploadedFileNames.has(file.filename)) return;
        removeUploadedFile(file);
      });
    }
  }
);

app.get("/api/registry/export/csv", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const db = await getDb();
  const rows =
    user.role === "admin"
      ? await db.all<any[]>("SELECT * FROM registry_items ORDER BY created_at DESC")
      : await db.all<any[]>(
          `SELECT DISTINCT registry_items.*
           FROM registry_items
           LEFT JOIN registry_shares
             ON registry_shares.registry_id = registry_items.id
            AND registry_shares.user_id = ?
           WHERE registry_items.created_by = ?
              OR registry_items.is_public = 1
              OR registry_shares.user_id = ?
           ORDER BY registry_items.created_at DESC`,
          user.id,
          user.id,
          user.id
        );
  const storageAssignments = await fetchStorageAssignments(
    db,
    rows.map((row) => Number(row.id)).filter((id) => Number.isFinite(id))
  );
  const storageAssignmentMap = new Map(storageAssignments.map((assignment) => [assignment.registryId, assignment]));
  const header = [
    "id",
    "name",
    "kind",
    "description",
    "plasmidId",
    "insert",
    "backbone",
    "resistance",
    "status",
    "location",
    "storageLocation",
    "primers",
    "concentrationNgUl",
    "sequenced",
    "sequenceAA",
    "comments",
    "aliquotLabel",
    "concentrationMgMl",
    "concentrationUm",
    "a260a280",
    "molecularWeightDa",
    "molarExtinctionCoeff",
    "storageBuffer",
    "aliquotSizeUl",
    "plasmidRefId",
    "expressionSystem",
    "species",
    "available",
    "preppedBy",
    "preppedOn",
    "aliquotCount",
    "expressionPlasmidRefId",
    "expressionStrain",
    "virusRefId",
    "virusVolume",
    "startDate",
    "harvestDate",
    "volumePerFlaskL",
    "media",
    "totalVolumeL",
    "iptgMm",
    "odInduction",
    "temperature",
    "inductionTime",
    "aliquot",
    "yfpAtHarvest",
    "purified",
    "expressionComment",
    "primerId",
    "primerType",
    "primerSequence",
    "primerLength",
    "primerMw",
    "primerGcContent",
    "primerTm",
    "primerCompany",
    "primerPurification",
    "primerScaleUmol",
    "primerYieldUg",
    "primerYieldNmol",
    "primerConcentrationUm",
    "primerConcentrationNgUl",
    "primerComment",
    "gridId",
    "gridProject",
    "gridType",
    "gridMaterial",
    "gridMeshSize",
    "gridHoleSize",
    "gridThickness",
    "gridLotNumber",
    "gridStorageLocation",
    "gridStatus",
    "sampleRefId",
    "sampleConcentration",
    "sampleConcentrationUm",
    "sampleBuffer",
    "sampleAdditives",
    "appliedVolumeUl",
    "blotTimeS",
    "blotForce",
    "humidityPercent",
    "temperatureC",
    "plungeMedium",
    "glowDischarge",
    "iceQuality",
    "microscope",
    "sessionId",
    "magnification",
    "pixelSizeA",
    "defocusRange",
    "doseEPerA2",
    "moviesCollected",
    "screeningNotes",
    "bestAreas",
    "issues",
    "linkedDatasets",
    "linkedReports",
    "parentRegistryIds",
    "parentLinks",
    "createdAt"
  ];
  const lines = [header.map(csvEscape).join(",")];
  rows.forEach((row) => {
    const meta = row.metadata_json ? safeParseJson(row.metadata_json) : {};
    const storageAssignment = storageAssignmentMap.get(Number(row.id)) ?? null;
    lines.push(
      [
        row.id,
        row.name,
        row.kind,
        row.description ?? "",
        meta?.plasmidId ?? "",
        meta?.insert ?? "",
        meta?.backbone ?? "",
        meta?.resistance ?? "",
        meta?.status ?? "",
        meta?.location ?? "",
        storageAssignment?.locationLabel ?? "",
        meta?.primers ?? "",
        meta?.concentrationNgUl ?? "",
        meta?.sequenced ?? "",
        meta?.sequenceAA ?? "",
        meta?.comments ?? "",
        meta?.aliquotLabel ?? "",
        meta?.concentrationMgMl ?? "",
        meta?.concentrationUm ?? "",
        meta?.a260a280 ?? "",
        meta?.molecularWeightDa ?? "",
        meta?.molarExtinctionCoeff ?? "",
        meta?.storageBuffer ?? "",
        meta?.aliquotSizeUl ?? "",
        meta?.plasmidRefId ?? "",
        meta?.expressionSystem ?? "",
        meta?.species ?? "",
        meta?.available ?? "",
        meta?.preppedBy ?? "",
        meta?.preppedOn ?? "",
        meta?.aliquotCount ?? "",
        meta?.expressionPlasmidRefId ?? "",
        meta?.expressionStrain ?? "",
        meta?.virusRefId ?? "",
        meta?.virusVolume ?? "",
        meta?.startDate ?? "",
        meta?.harvestDate ?? "",
        meta?.volumePerFlaskL ?? "",
        meta?.media ?? "",
        meta?.totalVolumeL ?? "",
        meta?.iptgMm ?? "",
        meta?.odInduction ?? "",
        meta?.temperature ?? "",
        meta?.inductionTime ?? "",
        meta?.aliquot ?? "",
        meta?.yfpAtHarvest ?? "",
        meta?.purified ?? "",
        meta?.expressionComment ?? "",
        meta?.primerId ?? "",
        meta?.primerType ?? "",
        meta?.primerSequence ?? "",
        meta?.primerLength ?? "",
        meta?.primerMw ?? "",
        meta?.primerGcContent ?? "",
        meta?.primerTm ?? "",
        meta?.primerCompany ?? "",
        meta?.primerPurification ?? "",
        meta?.primerScaleUmol ?? "",
        meta?.primerYieldUg ?? "",
        meta?.primerYieldNmol ?? "",
        meta?.primerConcentrationUm ?? "",
        meta?.primerConcentrationNgUl ?? "",
        meta?.primerComment ?? "",
        meta?.gridId ?? "",
        meta?.gridProject ?? "",
        meta?.gridType ?? "",
        meta?.gridMaterial ?? "",
        meta?.gridMeshSize ?? "",
        meta?.gridHoleSize ?? "",
        meta?.gridThickness ?? "",
        meta?.gridLotNumber ?? "",
        meta?.gridStorageLocation ?? "",
        meta?.gridStatus ?? "",
        meta?.sampleRefId ?? "",
        meta?.sampleConcentration ?? "",
        meta?.sampleConcentrationUm ?? "",
        meta?.sampleBuffer ?? "",
        meta?.sampleAdditives ?? "",
        meta?.appliedVolumeUl ?? "",
        meta?.blotTimeS ?? "",
        meta?.blotForce ?? "",
        meta?.humidityPercent ?? "",
        meta?.temperatureC ?? "",
        meta?.plungeMedium ?? "",
        meta?.glowDischarge ?? "",
        meta?.iceQuality ?? "",
        meta?.microscope ?? "",
        meta?.sessionId ?? "",
        meta?.magnification ?? "",
        meta?.pixelSizeA ?? "",
        meta?.defocusRange ?? "",
        meta?.doseEPerA2 ?? "",
        meta?.moviesCollected ?? "",
        meta?.screeningNotes ?? "",
        meta?.bestAreas ?? "",
        meta?.issues ?? "",
        meta?.linkedDatasets ?? "",
        meta?.linkedReports ?? "",
        Array.isArray(meta?.parentRegistryIds) ? meta.parentRegistryIds.join("|") : "",
        Array.isArray(meta?.parentLinks) ? JSON.stringify(meta.parentLinks) : "",
        row.created_at
      ]
        .map(csvEscape)
        .join(",")
    );
  });

  res.setHeader("Content-Type", "text/csv; charset=utf-8");
  res.setHeader("Content-Disposition", "attachment; filename=\"labbook-registry.csv\"");
  res.send(lines.join("\n"));
});

app.get("/api/registry/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const includeEntryLinks =
    req.query.includeEntryLinks === "true" || req.query.includeEntryLinks === "1";
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }
  const row = await db.get<any>("SELECT * FROM registry_items WHERE id = ?", id);
  if (!row) {
    return res.status(404).json({ error: "Not found" });
  }
  const item: any = {
    id: row.id,
    name: row.name,
    kind: row.kind,
    description: row.description,
    metadata: row.metadata_json ? safeParseJson(row.metadata_json) : null,
    isPublic: Boolean(row.is_public),
    sharedPermission: access.owner ? null : access.permission,
    canEdit: canWriteRegistry(access),
    createdByUserId: row.created_by ?? null,
    createdAt: row.created_at
  };
  const [storageAssignment] = await fetchStorageAssignments(db, [id]);
  item.storageAssignment = storageAssignment ?? null;
  // Convenience computed fields for plasmids with encodedProteins
  if (row.kind === 'Plasmid' && item.metadata && Array.isArray((item.metadata as any).encodedProteins)) {
    const proteins = (item.metadata as any).encodedProteins as any[];
    const targetProteins = proteins.filter((p) => p?.isTarget);
    item.targetProteins = targetProteins;
    item.targetProteinCount = targetProteins.length;
    item.totalTargetMW = Math.round(targetProteins.reduce((sum, p) => sum + (Number(p?.molecularWeightDa) || 0), 0));
    item.totalTargetEpsilon = Math.round(targetProteins.reduce((sum, p) => sum + (Number(p?.molarExtinctionCoeff) || 0), 0));
  }
  if (includeEntryLinks) {
    const linksMap = await fetchRegistryEntryLinks(db, [id], user);
    item.entryLinks = linksMap.get(id) ?? [];
  }
  res.json(item);
});

async function extractAndPersistEncodedProteinsFromAttachment(
  db: Db,
  user: AuthUser,
  registryItem: { id: number; name?: string | null; kind?: string | null; description?: string | null; metadata_json: string | null },
  attachment: { id: number; file_path: string; file_name: string },
  options: { overwrite: boolean; includeBackbone: boolean; auditAction: string }
): Promise<{ encodedProteins: EncodedProtein[]; updatedMetadata: boolean }> {
  const filePath = path.join(uploadDir, attachment.file_path);
  if (!fs.existsSync(filePath)) {
    throw new Error("Attachment file not found");
  }

  const attachmentName = attachment.file_name || attachment.file_path;
  const isSnapgene = /\.dna$/i.test(attachmentName);
  const encodedProteins = isSnapgene
    ? processSnapGeneData(parseSnapgeneJson(filePath), { includeBackbone: options.includeBackbone })
    : processGenBank(loadGenBankContentFromAttachment(filePath, attachmentName), {
        includeBackbone: options.includeBackbone
      });

  const parsedMeta = registryItem.metadata_json ? safeParseJson(registryItem.metadata_json) : {};
  const meta: any = parsedMeta && typeof parsedMeta === "object" ? parsedMeta : {};

  const shouldUpdate = options.overwrite || !meta.encodedProteins;
  if (shouldUpdate) {
    meta.encodedProteins = encodedProteins;
    meta.proteinsExtractedAt = new Date().toISOString();
    meta.proteinsExtractedFrom = attachment.file_name || attachment.file_path;

    const primaryTarget =
      encodedProteins
        .filter((p) => p.isTarget)
        .sort((a, b) => (b.sequenceLength || b.sequenceAA.length) - (a.sequenceLength || a.sequenceAA.length))[0] ??
      encodedProteins
        .slice()
        .sort((a, b) => (b.sequenceLength || b.sequenceAA.length) - (a.sequenceLength || a.sequenceAA.length))[0];

    if (primaryTarget) {
      const preferredPrimaryName = pickPreferredProteinName(
        [primaryTarget.gene, primaryTarget.product, primaryTarget.name],
        [registryItem.name]
      );
      if (options.overwrite || !meta.sequenceAA) {
        meta.sequenceAA = primaryTarget.sequenceAA;
      }
      if (options.overwrite || !meta.insert || isTagOnlyProteinName(meta.insert)) {
        meta.insert = preferredPrimaryName || primaryTarget.gene || primaryTarget.product || primaryTarget.name;
      }
      if (options.overwrite || !meta.proteinName || isTagOnlyProteinName(meta.proteinName)) {
        meta.proteinName = preferredPrimaryName || primaryTarget.gene || primaryTarget.product || primaryTarget.name;
      }
    }
    const enriched = await enrichEncodedProteinsWithUniProtIds({
      itemName: typeof registryItem.name === "string" ? registryItem.name : "",
      kind: typeof registryItem.kind === "string" ? registryItem.kind : "Plasmid",
      description: typeof registryItem.description === "string" ? registryItem.description : null,
      metadata: meta as Record<string, unknown>
    });
    if (enriched.metadata && typeof enriched.metadata === "object") {
      Object.assign(meta, enriched.metadata);
    }

    await db.run(
      "UPDATE registry_items SET metadata_json = ? WHERE id = ?",
      JSON.stringify(meta),
      registryItem.id
    );

    await logAudit(db, user, options.auditAction, "registry", registryItem.id, {
      attachmentId: attachment.id,
      fileName: attachment.file_name,
      proteinCount: encodedProteins.length,
      targetCount: encodedProteins.filter((p: EncodedProtein) => p.isTarget).length,
      overwrite: options.overwrite,
      includeBackbone: options.includeBackbone,
    });
  }

  return { encodedProteins, updatedMetadata: shouldUpdate };
}

// Compute proteins from GenBank attachment
app.post("/api/registry/:id/compute-proteins", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }

  const parsed = computeProteinsRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const { attachmentId, overwrite, includeBackbone } = parsed.data;

  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Registry item not found" });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }

  // Verify registry item exists and is a Plasmid
  const item = await db.get<any>("SELECT * FROM registry_items WHERE id = ?", id);
  if (!item) {
    return res.status(404).json({ error: "Registry item not found" });
  }
  if (item.kind !== "Plasmid") {
    return res.status(400).json({ error: "Only Plasmid items support compute-proteins" });
  }

  // Find GenBank attachment
  let attachment: any;
  if (attachmentId) {
    attachment = await db.get<any>(
      "SELECT * FROM attachments WHERE id = ? AND entity_type = 'registry' AND entity_id = ?",
      attachmentId,
      id
    );
  } else {
    attachment = await db.get<any>(
      `SELECT * FROM attachments 
       WHERE entity_type = 'registry' AND entity_id = ? 
       AND (file_path LIKE '%.gb' OR file_path LIKE '%.gbk' OR file_path LIKE '%.genbank' OR file_path LIKE '%.ape' OR file_path LIKE '%.dna')
       ORDER BY created_at DESC LIMIT 1`,
      id
    );
  }

  if (!attachment) {
    return res.status(400).json({ error: "No GenBank, APE, or SnapGene attachment found" });
  }

  let encodedProteins: EncodedProtein[];
  try {
    const extraction = await extractAndPersistEncodedProteinsFromAttachment(db, user, item, attachment, {
      overwrite,
      includeBackbone,
      auditAction: "registry.compute_proteins",
    });
    encodedProteins = extraction.encodedProteins;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message === "Attachment file not found") {
      return res.status(404).json({ error: message });
    }
    return res.status(400).json({ error: message });
  }

  // Compute summary fields
  const targetProteins = encodedProteins.filter((p: EncodedProtein) => p.isTarget);
  const totalTargetMW = targetProteins.reduce((sum: number, p: EncodedProtein) => sum + p.molecularWeightDa, 0);
  const totalTargetEpsilon = targetProteins.reduce((sum: number, p: EncodedProtein) => sum + p.molarExtinctionCoeff, 0);

  res.json({
    success: true,
    encodedProteins,
    targetProteins,
    targetProteinCount: targetProteins.length,
    totalTargetMW: Math.round(totalTargetMW),
    totalTargetEpsilon: Math.round(totalTargetEpsilon),
    attachmentUsed: {
      id: attachment.id,
      filename: attachment.file_name || attachment.file_path,
    },
  });
});

const computeProteinsFromSeqVizSchema = z.object({
  name: z.string().optional(),
  seq: z.string().min(1),
  annotations: z.array(
    z.object({
      name: z.string().optional(),
      start: z.number(),
      end: z.number(),
      direction: z.number().optional(),
      type: z.string().optional(),
    })
  ).optional().default([]),
  overwrite: z.boolean().optional().default(true),
  includeBackbone: z.boolean().optional().default(true),
  sourceLabel: z.string().optional(),
});

app.post("/api/registry/:id/compute-proteins/seqviz", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }

  const parsed = computeProteinsFromSeqVizSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Registry item not found" });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const item = await db.get<any>("SELECT * FROM registry_items WHERE id = ?", id);
  if (!item) {
    return res.status(404).json({ error: "Registry item not found" });
  }
  if (item.kind !== "Plasmid") {
    return res.status(400).json({ error: "Only Plasmid items support compute-proteins" });
  }

  const seq = String(parsed.data.seq ?? "").replace(/\s+/g, "").toUpperCase().replace(/[^ACGTN]/g, "");
  if (!seq) {
    return res.status(400).json({ error: "No DNA sequence provided." });
  }

  const features = parsed.data.annotations
    .map((annotation, index) => {
      const rawStart = Number(annotation.start);
      const rawEnd = Number(annotation.end);
      if (!Number.isFinite(rawStart) || !Number.isFinite(rawEnd)) return null;

      const start0 = Math.max(0, Math.min(seq.length - 1, Math.floor(Math.min(rawStart, rawEnd))));
      const end0 = Math.max(start0 + 1, Math.min(seq.length, Math.floor(Math.max(rawStart, rawEnd))));
      const start1 = start0 + 1;
      const end1 = end0;
      const name = String(annotation.name ?? `feature-${index + 1}`).trim() || `feature-${index + 1}`;
      const type = String(annotation.type ?? "gene").trim() || "gene";
      const note = String(annotation.type ?? "").trim();

      return {
        type,
        name,
        start: start1,
        end: end1,
        strand: annotation.direction === -1 ? "-" : "+",
        qualifiers: {
          label: name,
          ...(note ? { note } : {}),
        },
      };
    })
    .filter((feature): feature is NonNullable<typeof feature> => feature != null);

  const encodedProteins = processSnapGeneData(
    {
      name: parsed.data.name ?? item.name,
      seq,
      features,
    },
    { includeBackbone: parsed.data.includeBackbone }
  );

  const parsedMeta = item.metadata_json ? safeParseJson(item.metadata_json) : {};
  const meta: any = parsedMeta && typeof parsedMeta === "object" ? parsedMeta : {};
  const shouldUpdate = parsed.data.overwrite || !Array.isArray(meta.encodedProteins) || meta.encodedProteins.length === 0;

  if (shouldUpdate) {
    meta.encodedProteins = encodedProteins;
    meta.proteinsExtractedAt = new Date().toISOString();
    meta.proteinsExtractedFrom = parsed.data.sourceLabel || "seqviz-fallback";

    const primaryTarget =
      encodedProteins
        .filter((p) => p.isTarget)
        .sort((a, b) => (b.sequenceLength || b.sequenceAA.length) - (a.sequenceLength || a.sequenceAA.length))[0] ??
      encodedProteins
        .slice()
        .sort((a, b) => (b.sequenceLength || b.sequenceAA.length) - (a.sequenceLength || a.sequenceAA.length))[0];

    if (primaryTarget) {
      const preferredPrimaryName = pickPreferredProteinName(
        [primaryTarget.gene, primaryTarget.product, primaryTarget.name],
        [item.name]
      );
      if (parsed.data.overwrite || !meta.sequenceAA) {
        meta.sequenceAA = primaryTarget.sequenceAA;
      }
      if (parsed.data.overwrite || !meta.insert || isTagOnlyProteinName(meta.insert)) {
        meta.insert = preferredPrimaryName || primaryTarget.gene || primaryTarget.product || primaryTarget.name;
      }
      if (parsed.data.overwrite || !meta.proteinName || isTagOnlyProteinName(meta.proteinName)) {
        meta.proteinName = preferredPrimaryName || primaryTarget.gene || primaryTarget.product || primaryTarget.name;
      }
    }

    await db.run(
      "UPDATE registry_items SET metadata_json = ? WHERE id = ?",
      JSON.stringify(meta),
      id
    );

    await logAudit(db, user, "registry.compute_proteins_seqviz", "registry", id, {
      proteinCount: encodedProteins.length,
      targetCount: encodedProteins.filter((p) => p.isTarget).length,
      overwrite: parsed.data.overwrite,
      includeBackbone: parsed.data.includeBackbone,
      sourceLabel: parsed.data.sourceLabel || "seqviz-fallback",
    });
  }

  const targetProteins = encodedProteins.filter((p) => p.isTarget);
  const totalTargetMW = targetProteins.reduce((sum, p) => sum + p.molecularWeightDa, 0);
  const totalTargetEpsilon = targetProteins.reduce((sum, p) => sum + p.molarExtinctionCoeff, 0);

  res.json({
    success: true,
    encodedProteins,
    targetProteins,
    targetProteinCount: targetProteins.length,
    totalTargetMW: Math.round(totalTargetMW),
    totalTargetEpsilon: Math.round(totalTargetEpsilon),
    metadataUpdated: shouldUpdate,
    source: "seqviz-fallback",
  });
});

app.post("/api/registry/parse-snapgene", upload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }

  const originalName = req.file.originalname || "";
  if (!isSupportedSequenceFileName(originalName)) {
    return res.status(400).json({ error: "Only .dna, .gb, .gbk, .genbank, .ape, FASTA, or raw sequence files are supported." });
  }

  const filePath = path.join(uploadDir, req.file.filename);
  try {
    const isSnapgene = /\.dna$/i.test(originalName);
    const isGenBank = isGenBankSequenceFileName(originalName);
    const data = isSnapgene ? parseSnapgeneJson(filePath) : null;
    const payload = buildSeqVizPayloadFromSequenceFile(filePath, originalName);
    const encodedProteins = isSnapgene
      ? processSnapGeneData(data, { includeBackbone: true })
      : isGenBank
        ? processGenBank(loadGenBankContentFromAttachment(filePath, originalName), { includeBackbone: true })
        : [];
    const primerSuggestions = isSnapgene ? buildSnapGenePrimerSuggestions(data) : [];
    const targetProteins = encodedProteins.filter((p) => p.isTarget);
    const pool = targetProteins.length > 0 ? targetProteins : encodedProteins;
    const primaryTarget =
      pool.length > 0
        ? pool.slice().sort((a, b) => (b.sequenceLength || b.sequenceAA.length) - (a.sequenceLength || a.sequenceAA.length))[0]
        : null;

    res.json({
      ok: true,
      sequence: payload.seq,
      encodedProteins,
      targetProteins,
      targetProteinCount: targetProteins.length,
      primaryTarget,
      primerSuggestions,
      suggestions: primaryTarget
        ? {
            name: pickPreferredProteinName([primaryTarget.gene, primaryTarget.product, primaryTarget.name], [data?.name, payload.name, originalName]),
            insert: pickPreferredProteinName([primaryTarget.gene, primaryTarget.product, primaryTarget.name], [data?.name, payload.name, originalName]),
            sequenceAA: primaryTarget.sequenceAA,
          }
        : {
            name: payload.name,
            insert: payload.name,
          },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Sequence file parse failed";
    res.status(400).json({ error: message });
  } finally {
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }
});

// Update a specific encoded protein
app.patch("/api/registry/:id/proteins/:index", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const id = Number(req.params.id);
  const index = Number(req.params.index);
  if (!Number.isFinite(id) || !Number.isFinite(index) || index < 0) {
    return res.status(400).json({ error: "Invalid id or index" });
  }

  const parsed = updateProteinRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const updates = parsed.data;

  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Registry item not found" });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const item = await db.get<any>("SELECT * FROM registry_items WHERE id = ?", id);
  if (!item) {
    return res.status(404).json({ error: "Registry item not found" });
  }

  const metadata = item.metadata_json ? safeParseJson(item.metadata_json) : {};
  if (!metadata.encodedProteins || !metadata.encodedProteins[index]) {
    return res.status(404).json({ error: "Protein not found at specified index" });
  }

  // Apply updates
  const protein = metadata.encodedProteins[index];
  if (updates.isTarget !== undefined) {
    protein.isTarget = updates.isTarget;
    protein.autoClassified = false;
  }
  if (updates.name !== undefined) protein.name = updates.name;
  if (updates.tag !== undefined) protein.tag = updates.tag;
  if (updates.tagLocation !== undefined) protein.tagLocation = updates.tagLocation;
  if (updates.cleavageSite !== undefined) protein.cleavageSite = updates.cleavageSite;
  if (updates.uniprotId !== undefined) protein.uniprotId = updates.uniprotId;

  await db.run(
    "UPDATE registry_items SET metadata_json = ? WHERE id = ?",
    JSON.stringify(metadata),
    id
  );

  await logAudit(db, user, "registry.update_protein", "registry", id, {
    proteinIndex: index,
    updates,
  });

  res.json({ ok: true, protein });
});

app.post("/api/registry/backfill-uniprot", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = registryUniProtBackfillSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  try {
    const db = await getDb();
    const ownerOnlyApplied = user.role === "admin" ? parsed.data.ownerOnly : true;
    const result = await backfillRegistryUniProtIds(db, {
      limit: parsed.data.limit,
      ownerUserId: ownerOnlyApplied ? user.id : null,
      dryRun: parsed.data.dryRun
    });
    if (!parsed.data.dryRun) {
      await logAudit(db, user, "registry.uniprot.backfill", "registry", null, {
        scanned: result.scanned,
        updated: result.updated,
        skippedNoMetadata: result.skippedNoMetadata,
        skippedNoInference: result.skippedNoInference,
        failed: result.failed,
        ownerOnlyApplied
      });
    }
    res.json({ ...result, ownerOnlyApplied });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to backfill UniProt IDs.";
    res.status(500).json({ error: message });
  }
});

type RegistryLookupItem = {
  id: number;
  name: string;
  kind: string;
  metadata: Record<string, unknown> | null;
};

type RegistrySequenceDuplicate = Pick<RegistryLookupItem, "id" | "name" | "kind">;

class RegistryDuplicateSequenceError extends Error {
  constructor(duplicates: RegistrySequenceDuplicate[]) {
    super(formatRegistrySequenceDuplicateMessage(duplicates));
    this.name = "RegistryDuplicateSequenceError";
  }
}

type RegistryImportPreviewMapSuggestion = {
  fileName: string;
  score: number;
  method: "explicit" | "exact" | "fuzzy";
  selectedByDefault: boolean;
  candidateFileNames: string[];
};

type RegistryImportPreviewRow = {
  rowIndex: number;
  name: string;
  payload: {
    name: string;
    kind: string;
    description?: string | null;
    isPublic?: boolean;
    metadata?: Record<string, unknown> | null;
  };
  errors: string[];
  warnings: string[];
  mapSuggestion: RegistryImportPreviewMapSuggestion | null;
};

async function listAccessibleRegistryLookupItems(db: Awaited<ReturnType<typeof getDb>>, user: AuthUser) {
  const rows =
    user.role === "admin"
      ? await db.all<any[]>("SELECT id, name, kind, metadata_json FROM registry_items")
      : await db.all<any[]>(
          `SELECT DISTINCT registry_items.id, registry_items.name, registry_items.kind, registry_items.metadata_json
           FROM registry_items
           LEFT JOIN registry_shares
             ON registry_shares.registry_id = registry_items.id
            AND registry_shares.user_id = ?
           WHERE registry_items.created_by = ?
              OR registry_items.is_public = 1
              OR registry_shares.user_id = ?`,
          user.id,
          user.id,
          user.id
        );
  return rows.map((row) => ({
    id: Number(row.id),
    name: String(row.name ?? ""),
    kind: String(row.kind ?? ""),
    metadata:
      row.metadata_json && typeof row.metadata_json === "string"
        ? (safeParseJson(row.metadata_json) as Record<string, unknown> | null)
        : null
  })) as RegistryLookupItem[];
}

function normalizeRegistrySequence(value: unknown) {
  return typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : "";
}

function collectRegistrySequences(kind: string, metadata: Record<string, unknown> | null) {
  if (!metadata) return [];
  const sequences: Array<{ molecule: "nucleotide" | "protein"; sequence: string }> = [];
  const add = (value: unknown, molecule: "nucleotide" | "protein") => {
    const sequence = normalizeRegistrySequence(value);
    if (sequence) sequences.push({ molecule, sequence });
  };
  if (kind.trim().toLowerCase() === "protein") {
    const chainSequences = Array.isArray(metadata.proteinChains)
      ? metadata.proteinChains
          .filter((chain): chain is Record<string, unknown> => Boolean(chain && typeof chain === "object"))
          .map((chain) => normalizeRegistrySequence(chain.sequence))
          .filter(Boolean)
      : [];
    add(chainSequences.length > 0 ? chainSequences.join("") : metadata.sequence, "protein");
    return sequences;
  }

  const moleculeType =
    typeof metadata.sequenceMoleculeType === "string" ? metadata.sequenceMoleculeType.toLowerCase() : "";
  const sequenceMolecule =
    moleculeType === "protein" || kind.toLowerCase() === "protein" || kind.toLowerCase() === "protein preparation"
      ? "protein"
      : "nucleotide";

  add(metadata.sequence, sequenceMolecule);
  add(metadata.sequenceAA, "protein");
  add(metadata.primerSequence, "nucleotide");

  if (Array.isArray(metadata.proteinChains)) {
    for (const chain of metadata.proteinChains) {
      if (chain && typeof chain === "object") {
        add((chain as Record<string, unknown>).sequence, "protein");
      }
    }
  }
  if (Array.isArray(metadata.encodedProteins)) {
    for (const protein of metadata.encodedProteins) {
      if (protein && typeof protein === "object") {
        add((protein as Record<string, unknown>).sequenceAA, "protein");
      }
    }
  }

  return Array.from(
    new Map(sequences.map((entry) => [`${entry.molecule}:${entry.sequence}`, entry])).values()
  );
}

function findRegistrySequenceDuplicates(
  input: { kind: string; metadata?: Record<string, unknown> | null },
  existingItems: RegistryLookupItem[]
): RegistrySequenceDuplicate[] {
  const sequenceKeys = new Set(
    collectRegistrySequences(input.kind, input.metadata ?? null).map(
      (entry) => `${entry.molecule}:${entry.sequence}`
    )
  );
  if (sequenceKeys.size === 0) return [];

  return existingItems
    .filter((item) =>
      collectRegistrySequences(item.kind, item.metadata).some((entry) =>
        sequenceKeys.has(`${entry.molecule}:${entry.sequence}`)
      )
    )
    .map(({ id, name, kind }) => ({ id, name, kind }));
}

function formatRegistrySequenceDuplicateMessage(duplicates: RegistrySequenceDuplicate[]) {
  const entries = duplicates
    .slice(0, 3)
    .map((item) => `${item.name} (${item.kind}, #${item.id})`);
  const remaining = duplicates.length - entries.length;
  const suffix = remaining > 0 ? ` and ${remaining} more` : "";
  return `An identical sequence already exists in the registry: ${entries.join(", ")}${suffix}.`;
}

async function findAccessibleRegistrySequenceDuplicates(
  db: Awaited<ReturnType<typeof getDb>>,
  user: AuthUser,
  input: { kind: string; metadata?: Record<string, unknown> | null },
  existingItems?: RegistryLookupItem[]
) {
  const items = existingItems ?? (await listAccessibleRegistryLookupItems(db, user));
  return findRegistrySequenceDuplicates(input, items);
}

function markRegistryImportSequenceDuplicates(
  rows: RegistryImportPreviewRow[],
  existingItems: RegistryLookupItem[]
) {
  const knownItems = [...existingItems];
  for (const row of rows) {
    const duplicates = findRegistrySequenceDuplicates(row.payload, knownItems);
    if (duplicates.length > 0) {
      row.errors.push(formatRegistrySequenceDuplicateMessage(duplicates));
    }
    if (row.errors.length === 0) {
      knownItems.push({
        id: -row.rowIndex,
        name: row.name,
        kind: row.payload.kind,
        metadata: row.payload.metadata ?? null
      });
    }
  }
}

function resolveImportLookupByName(items: RegistryLookupItem[], rawName: string, expectedKind?: string) {
  const normalized = normalizeLooseName(rawName);
  if (!normalized) return { item: null as RegistryLookupItem | null, error: null as string | null };
  const candidates = items.filter((item) => {
    if (expectedKind && item.kind !== expectedKind) return false;
    return normalizeLooseName(item.name) === normalized;
  });
  if (candidates.length === 1) return { item: candidates[0], error: null as string | null };
  if (candidates.length > 1) {
    return { item: null as RegistryLookupItem | null, error: `Multiple registry entries matched "${rawName}".` };
  }
  return { item: null as RegistryLookupItem | null, error: `No registry entry matched "${rawName}".` };
}

function resolveImportLookupByPlasmidId(items: RegistryLookupItem[], rawId: string) {
  const normalizedRaw = rawId.trim().toUpperCase();
  if (!normalizedRaw) return { item: null as RegistryLookupItem | null, error: null as string | null };
  const candidates = items.filter((item) => {
    if (item.kind !== "Plasmid") return false;
    const plasmidId = typeof item.metadata?.plasmidId === "string" ? item.metadata.plasmidId.trim().toUpperCase() : "";
    return plasmidId === normalizedRaw;
  });
  if (candidates.length === 1) return { item: candidates[0], error: null as string | null };
  if (candidates.length > 1) {
    return { item: null as RegistryLookupItem | null, error: `Multiple plasmids matched "${rawId}".` };
  }
  return { item: null as RegistryLookupItem | null, error: `No plasmid matched "${rawId}".` };
}

function uniqueNormalizedTerms(values: string[]) {
  const seen = new Set<string>();
  const terms: string[] = [];
  for (const value of values) {
    for (const normalized of expandLooseNameVariants(value)) {
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      terms.push(normalized);
    }
  }
  return terms;
}

function computeMapMatchScore(searchTerms: string[], fileName: string) {
  const fileTerms = uniqueNormalizedTerms([fileName]);
  if (fileTerms.length === 0) return 0;
  let bestScore = 0;
  for (const fileTerm of fileTerms) {
    for (const term of searchTerms) {
      if (!term) continue;
      if (fileTerm === term) return 1;
      // Strong match when the upload name contains a meaningful row-derived token like insert/backbone/ID.
      if (term.length >= 4 && (fileTerm.includes(term) || term.includes(fileTerm))) {
        bestScore = Math.max(bestScore, 0.96);
        continue;
      }
      bestScore = Math.max(bestScore, computeNameSimilarity(term, fileTerm));
    }
  }
  return bestScore;
}

function suggestPlasmidMapMatch(
  searchTermsRaw: string[],
  explicitFileName: string,
  files: Express.Multer.File[]
): { suggestion: RegistryImportPreviewMapSuggestion | null; warning: string | null } {
  if (files.length === 0) {
    return { suggestion: null as RegistryImportPreviewMapSuggestion | null, warning: null as string | null };
  }

  const searchTerms = uniqueNormalizedTerms(searchTermsRaw);
  if (searchTerms.length === 0) {
    return { suggestion: null as RegistryImportPreviewMapSuggestion | null, warning: null as string | null };
  }

  const explicit = explicitFileName.trim();
  if (explicit) {
    const explicitMatch = files.find((file) => file.originalname.trim().toLowerCase() === explicit.toLowerCase()) ?? null;
    if (explicitMatch) {
      return {
        suggestion: {
          fileName: explicitMatch.originalname,
          score: 1,
          method: "explicit" as const,
          selectedByDefault: true,
          candidateFileNames: [explicitMatch.originalname]
        },
        warning: null as string | null
      };
    }
    return { suggestion: null as RegistryImportPreviewMapSuggestion | null, warning: `Map file "${explicit}" was not uploaded.` };
  }

  const exactMatches = files.filter((file) => {
    const fileTerms = uniqueNormalizedTerms([file.originalname]);
    return fileTerms.some((fileTerm) => searchTerms.includes(fileTerm));
  });
  if (exactMatches.length === 1) {
    return {
        suggestion: {
          fileName: exactMatches[0].originalname,
          score: 1,
          method: "exact" as const,
          selectedByDefault: true,
          candidateFileNames: [exactMatches[0].originalname]
        },
      warning: null as string | null
    };
  }
  if (exactMatches.length > 1) {
    return {
        suggestion: {
          fileName: exactMatches[0].originalname,
          score: 1,
          method: "exact" as const,
          selectedByDefault: false,
          candidateFileNames: exactMatches.slice(0, 5).map((file) => file.originalname)
        },
      warning: "Multiple uploaded maps matched this row exactly."
    };
  }

  const scored = files
    .map((file) => ({
      file,
      score: computeMapMatchScore(searchTerms, file.originalname)
    }))
    .sort((left, right) => right.score - left.score);
  const top = scored[0] ?? null;
  if (!top || top.score < 0.75) {
    return { suggestion: null as RegistryImportPreviewMapSuggestion | null, warning: null as string | null };
  }
  const second = scored[1] ?? null;
  const ambiguous = second != null && Math.abs(top.score - second.score) < 0.05;
  return {
    suggestion: {
      fileName: top.file.originalname,
      score: Math.round(top.score * 100) / 100,
      method: "fuzzy" as const,
      selectedByDefault: top.score >= 0.9 && !ambiguous,
      candidateFileNames: scored.slice(0, 3).map((candidate) => candidate.file.originalname)
    },
    warning:
      top.score < 0.9 || ambiguous
        ? `Map match for this row needs review (${Math.round(top.score * 100)}% similarity).`
        : null
  };
}

function buildRegistryImportPreviewRows(
  template: RegistryImportTemplateDefinition,
  rowMaps: Array<Record<string, string>>,
  lookupItems: RegistryLookupItem[],
  mapFiles: Express.Multer.File[]
) {
  const previewRows = rowMaps.map((rowMap, rowIndex): RegistryImportPreviewRow => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const payload: RegistryImportPreviewRow["payload"] = {
      name: "",
      kind: template.kind,
      description: null,
      isPublic: false,
      metadata: {}
    };

    for (const column of template.columns) {
      const rawValue = String(rowMap[column.column] ?? "");
      if (column.column === "name") {
        payload.name = rawValue.trim();
        continue;
      }
      if (column.column === "description") {
        payload.description = rawValue.trim() || null;
        continue;
      }
      if (column.column === "isPublic") {
        const parsed = parseImportBoolean(rawValue);
        if (parsed.error) errors.push(`${column.label}: ${parsed.error}`);
        else if (parsed.value !== undefined) payload.isPublic = parsed.value;
        continue;
      }
      if (!column.metadataKey) continue;
      if (column.type === "number") {
        const parsed = parseImportNumber(rawValue);
        if (parsed.error) errors.push(`${column.label}: ${parsed.error}`);
        else if (parsed.value !== undefined) (payload.metadata as Record<string, unknown>)[column.metadataKey] = parsed.value;
        continue;
      }
      if (column.type === "boolean") {
        const parsed = parseImportBoolean(rawValue);
        if (parsed.error) errors.push(`${column.label}: ${parsed.error}`);
        else if (parsed.value !== undefined) (payload.metadata as Record<string, unknown>)[column.metadataKey] = parsed.value;
        continue;
      }
      if (rawValue.trim()) {
        (payload.metadata as Record<string, unknown>)[column.metadataKey] = rawValue.trim();
      }
    }

    const plasmidName = String(rowMap.plasmidName ?? "");
    const plasmidIdLookup = String(rowMap.plasmidIdLookup ?? "");
    const expressionPlasmidName = String(rowMap.expressionPlasmidName ?? "");
    const expressionPlasmidIdLookup = String(rowMap.expressionPlasmidIdLookup ?? "");
    const virusName = String(rowMap.virusName ?? "");
    const sampleName = String(rowMap.sampleName ?? "");
    const proteinRefName = String(rowMap.proteinRefName ?? "");

    if (proteinRefName.trim()) {
      const resolved = resolveImportLookupByName(lookupItems, proteinRefName, "Protein");
      if (resolved.error) errors.push(`Protein lookup: ${resolved.error}`);
      else if (resolved.item) (payload.metadata as Record<string, unknown>).proteinRefId = resolved.item.id;
    }

    if (plasmidIdLookup.trim()) {
      const resolved = resolveImportLookupByPlasmidId(lookupItems, plasmidIdLookup);
      if (resolved.error) errors.push(`Plasmid lookup: ${resolved.error}`);
      else if (resolved.item) (payload.metadata as Record<string, unknown>).plasmidRefId = resolved.item.id;
    } else if (plasmidName.trim()) {
      const resolved = resolveImportLookupByName(lookupItems, plasmidName, "Plasmid");
      if (resolved.error) errors.push(`Plasmid lookup: ${resolved.error}`);
      else if (resolved.item) (payload.metadata as Record<string, unknown>).plasmidRefId = resolved.item.id;
    }

    if (expressionPlasmidIdLookup.trim()) {
      const resolved = resolveImportLookupByPlasmidId(lookupItems, expressionPlasmidIdLookup);
      if (resolved.error) errors.push(`Expression plasmid lookup: ${resolved.error}`);
      else if (resolved.item) (payload.metadata as Record<string, unknown>).expressionPlasmidRefId = resolved.item.id;
    } else if (expressionPlasmidName.trim()) {
      const resolved = resolveImportLookupByName(lookupItems, expressionPlasmidName, "Plasmid");
      if (resolved.error) errors.push(`Expression plasmid lookup: ${resolved.error}`);
      else if (resolved.item) (payload.metadata as Record<string, unknown>).expressionPlasmidRefId = resolved.item.id;
    }

    if (virusName.trim()) {
      const resolved = resolveImportLookupByName(lookupItems, virusName);
      if (resolved.error) errors.push(`Virus lookup: ${resolved.error}`);
      else if (resolved.item) (payload.metadata as Record<string, unknown>).virusRefId = resolved.item.id;
    }

    if (sampleName.trim()) {
      const resolved = resolveImportLookupByName(lookupItems, sampleName, "Protein preparation");
      if (resolved.error) errors.push(`Sample lookup: ${resolved.error}`);
      else if (resolved.item) (payload.metadata as Record<string, unknown>).sampleRefId = resolved.item.id;
    }

    if (!payload.name) {
      errors.push("Name is required.");
    }

    if (Object.keys(payload.metadata ?? {}).length === 0) {
      payload.metadata = null;
    }

    const schemaCheck = registrySchema.safeParse(payload);
    if (!schemaCheck.success) {
      const flattened = schemaCheck.error.flatten();
      Object.values(flattened.fieldErrors)
        .flat()
        .filter(Boolean)
        .forEach((message) => errors.push(String(message)));
    }
    if (template.kind === "Plasmid") {
      const metaCheck = plasmidMetadataSchema.safeParse(payload.metadata ?? {});
      if (!metaCheck.success) {
        const flattened = metaCheck.error.flatten();
        Object.values(flattened.fieldErrors)
          .flat()
          .filter(Boolean)
          .forEach((message) => errors.push(String(message)));
      }
    }
    if (template.kind === "Primers") {
      const metaCheck = primerMetadataSchema.safeParse(payload.metadata ?? {});
      if (!metaCheck.success) {
        const flattened = metaCheck.error.flatten();
        Object.values(flattened.fieldErrors)
          .flat()
          .filter(Boolean)
          .forEach((message) => errors.push(String(message)));
      }
    }

    let mapSuggestion: RegistryImportPreviewMapSuggestion | null = null;
    if (template.supportsMapUploads) {
      const mapResult = suggestPlasmidMapMatch(
        [
          payload.name,
          String(rowMap.plasmidId ?? ""),
          String(rowMap.insert ?? ""),
          String(rowMap.backbone ?? ""),
          String(rowMap.benchosId ?? "")
        ],
        String(rowMap.mapFileName ?? ""),
        mapFiles
      );
      mapSuggestion = mapResult.suggestion;
      if (mapResult.warning) warnings.push(mapResult.warning);
    }

    return {
      rowIndex: rowIndex + 1,
      name: payload.name,
      payload,
      errors,
      warnings,
      mapSuggestion
    };
  });

  return previewRows;
}

function populateRegistryImportMapSequences(
  rows: RegistryImportPreviewRow[],
  mapFiles: Express.Multer.File[],
  selectedMapNames: Record<string, string> = {}
) {
  for (const row of rows) {
    if (row.payload.kind !== "Plasmid") continue;
    const selectedMapName =
      selectedMapNames[String(row.rowIndex)]?.trim() ||
      (row.mapSuggestion?.selectedByDefault ? row.mapSuggestion.fileName : "");
    if (!selectedMapName) continue;

    const mapFile = mapFiles.find((file) => file.originalname === selectedMapName);
    if (!mapFile) continue;
    try {
      const sequencePayload = buildSeqVizPayloadFromSequenceFile(
        path.join(uploadDir, mapFile.filename),
        mapFile.originalname
      );
      row.payload.metadata = {
        ...(row.payload.metadata ?? {}),
        sequence: sequencePayload.seq
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to parse the plasmid map sequence.";
      row.warnings.push(`Sequence duplicate check was skipped for "${selectedMapName}": ${message}`);
    }
  }
}

async function createRegistryItemRecord(
  db: Awaited<ReturnType<typeof getDb>>,
  user: AuthUser,
  input: z.infer<typeof registrySchema>,
  sequenceCheckItems?: RegistryLookupItem[]
) {
  let metadata = input.metadata ?? null;
  const kindLower = input.kind.toLowerCase();
  if (kindLower === "plasmid") {
    if (metadata && typeof metadata.plasmidId === "string") {
      metadata.plasmidId = normalizePlasmidId(metadata.plasmidId) ?? metadata.plasmidId;
    }
    const metaCheck = plasmidMetadataSchema.safeParse(metadata ?? {});
    if (!metaCheck.success) {
      throw new Error(JSON.stringify(metaCheck.error.flatten()));
    }
    metadata = metaCheck.data;
    const initials = await getUserInitials(db, user.id, user.name);
    if (metadata.plasmidId) {
      const match = metadata.plasmidId.match(/^p([A-Z]{2,4})\d{4}$/);
      if (!match || match[1] !== initials) {
        throw new Error("Plasmid ID must match your initials.");
      }
    }
    if (!metadata.plasmidId) {
      metadata.plasmidId = await getNextPlasmidId(db, initials);
    }
    if (!metadata.benchosId) {
      metadata.benchosId = await getNextBenchOSPlasmidId(db);
    }
  }
  if (kindLower === "primers") {
    const metaCheck = primerMetadataSchema.safeParse(metadata ?? {});
    if (!metaCheck.success) {
      throw new Error(JSON.stringify(metaCheck.error.flatten()));
    }
    metadata = metaCheck.data;
    if (!metadata.primerId) {
      metadata.primerId = await getNextPrimerId(db);
    }
  }
  if (metadata && typeof metadata === "object") {
    const enriched = await enrichEncodedProteinsWithUniProtIds({
      itemName: input.name,
      kind: input.kind,
      description: input.description ?? null,
      metadata: metadata as Record<string, unknown>
    });
    metadata = enriched.metadata as typeof metadata;
  }
  const registryCreateUniProtPrefill = await inferRegistryUniProtPrefill({
    name: input.name,
    kind: input.kind,
    description: input.description ?? null,
    metadata: metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : null
  });
  if (registryCreateUniProtPrefill.id) {
    metadata = {
      ...((metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : {}) as Record<string, unknown>),
      uniprotId: registryCreateUniProtPrefill.id
    } as typeof metadata;
  }
  metadata = normalizeHierarchyMetadata((metadata ?? null) as Record<string, unknown> | null);
  const hierarchyError = await validateHierarchyMetadata(db, metadata, {
    itemId: null,
    childKind: input.kind
  });
  if (hierarchyError) {
    throw new Error(hierarchyError);
  }
  const sequenceDuplicates = await findAccessibleRegistrySequenceDuplicates(db, user, {
    kind: input.kind,
    metadata: metadata as Record<string, unknown> | null
  }, sequenceCheckItems);
  if (sequenceDuplicates.length > 0) {
    throw new RegistryDuplicateSequenceError(sequenceDuplicates);
  }
  const now = new Date().toISOString();
  const metadataJson = metadata ? JSON.stringify(metadata) : null;
  const isPublic = input.isPublic ? 1 : 0;
  const result = await db.run(
    "INSERT INTO registry_items (name, kind, description, metadata_json, is_public, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
    input.name,
    input.kind,
    input.description ?? null,
    metadataJson,
    isPublic,
    user.id,
    now
  );
  let paperAttachment: { attached: boolean; reason: string | null } | null = null;
  if (input.kind.toLowerCase() === "papers") {
    try {
      const attachmentResult = await attachPaperPdfToRegistryIfPossible(db, user, {
        registryId: Number(result.lastID),
        metadata: metadata as Record<string, unknown> | null,
        fallbackName: input.name
      });
      paperAttachment = {
        attached: attachmentResult.attached,
        reason: attachmentResult.reason ?? null
      };
    } catch {
      paperAttachment = { attached: false, reason: "PDF attachment failed." };
    }
  }
  await logAudit(db, user, "registry.created", "registry", Number(result.lastID), {
    name: input.name,
    kind: input.kind
  });
  return {
    id: Number(result.lastID),
    metadata,
    paperAttachment,
    uniprotPrefill: registryCreateUniProtPrefill.id
      ? {
          id: registryCreateUniProtPrefill.id,
          source: registryCreateUniProtPrefill.source ?? "search",
          term: registryCreateUniProtPrefill.term ?? null,
          score: registryCreateUniProtPrefill.score ?? null
        }
      : null
  };
}

async function createRegistryAttachmentRecord(
  db: Awaited<ReturnType<typeof getDb>>,
  user: AuthUser,
  registryId: number,
  uploadedFile: Express.Multer.File
) {
  const item = await db.get<any>(
    "SELECT id, created_by, name, kind, description, metadata_json FROM registry_items WHERE id = ?",
    registryId
  );
  if (!item) {
    throw new Error("Registry item not found");
  }
  const now = new Date().toISOString();
  const result = await db.run(
    "INSERT INTO attachments (entity_type, entity_id, file_name, file_path, mime_type, size_bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    "registry",
    registryId,
    uploadedFile.originalname,
    uploadedFile.filename,
    uploadedFile.mimetype,
    uploadedFile.size,
    user.id,
    now
  );
  const attachmentId = Number(result.lastID);
  await logAudit(db, user, "attachment.created", "registry", registryId, {
    fileName: uploadedFile.originalname
  });
  let proteinsExtracted = false;
  let encodedProteins: EncodedProtein[] | undefined;
  let proteinsError: string | undefined;
  const isGenBank = isGenBankSequenceFileName(uploadedFile.originalname);
  const isSnapgene = /\.dna$/i.test(uploadedFile.originalname);
  if (item.kind === "Plasmid" && (isGenBank || isSnapgene)) {
    try {
      const extraction = await extractAndPersistEncodedProteinsFromAttachment(
        db,
        user,
        item,
        {
          id: attachmentId,
          file_name: uploadedFile.originalname,
          file_path: uploadedFile.filename
        },
        { overwrite: true, includeBackbone: true, auditAction: "registry.auto_compute_proteins" }
      );
      proteinsExtracted = true;
      encodedProteins = extraction.encodedProteins;
    } catch (err) {
      proteinsExtracted = false;
      proteinsError = err instanceof Error ? err.message : String(err);
      await logAudit(db, user, "registry.auto_compute_proteins_failed", "registry", registryId, {
        attachmentId,
        error: proteinsError
      });
    }
  }
  return {
    id: attachmentId,
    fileUrl: `/api/registry/${registryId}/attachments/${attachmentId}/download`,
    proteinsExtracted,
    ...(encodedProteins ? { encodedProteins } : {}),
    ...(proteinsError ? { proteinsError } : {})
  };
}

app.post("/api/registry/sequence-duplicates", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = registrySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  const db = await getDb();
  const duplicates = await findAccessibleRegistrySequenceDuplicates(db, user, parsed.data);
  res.json({ duplicates });
});

app.post("/api/registry", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const parsed = registrySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const result = await createRegistryItemRecord(db, user, parsed.data);
    res.json(result);
  } catch (error) {
    if (error instanceof RegistryDuplicateSequenceError) {
      return res.status(409).json({ error: error.message });
    }
    const message = error instanceof Error ? error.message : "Unable to create registry item.";
    res.status(400).json({ error: message });
  }
});

app.put("/api/registry/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = registrySchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const existing = await db.get<{ created_by: number | null; metadata_json: string | null; kind: string; is_public: number | null }>(
      "SELECT created_by, metadata_json, kind, is_public FROM registry_items WHERE id = ?",
      id
    );
    if (!existing) {
      return res.status(404).json({ error: "Not found" });
    }
    if (user.role !== "admin" && existing.created_by !== user.id) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const existingMeta = existing.metadata_json ? safeParseJson(existing.metadata_json) : null;
    const metadataInput = parsed.data.metadata;
    let metadata: Record<string, unknown> | null =
      metadataInput === undefined
        ? mergeRegistryMetadataObjects(existingMeta)
        : mergeRegistryMetadataObjects(existingMeta, metadataInput ?? undefined);

    const kindLower = parsed.data.kind.toLowerCase();
    if (kindLower === "plasmid") {
      const baseMeta =
        existingMeta && typeof existingMeta === "object" ? (existingMeta as Record<string, unknown>) : {};
      const mergedMeta = { ...baseMeta, ...(metadata ?? {}) };
      const { metadataForValidation, encodedProteins } = splitEncodedProteinsMetadata(mergedMeta);
      if (typeof mergedMeta.plasmidId === "string") {
        const normalized = normalizePlasmidId(mergedMeta.plasmidId);
        if (normalized) {
          mergedMeta.plasmidId = normalized;
        }
      }
      const dbInitials = await getUserInitials(db, user.id, user.name);
      if (metadata && typeof metadata.plasmidId === "string") {
        const normalized = normalizePlasmidId(metadata.plasmidId) ?? metadata.plasmidId;
        const match = normalized.match(/^p([A-Z]{2,4})\d{4}$/);
        if (!match || match[1] !== dbInitials) {
          return res.status(400).json({ error: "Plasmid ID must match your initials." });
        }
        metadata.plasmidId = normalized;
      }
      const metaCheck = plasmidMetadataSchema.safeParse(metadataForValidation);
      if (!metaCheck.success) {
        return res.status(400).json({ error: metaCheck.error.flatten() });
      }
      metadata = encodedProteins ? { ...metaCheck.data, encodedProteins } : metaCheck.data;
      if (!metadata.plasmidId) {
        const existingId = existingMeta?.plasmidId;
        if (typeof existingId === "string" && /^p[A-Z]{2,4}\d{4}$/.test(existingId)) {
          metadata.plasmidId = existingId;
        } else {
          metadata.plasmidId = await getNextPlasmidId(db, dbInitials);
        }
      }
      if (!metadata.benchosId) {
        const existingBenchOSId = existingMeta?.benchosId;
        if (typeof existingBenchOSId === "string" && /^pBenchOS\d{5}$/.test(existingBenchOSId)) {
          metadata.benchosId = existingBenchOSId;
        } else {
          metadata.benchosId = await getNextBenchOSPlasmidId(db);
        }
      }
    }
    if (kindLower === "primers") {
      const baseMeta =
        existingMeta && typeof existingMeta === "object" ? (existingMeta as Record<string, unknown>) : {};
      const mergedMeta = { ...baseMeta, ...(metadata ?? {}) };
      if (typeof mergedMeta.primerId === "string" && !/^LF\d{4}$/.test(mergedMeta.primerId)) {
        delete mergedMeta.primerId;
      }
      const metaCheck = primerMetadataSchema.safeParse(mergedMeta);
      if (!metaCheck.success) {
        return res.status(400).json({ error: metaCheck.error.flatten() });
      }
      metadata = metaCheck.data;
      if (!metadata.primerId) {
        const existingId = existingMeta?.primerId;
        if (typeof existingId === "string" && /^LF\d{4}$/.test(existingId)) {
          metadata.primerId = existingId;
        } else {
          metadata.primerId = await getNextPrimerId(db);
        }
      }
    }
    if (metadata && typeof metadata === "object") {
      const enriched = await enrichEncodedProteinsWithUniProtIds({
        itemName: parsed.data.name,
        kind: parsed.data.kind,
        description: parsed.data.description ?? null,
        metadata: metadata as Record<string, unknown>
      });
      metadata = enriched.metadata as typeof metadata;
    }
    const registryPutUniProtPrefill = await inferRegistryUniProtPrefill({
      name: parsed.data.name,
      kind: parsed.data.kind,
      description: parsed.data.description ?? null,
      metadata: metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : null
    });
    if (registryPutUniProtPrefill.id) {
      metadata = {
        ...((metadata && typeof metadata === "object" ? (metadata as Record<string, unknown>) : {}) as Record<string, unknown>),
        uniprotId: registryPutUniProtPrefill.id
      } as typeof metadata;
    }

    metadata = normalizeHierarchyMetadata((metadata ?? null) as Record<string, unknown> | null);
    const hierarchyError = await validateHierarchyMetadata(db, metadata, {
      itemId: id,
      childKind: parsed.data.kind
    });
    if (hierarchyError) {
      return res.status(400).json({ error: hierarchyError });
    }
    const nextIsPublic = parsed.data.isPublic == null ? Boolean(existing.is_public) : parsed.data.isPublic;
    const metadataJson = metadata ? JSON.stringify(metadata) : null;
    await db.run(
      "UPDATE registry_items SET name = ?, kind = ?, description = ?, metadata_json = ?, is_public = ? WHERE id = ?",
      parsed.data.name,
      parsed.data.kind,
      parsed.data.description ?? null,
      metadataJson,
      nextIsPublic ? 1 : 0,
      id
    );
    let paperAttachment: { attached: boolean; reason: string | null } | null = null;
    if (parsed.data.kind.toLowerCase() === "papers") {
      try {
        const attachmentResult = await attachPaperPdfToRegistryIfPossible(db, user, {
          registryId: id,
          metadata: metadata as Record<string, unknown> | null,
          fallbackName: parsed.data.name
        });
        paperAttachment = {
          attached: attachmentResult.attached,
          reason: attachmentResult.reason ?? null
        };
      } catch {
        paperAttachment = { attached: false, reason: "PDF attachment failed." };
      }
    }
    await logAudit(db, user, "registry.updated", "registry", id, {
      name: parsed.data.name,
      kind: parsed.data.kind
    });
    return res.json({
      ok: true,
      metadata,
      paperAttachment,
      uniprotPrefill: registryPutUniProtPrefill.id
        ? {
            id: registryPutUniProtPrefill.id,
            source: registryPutUniProtPrefill.source ?? "search",
            term: registryPutUniProtPrefill.term ?? null,
            score: registryPutUniProtPrefill.score ?? null
          }
        : null
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update registry item.";
    return res.status(400).json({ error: message });
  }
});

app.patch("/api/registry/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const parsed = registryPatchSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }
  try {
    const db = await getDb();
    const existing = await db.get<{
      name: string;
      kind: string;
      description: string | null;
      created_by: number | null;
      is_public: number | null;
      metadata_json: string | null;
    }>("SELECT name, kind, description, created_by, is_public, metadata_json FROM registry_items WHERE id = ?", id);
    if (!existing) {
      return res.status(404).json({ error: "Not found" });
    }
    if (user.role !== "admin" && existing.created_by !== user.id) {
      return res.status(403).json({ error: "Forbidden" });
    }

    const nextName = parsed.data.name ?? existing.name;
    const nextKind = parsed.data.kind ?? existing.kind;
    const nextDescription =
      parsed.data.description !== undefined ? parsed.data.description ?? null : existing.description ?? null;
    const nextIsPublic =
      parsed.data.isPublic !== undefined ? parsed.data.isPublic : Boolean(existing.is_public);
    const existingMeta = existing.metadata_json ? safeParseJson(existing.metadata_json) : null;
    const metadata =
      parsed.data.metadata !== undefined
        ? { ...(existingMeta ?? {}), ...(parsed.data.metadata ?? {}) }
        : existingMeta ?? null;

    let nextMetadata: Record<string, unknown> | null = metadata as Record<string, unknown> | null;
    const kindLower = nextKind.toLowerCase();
    if (kindLower === "plasmid") {
      const baseMeta =
        existingMeta && typeof existingMeta === "object" ? (existingMeta as Record<string, unknown>) : {};
      const mergedMeta = { ...baseMeta, ...(nextMetadata ?? {}) };
      const { metadataForValidation, encodedProteins } = splitEncodedProteinsMetadata(mergedMeta);
      if (typeof mergedMeta.plasmidId === "string") {
        const normalized = normalizePlasmidId(mergedMeta.plasmidId);
        if (normalized) {
          mergedMeta.plasmidId = normalized;
        }
      }
      const dbInitials = await getUserInitials(db, user.id, user.name);
      if (nextMetadata && typeof nextMetadata.plasmidId === "string") {
        const normalized = normalizePlasmidId(nextMetadata.plasmidId) ?? nextMetadata.plasmidId;
        const match = normalized.match(/^p([A-Z]{2,4})\d{4}$/);
        if (!match || match[1] !== dbInitials) {
          return res.status(400).json({ error: "Plasmid ID must match your initials." });
        }
        nextMetadata.plasmidId = normalized;
      }
      const metaCheck = plasmidMetadataSchema.safeParse(metadataForValidation);
      if (!metaCheck.success) {
        return res.status(400).json({ error: metaCheck.error.flatten() });
      }
      nextMetadata = encodedProteins ? { ...metaCheck.data, encodedProteins } : metaCheck.data;
      if (!nextMetadata.plasmidId) {
        const existingId = existingMeta?.plasmidId;
        if (typeof existingId === "string" && /^p[A-Z]{2,4}\d{4}$/.test(existingId)) {
          nextMetadata.plasmidId = existingId;
        } else {
          nextMetadata.plasmidId = await getNextPlasmidId(db, dbInitials);
        }
      }
      if (!nextMetadata.benchosId) {
        const existingBenchOSId = existingMeta?.benchosId;
        if (typeof existingBenchOSId === "string" && /^pBenchOS\\d{5}$/.test(existingBenchOSId)) {
          nextMetadata.benchosId = existingBenchOSId;
        } else {
          nextMetadata.benchosId = await getNextBenchOSPlasmidId(db);
        }
      }
    }
    if (kindLower === "primers") {
      const baseMeta =
        existingMeta && typeof existingMeta === "object" ? (existingMeta as Record<string, unknown>) : {};
      const mergedMeta = { ...baseMeta, ...(nextMetadata ?? {}) };
      if (typeof mergedMeta.primerId === "string" && !/^LF\\d{4}$/.test(mergedMeta.primerId)) {
        delete mergedMeta.primerId;
      }
      const metaCheck = primerMetadataSchema.safeParse(mergedMeta);
      if (!metaCheck.success) {
        return res.status(400).json({ error: metaCheck.error.flatten() });
      }
      nextMetadata = metaCheck.data;
      if (!nextMetadata.primerId) {
        const existingId = existingMeta?.primerId;
        if (typeof existingId === "string" && /^LF\\d{4}$/.test(existingId)) {
          nextMetadata.primerId = existingId;
        } else {
          nextMetadata.primerId = await getNextPrimerId(db);
        }
      }
    }
    if (nextMetadata && typeof nextMetadata === "object") {
      const enriched = await enrichEncodedProteinsWithUniProtIds({
        itemName: nextName,
        kind: nextKind,
        description: nextDescription,
        metadata: nextMetadata as Record<string, unknown>
      });
      nextMetadata = enriched.metadata as typeof nextMetadata;
    }
    const registryPatchUniProtPrefill = await inferRegistryUniProtPrefill({
      name: nextName,
      kind: nextKind,
      description: nextDescription,
      metadata: nextMetadata && typeof nextMetadata === "object" ? (nextMetadata as Record<string, unknown>) : null
    });
    if (registryPatchUniProtPrefill.id) {
      nextMetadata = {
        ...((nextMetadata && typeof nextMetadata === "object"
          ? (nextMetadata as Record<string, unknown>)
          : {}) as Record<string, unknown>),
        uniprotId: registryPatchUniProtPrefill.id
      };
    }

    nextMetadata = normalizeHierarchyMetadata(nextMetadata);
    const hierarchyError = await validateHierarchyMetadata(db, nextMetadata, {
      itemId: id,
      childKind: nextKind
    });
    if (hierarchyError) {
      return res.status(400).json({ error: hierarchyError });
    }
    const metadataJson = nextMetadata ? JSON.stringify(nextMetadata) : null;
    await db.run(
      "UPDATE registry_items SET name = ?, kind = ?, description = ?, metadata_json = ?, is_public = ? WHERE id = ?",
      nextName,
      nextKind,
      nextDescription,
      metadataJson,
      nextIsPublic ? 1 : 0,
      id
    );
    let paperAttachment: { attached: boolean; reason: string | null } | null = null;
    if (nextKind.toLowerCase() === "papers") {
      try {
        const attachmentResult = await attachPaperPdfToRegistryIfPossible(db, user, {
          registryId: id,
          metadata: nextMetadata as Record<string, unknown> | null,
          fallbackName: nextName
        });
        paperAttachment = {
          attached: attachmentResult.attached,
          reason: attachmentResult.reason ?? null
        };
      } catch {
        paperAttachment = { attached: false, reason: "PDF attachment failed." };
      }
    }
    await logAudit(db, user, "registry.patched", "registry", id, {
      name: nextName,
      kind: nextKind
    });
    return res.json({
      ok: true,
      metadata: nextMetadata,
      paperAttachment,
      uniprotPrefill: registryPatchUniProtPrefill.id
        ? {
            id: registryPatchUniProtPrefill.id,
            source: registryPatchUniProtPrefill.source ?? "search",
            term: registryPatchUniProtPrefill.term ?? null,
            score: registryPatchUniProtPrefill.score ?? null
          }
        : null
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update registry item.";
    return res.status(400).json({ error: message });
  }
});

app.delete("/api/registry/:id", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const attachments = await db.all<{ file_path: string }[]>(
    "SELECT file_path FROM attachments WHERE entity_type = 'registry' AND entity_id = ?",
    id
  );
  await db.run("DELETE FROM attachments WHERE entity_type = 'registry' AND entity_id = ?", id);
  await db.run("DELETE FROM registry_shares WHERE registry_id = ?", id);
  await db.run("DELETE FROM registry_paper_links WHERE registry_id = ?", id);
  await db.run("DELETE FROM entry_registry_links WHERE registry_id = ?", id);
  await db.run("DELETE FROM registry_items WHERE id = ?", id);
  await logAudit(db, user, "registry.deleted", "registry", id, {});
  attachments.forEach((file) => {
    const filePath = path.join(uploadDir, file.file_path);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  });
  res.json({ ok: true });
});

app.post("/api/uploads", upload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
  const url = `/uploads/${req.file.filename}`;
  getDb().then((db) => {
    logAudit(db, user, "upload.created", "upload", null, {
      filename: req.file?.filename,
      originalName: req.file?.originalname
    });
  });
  res.json({ url });
});

app.get("/api/audit", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = requireUser(authedReq, res);
  if (!user) return;
  if (user.role !== "admin") {
    return res.status(403).json({ error: "Forbidden" });
  }
  const limit = Math.min(Number(req.query.limit ?? 50), 200);
  const db = await getDb();
  const rows = await db.all<any[]>(
    `SELECT audit_logs.*, users.name as user_name, users.email as user_email
     FROM audit_logs
     LEFT JOIN users ON users.id = audit_logs.created_by
     ORDER BY audit_logs.created_at DESC
     LIMIT ?`,
    limit
  );
  res.json(rows.map((row) => ({
    id: row.id,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    details: row.details_json ? safeParseJson(row.details_json) : null,
    createdBy: row.created_by,
    createdAt: row.created_at,
    user: row.user_name ? { name: row.user_name, email: row.user_email } : null
  })));
});

function sendAttachmentDownload(
  res: express.Response,
  attachment: { file_path: string; file_name?: string | null; mime_type?: string | null }
) {
  const filePath = path.join(uploadDir, attachment.file_path);
  if (!fs.existsSync(filePath)) {
    res.status(404).json({ error: "File not found" });
    return;
  }
  const downloadName = getSafeDownloadName(attachment.file_name || attachment.file_path);
  const guessedMimeType = guessMimeTypeFromFileName(attachment.file_name || attachment.file_path);
  const storedMimeType = (attachment.mime_type || "").trim().toLowerCase();
  const mimeType =
    !storedMimeType || storedMimeType === "application/octet-stream" ? guessedMimeType : storedMimeType;
  res.type(mimeType || path.extname(filePath));
  const disposition = String(mimeType).toLowerCase().startsWith("image/") ? "inline" : "attachment";
  res.setHeader("Content-Disposition", `${disposition}; filename="${downloadName}"`);
  res.sendFile(filePath);
}

app.get("/api/entries/:id/attachments", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const rows = await db.all<any[]>(
    "SELECT * FROM attachments WHERE entity_type = 'entry' AND entity_id = ? ORDER BY created_at DESC",
    id
  );
  res.json(rows.map((row) => ({
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    fileName: row.file_name,
    fileUrl: `/api/entries/${id}/attachments/${row.id}/download`,
    previewUrl: row.mime_type && String(row.mime_type).toLowerCase().startsWith("image/") ? `/uploads/${row.file_path}` : null,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdBy: row.created_by,
    createdAt: row.created_at
  })));
});

app.get("/api/entries/:id/attachments/:attachmentId/download", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isFinite(id) || !Number.isFinite(attachmentId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const attachment = await db.get<{ file_path: string; file_name: string | null; mime_type: string | null }>(
    "SELECT file_path, file_name, mime_type FROM attachments WHERE id = ? AND entity_type = 'entry' AND entity_id = ?",
    attachmentId,
    id
  );
  if (!attachment) {
    return res.status(404).json({ error: "Attachment not found" });
  }
  sendAttachmentDownload(res, attachment);
});

app.post("/api/entries/:id/attachments", upload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const now = new Date().toISOString();
  const result = await db.run(
    "INSERT INTO attachments (entity_type, entity_id, file_name, file_path, mime_type, size_bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    "entry",
    id,
    req.file.originalname,
    req.file.filename,
    req.file.mimetype,
    req.file.size,
    user.id,
    now
  );
  await logAudit(db, user, "attachment.created", "entry", id, {
    fileName: req.file.originalname
  });
  const attachmentId = Number(result.lastID);
  res.json({
    id: attachmentId,
    fileUrl: `/api/entries/${id}/attachments/${attachmentId}/download`,
    previewUrl: req.file.mimetype && String(req.file.mimetype).toLowerCase().startsWith("image/")
      ? `/uploads/${req.file.filename}`
      : null
  });
});

app.delete("/api/entries/:id/attachments/:attachmentId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "entries:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isFinite(id) || !Number.isFinite(attachmentId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getEntryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteEntry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  if (access.isLocked) {
    return res.status(423).json({ error: "Entry is locked." });
  }
  const attachment = await db.get<{ file_path: string }>(
    "SELECT file_path FROM attachments WHERE id = ? AND entity_type = 'entry' AND entity_id = ?",
    attachmentId,
    id
  );
  if (!attachment) {
    return res.status(404).json({ error: "Attachment not found" });
  }
  await db.run("DELETE FROM attachments WHERE id = ?", attachmentId);
  await logAudit(db, user, "attachment.deleted", "entry", id, { attachmentId });
  const filePath = path.join(uploadDir, attachment.file_path);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  res.json({ ok: true });
});

app.get("/api/registry/:id/attachments", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }
  const rows = await db.all<any[]>(
    "SELECT * FROM attachments WHERE entity_type = 'registry' AND entity_id = ? ORDER BY created_at DESC",
    id
  );
  res.json(rows.map((row) => ({
    id: row.id,
    entityType: row.entity_type,
    entityId: row.entity_id,
    fileName: row.file_name,
    fileUrl: `/api/registry/${id}/attachments/${row.id}/download`,
    previewUrl: row.mime_type && String(row.mime_type).toLowerCase().startsWith("image/") ? `/uploads/${row.file_path}` : null,
    mimeType: row.mime_type,
    sizeBytes: row.size_bytes,
    createdBy: row.created_by,
    createdAt: row.created_at
  })));
});

app.get("/api/registry/:id/attachments/:attachmentId/download", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isFinite(id) || !Number.isFinite(attachmentId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }
  const attachment = await db.get<{ file_path: string; file_name: string | null; mime_type: string | null }>(
    "SELECT file_path, file_name, mime_type FROM attachments WHERE id = ? AND entity_type = 'registry' AND entity_id = ?",
    attachmentId,
    id
  );
  if (!attachment) {
    return res.status(404).json({ error: "Attachment not found" });
  }
  sendAttachmentDownload(res, attachment);
});

app.get("/api/registry/:id/attachments/:attachmentId/seqviz", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:read")) {
    return res.status(403).json({ error: "Forbidden" });
  }

  const id = Number(req.params.id);
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isFinite(id) || !Number.isFinite(attachmentId)) {
    return res.status(400).json({ error: "Invalid id" });
  }

  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canReadRegistry(access)) {
    return res.status(404).json({ error: "Not found" });
  }

  const attachment = await db.get<{ file_path: string; file_name: string | null }>(
    "SELECT file_path, file_name FROM attachments WHERE id = ? AND entity_type = 'registry' AND entity_id = ?",
    attachmentId,
    id
  );
  if (!attachment) {
    return res.status(404).json({ error: "Attachment not found" });
  }

  const attachmentName = attachment.file_name || attachment.file_path;
  const extension = path.extname(attachmentName).toLowerCase();
  const filePath = path.join(uploadDir, attachment.file_path);
  if (!fs.existsSync(filePath)) {
    return res.status(404).json({ error: "Attachment file not found" });
  }

  try {
    const payload =
      isSupportedSequenceFileName(attachmentName)
        ? buildSeqVizPayloadFromSequenceFile(filePath, attachmentName)
        : null;

    if (!payload) {
      return res.status(400).json({ error: "Attachment format is not supported for plasmid map." });
    }
    if (!payload.seq || payload.seq.length === 0) {
      return res.status(400).json({ error: "No sequence found in attachment." });
    }

    res.json({
      ok: true,
      source: extension === ".dna" ? "snapgene" : "genbank",
      ...payload,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unable to parse attachment for plasmid map.";
    res.status(400).json({ error: message });
  }
});

async function persistRegistryAttachmentFile(params: {
  user: AuthUser;
  id: number;
  file: Express.Multer.File;
  replaceAttachmentId?: number | null;
}) {
  const { user, id, file, replaceAttachmentId } = params;
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return { status: 404, body: { error: "Not found" } };
  }
  if (!canWriteRegistry(access)) {
    return { status: 403, body: { error: "Forbidden" } };
  }
  const item = await db.get<any>(
    "SELECT created_by, kind, metadata_json FROM registry_items WHERE id = ?",
    id
  );
  if (!item) {
    return { status: 404, body: { error: "Not found" } };
  }

  const now = new Date().toISOString();
  const isUpdate = Number.isFinite(replaceAttachmentId ?? NaN);
  let attachmentId = replaceAttachmentId ?? null;
  let previousFilePath: string | null = null;

  if (isUpdate && attachmentId != null) {
    const existingAttachment = await db.get<{ file_path: string }>(
      "SELECT file_path FROM attachments WHERE id = ? AND entity_type = 'registry' AND entity_id = ?",
      attachmentId,
      id
    );
    if (!existingAttachment) {
      return { status: 404, body: { error: "Attachment not found" } };
    }
    previousFilePath = existingAttachment.file_path;
    await db.run(
      "UPDATE attachments SET file_name = ?, file_path = ?, mime_type = ?, size_bytes = ? WHERE id = ? AND entity_type = 'registry' AND entity_id = ?",
      file.originalname,
      file.filename,
      file.mimetype,
      file.size,
      attachmentId,
      id
    );
    await logAudit(db, user, "attachment.updated", "registry", id, {
      attachmentId,
      fileName: file.originalname
    });
  } else {
    const result = await db.run(
      "INSERT INTO attachments (entity_type, entity_id, file_name, file_path, mime_type, size_bytes, created_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      "registry",
      id,
      file.originalname,
      file.filename,
      file.mimetype,
      file.size,
      user.id,
      now
    );
    attachmentId = Number(result.lastID);
    await logAudit(db, user, "attachment.created", "registry", id, {
      fileName: file.originalname
    });
  }

  let proteinsExtracted = false;
  let encodedProteins: EncodedProtein[] | undefined;
  let proteinsError: string | undefined;

  const isGenBank = isGenBankSequenceFileName(file.originalname);
  const isSnapgene = /\.dna$/i.test(file.originalname);
  if (item.kind === "Plasmid" && (isGenBank || isSnapgene)) {
    try {
      const attachmentRow = {
        id: attachmentId ?? 0,
        file_path: file.filename,
        file_name: file.originalname,
      };

      const extraction = await extractAndPersistEncodedProteinsFromAttachment(
        db,
        user,
        { id, metadata_json: item.metadata_json ?? null },
        attachmentRow,
        { overwrite: true, includeBackbone: true, auditAction: "registry.auto_compute_proteins" }
      );

      proteinsExtracted = true;
      encodedProteins = extraction.encodedProteins;
    } catch (err) {
      proteinsExtracted = false;
      proteinsError = err instanceof Error ? err.message : String(err);
      await logAudit(db, user, "registry.auto_compute_proteins_failed", "registry", id, {
        attachmentId: attachmentId ?? null,
        fileName: file.originalname,
        error: proteinsError,
      });
    }
  }

  if (previousFilePath) {
    const filePath = path.join(uploadDir, previousFilePath);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  }

  return {
    status: 200,
    body: {
      id: attachmentId,
      fileUrl: `/api/registry/${id}/attachments/${attachmentId}/download`,
      previewUrl: file.mimetype && String(file.mimetype).toLowerCase().startsWith("image/")
        ? `/uploads/${file.filename}`
        : null,
      proteinsExtracted,
      ...(encodedProteins ? { encodedProteins } : {}),
      ...(proteinsError ? { proteinsError } : {}),
    },
  };
}

app.post("/api/registry/:id/attachments", upload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
  const replaceAttachmentIdRaw = req.query.replaceAttachmentId;
  const replaceAttachmentId = typeof replaceAttachmentIdRaw === "string" ? Number(replaceAttachmentIdRaw) : null;
  const result = await persistRegistryAttachmentFile({
    user,
    id,
    file: req.file,
    replaceAttachmentId: Number.isFinite(replaceAttachmentId ?? NaN) ? replaceAttachmentId : null,
  });
  if (result.status !== 200) {
    return res.status(result.status).json(result.body);
  }
  res.json(result.body);
});

app.put("/api/registry/:id/attachments/:attachmentId", upload.single("file"), async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  if (!Number.isFinite(id)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  if (!req.file) {
    return res.status(400).json({ error: "No file uploaded" });
  }
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isFinite(attachmentId)) {
    return res.status(400).json({ error: "Invalid attachment id" });
  }
  const result = await persistRegistryAttachmentFile({
    user,
    id,
    file: req.file,
    replaceAttachmentId: attachmentId,
  });
  if (result.status !== 200) {
    return res.status(result.status).json(result.body);
  }
  res.json(result.body);
});

app.delete("/api/registry/:id/attachments/:attachmentId", async (req, res) => {
  const authedReq = req as AuthedRequest;
  const user = await requireUserOrKey(authedReq, res);
  if (!user) return;
  if (!requireScope(user, "registry:write")) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const id = Number(req.params.id);
  const attachmentId = Number(req.params.attachmentId);
  if (!Number.isFinite(id) || !Number.isFinite(attachmentId)) {
    return res.status(400).json({ error: "Invalid id" });
  }
  const db = await getDb();
  const access = await getRegistryAccess(db, id, user);
  if (!access.exists) {
    return res.status(404).json({ error: "Not found" });
  }
  if (!canWriteRegistry(access)) {
    return res.status(403).json({ error: "Forbidden" });
  }
  const attachment = await db.get<{ file_path: string }>(
    "SELECT file_path FROM attachments WHERE id = ? AND entity_type = 'registry' AND entity_id = ?",
    attachmentId,
    id
  );
  if (!attachment) {
    return res.status(404).json({ error: "Attachment not found" });
  }
  await db.run("DELETE FROM attachments WHERE id = ?", attachmentId);
  await logAudit(db, user, "attachment.deleted", "registry", id, { attachmentId });
  const filePath = path.join(uploadDir, attachment.file_path);
  if (fs.existsSync(filePath)) {
    fs.unlinkSync(filePath);
  }
  res.json({ ok: true });
});

async function getNextPlasmidId(db: Awaited<ReturnType<typeof getDb>>, initials: string) {
  const rows = await db.all<{ metadata_json: string }[]>(
    "SELECT metadata_json FROM registry_items WHERE kind = 'Plasmid' AND metadata_json IS NOT NULL"
  );
  let maxNum = 0;
  rows.forEach((row) => {
    const meta = safeParseJson(row.metadata_json) as { plasmidId?: string } | null;
    const value = meta?.plasmidId;
    if (!value) return;
    const match = value.match(/^p([A-Z]{2,4})(\d{4})$/);
    if (!match) return;
    if (match[1] !== initials) return;
    const num = Number(match[2]);
    if (Number.isFinite(num) && num > maxNum) {
      maxNum = num;
    }
  });
  const nextNum = maxNum + 1;
  return `p${initials}${String(nextNum).padStart(4, "0")}`;
}

async function getNextPrimerId(db: Awaited<ReturnType<typeof getDb>>) {
  const rows = await db.all<{ metadata_json: string }[]>(
    "SELECT metadata_json FROM registry_items WHERE kind = 'Primers' AND metadata_json IS NOT NULL"
  );
  let maxNum = 0;
  rows.forEach((row) => {
    const meta = safeParseJson(row.metadata_json) as { primerId?: string } | null;
    const value = meta?.primerId;
    if (!value) return;
    const match = value.match(/^LF(\d{4})$/);
    if (!match) return;
    const num = Number(match[1]);
    if (Number.isFinite(num) && num > maxNum) {
      maxNum = num;
    }
  });
  const nextNum = maxNum + 1;
  return `LF${String(nextNum).padStart(4, "0")}`;
}

async function getNextBenchOSPlasmidId(db: Awaited<ReturnType<typeof getDb>>) {
  const rows = await db.all<{ metadata_json: string }[]>(
    "SELECT metadata_json FROM registry_items WHERE kind = 'Plasmid' AND metadata_json IS NOT NULL"
  );
  let maxNum = 0;
  rows.forEach((row) => {
    const meta = safeParseJson(row.metadata_json) as { benchosId?: string } | null;
    const value = meta?.benchosId;
    if (!value) return;
    const match = value.match(/^pBenchOS(\d{5})$/);
    if (!match) return;
    const num = Number(match[1]);
    if (Number.isFinite(num) && num > maxNum) {
      maxNum = num;
    }
  });
  const nextNum = maxNum + 1;
  return `pBenchOS${String(nextNum).padStart(5, "0")}`;
}

function normalizePlasmidId(value: string) {
  const trimmed = value.trim();
  const match = trimmed.match(/^p([a-zA-Z]{2,4})(\d{4})$/);
  if (!match) return null;
  return `p${match[1].toUpperCase()}${match[2]}`;
}

function deriveInitials(name: string) {
  const letters = name
    .split(/[\s-]+/)
    .map((part) => part.replace(/[^a-zA-Z]/g, ""))
    .filter(Boolean);
  if (letters.length === 0) return "XX";
  if (letters.length === 1) {
    return letters[0].slice(0, 2).toUpperCase().padEnd(2, "X");
  }
  const first = letters[0][0] ?? "";
  const last = letters[letters.length - 1][0] ?? "";
  return `${first}${last}`.toUpperCase();
}

async function getUserInitials(db: Awaited<ReturnType<typeof getDb>>, userId: number, fallbackName: string) {
  const row = await db.get<{ initials: string | null; name: string | null }>(
    "SELECT initials, name FROM users WHERE id = ?",
    userId
  );
  const raw = row?.initials ?? "";
  const normalized = raw.replace(/[^a-zA-Z]/g, "").toUpperCase();
  if (normalized.length >= 2 && normalized.length <= 4) {
    return normalized;
  }
  const derived = deriveInitials(row?.name ?? fallbackName);
  await db.run("UPDATE users SET initials = ? WHERE id = ?", derived, userId);
  return derived;
}

app.use((error: unknown, _req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (error instanceof multer.MulterError) {
    if (error.code === "LIMIT_FILE_SIZE") {
      return res.status(400).json({ error: `Uploaded file exceeds the ${MAX_UPLOAD_FILE_SIZE_MB} MB limit.` });
    }
    return res.status(400).json({ error: error.message || "File upload failed." });
  }
  return next(error);
});

const port = Number(process.env.PORT ?? 4000);
const host = process.env.HOST ?? "0.0.0.0";
const serverPidFilePath = path.resolve(process.cwd(), ".server.pid");

function getPreferredServerDisplayHost(bindHost: string) {
  if (bindHost && bindHost !== "0.0.0.0" && bindHost !== "::") {
    return bindHost;
  }
  const interfacePriority = ["en0", "en1", "eth0", "wlan0"];
  const interfaces = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string }> = [];
  for (const [name, entries] of Object.entries(interfaces)) {
    for (const entry of entries ?? []) {
      if (!entry || entry.internal || entry.family !== "IPv4") continue;
      candidates.push({ name, address: entry.address });
    }
  }
  const prioritized =
    candidates.sort((left, right) => {
      const leftPriority = interfacePriority.indexOf(left.name);
      const rightPriority = interfacePriority.indexOf(right.name);
      const normalizedLeft = leftPriority === -1 ? interfacePriority.length : leftPriority;
      const normalizedRight = rightPriority === -1 ? interfacePriority.length : rightPriority;
      return normalizedLeft - normalizedRight;
    })[0] ?? null;
  return prioritized?.address ?? "127.0.0.1";
}

function writeServerPidFile() {
  fs.writeFileSync(serverPidFilePath, `${process.pid}\n`, "utf-8");
}

function cleanupStaleServerPidFile() {
  try {
    if (!fs.existsSync(serverPidFilePath)) return;
    const recordedPid = fs.readFileSync(serverPidFilePath, "utf-8").trim();
    if (!recordedPid) {
      fs.unlinkSync(serverPidFilePath);
      return;
    }
    const numericPid = Number.parseInt(recordedPid, 10);
    if (!Number.isInteger(numericPid) || numericPid <= 0) {
      fs.unlinkSync(serverPidFilePath);
      return;
    }
    try {
      process.kill(numericPid, 0);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ESRCH") {
        fs.unlinkSync(serverPidFilePath);
      }
    }
  } catch {
    // Best effort cleanup only.
  }
}

function removeServerPidFile() {
  try {
    if (!fs.existsSync(serverPidFilePath)) return;
    const currentPid = fs.readFileSync(serverPidFilePath, "utf-8").trim();
    if (!currentPid || currentPid === String(process.pid)) {
      fs.unlinkSync(serverPidFilePath);
    }
  } catch {
    // Best effort cleanup only.
  }
}

cleanupStaleServerPidFile();

const server = app.listen(port, host, () => {
  writeServerPidFile();
  const displayHost = getPreferredServerDisplayHost(host);
  console.log(`Labbook server running on http://${displayHost}:${port}`);
  if (displayHost !== host) {
    console.log(`Labbook server bind host: ${host}`);
  }
  console.log(`Labbook database: ${resolvedDbPath}`);
  const equipmentStore = loadEquipmentCalendarStore();
  scheduleCurrentEquipmentDisplayRefresh(equipmentStore);
  void publishCurrentEquipmentDisplaySet(equipmentStore);
  void runCalendarReminderScan();
  setInterval(() => {
    void runCalendarReminderScan();
  }, 60 * 60 * 1000);
});

server.on("error", (error: NodeJS.ErrnoException) => {
  if (error.code === "EADDRINUSE") {
    console.error(`Port ${port} is already in use on ${host}.`);
    console.error(`If another Labbook server is already running, stop it or start this one with a different PORT.`);
    console.error(`Example: HOST=${host} PORT=${port + 1} npm run start`);
    process.exit(1);
  }
  throw error;
});

process.on("exit", removeServerPidFile);
process.on("SIGINT", () => {
  removeServerPidFile();
  process.exit(0);
});
process.on("SIGTERM", () => {
  removeServerPidFile();
  process.exit(0);
});

void startSlackBot({
  getDb,
  createAgentTokenForUser,
  logAudit,
  normalizeEmailAddress
}).catch((error) => {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`[slack] startup failed: ${message}`);
});

function safeParseJson(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function parseWidgetsJson(value: string | null | undefined) {
  if (!value) return [];
  const parsed = safeParseJson(value);
  return Array.isArray(parsed) ? parsed : [];
}
