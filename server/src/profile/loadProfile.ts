import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defaultProfile } from "./defaultProfile.js";
import { labProfileSchema, type LabProfile } from "./schema.js";
import { resolveRuntimePath } from "../runtimeConfig.js";

const BUILT_IN_PROFILES: Record<string, LabProfile> = {
  default: defaultProfile
};

const profileModuleDir = path.dirname(fileURLToPath(import.meta.url));
const serverRootDir = path.resolve(profileModuleDir, "..", "..");
const defaultProfilesDir = path.join(serverRootDir, "profiles");

let cachedProfile: LabProfile | null = null;

export function parseLabProfile(input: unknown): LabProfile {
  return labProfileSchema.parse(input);
}

function parseLabProfileFile(filePath: string) {
  const raw = fs.readFileSync(filePath, "utf-8");
  return parseLabProfile(JSON.parse(raw));
}

function resolveExplicitProfileFile(filePath: string) {
  return resolveRuntimePath(filePath);
}

function resolveProfileFileById(profileId: string) {
  const profilesDir = process.env.LABBOOK_PROFILES_DIR?.trim()
    ? resolveRuntimePath(process.env.LABBOOK_PROFILES_DIR.trim())
    : defaultProfilesDir;
  return path.join(profilesDir, `${profileId}.json`);
}

export function loadLabProfile(profileId = process.env.LABBOOK_PROFILE?.trim() || "default"): LabProfile {
  const explicitProfileFile = process.env.LABBOOK_PROFILE_FILE?.trim();
  if (explicitProfileFile) {
    const resolved = resolveExplicitProfileFile(explicitProfileFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Lab profile file not found: ${resolved}`);
    }
    return parseLabProfileFile(resolved);
  }

  const builtInProfile = BUILT_IN_PROFILES[profileId];
  if (builtInProfile) {
    return parseLabProfile(builtInProfile);
  }

  const fileProfilePath = resolveProfileFileById(profileId);
  if (fs.existsSync(fileProfilePath)) {
    return parseLabProfileFile(fileProfilePath);
  }

  const known = Object.keys(BUILT_IN_PROFILES).sort().join(", ");
  throw new Error(
    `Unknown lab profile "${profileId}". Known built-ins: ${known}. Checked file path: ${fileProfilePath}`
  );
}

export function getLabProfile(): LabProfile {
  if (!cachedProfile) {
    cachedProfile = loadLabProfile();
  }
  return cachedProfile;
}

export function resetLabProfileCache() {
  cachedProfile = null;
}
  