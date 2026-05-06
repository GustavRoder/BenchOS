import { z } from "zod";

export const profileDashboardViewSchema = z.enum([
  "notebook",
  "sequence",
  "registry",
  "storage",
  "cryo",
  "templates",
  "calendar",
  "equipment-calendar",
  "universe",
  "tools",
  "chat",
  "skills",
  "settings"
]);

export const registryIdRuleSchema = z.object({
  kindLabel: z.string().min(1),
  metadataKey: z.string().min(1),
  pattern: z.string().min(1),
  example: z.string().min(1),
  generation: z.object({
    mode: z.literal("sequence"),
    prefix: z.string(),
    source: z.enum(["userInitials", "fixed"]),
    fixedValue: z.string().min(1).optional(),
    digits: z.number().int().positive(),
    enforceCurrentUserInitials: z.boolean().optional()
  })
}).superRefine((value, ctx) => {
  if (value.generation.source === "fixed" && !value.generation.fixedValue?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      message: "Fixed generation rules must define generation.fixedValue.",
      path: ["generation", "fixedValue"]
    });
  }
});

export const secondaryRegistryIdRuleSchema = z.object({
  metadataKey: z.string().min(1),
  pattern: z.string().min(1),
  example: z.string().min(1),
  generation: z.object({
    mode: z.literal("sequence"),
    prefix: z.string(),
    source: z.literal("fixed"),
    fixedValue: z.string().min(1),
    digits: z.number().int().positive()
  })
});

const registryKindSchema = z.object({
  key: z.string().regex(/^[a-z0-9_]+$/),
  label: z.string().min(1),
  description: z.string().min(1).nullable().optional(),
  enabled: z.boolean()
});

const builtInSharedSkillSchema = z.object({
  name: z.string().regex(/^[a-z0-9-]+$/),
  description: z.string().min(1),
  relativePath: z.string().min(1),
  source: z.string().min(1),
  version: z.string().min(1),
  required: z.boolean().optional()
});

const homeShortcutSchema = z.object({
  id: profileDashboardViewSchema,
  label: z.string().min(1),
  detail: z.string().min(1)
});

const homeChangelogItemSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().min(1),
  detail: z.string().min(1)
});

function enforceUniqueBy<T>(
  entries: T[],
  select: (entry: T) => string,
  path: (index: number) => (string | number)[],
  ctx: z.RefinementCtx,
  message: string
) {
  const seen = new Map<string, number>();
  entries.forEach((entry, index) => {
    const key = select(entry);
    const previous = seen.get(key);
    if (previous !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message,
        path: path(index)
      });
      return;
    }
    seen.set(key, index);
  });
}

export const labProfileSchema = z.object({
  meta: z.object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    version: z.string().min(1),
    extends: z.string().min(1).nullable().optional()
  }),
  branding: z.object({
    organizationName: z.string().min(1)
  }),
  notebook: z.object({
    rootFolderName: z.string().min(1),
    templatesFolderName: z.string().min(1),
    sharedTemplatesFolderName: z.string().min(1),
    legacyTemplateRootAliases: z.array(z.string().min(1)).optional(),
    defaultUnfiledRoot: z.string().min(1).nullable().optional()
  }),
  auth: z.object({
    seedAdmin: z.object({
      enabled: z.boolean(),
      name: z.string().min(1),
      email: z.string().email(),
      nameEnvVar: z.string().min(1).nullable().optional(),
      emailEnvVar: z.string().min(1).nullable().optional(),
      passwordEnvVar: z.string().min(1).nullable().optional(),
      defaultPassword: z.string().min(1).nullable().optional()
    }),
    signupRequestNotificationEmails: z.array(z.string().email()).optional(),
    passwordResetFromEmail: z.string().email().nullable().optional(),
    passwordResetSubject: z.string().min(1).nullable().optional(),
    signupApprovalSubject: z.string().min(1).nullable().optional(),
    signupDenialSubject: z.string().min(1).nullable().optional()
  }),
  registry: z.object({
    kinds: z.array(registryKindSchema),
    naming: z.object({
      plasmid: registryIdRuleSchema.nullable().optional(),
      primer: registryIdRuleSchema.nullable().optional(),
      secondaryIds: z.array(secondaryRegistryIdRuleSchema).optional()
    })
  }),
  agent: z.object({
    builtInSharedSkills: z.array(builtInSharedSkillSchema),
    defaultCapabilityPacks: z.array(z.string().min(1)).optional(),
    webAllowlistDefaults: z.array(z.object({
      hostPattern: z.string().min(1),
      description: z.string().min(1)
    })).optional()
  })
}).superRefine((value, ctx) => {
  enforceUniqueBy(value.registry.kinds, (entry) => entry.key, (index) => ["registry", "kinds", index, "key"], ctx, "Registry kind keys must be unique.");
  enforceUniqueBy(
    value.agent.builtInSharedSkills,
    (entry) => entry.name,
    (index) => ["agent", "builtInSharedSkills", index, "name"],
    ctx,
    "Built-in shared skill names must be unique."
  );
});

export type LabProfile = z.infer<typeof labProfileSchema>;

export const clientProfileSchema = z.object({
  meta: z.object({
    id: z.string(),
    displayName: z.string()
  }),
  branding: z.object({
    productName: z.string(),
    appName: z.string(),
    organizationName: z.string(),
    footerText: z.string().nullable().optional(),
    marketingUrl: z.string().url().nullable().optional()
  }),
  notebook: z.object({
    rootFolderName: z.string(),
    templatesFolderName: z.string(),
    sharedTemplatesFolderName: z.string(),
    defaultUnfiledRoot: z.string().nullable().optional()
  }),
  ui: z.object({
    homeShortcuts: z.array(homeShortcutSchema),
    homeChangelog: z.array(homeChangelogItemSchema),
    externalLinks: z.object({
      marketingSite: z.string().url().nullable().optional(),
      docsSite: z.string().url().nullable().optional()
    }).optional()
  }),
  registry: z.object({
    kinds: z.array(z.object({
      key: z.string(),
      label: z.string(),
      enabled: z.boolean()
    })),
    namingHints: z.object({
      plasmidExample: z.string().nullable().optional(),
      primerExample: z.string().nullable().optional()
    })
  }),
  agent: z.object({
    displayName: z.string()
  })
});

export type ClientProfile = z.infer<typeof clientProfileSchema>;
