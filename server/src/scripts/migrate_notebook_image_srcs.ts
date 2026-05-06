import { getDb } from "../db.js";

const IMG_SRC_PATTERN = /(<img\b[^>]*?\bsrc\s*=\s*)(["'])([^"']*)(\2)/gi;
const UPLOADS_PREFIX = "/uploads/";

type MigrationStats = {
  rowsScanned: number;
  rowsChanged: number;
};

function toCanonicalUploadsPath(src: string): string | null {
  const trimmed = src.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith(UPLOADS_PREFIX)) return trimmed;
  if (trimmed.startsWith("uploads/")) return `/${trimmed}`;

  try {
    const parsed = new URL(trimmed);
    if (!parsed.pathname.startsWith(UPLOADS_PREFIX)) return null;
    return `${parsed.pathname}${parsed.search}${parsed.hash}`;
  } catch {
    return null;
  }
}

function normalizeNotebookImageSrcForStorage(html: string): string {
  if (!html || html.indexOf("<img") === -1) return html;
  return html.replace(IMG_SRC_PATTERN, (full, prefix, quote, src) => {
    const next = toCanonicalUploadsPath(src);
    if (!next || next === src) return full;
    return `${prefix}${quote}${next}${quote}`;
  });
}

async function migrateTable(
  tableName: "entries" | "entry_versions",
  dryRun: boolean
): Promise<MigrationStats> {
  const db = await getDb();
  const rows = await db.all<{ id: number; content_html: string | null }[]>(
    `SELECT id, content_html FROM ${tableName}`
  );

  let rowsChanged = 0;
  for (const row of rows) {
    const html = row.content_html ?? "";
    const normalized = normalizeNotebookImageSrcForStorage(html);
    if (normalized === html) continue;
    rowsChanged += 1;
    if (!dryRun) {
      await db.run(`UPDATE ${tableName} SET content_html = ? WHERE id = ?`, normalized, row.id);
    }
  }

  return {
    rowsScanned: rows.length,
    rowsChanged
  };
}

async function run() {
  const dryRun = process.argv.includes("--dry-run");
  const startedAt = new Date().toISOString();
  const db = await getDb();

  if (!dryRun) {
    await db.exec("BEGIN");
  }

  try {
    const entries = await migrateTable("entries", dryRun);
    const versions = await migrateTable("entry_versions", dryRun);

    if (!dryRun) {
      await db.exec("COMMIT");
    }

    console.log(`[${startedAt}] Notebook image src migration ${dryRun ? "(dry run)" : "(applied)"}`);
    console.log(
      `entries: scanned=${entries.rowsScanned}, changed=${entries.rowsChanged}`
    );
    console.log(
      `entry_versions: scanned=${versions.rowsScanned}, changed=${versions.rowsChanged}`
    );
    console.log(`total changed=${entries.rowsChanged + versions.rowsChanged}`);
  } catch (error) {
    if (!dryRun) {
      await db.exec("ROLLBACK");
    }
    throw error;
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});

