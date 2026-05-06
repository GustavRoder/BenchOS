import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const moduleDir = path.dirname(fileURLToPath(import.meta.url));

export const serverRootDir = path.resolve(moduleDir, "..");
export const projectRootDir = path.resolve(serverRootDir, "..");

export function expandHomePath(value: string) {
  const trimmed = value.trim();
  if (!trimmed.startsWith("~")) return trimmed;
  if (trimmed === "~") return os.homedir();
  if (trimmed.startsWith("~/")) {
    return path.join(os.homedir(), trimmed.slice(2));
  }
  return trimmed;
}

export function resolveRuntimePath(value: string, baseDir = process.cwd()) {
  const expanded = expandHomePath(value);
  if (!expanded) return expanded;
  return path.isAbsolute(expanded) ? expanded : path.resolve(baseDir, expanded);
}

function loadEnvFileIntoProcess(filePath: string) {
  if (!fs.existsSync(filePath)) return false;
  const content = fs.readFileSync(filePath, "utf-8");
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || !trimmed.includes("=")) continue;
    const [key, ...rest] = trimmed.split("=");
    const rawValue = rest.join("=");
    if (!key) continue;
    if (process.env[key] !== undefined) continue;
    process.env[key] = rawValue.trim().replace(/^['"]|['"]$/g, "");
  }
  return true;
}

export function loadConfiguredEnvFile() {
  const explicitEnvFile = process.env.LABBOOK_ENV_FILE?.trim();
  if (explicitEnvFile) {
    const resolved = resolveRuntimePath(explicitEnvFile);
    if (!resolved || !loadEnvFileIntoProcess(resolved)) {
      throw new Error(`LABBOOK_ENV_FILE points to a missing file: ${resolved || explicitEnvFile}`);
    }
    return resolved;
  }
  const defaultEnvPath = path.join(process.cwd(), ".env");
  loadEnvFileIntoProcess(defaultEnvPath);
  return fs.existsSync(defaultEnvPath) ? defaultEnvPath : null;
}

export const loadedEnvFilePath = loadConfiguredEnvFile();

const configuredDataDir = process.env.LABBOOK_DATA_DIR?.trim() || "";
export const resolvedDataDir = configuredDataDir
  ? resolveRuntimePath(configuredDataDir)
  : path.join(serverRootDir, "data");

const configuredUploadsDir = process.env.LABBOOK_UPLOADS_DIR?.trim() || "";
export const resolvedUploadsDir = configuredUploadsDir
  ? resolveRuntimePath(configuredUploadsDir)
  : path.join(resolvedDataDir, "uploads");

const configuredDbPath = process.env.LABBOOK_DB_PATH?.trim() || "";
export const resolvedDbPath = configuredDbPath
  ? resolveRuntimePath(configuredDbPath)
  : path.join(resolvedDataDir, "labbook.db");
