import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

export type CuratedInteractionUploadSourceType = "folder" | "zip";

export type CuratedInteractionUploadedFile = {
  tempPath: string;
  originalName: string;
  relativePath: string | null;
};

export type CuratedInteractionParsedModel = {
  modelKey: string;
  modelIndex: number;
  displayRank: number;
  displayLabel: string;
  structureFormat: "pdb" | "mmcif";
  structurePath: string;
  summaryConfidencesPath: string;
  fullDataPath: string;
  metadata: Record<string, unknown>;
  rankingScore: number | null;
  ptm: number | null;
  iptm: number | null;
  meanPlddt: number | null;
  meanPae: number | null;
  fractionDisordered: number | null;
  hasClash: number | null;
  numRecycles: number | null;
};

export type CuratedInteractionParsedSet = {
  sourceName: string;
  storageDir: string;
  jobRequestPath: string;
  manifestPath: string;
  jobName: string | null;
  chainCount: number | null;
  sequenceCount: number | null;
  metadata: Record<string, unknown>;
  models: CuratedInteractionParsedModel[];
};

type ParsedSummaryConfidences = {
  raw: Record<string, unknown>;
  rankingScore: number | null;
  ptm: number | null;
  iptm: number | null;
  fractionDisordered: number | null;
  hasClash: number | null;
  numRecycles: number | null;
};

type ParsedFullData = {
  raw: Record<string, unknown>;
  meanPlddt: number | null;
  meanPae: number | null;
};

function sanitizePathSegment(value: string, fallback: string) {
  const normalized = value
    .normalize("NFC")
    .replace(/\\/g, "/")
    .replace(/\.\.+/g, ".")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/^[_./-]+|[_./-]+$/g, "");
  return normalized || fallback;
}

function ensureDir(dirPath: string) {
  fs.mkdirSync(dirPath, { recursive: true });
}

function copyFileOrThrow(sourcePath: string, destinationPath: string) {
  ensureDir(path.dirname(destinationPath));
  fs.copyFileSync(sourcePath, destinationPath);
}

function readJsonFile(filePath: string) {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as Record<string, unknown>;
}

function asFiniteNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string") {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function meanFromNumbers(values: unknown) {
  if (!Array.isArray(values)) return null;
  let total = 0;
  let count = 0;
  for (const value of values) {
    const numeric = asFiniteNumber(value);
    if (numeric == null) continue;
    total += numeric;
    count += 1;
  }
  return count > 0 ? total / count : null;
}

function meanFromNestedNumbers(values: unknown) {
  if (!Array.isArray(values)) return null;
  let total = 0;
  let count = 0;
  for (const row of values) {
    if (!Array.isArray(row)) continue;
    for (const cell of row) {
      const numeric = asFiniteNumber(cell);
      if (numeric == null) continue;
      total += numeric;
      count += 1;
    }
  }
  return count > 0 ? total / count : null;
}

function parseSummaryConfidences(filePath: string): ParsedSummaryConfidences {
  const raw = readJsonFile(filePath);
  return {
    raw,
    rankingScore: asFiniteNumber(raw.ranking_score),
    ptm: asFiniteNumber(raw.ptm),
    iptm: asFiniteNumber(raw.iptm),
    fractionDisordered: asFiniteNumber(raw.fraction_disordered),
    hasClash: asFiniteNumber(raw.has_clash),
    numRecycles: asFiniteNumber(raw.num_recycles)
  };
}

function parseFullData(filePath: string): ParsedFullData {
  const raw = readJsonFile(filePath);
  return {
    raw,
    meanPlddt: meanFromNumbers(raw.atom_plddts),
    meanPae: meanFromNestedNumbers(raw.pae)
  };
}

function relativeStoragePath(rootPath: string, filePath: string) {
  return path.relative(rootPath, filePath).replace(/\\/g, "/");
}

function collectFiles(rootPath: string) {
  const results: string[] = [];
  const stack = [rootPath];
  while (stack.length > 0) {
    const current = stack.pop();
    if (!current) continue;
    const entries = fs.readdirSync(current, { withFileTypes: true });
    for (const entry of entries) {
      const entryPath = path.join(current, entry.name);
      if (entry.isDirectory()) {
        stack.push(entryPath);
        continue;
      }
      results.push(entryPath);
    }
  }
  return results;
}

function parseJobRequestMetadata(jobRequestPath: string) {
  const raw = readJsonFile(jobRequestPath);
  const sequences = Array.isArray(raw.sequences) ? raw.sequences : [];
  const jobName =
    typeof raw.name === "string"
      ? raw.name
      : typeof raw.job_name === "string"
        ? raw.job_name
        : path.basename(jobRequestPath).replace(/_job_request\.json$/i, "");
  return {
    raw,
    jobName,
    chainCount: sequences.length || null,
    sequenceCount: sequences.length || null
  };
}

function stageFolderUpload(files: CuratedInteractionUploadedFile[]) {
  if (files.length === 0) {
    throw new Error("No files were uploaded.");
  }
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "labbook-curated-af3-folder-"));
  const relativePaths = files.map((file) => file.relativePath?.replace(/\\/g, "/").replace(/^\/+/, "") || file.originalName);
  const firstSegments = relativePaths
    .map((value) => value.split("/").filter(Boolean)[0] ?? null)
    .filter((value): value is string => Boolean(value) && !value.startsWith("."));
  const mostCommonTopLevel = (() => {
    const counts = new Map<string, number>();
    for (const segment of firstSegments) {
      counts.set(segment, (counts.get(segment) ?? 0) + 1);
    }
    return [...counts.entries()].sort((left, right) => right[1] - left[1])[0]?.[0] ?? null;
  })();
  const commonTopLevel =
    firstSegments.length > 0 && firstSegments.every((segment) => segment === firstSegments[0]) ? firstSegments[0] : mostCommonTopLevel;
  for (let index = 0; index < files.length; index += 1) {
    const file = files[index];
    const originalRelativePath = relativePaths[index] ?? file.originalName;
    const trimmedPath =
      commonTopLevel && originalRelativePath.startsWith(`${commonTopLevel}/`)
        ? originalRelativePath.slice(commonTopLevel.length + 1)
        : originalRelativePath;
    const safeSegments = trimmedPath
      .split("/")
      .filter(Boolean)
      .map((segment, segmentIndex) => sanitizePathSegment(segment, segmentIndex === 0 ? "file" : `segment-${segmentIndex}`));
    const targetPath = path.join(tempRoot, ...safeSegments);
    copyFileOrThrow(file.tempPath, targetPath);
  }
  return {
    extractedRoot: tempRoot,
    sourceName:
      commonTopLevel ||
      sanitizePathSegment(
        path.basename(relativePaths.find((value) => !path.basename(value).startsWith(".")) ?? relativePaths[0] ?? "folder"),
        "alphafold3_folder"
      )
  };
}

function stageZipUpload(files: CuratedInteractionUploadedFile[]) {
  if (files.length !== 1) {
    throw new Error("Zip uploads must contain exactly one .zip file.");
  }
  const [file] = files;
  if (!/\.zip$/i.test(file.originalName)) {
    throw new Error("Curated zip upload must be a .zip file.");
  }
  const extractedRoot = fs.mkdtempSync(path.join(os.tmpdir(), "labbook-curated-af3-zip-"));
  const unzipResult = spawnSync("unzip", ["-qq", file.tempPath, "-d", extractedRoot], {
    encoding: "utf8"
  });
  if (unzipResult.status !== 0) {
    throw new Error((unzipResult.stderr || unzipResult.stdout || "Unable to extract zip upload.").trim());
  }
  const directChildren = fs
    .readdirSync(extractedRoot, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const sourceName = sanitizePathSegment(path.basename(file.originalName, path.extname(file.originalName)), "alphafold3_zip");
  if (directChildren.length === 1) {
    return {
      extractedRoot: path.join(extractedRoot, directChildren[0]),
      sourceName: sanitizePathSegment(directChildren[0], sourceName)
    };
  }
  return { extractedRoot, sourceName };
}

function parseStrictAf3Folder(extractedRoot: string, storageRoot: string, sourceName: string): CuratedInteractionParsedSet {
  const allFiles = collectFiles(extractedRoot);
  const filesByBaseName = new Map(allFiles.map((filePath) => [path.basename(filePath), filePath]));
  const jobRequestMatches = allFiles.filter((filePath) => /_job_request\.json$/i.test(path.basename(filePath)));
  if (jobRequestMatches.length !== 1) {
    throw new Error("Strict AlphaFold 3 uploads must contain exactly one *_job_request.json file.");
  }
  const jobRequestPath = jobRequestMatches[0];
  const jobPrefix = path.basename(jobRequestPath).replace(/_job_request\.json$/i, "");
  const resolvedSourceName =
    sourceName && !["templates", "msas"].includes(sourceName.toLowerCase()) ? sourceName : jobPrefix;
  const modelEntries = allFiles
    .map((filePath) => {
      const match = path.basename(filePath).match(/^(.+)_model_(\d+)\.(cif|pdb)$/i);
      if (!match) return null;
      return {
        prefix: match[1],
        modelIndex: Number(match[2]),
        format: match[3].toLowerCase() === "cif" ? "mmcif" : "pdb",
        path: filePath
      };
    })
    .filter((entry): entry is { prefix: string; modelIndex: number; format: "pdb" | "mmcif"; path: string } => Boolean(entry));
  if (modelEntries.length === 0) {
    throw new Error("Strict AlphaFold 3 uploads must contain at least one *_model_<n>.cif or .pdb structure file.");
  }
  const invalidPrefix = modelEntries.find((entry) => entry.prefix !== jobPrefix);
  if (invalidPrefix) {
    throw new Error("Strict AlphaFold 3 uploads cannot mix multiple job prefixes.");
  }
  const jobMetadata = parseJobRequestMetadata(jobRequestPath);
  const setStorageDir = path.join(storageRoot, `${Date.now()}-${crypto.randomBytes(4).toString("hex")}`);
  ensureDir(setStorageDir);
  const rawDir = path.join(setStorageDir, "raw");
  const modelsDir = path.join(setStorageDir, "models");
  ensureDir(rawDir);
  ensureDir(modelsDir);
  const storedJobRequestPath = path.join(rawDir, `${jobPrefix}_job_request.json`);
  copyFileOrThrow(jobRequestPath, storedJobRequestPath);

  const parsedModels = modelEntries
    .sort((left, right) => left.modelIndex - right.modelIndex)
    .map((entry, index) => {
      const summaryBase = `${jobPrefix}_summary_confidences_${entry.modelIndex}.json`;
      const fullDataBase = `${jobPrefix}_full_data_${entry.modelIndex}.json`;
      const summarySourcePath = filesByBaseName.get(summaryBase);
      const fullDataSourcePath = filesByBaseName.get(fullDataBase);
      if (!summarySourcePath) {
        throw new Error(`Missing ${summaryBase} for model ${entry.modelIndex}.`);
      }
      if (!fullDataSourcePath) {
        throw new Error(`Missing ${fullDataBase} for model ${entry.modelIndex}.`);
      }
      const storedStructurePath = path.join(modelsDir, `model_${index + 1}.${entry.format === "mmcif" ? "cif" : "pdb"}`);
      const storedSummaryPath = path.join(rawDir, `model_${index + 1}_summary_confidences.json`);
      const storedFullDataPath = path.join(rawDir, `model_${index + 1}_full_data.json`);
      copyFileOrThrow(entry.path, storedStructurePath);
      copyFileOrThrow(summarySourcePath, storedSummaryPath);
      copyFileOrThrow(fullDataSourcePath, storedFullDataPath);
      const summary = parseSummaryConfidences(storedSummaryPath);
      const fullData = parseFullData(storedFullDataPath);
      return {
        modelKey: `model-${index + 1}`,
        modelIndex: entry.modelIndex,
        displayRank: index + 1,
        displayLabel: String(index + 1),
        structureFormat: entry.format,
        structurePath: relativeStoragePath(setStorageDir, storedStructurePath),
        summaryConfidencesPath: relativeStoragePath(setStorageDir, storedSummaryPath),
        fullDataPath: relativeStoragePath(setStorageDir, storedFullDataPath),
        metadata: {
          summaryConfidences: summary.raw,
          fullDataKeys: Object.keys(fullData.raw)
        },
        rankingScore: summary.rankingScore,
        ptm: summary.ptm,
        iptm: summary.iptm,
        meanPlddt: fullData.meanPlddt,
        meanPae: fullData.meanPae,
        fractionDisordered: summary.fractionDisordered,
        hasClash: summary.hasClash,
        numRecycles: summary.numRecycles
      } satisfies CuratedInteractionParsedModel;
    });

  const manifestPath = path.join(setStorageDir, "manifest.json");
  const manifest = {
    sourceName: resolvedSourceName,
    jobName: jobMetadata.jobName,
    chainCount: jobMetadata.chainCount,
    sequenceCount: jobMetadata.sequenceCount,
    metadata: {
      jobRequest: jobMetadata.raw
    },
    models: parsedModels
  };
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2));

  return {
    sourceName: resolvedSourceName,
    storageDir: setStorageDir,
    jobRequestPath: relativeStoragePath(setStorageDir, storedJobRequestPath),
    manifestPath: relativeStoragePath(setStorageDir, manifestPath),
    jobName: jobMetadata.jobName,
    chainCount: jobMetadata.chainCount,
    sequenceCount: jobMetadata.sequenceCount,
    metadata: {
      jobRequest: jobMetadata.raw
    },
    models: parsedModels
  };
}

export async function parseCuratedInteractionUpload(options: {
  uploadDir: string;
  sourceType: CuratedInteractionUploadSourceType;
  files: CuratedInteractionUploadedFile[];
}) {
  const curatedRoot = path.join(options.uploadDir, "curated-interactions");
  ensureDir(curatedRoot);
  let stagedRoot: string | null = null;
  try {
    const staged =
      options.sourceType === "zip" ? stageZipUpload(options.files) : stageFolderUpload(options.files);
    stagedRoot = staged.extractedRoot;
    return parseStrictAf3Folder(staged.extractedRoot, curatedRoot, staged.sourceName);
  } finally {
    if (stagedRoot && fs.existsSync(stagedRoot)) {
      fs.rmSync(stagedRoot, { recursive: true, force: true });
    }
  }
}

export function readCuratedInteractionFullData(storageDir: string, relativeFullDataPath: string) {
  const fullPath = path.join(storageDir, relativeFullDataPath);
  return readJsonFile(fullPath);
}

function clamp(value: number, min: number, max: number) {
  return Math.min(max, Math.max(min, value));
}

type RgbStop = {
  at: number;
  color: [number, number, number];
};

const paeColorStops: RgbStop[] = [
  { at: 0, color: [34, 86, 196] },
  { at: 0.12, color: [107, 168, 229] },
  { at: 0.22, color: [240, 246, 255] },
  { at: 0.32, color: [255, 255, 255] },
  { at: 1, color: [220, 77, 68] }
];

const PAE_COLOR_SCALE_MAX = 32;

function paeColor(value: number, maxValue: number) {
  const ratio = clamp(maxValue > 0 ? value / maxValue : 0, 0, 1);
  const upperIndex = paeColorStops.findIndex((stop) => ratio <= stop.at);
  if (upperIndex <= 0) {
    const [red, green, blue] = paeColorStops[0]?.color ?? [22, 64, 166];
    return `rgb(${red},${green},${blue})`;
  }
  if (upperIndex === -1) {
    const [red, green, blue] = paeColorStops[paeColorStops.length - 1]?.color ?? [246, 248, 255];
    return `rgb(${red},${green},${blue})`;
  }
  const lower = paeColorStops[upperIndex - 1];
  const upper = paeColorStops[upperIndex];
  const span = Math.max(upper.at - lower.at, Number.EPSILON);
  const t = clamp((ratio - lower.at) / span, 0, 1);
  const red = Math.round(lower.color[0] + (upper.color[0] - lower.color[0]) * t);
  const green = Math.round(lower.color[1] + (upper.color[1] - lower.color[1]) * t);
  const blue = Math.round(lower.color[2] + (upper.color[2] - lower.color[2]) * t);
  return `rgb(${red},${green},${blue})`;
}

export function buildPaeSvgFromFullData(fullData: Record<string, unknown>, size = 200) {
  const pae = Array.isArray(fullData.pae) ? fullData.pae : [];
  if (pae.length === 0) {
    return null;
  }
  const sampledRows = Math.min(size, pae.length);
  const step = Math.max(1, Math.ceil(pae.length / sampledRows));
  const cells: string[] = [];
  const pixelSize = size / sampledRows;
  let sampledRowIndex = 0;
  for (let rowIndex = 0; rowIndex < pae.length; rowIndex += step) {
    const row = pae[rowIndex];
    if (!Array.isArray(row)) continue;
    let sampledColumnIndex = 0;
    for (let columnIndex = 0; columnIndex < row.length; columnIndex += step) {
      const numeric = asFiniteNumber(row[columnIndex]) ?? 0;
      cells.push(
        `<rect x="${(sampledColumnIndex * pixelSize).toFixed(2)}" y="${(sampledRowIndex * pixelSize).toFixed(2)}" width="${pixelSize.toFixed(2)}" height="${pixelSize.toFixed(2)}" fill="${paeColor(numeric, PAE_COLOR_SCALE_MAX)}" />`
      );
      sampledColumnIndex += 1;
      if (sampledColumnIndex >= sampledRows) break;
    }
    sampledRowIndex += 1;
    if (sampledRowIndex >= sampledRows) break;
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}">
  <rect width="${size}" height="${size}" fill="white" />
  ${cells.join("")}
</svg>`;
}
