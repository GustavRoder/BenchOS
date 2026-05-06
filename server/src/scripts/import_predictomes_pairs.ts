import fs from "node:fs/promises";
import path from "node:path";

import { getDb } from "../db.js";

type PredictomesImportRow = {
  uniprotA: string;
  uniprotB: string;
  score: number | null;
  sourceDataset: string | null;
  evidence: string | null;
  metadata: Record<string, unknown> | null;
};

type FlatRow = Record<string, unknown>;

function normalizeUniProt(value: unknown) {
  if (typeof value !== "string") return "";
  return value.trim().toUpperCase();
}

function canonicalizePair(left: string, right: string) {
  return left <= right ? [left, right] as const : [right, left] as const;
}

function coerceNumber(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function asObject(value: unknown) {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function pickFirstString(row: FlatRow, keys: string[]) {
  for (const key of keys) {
    const value = row[key];
    if (typeof value === "string" && value.trim()) {
      return value.trim();
    }
  }
  return "";
}

function pickFirstNumber(row: FlatRow, keys: string[]) {
  for (const key of keys) {
    const value = coerceNumber(row[key]);
    if (value != null) return value;
  }
  return null;
}

function splitDelimitedLine(line: string, delimiter: string) {
  const values: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "\"") {
      if (inQuotes && line[index + 1] === "\"") {
        current += "\"";
        index += 1;
        continue;
      }
      inQuotes = !inQuotes;
      continue;
    }
    if (char === delimiter && !inQuotes) {
      values.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  values.push(current);
  return values.map((value) => value.trim());
}

function parseDelimited(content: string, delimiter: string) {
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return [] as FlatRow[];
  const headers = splitDelimitedLine(lines[0], delimiter);
  return lines.slice(1).map((line) => {
    const values = splitDelimitedLine(line, delimiter);
    const row: FlatRow = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ?? "";
    });
    return row;
  });
}

function parseJsonRows(content: string) {
  const parsed = JSON.parse(content);
  if (Array.isArray(parsed)) {
    return parsed
      .map((item) => asObject(item))
      .filter((item): item is FlatRow => Boolean(item));
  }
  const object = asObject(parsed);
  if (!object) return [];
  for (const key of ["rows", "pairs", "data", "items"]) {
    if (Array.isArray(object[key])) {
      return (object[key] as unknown[])
        .map((item) => asObject(item))
        .filter((item): item is FlatRow => Boolean(item));
    }
  }
  return [];
}

function rowsFromContent(content: string, extension: string) {
  if (extension === ".json") return parseJsonRows(content);
  if (extension === ".tsv" || extension === ".txt") return parseDelimited(content, "\t");
  return parseDelimited(content, ",");
}

function normalizeImportRow(row: FlatRow, defaultDataset: string | null): PredictomesImportRow | null {
  const left = normalizeUniProt(
    pickFirstString(row, ["uniprot_a", "uniprotA", "protein_a", "proteinA", "partner_1", "partner1", "a", "from"])
  );
  const right = normalizeUniProt(
    pickFirstString(row, ["uniprot_b", "uniprotB", "protein_b", "proteinB", "partner_2", "partner2", "b", "to"])
  );
  if (!left || !right || left === right) return null;
  const [uniprotA, uniprotB] = canonicalizePair(left, right);
  const sourceDataset =
    pickFirstString(row, ["source_dataset", "sourceDataset", "dataset", "source"]) || defaultDataset || null;
  const evidence = pickFirstString(row, ["evidence", "evidence_type", "evidenceType"]) || null;
  const score = pickFirstNumber(row, ["score", "combined_score", "combinedScore", "weight", "probability"]);
  return {
    uniprotA,
    uniprotB,
    score,
    sourceDataset,
    evidence,
    metadata: row
  };
}

async function main() {
  const filePath = process.argv[2];
  if (!filePath) {
    throw new Error("Usage: tsx src/scripts/import_predictomes_pairs.ts <file> [dataset-name]");
  }

  const resolvedPath = path.resolve(filePath);
  const defaultDataset = process.argv[3]?.trim() || null;
  const extension = path.extname(resolvedPath).toLowerCase();
  const content = await fs.readFile(resolvedPath, "utf8");
  const rows = rowsFromContent(content, extension);
  const normalizedRows = rows
    .map((row) => normalizeImportRow(row, defaultDataset))
    .filter((row): row is PredictomesImportRow => Boolean(row));

  const db = await getDb();
  await db.exec("BEGIN");
  try {
    const statement = await db.prepare(
      `INSERT INTO predictomes_pairs (
        uniprot_a,
        uniprot_b,
        score,
        source_dataset,
        evidence,
        metadata_json
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(uniprot_a, uniprot_b) DO UPDATE SET
        score = excluded.score,
        source_dataset = excluded.source_dataset,
        evidence = excluded.evidence,
        metadata_json = excluded.metadata_json`
    );
    try {
      for (const row of normalizedRows) {
        await statement.run(
          row.uniprotA,
          row.uniprotB,
          row.score,
          row.sourceDataset,
          row.evidence,
          row.metadata ? JSON.stringify(row.metadata) : null
        );
      }
    } finally {
      await statement.finalize();
    }
    await db.exec("COMMIT");
  } catch (error) {
    await db.exec("ROLLBACK");
    throw error;
  }

  console.log(
    JSON.stringify(
      {
        ok: true,
        file: resolvedPath,
        importedRows: normalizedRows.length,
        skippedRows: rows.length - normalizedRows.length
      },
      null,
      2
    )
  );
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
