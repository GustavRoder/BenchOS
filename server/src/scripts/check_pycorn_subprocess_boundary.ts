import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(scriptDir, "../..");
const repoRoot = path.resolve(serverDir, "..");

const allowedExtensions = new Set([".py", ".ts", ".tsx", ".js", ".mjs", ".cjs"]);
const ignoredDirs = new Set([
  ".git",
  "node_modules",
  "dist",
  "__pycache__",
  ".daily-backups",
  "data"
]);

const importPatterns: RegExp[] = [
  /\bimport\s+pycorn\b/,
  /\bfrom\s+pycorn\b/,
  /\bimportlib\.import_module\(\s*["']pycorn["']\s*\)/,
  /\b__import__\(\s*["']pycorn["']\s*\)/
];

type Violation = {
  filePath: string;
  lineNumber: number;
  lineText: string;
};

function walk(dirPath: string, acc: string[]) {
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  for (const entry of entries) {
    if (ignoredDirs.has(entry.name)) continue;
    const absPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      walk(absPath, acc);
      continue;
    }
    if (!entry.isFile()) continue;
    if (!allowedExtensions.has(path.extname(entry.name))) continue;
    acc.push(absPath);
  }
}

function findViolations(filePath: string): Violation[] {
  const content = fs.readFileSync(filePath, "utf-8");
  const lines = content.split(/\r?\n/);
  const violations: Violation[] = [];
  lines.forEach((line, index) => {
    if (!importPatterns.some((pattern) => pattern.test(line))) return;
    violations.push({
      filePath,
      lineNumber: index + 1,
      lineText: line.trim()
    });
  });
  return violations;
}

const files: string[] = [];
walk(repoRoot, files);

const violations = files.flatMap(findViolations);

if (violations.length > 0) {
  console.error("PyCORN subprocess boundary violated. BenchOS must invoke the PyCORN CLI, not import the library.");
  for (const violation of violations) {
    console.error(`${path.relative(repoRoot, violation.filePath)}:${violation.lineNumber} ${violation.lineText}`);
  }
  process.exit(1);
}

console.log("PyCORN subprocess boundary check passed.");
