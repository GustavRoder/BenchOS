#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const allowedEmailDomains = new Set(["example.invalid", "example.org", "example.com", "benchos.local", "localhost"]);
const bannedTerms = [
  ["far", "nung"].join(""),
  ["har", "vard"].join(""),
  ["h", "ms."].join(""),
  ["benchos.", "med"].join(""),
  ["python", "anywhere"].join(""),
  ["luc", "as"].join(""),
  ["BenchOS", "_private_repo"].join("")
];
const bannedPathParts = [
  ".DS_Store",
  ".git",
  ".daily-backups",
  "node_modules",
  "dist",
  "logs",
  "data",
  "playwright-report",
  "test-results"
];
const secretPatterns = [
  new RegExp(["sk", "-[A-Za-z0-9_-]{16,}"].join("")),
  new RegExp(["xox", "[baprs]-[A-Za-z0-9-]{12,}"].join("")),
  new RegExp(["xapp", "-[A-Za-z0-9-]{12,}"].join("")),
  new RegExp(["vercel", "_blob[_A-Za-z0-9-]{8,}"].join(""), "i"),
  new RegExp(["BLOB", "_READ_WRITE_TOKEN=\\S+"].join("")),
  new RegExp(["OPENAI", "_API_KEY=sk-"].join("")),
  new RegExp(["JWT", "_SECRET=(?!$|<)[^\\n]+"].join(""))
];

const problems = [];
function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    const rel = path.relative(root, full);
    const parts = rel.split(path.sep);
    if (parts.some((part) => bannedPathParts.includes(part))) {
      problems.push(`forbidden path present: ${rel}`);
      continue;
    }
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!entry.isFile()) continue;
    if (/\.(db|sqlite|sqlite3|db-shm|db-wal|log|pid|pyc)$/i.test(entry.name)) {
      problems.push(`forbidden generated/runtime file: ${rel}`);
      continue;
    }
    const ext = path.extname(entry.name).toLowerCase();
    if (![".cjs", ".conf", ".css", ".csv", ".go", ".html", ".js", ".json", ".md", ".mjs", ".py", ".sh", ".svg", ".ts", ".tsx", ".txt", ".yml", ".yaml", ".example"].includes(ext) && !entry.name.includes(".env")) {
      return;
    }
    const text = fs.readFileSync(full, "utf-8");
    const lower = text.toLowerCase();
    for (const term of bannedTerms) {
      if (rel === "README.md" && ["farnung", "lucas"].includes(term.toLowerCase())) continue;
      if (lower.includes(term.toLowerCase())) problems.push(`banned private term "${term}" in ${rel}`);
    }
    for (const pattern of secretPatterns) {
      if (pattern.test(text)) problems.push(`secret-like pattern ${pattern} in ${rel}`);
    }
    const emails = text.match(/[A-Z0-9._%+-]+@([A-Z0-9.-]+\.[A-Z]{2,}|localhost)/gi) ?? [];
    for (const email of emails) {
      const domain = email.split("@").pop().toLowerCase();
      if (!allowedEmailDomains.has(domain)) problems.push(`non-placeholder email "${email}" in ${rel}`);
    }
  }
}

walk(root);
if (problems.length) {
  console.error("Public release audit failed:");
  for (const problem of problems) console.error(`- ${problem}`);
  process.exit(1);
}
console.log("Public release audit passed.");
  
