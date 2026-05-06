import { getLabProfile } from "./loadProfile.js";
import { toClientProfile } from "./toClientProfile.js";
import type { ClientProfile, LabProfile } from "./schema.js";

export type { ClientProfile, LabProfile } from "./schema.js";
export { clientProfileSchema, labProfileSchema, profileDashboardViewSchema } from "./schema.js";
export { defaultProfile } from "./defaultProfile.js";
export { getLabProfile, loadLabProfile, parseLabProfile, resetLabProfileCache } from "./loadProfile.js";
export { toClientProfile } from "./toClientProfile.js";

export function getClientProfile(): ClientProfile {
  return toClientProfile(getLabProfile());
}

export function getNotebookRootPath(profile: LabProfile = getLabProfile()) {
  return profile.notebook.rootFolderName;
}

export function getNotebookTemplatesPath(profile: LabProfile = getLabProfile()) {
  return `${profile.notebook.rootFolderName}/${profile.notebook.templatesFolderName}`;
}

export function getNotebookTemplatesSharedPath(profile: LabProfile = getLabProfile()) {
  return `${getNotebookTemplatesPath(profile)}/${profile.notebook.sharedTemplatesFolderName}`;
}

export function getNotebookLegacyTemplateAliases(profile: LabProfile = getLabProfile()) {
  return profile.notebook.legacyTemplateRootAliases ?? [];
}
  