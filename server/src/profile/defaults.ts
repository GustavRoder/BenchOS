import type { ClientProfile } from "./schema.js";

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

export const DEFAULT_EXTERNAL_LINKS: NonNullable<ClientProfile["ui"]["externalLinks"]> = {
  marketingSite: "http://benchos.ai"
};

export const DEFAULT_AGENT_DISPLAY_NAME = "BenchOS Agent";
