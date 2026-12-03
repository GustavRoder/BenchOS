import type { LabProfile } from "./schema.js";

export const defaultProfile: LabProfile = {
  meta: {
    id: "default",
    version: "1"
  },
  branding: {
    organizationName: "BenchOS"
  },
  notebook: {
    rootFolderName: "BenchOS",
    templatesFolderName: "Templates",
    sharedTemplatesFolderName: "Shared",
    legacyTemplateRootAliases: ["BenchOS Templates"],
    defaultUnfiledRoot: "BenchOS"
  },
  auth: {
    seedAdmin: {
      enabled: true,
      name: "BenchOS Admin",
      email: "admin@benchos.local",
      nameEnvVar: "ADMIN_NAME",
      emailEnvVar: "ADMIN_EMAIL",
      passwordEnvVar: "ADMIN_PASSWORD",
      defaultPassword: null
    },
    signupRequestNotificationEmails: [],
    passwordResetFromEmail: null,
    passwordResetSubject: "BenchOS temporary password",
    signupApprovalSubject: "Your BenchOS account is ready",
    signupDenialSubject: "BenchOS access request update"
  },
  registry: {
    kinds: [
      { key: "protein", label: "Protein", enabled: true },
      { key: "primers", label: "Primers", enabled: true },
      { key: "plasmid", label: "Plasmid", enabled: true },
      { key: "expression", label: "Expression", enabled: true },
      { key: "protein_preparation", label: "Protein preparation", enabled: true },
      { key: "cryo_em_grid", label: "Cryo-EM Grid", enabled: true },
      { key: "papers", label: "Papers", enabled: true },
      { key: "cell_line", label: "Cell line", enabled: true },
      { key: "instrument", label: "Instrument", enabled: true }
    ],
    naming: {
      plasmid: {
        kindLabel: "Plasmid",
        metadataKey: "plasmidId",
        pattern: "^p[A-Z]{2,4}\\\\d{4}$",
        example: "pAB0001",
        generation: {
          mode: "sequence",
          prefix: "p",
          source: "userInitials",
          digits: 4,
          enforceCurrentUserInitials: true
        }
      },
      primer: {
        kindLabel: "Primers",
        metadataKey: "primerId",
        pattern: "^[A-Z]{2,4}\\\\d{4}$",
        example: "AB0001",
        generation: {
          mode: "sequence",
          prefix: "",
          source: "userInitials",
          digits: 4,
          enforceCurrentUserInitials: true
        }
      }
    }
  },
  agent: {
    builtInSharedSkills: [
      {
        name: "benchos-standard",
        description: "Standard BenchOS workflow: workspace management, memory persistence, and BenchOS API execution via benchos-cli.",
        relativePath: "benchos-standard",
        source: "builtin:server/agent_runtime/skills/benchos-standard",
        version: "1",
        required: true
      },
      {
        name: "benchos-cli",
        description: "BenchOS CLI command reference and workflow patterns for workspace, memory, API, and skill-management operations.",
        relativePath: "benchos-cli",
        source: "builtin:server/agent_runtime/skills/benchos-cli",
        version: "1",
        required: true
      }
    ],
    defaultCapabilityPacks: ["bash-basic", "node-basic", "python-basic"]
  }
};
  