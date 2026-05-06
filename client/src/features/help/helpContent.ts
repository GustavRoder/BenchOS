import type { User } from "../../types";

export type HelpSection = {
  id: string;
  shortTitle: string;
  title: string;
  summary: string;
  bullets: string[];
  tips: string[];
};

const generalSections: HelpSection[] = [
  {
    id: "getting-started",
    shortTitle: "Start",
    title: "Getting started",
    summary: "BenchOS is organized around workspaces for notes, inventory, scheduling, and analysis support.",
    bullets: [
      "Use the left rail to switch between Notebook, Registry, Storage, Cryo Tracker, Calendar, Universe, Chat, Skills, and Settings.",
      "Most pages keep their own context sidebar, so you can move between records without losing your current workspace.",
      "The account menu in the lower rail opens password, help, feedback, and sign-out actions."
    ],
    tips: [
      "Use the bottom account button for quick access to Help, Feedback, and password changes without leaving your current flow.",
      "BenchOS keeps your current workspace state as you move between views, so use the rail freely instead of reopening items from scratch."
    ]
  },
  {
    id: "notebook",
    shortTitle: "Notebook",
    title: "Notebook",
    summary: "Notebook is for day-to-day experiment notes, project folders, and linked outputs.",
    bullets: [
      "Create entries from the top bar and organize them with folders, tags, and project paths.",
      "Use registry links inside an entry to document which plasmids, proteins, primers, or samples were used or produced.",
      "Share entries when collaborators need read or write access."
    ],
    tips: [
      "Use breadcrumbs at the top of Notebook entries to jump back up the project path quickly.",
      "Registry links are the fastest way to connect experimental notes to physical assets and later find provenance."
    ]
  },
  {
    id: "registry",
    shortTitle: "Registry",
    title: "Registry",
    summary: "Registry stores lab assets such as plasmids, protein preps, primers, cryo grids, papers, and more.",
    bullets: [
      "Use filters and search to narrow large collections quickly.",
      "Upload attachments directly to records, including plasmid maps and other supporting files.",
      "Open linked notebook entries from a registry item to move between inventory and experimental history."
    ],
    tips: [
      "Use the kind tabs and text search together when you know both the asset type and part of the name.",
      "Attachment-heavy records are easier to review from Registry first, then open into Universe or Notebook when you need more context."
    ]
  },
  {
    id: "universe",
    shortTitle: "Universe",
    title: "Universe",
    summary: "Universe focuses on protein-centric views such as domain architecture, constructs, and related entries.",
    bullets: [
      "Open a protein preparation to inspect domains, tracks, constructs, and aligned plasmid context.",
      "Use Related Entries to connect matching plasmids and inspect plasmid maps in the SeqViz popup.",
      "Edit UniProt-linked metadata and architecture annotations from the protein-focused view."
    ],
    tips: [
      "Click related plasmid entries to preview the map inline before deciding whether to open the full registry record.",
      "Use Universe when the question is protein-centric rather than asset-centric; it is the fastest way to compare architecture and constructs."
    ]
  },
  {
    id: "planning",
    shortTitle: "Calendars",
    title: "Calendars and planning",
    summary: "Lab Calendar and Equipment Calendar track experiments, timelines, and shared instruments.",
    bullets: [
      "Use Lab Calendar for experiment schedules and linked notebook work.",
      "Use Equipment Calendar to manage shared bookings and availability windows.",
      "Calendar items can connect back to notebook entries so planning and execution stay linked."
    ],
    tips: [
      "Create the linked notebook entry early so the calendar item and execution notes stay connected from the start.",
      "Use Equipment Calendar for shared resource conflicts and Lab Calendar for the experimental story around those bookings."
    ]
  },
  {
    id: "storage-cryo",
    shortTitle: "Storage",
    title: "Storage and Cryo Tracker",
    summary: "These views track physical location for freezer inventory and cryo EM materials.",
    bullets: [
      "Storage maps freezers, racks, drawers, and assignments for registry items.",
      "Cryo Tracker follows grids, boxes, transfers, and collection runs across preparation and microscope workflows.",
      "Both views update registry-linked metadata so location and history stay synchronized."
    ],
    tips: [
      "Use Storage when the question is 'where is it now?' and Cryo Tracker when the question is 'what happened to this grid over time?'.",
      "Because both tools are registry-linked, updating the physical location once prevents duplicate record keeping elsewhere."
    ]
  },
  {
    id: "chat-skills",
    shortTitle: "Chat",
    title: "Chat and Skills",
    summary: "BenchOS chat can help with workflow questions and attached workspace context, while Skills manage reusable assistant capabilities.",
    bullets: [
      "Use pop-up chat or the full Chat page to ask BenchOS about records, workflows, or next steps.",
      "Attached files and selected records can provide context to the assistant.",
      "Skills are where BenchOS capabilities and shared prompts can be inspected or managed."
    ],
    tips: [
      "Use pop-up chat for quick context-aware questions and the full Chat page for longer task threads.",
      "If a chat suggestion button appears, it should now reflect a concrete next action rather than a generic yes/no prompt."
    ]
  },
  {
    id: "settings-account",
    shortTitle: "Settings",
    title: "Settings and account",
    summary: "Settings covers account actions, display preferences, and selected data-management tools.",
    bullets: [
      "Change your password from Settings or directly from the account menu.",
      "Theme, sidebar, navigation, and date preferences are controlled there.",
      "Use feedback if something is confusing, broken, or missing."
    ],
    tips: [
      "If the interface feels cramped or too wide, adjust sidebar behavior and navigation position in Settings.",
      "The account menu is the fastest route to Help, Feedback, and password changes."
    ]
  }
];

const adminSections: HelpSection[] = [
  {
    id: "admin-users",
    shortTitle: "Admin users",
    title: "Admin: users and access",
    summary: "Admin tools let you manage signup requests, user roles, and removals.",
    bullets: [
      "Review pending signup requests and approve or deny them from Settings.",
      "Assign or remove user roles directly in the user-management panel.",
      "Use Invite signup to pre-stage a signup request with initial roles for a new lab member."
    ],
    tips: [
      "Use role changes sparingly and verify the current user marker before removing anyone from the system.",
      "Invite signup is useful when you know access should be granted but want the user to complete the login flow themselves."
    ]
  },
  {
    id: "admin-ops",
    shortTitle: "Admin ops",
    title: "Admin: operations and integrations",
    summary: "Admins can use operational utilities for API access, password delivery checks, and import/export workflows.",
    bullets: [
      "Create scoped API keys for CLI or integration use.",
      "Send a password reset test email to verify BenchOS email delivery without changing any real password.",
      "Use data-handling tools to import content, export registry CSV, and generate handoff summaries."
    ],
    tips: [
      "Use the password reset test before debugging user reset issues so you can separate email delivery problems from account problems.",
      "Prefer scoped API keys over broad credentials so integrations only get the access they actually need."
    ]
  }
];

export function getHelpSectionsForUser(user: User) {
  return user.role === "admin" ? [...generalSections, ...adminSections] : generalSections;
}
