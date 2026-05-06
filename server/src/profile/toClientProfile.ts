import {
  DEFAULT_AGENT_DISPLAY_NAME,
  DEFAULT_EXTERNAL_LINKS,
  DEFAULT_HOME_CHANGELOG,
  DEFAULT_HOME_SHORTCUTS,
  DEFAULT_PRODUCT_BRANDING
} from "./defaults.js";
import { clientProfileSchema, type ClientProfile, type LabProfile } from "./schema.js";

export function toClientProfile(profile: LabProfile): ClientProfile {
  return clientProfileSchema.parse({
    meta: {
      id: profile.meta.id,
      displayName: profile.branding.organizationName
    },
    branding: {
      ...DEFAULT_PRODUCT_BRANDING,
      organizationName: profile.branding.organizationName,
    },
    notebook: {
      rootFolderName: profile.notebook.rootFolderName,
      templatesFolderName: profile.notebook.templatesFolderName,
      sharedTemplatesFolderName: profile.notebook.sharedTemplatesFolderName,
      defaultUnfiledRoot: profile.notebook.defaultUnfiledRoot ?? null
    },
    ui: {
      homeShortcuts: DEFAULT_HOME_SHORTCUTS,
      homeChangelog: DEFAULT_HOME_CHANGELOG,
      externalLinks: DEFAULT_EXTERNAL_LINKS
    },
    registry: {
      kinds: profile.registry.kinds.map((kind) => ({
        key: kind.key,
        label: kind.label,
        enabled: kind.enabled
      })),
      namingHints: {
        plasmidExample: profile.registry.naming.plasmid?.example ?? null,
        primerExample: profile.registry.naming.primer?.example ?? null
      }
    },
    agent: {
      displayName: DEFAULT_AGENT_DISPLAY_NAME
    }
  });
}
