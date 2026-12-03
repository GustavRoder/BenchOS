import type { ComponentType } from "react";
import { Archive, BookOpen, Calendar, CalendarClock, CircleHelp, Database, Dna, Globe, MessageCircle, PenTool, Settings, Snowflake, Wrench } from "lucide-react";
import type { DashboardView } from "./components/DashboardNav";

export type ClientProfileHomeShortcut = {
  id: Exclude<DashboardView, "home">;
  label: string;
  detail: string;
};

export type ClientProfileHomeChangelogItem = {
  date: string;
  title: string;
  detail: string;
  bullets?: string[];
};

export type ClientProfile = {
  meta: {
    id: string;
    displayName: string;
  };
  branding: {
    productName: string;
    appName: string;
    organizationName: string;
    footerText?: string | null;
    marketingUrl?: string | null;
  };
  notebook: {
    rootFolderName: string;
    templatesFolderName: string;
    sharedTemplatesFolderName: string;
    defaultUnfiledRoot?: string | null;
  };
  ui: {
    homeShortcuts: ClientProfileHomeShortcut[];
    homeChangelog: ClientProfileHomeChangelogItem[];
    externalLinks?: {
      marketingSite?: string | null;
      docsSite?: string | null;
    };
  };
  registry: {
    kinds: Array<{
      key: string;
      label: string;
      enabled: boolean;
    }>;
    namingHints: {
      plasmidExample?: string | null;
      primerExample?: string | null;
    };
  };
  agent: {
    displayName: string;
  };
};

export const DEFAULT_PRODUCT_BRANDING: Omit<ClientProfile["branding"], "organizationName"> = {
  productName: "BenchOS",
  appName: "LabBook",
  footerText: "A BenchOS Lab Software",
  marketingUrl: "http://benchos.ai"
};

export const DEFAULT_HOME_SHORTCUTS: ClientProfile["ui"]["homeShortcuts"] = [
  { id: "notebook", label: "Lab Book", detail: "Daily notes and experiments" },
  { id: "sequence", label: "Sequence", detail: "Sequence maps, drafts, and primer design" },
  { id: "registry", label: "Registry", detail: "Assets and materials" },
  { id: "storage", label: "Storage", detail: "-80 freezer racks, drawers, and ownership" },
  { id: "cryo", label: "Cryo Tracker", detail: "Grids, boxes, and microscope staging" },
  { id: "calendar", label: "Lab Calendar", detail: "Schedules and timelines" },
  { id: "equipment-calendar", label: "Equipment Calendar", detail: "Shared booking" },
  { id: "universe", label: "The Universe", detail: "Domains and construct maps" },
  { id: "tools", label: "Tools", detail: "Interactive scientific apps and utilities" },
  { id: "chat", label: "Chat", detail: "Ask BenchOS" },
  { id: "skills", label: "Skills", detail: "Private drafts and shared BenchOS skills" },
  { id: "settings", label: "Settings", detail: "Account and preferences" }
];

export const DEFAULT_HOME_CHANGELOG: ClientProfile["ui"]["homeChangelog"] = [
  {
    date: "2026-02-23",
    title: "Registry attachments filter and SeqViz sync",
    detail: "Added attachments-only filtering with improved live plasmid map updates."
  },
  {
    date: "2026-02-18",
    title: "Linear hierarchy and split registry view",
    detail: "Introduced validated parent-child hierarchy plus table and hierarchy side-by-side."
  },
  {
    date: "2026-02-16",
    title: "Calendar and Universe as first-class views",
    detail: "Navigation now includes dedicated Calendar and Universe pages with upgraded UI."
  },
  {
    date: "2026-02-16",
    title: "Entry filters and UniProt metadata save",
    detail: "Expanded entry filtering controls and persisted UniProt IDs in registry metadata."
  },
  {
    date: "2026-02-16",
    title: "Template editor-first workflow",
    detail: "Reworked protocol templates around direct in-place editing and sidebar organization."
  }
];

export const DEFAULT_CLIENT_PROFILE: ClientProfile = {
  meta: {
    id: "default",
    displayName: "Your Lab"
  },
  branding: {
    ...DEFAULT_PRODUCT_BRANDING,
    organizationName: "Your Lab"
  },
  notebook: {
    rootFolderName: "Your Lab",
    templatesFolderName: "Templates",
    sharedTemplatesFolderName: "Shared",
    defaultUnfiledRoot: "Your Lab"
  },
  ui: {
    homeShortcuts: DEFAULT_HOME_SHORTCUTS,
    homeChangelog: DEFAULT_HOME_CHANGELOG,
    externalLinks: {
      marketingSite: "http://benchos.ai"
    }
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
    namingHints: {
      plasmidExample: "pLF0001",
      primerExample: "LF0001"
    }
  },
  agent: {
    displayName: "BenchOS Agent"
  }
};

type HomeShortcutIcon = ComponentType<{
  size?: number | string;
  strokeWidth?: number | string;
  className?: string;
}>;

const HOME_SHORTCUT_ICONS: Record<ClientProfileHomeShortcut["id"], HomeShortcutIcon> = {
  notebook: BookOpen,
  sequence: Dna,
  registry: Database,
  storage: Archive,
  cryo: Snowflake,
  templates: BookOpen,
  calendar: Calendar,
  "equipment-calendar": CalendarClock,
  universe: Globe,
  tools: Wrench,
  chat: MessageCircle,
  skills: PenTool,
  help: CircleHelp,
  settings: Settings
};

export function buildHomeShortcutCards(profile: ClientProfile) {
  return profile.ui.homeShortcuts.map((shortcut) => ({
    ...shortcut,
    Icon: HOME_SHORTCUT_ICONS[shortcut.id]
  }));
}

export function getNotebookTemplatesRoot(profile: ClientProfile) {
  return `${profile.notebook.rootFolderName}/${profile.notebook.templatesFolderName}`;
}

export function getNotebookTemplatesSharedRoot(profile: ClientProfile) {
  return `${getNotebookTemplatesRoot(profile)}/${profile.notebook.sharedTemplatesFolderName}`;
}

export function getNotebookUnfiledFallback(profile: ClientProfile) {
  return profile.notebook.defaultUnfiledRoot ?? profile.notebook.rootFolderName;
}

export function getMarketingSiteUrl(profile: ClientProfile) {
  return profile.ui.externalLinks?.marketingSite ?? profile.branding.marketingUrl ?? null;
}

export function getMarketingSiteLabel(profile: ClientProfile) {
  const url = getMarketingSiteUrl(profile);
  if (!url) return null;
  try {
    return new URL(url).host.replace(/^www\./i, "");
  } catch {
    return url;
  }
}
