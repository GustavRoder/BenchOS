import path from "node:path";
import fs from "node:fs";
import sqlite3 from "sqlite3";
import { open, type Database } from "sqlite";
import bcrypt from "bcryptjs";
import { parseStoredChatMessageUi, sanitizeAssistantChatMessageUi } from "./chatUi.js";
import {
  getLabProfile,
  getNotebookLegacyTemplateAliases,
  getNotebookRootPath,
  getNotebookTemplatesPath,
  getNotebookTemplatesSharedPath
} from "./profile/index.js";
import { resolvedDbPath } from "./runtimeConfig.js";

const labProfile = getLabProfile();
const NOTEBOOK_ROOT_PATH = getNotebookRootPath(labProfile);
const NOTEBOOK_TEMPLATES_PATH = getNotebookTemplatesPath(labProfile);
const NOTEBOOK_TEMPLATES_SHARED_PATH = getNotebookTemplatesSharedPath(labProfile);
const LEGACY_NOTEBOOK_TEMPLATES_SEGMENTS = getNotebookLegacyTemplateAliases(labProfile);

const DEFAULT_CRYO_CONTAINERS = [
  {
    id: "dewar-1",
    name: "Dewar 1",
    type: "dewar",
    parentContainerId: null,
    slotPosition: null,
    locationLabel: "Lab (upstairs)",
    capacity: null,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 1
  },
  {
    id: "dewar-2",
    name: "Dewar 2",
    type: "dewar",
    parentContainerId: null,
    slotPosition: null,
    locationLabel: "Facility (downstairs)",
    capacity: null,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 2
  },
  {
    id: "cane-1",
    name: "Cane A",
    type: "puck_cane",
    parentContainerId: "dewar-1",
    slotPosition: null,
    locationLabel: null,
    capacity: null,
    owner: null,
    color: "#2563eb",
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 1
  },
  {
    id: "puck-1",
    name: "Puck 1",
    type: "puck",
    parentContainerId: "cane-1",
    slotPosition: null,
    locationLabel: null,
    capacity: null,
    owner: null,
    color: "#2563eb",
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 1
  },
  {
    id: "gbox-1",
    name: "Box 1",
    type: "grid_box",
    parentContainerId: "puck-1",
    slotPosition: "1",
    locationLabel: null,
    capacity: 4,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 1
  },
  {
    id: "gbox-2",
    name: "Box 2",
    type: "grid_box",
    parentContainerId: "puck-1",
    slotPosition: "2",
    locationLabel: null,
    capacity: 4,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 2
  },
  {
    id: "clipbox-1",
    name: "Clip Box 1",
    type: "grid_box_12",
    parentContainerId: "puck-1",
    slotPosition: "3",
    locationLabel: null,
    capacity: 12,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 3
  },
  {
    id: "session-1",
    name: "Session 1",
    type: "microscope_session",
    parentContainerId: null,
    slotPosition: null,
    locationLabel: "Facility (downstairs)",
    capacity: null,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 4
  },
  {
    id: "load-1",
    name: "Load 1",
    type: "session_load",
    parentContainerId: "session-1",
    slotPosition: null,
    locationLabel: null,
    capacity: 12,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 1
  },
  {
    id: "scope-1",
    name: "Krios G4",
    type: "microscope",
    parentContainerId: null,
    slotPosition: null,
    locationLabel: "Facility (downstairs)",
    capacity: null,
    owner: null,
    color: null,
    sessionDate: null,
    microscopeContainerId: null,
    instrumentRegistryId: null,
    sortOrder: 5
  }
] as const;

const dbDir = path.dirname(resolvedDbPath);
if (!fs.existsSync(dbDir)) {
  fs.mkdirSync(dbDir, { recursive: true });
}
let dbPromise: Promise<Database> | null = null;

function sanitizePathSegment(value: string, fallback: string) {
  const sanitized = value
    .replace(/[\\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return sanitized || fallback;
}

function splitPathSegments(value: string) {
  return value
    .split("/")
    .map((segment) => sanitizePathSegment(segment, ""))
    .filter(Boolean);
}

function joinPathSegments(segments: string[]) {
  return segments
    .map((segment) => sanitizePathSegment(segment, ""))
    .filter(Boolean)
    .join("/");
}

function parseJsonObject(value: string | null | undefined) {
  if (!value) return {} as Record<string, unknown>;
  try {
    const parsed = JSON.parse(value);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // ignore malformed legacy metadata
  }
  return {} as Record<string, unknown>;
}

const NOTEBOOK_SHARED_PATH = joinPathSegments([NOTEBOOK_ROOT_PATH, "Shared"]);

function resolveNotebookFolderOwner(pathValue: string, ownerUserId: number | null) {
  if (ownerUserId == null) return null;
  const normalized = joinPathSegments(splitPathSegments(pathValue));
  if (!normalized) return ownerUserId;
  const normalizedLower = normalized.toLowerCase();
  const sharedRootLower = NOTEBOOK_SHARED_PATH.toLowerCase();
  const templatesSharedRootLower = NOTEBOOK_TEMPLATES_SHARED_PATH.toLowerCase();
  if (
    normalizedLower === NOTEBOOK_ROOT_PATH.toLowerCase() ||
    normalizedLower === sharedRootLower ||
    normalizedLower === NOTEBOOK_TEMPLATES_PATH.toLowerCase() ||
    normalizedLower === templatesSharedRootLower ||
    normalizedLower.startsWith(`${sharedRootLower}/`) ||
    normalizedLower.startsWith(`${templatesSharedRootLower}/`)
  ) {
    return null;
  }
  return ownerUserId;
}

function remapLegacyNotebookTemplatesSegments(rawSegments: string[]) {
  if (rawSegments.length === 0) return null;
  const templatesRootSegments = splitPathSegments(NOTEBOOK_TEMPLATES_PATH);
  const lowerLegacyAliases = LEGACY_NOTEBOOK_TEMPLATES_SEGMENTS.map((segment) => segment.toLowerCase());
  for (const legacyLower of lowerLegacyAliases) {
    if (rawSegments[0]?.toLowerCase() === legacyLower) {
      return [...templatesRootSegments, ...rawSegments.slice(1)];
    }
    const legacyIndex = rawSegments.findIndex((segment) => segment.toLowerCase() === legacyLower);
    if (legacyIndex >= 0) {
      return [...templatesRootSegments, ...rawSegments.slice(legacyIndex + 1)];
    }
  }
  return null;
}

function stripLeadingUnfiledSegment(segments: string[]) {
  if (segments[0]?.toLowerCase() === "unfiled") {
    return segments.slice(1);
  }
  return segments;
}

function normalizeNotebookProjectPath(rawProject: string | null | undefined, ownerRootPath: string) {
  const ownerRootSegments = splitPathSegments(ownerRootPath);
  if (ownerRootSegments.length === 0) {
    return NOTEBOOK_ROOT_PATH;
  }
  const rootLower = NOTEBOOK_ROOT_PATH.toLowerCase();
  const templatesRootLower = NOTEBOOK_TEMPLATES_PATH.toLowerCase();
  const templatesRootSegments = splitPathSegments(NOTEBOOK_TEMPLATES_PATH);
  const ownerRoot = joinPathSegments(ownerRootSegments);
  const ownerRootLower = ownerRoot.toLowerCase();
  const trimmed = String(rawProject ?? "").trim();
  const initialRawSegments = splitPathSegments(trimmed);
  const rawSegments = remapLegacyNotebookTemplatesSegments(initialRawSegments) ?? initialRawSegments;

  if (rawSegments.length === 0) {
    return ownerRoot;
  }

  const normalizedRaw = joinPathSegments(rawSegments);
  const normalizedRawLower = normalizedRaw.toLowerCase();
  if (normalizedRawLower === templatesRootLower || normalizedRawLower.startsWith(`${templatesRootLower}/`)) {
    const templateSuffix = rawSegments.slice(templatesRootSegments.length);
    if (templateSuffix.length <= 1) return normalizedRaw;
    const cleanedTemplateSuffix = [templateSuffix[0], ...stripLeadingUnfiledSegment(templateSuffix.slice(1))];
    return joinPathSegments([...templatesRootSegments, ...cleanedTemplateSuffix]);
  }
  if (rawSegments[0]?.toLowerCase() === "templates") {
    const templateSuffix = rawSegments.slice(1);
    if (templateSuffix.length <= 1) return joinPathSegments([NOTEBOOK_ROOT_PATH, ...templateSuffix]);
    const cleanedTemplateSuffix = [templateSuffix[0], ...stripLeadingUnfiledSegment(templateSuffix.slice(1))];
    return joinPathSegments([NOTEBOOK_ROOT_PATH, ...cleanedTemplateSuffix]);
  }
  if (normalizedRawLower === ownerRootLower || normalizedRawLower.startsWith(`${ownerRootLower}/`)) {
    const ownerRelative = stripLeadingUnfiledSegment(rawSegments.slice(ownerRootSegments.length));
    return joinPathSegments([...ownerRootSegments, ...ownerRelative]) || ownerRoot;
  }

  if (normalizedRawLower === rootLower || normalizedRawLower.startsWith(`${rootLower}/`)) {
    const suffix = rawSegments.slice(1);
    if (suffix.length === 0) {
      return ownerRoot;
    }
    if (suffix[0]?.toLowerCase() === ownerRootSegments[1]?.toLowerCase()) {
      const ownerRelative = stripLeadingUnfiledSegment(suffix.slice(1));
      return joinPathSegments([NOTEBOOK_ROOT_PATH, ownerRootSegments[1], ...ownerRelative]) || ownerRoot;
    }
    const mappedRelative = stripLeadingUnfiledSegment(suffix);
    return joinPathSegments([...ownerRootSegments, ...mappedRelative]) || ownerRoot;
  }

  if (rawSegments[0]?.toLowerCase() === ownerRootSegments[1]?.toLowerCase()) {
    const ownerRelative = stripLeadingUnfiledSegment(rawSegments.slice(1));
    return joinPathSegments([NOTEBOOK_ROOT_PATH, ownerRootSegments[1], ...ownerRelative]) || ownerRoot;
  }

  const mappedRelative = stripLeadingUnfiledSegment(rawSegments);
  return joinPathSegments([...ownerRootSegments, ...mappedRelative]) || ownerRoot;
}

export function getDb() {
  if (!dbPromise) {
    dbPromise = open({ filename: resolvedDbPath, driver: sqlite3.Database }).then(async (db) => {
      await db.exec("PRAGMA journal_mode = WAL;");
      await db.exec(`
        CREATE TABLE IF NOT EXISTS users (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          email TEXT NOT NULL UNIQUE,
          name TEXT NOT NULL,
          password_hash TEXT NOT NULL,
          role TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS user_email_aliases (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          email TEXT NOT NULL UNIQUE,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS signup_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          initials TEXT NOT NULL,
          email TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending',
          decision_note TEXT,
          reviewed_by_user_id INTEGER,
          approved_user_id INTEGER,
          requested_at TEXT NOT NULL,
          reviewed_at TEXT
        );

        CREATE TABLE IF NOT EXISTS notebook_folders (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          path TEXT NOT NULL UNIQUE,
          owner_user_id INTEGER,
          created_by_user_id INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          project TEXT,
          tags TEXT,
          content_html TEXT NOT NULL,
          widgets_json TEXT NOT NULL DEFAULT '[]',
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_by INTEGER,
          created_by_user_id INTEGER,
          created_by_agent TEXT,
          is_locked INTEGER NOT NULL DEFAULT 0,
          locked_by INTEGER,
          locked_at TEXT,
          updated_by_user_id INTEGER,
          updated_by_agent TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS entry_versions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entry_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          project TEXT,
          tags TEXT,
          content_html TEXT NOT NULL,
          widgets_json TEXT NOT NULL DEFAULT '[]',
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_by INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS entry_shares (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entry_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          permission TEXT NOT NULL,
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(entry_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          action TEXT NOT NULL,
          entity_type TEXT NOT NULL,
          entity_id INTEGER,
          details_json TEXT,
          created_by INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS page_usage_segments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          page TEXT NOT NULL,
          session_id TEXT NOT NULL,
          segment_started_at TEXT NOT NULL,
          segment_ended_at TEXT NOT NULL,
          active_seconds REAL NOT NULL DEFAULT 0,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tool_usage_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          tool_id TEXT NOT NULL,
          launched_at TEXT NOT NULL,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS api_keys (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          key_hash TEXT NOT NULL,
          scopes_json TEXT NOT NULL,
          user_id INTEGER NOT NULL,
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          last_used_at TEXT
        );

        CREATE TABLE IF NOT EXISTS agent_instances (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL UNIQUE,
          container_name TEXT NOT NULL UNIQUE,
          container_id TEXT,
          image TEXT NOT NULL,
          status TEXT NOT NULL DEFAULT 'provisioning',
          workspace_path TEXT NOT NULL,
          sessions_path TEXT NOT NULL,
          skills_path TEXT NOT NULL,
          last_seen_at TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_shared_skills (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          source TEXT,
          version TEXT,
          enabled INTEGER NOT NULL DEFAULT 1,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_user_skill_overrides (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          skill_name TEXT NOT NULL,
          enabled INTEGER NOT NULL,
          updated_by INTEGER,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, skill_name)
        );

        CREATE TABLE IF NOT EXISTS agent_skill_share_requests (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          requesting_user_id INTEGER NOT NULL,
          skill_name TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          submitted_description TEXT NOT NULL,
          submitted_content_md TEXT NOT NULL,
          note TEXT,
          status TEXT NOT NULL DEFAULT 'pending',
          reviewed_by_user_id INTEGER,
          reviewed_at TEXT,
          decision_note TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_shared_skill_versions (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          skill_name TEXT NOT NULL,
          version_label TEXT NOT NULL,
          description TEXT NOT NULL,
          relative_path TEXT NOT NULL,
          content_md TEXT NOT NULL,
          source TEXT,
          archived_by INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_capability_packs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL,
          runtime TEXT NOT NULL,
          command_prefix_json TEXT NOT NULL DEFAULT '[]',
          network_mode TEXT NOT NULL DEFAULT 'none',
          enabled INTEGER NOT NULL DEFAULT 1,
          source TEXT,
          version TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_user_capability_installs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          capability_name TEXT NOT NULL,
          installed_by INTEGER,
          installed_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(user_id, capability_name)
        );

        CREATE TABLE IF NOT EXISTS agent_exec_jobs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          capability_name TEXT NOT NULL,
          command_json TEXT NOT NULL,
          working_directory TEXT NOT NULL DEFAULT '.',
          network_mode TEXT NOT NULL DEFAULT 'none',
          timeout_ms INTEGER NOT NULL DEFAULT 60000,
          status TEXT NOT NULL DEFAULT 'pending',
          exit_code INTEGER,
          stdout_text TEXT,
          stderr_text TEXT,
          error_text TEXT,
          created_at TEXT NOT NULL,
          started_at TEXT,
          finished_at TEXT
        );

        CREATE TABLE IF NOT EXISTS agent_web_allowlist (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          host_pattern TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL,
          enabled INTEGER NOT NULL DEFAULT 1,
          source TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS agent_chat_runs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          session_id TEXT,
          prompt_chars INTEGER NOT NULL,
          response_chars INTEGER NOT NULL,
          status TEXT NOT NULL,
          error TEXT,
          started_at TEXT NOT NULL,
          finished_at TEXT
        );

        CREATE TABLE IF NOT EXISTS chat_conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          title TEXT NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS chat_history_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id INTEGER NOT NULL,
          conversation_id INTEGER,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          ui_json TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS slack_user_links (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          team_id TEXT NOT NULL,
          slack_user_id TEXT NOT NULL,
          labbook_user_id INTEGER NOT NULL,
          slack_email TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(team_id, slack_user_id)
        );

        CREATE TABLE IF NOT EXISTS slack_conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          team_id TEXT NOT NULL,
          channel_id TEXT NOT NULL,
          conversation_key TEXT NOT NULL,
          root_thread_ts TEXT,
          last_inbound_message_ts TEXT,
          last_outbound_message_ts TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(team_id, channel_id, conversation_key)
        );

        CREATE TABLE IF NOT EXISTS slack_conversation_messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id INTEGER NOT NULL,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          slack_user_id TEXT,
          slack_message_ts TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS slack_event_receipts (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          event_id TEXT NOT NULL UNIQUE,
          team_id TEXT,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS attachments (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entity_type TEXT NOT NULL,
          entity_id INTEGER NOT NULL,
          file_name TEXT NOT NULL,
          file_path TEXT NOT NULL,
          mime_type TEXT,
          size_bytes INTEGER,
          created_by INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS templates (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          project TEXT,
          content_html TEXT NOT NULL,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS template_shares (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          template_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          permission TEXT NOT NULL,
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(template_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS registry_items (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          name TEXT NOT NULL,
          kind TEXT NOT NULL,
          description TEXT,
          metadata_json TEXT,
          is_public INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS registry_shares (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          registry_id INTEGER NOT NULL,
          user_id INTEGER NOT NULL,
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(registry_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS papers (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          authors_json TEXT NOT NULL DEFAULT '[]',
          journal TEXT,
          year INTEGER,
          doi TEXT,
          url TEXT,
          pdf_url TEXT,
          abstract TEXT,
          source TEXT,
          external_id TEXT,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(doi)
        );

        CREATE TABLE IF NOT EXISTS registry_paper_links (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          registry_id INTEGER NOT NULL,
          paper_id INTEGER NOT NULL,
          notes TEXT,
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          UNIQUE(registry_id, paper_id)
        );

        CREATE TABLE IF NOT EXISTS entry_registry_links (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          entry_id INTEGER NOT NULL,
          registry_id INTEGER NOT NULL,
          link_type TEXT NOT NULL,
          details_json TEXT NOT NULL DEFAULT '{}',
          created_at TEXT NOT NULL,
          created_by_user_id INTEGER,
          created_by_agent TEXT,
          UNIQUE(entry_id, registry_id, link_type)
        );

        CREATE TABLE IF NOT EXISTS predictomes_pairs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          uniprot_a TEXT NOT NULL,
          uniprot_b TEXT NOT NULL,
          score REAL,
          source_dataset TEXT,
          evidence TEXT,
          metadata_json TEXT,
          UNIQUE(uniprot_a, uniprot_b)
        );

        CREATE TABLE IF NOT EXISTS predictomes_partner_cache (
          uniprot_id TEXT PRIMARY KEY,
          response_json TEXT NOT NULL,
          fetched_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS predictomes_summary_cache (
          summary_id TEXT PRIMARY KEY,
          response_json TEXT NOT NULL,
          fetched_at TEXT NOT NULL,
          expires_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS curated_interaction_sets (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          target_registry_id INTEGER NOT NULL,
          target_uniprot_id TEXT,
          label TEXT,
          notes TEXT,
          source_name TEXT NOT NULL,
          source_type TEXT NOT NULL,
          storage_dir TEXT NOT NULL,
          job_request_path TEXT,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          created_by INTEGER NOT NULL,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS curated_interaction_models (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          set_id INTEGER NOT NULL,
          model_key TEXT NOT NULL,
          model_index INTEGER NOT NULL,
          display_rank INTEGER,
          display_label TEXT NOT NULL,
          structure_format TEXT NOT NULL,
          structure_path TEXT NOT NULL,
          summary_confidences_path TEXT NOT NULL,
          full_data_path TEXT NOT NULL,
          metadata_json TEXT NOT NULL DEFAULT '{}',
          ranking_score REAL,
          ptm REAL,
          iptm REAL,
          mean_plddt REAL,
          mean_pae REAL,
          fraction_disordered REAL,
          has_clash REAL,
          num_recycles REAL,
          created_at TEXT NOT NULL,
          UNIQUE(set_id, model_key)
        );

        CREATE TABLE IF NOT EXISTS cryo_containers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          type TEXT NOT NULL,
          parent_container_id TEXT,
          slot_position TEXT,
          location_label TEXT,
          capacity INTEGER,
          owner TEXT,
          color TEXT,
          session_date TEXT,
          microscope_container_id TEXT,
          instrument_registry_id INTEGER,
          sort_order INTEGER NOT NULL DEFAULT 0,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS cryo_grid_state (
          registry_id INTEGER PRIMARY KEY,
          container_id TEXT,
          slot_position TEXT,
          status TEXT NOT NULL,
          updated_by INTEGER,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS cryo_grid_events (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          registry_id INTEGER NOT NULL,
          event_type TEXT NOT NULL,
          from_container_id TEXT,
          from_slot_position TEXT,
          to_container_id TEXT,
          to_slot_position TEXT,
          status TEXT,
          notes TEXT,
          metadata_json TEXT,
          created_by INTEGER,
          created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS cryo_session_load_entries (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          load_container_id TEXT NOT NULL,
          registry_id INTEGER NOT NULL,
          slot_position TEXT NOT NULL,
          loaded_at TEXT NOT NULL,
          unloaded_at TEXT,
          loaded_from_container_id TEXT,
          loaded_from_slot_position TEXT,
          unloaded_to_container_id TEXT,
          unloaded_to_slot_position TEXT,
          notes TEXT,
          created_by INTEGER,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS cryo_grid_collection_runs (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          registry_id INTEGER NOT NULL,
          microscope_container_id TEXT,
          microscope_name TEXT,
          session_id TEXT,
          magnification REAL,
          pixel_size_a REAL,
          defocus_range TEXT,
          dose_e_per_a2 REAL,
          dose_e_per_pix_per_s REAL,
          exposure_time_s REAL,
          fractions INTEGER,
          frames INTEGER,
          movies_collected INTEGER,
          notes TEXT,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS storage_freezers (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          layout_preset TEXT NOT NULL,
          notes TEXT,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS storage_racks (
          id TEXT PRIMARY KEY,
          freezer_id TEXT NOT NULL,
          row_index INTEGER NOT NULL,
          column_index INTEGER NOT NULL,
          name TEXT NOT NULL,
          drawer_count INTEGER NOT NULL,
          owner_user_id INTEGER,
          owner_label TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(freezer_id, row_index, column_index)
        );

        CREATE TABLE IF NOT EXISTS storage_drawers (
          id TEXT PRIMARY KEY,
          rack_id TEXT NOT NULL,
          drawer_index INTEGER NOT NULL,
          name TEXT NOT NULL,
          owner_user_id INTEGER,
          owner_label TEXT,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(rack_id, drawer_index)
        );

        CREATE TABLE IF NOT EXISTS storage_registry_assignments (
          registry_id INTEGER PRIMARY KEY,
          drawer_id TEXT NOT NULL,
          slot_index INTEGER,
          notes TEXT,
          quantity_label TEXT,
          assigned_by INTEGER,
          assigned_at TEXT NOT NULL,
          updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS storage_drawer_custom_labels (
          id TEXT PRIMARY KEY,
          drawer_id TEXT NOT NULL,
          slot_index INTEGER NOT NULL,
          label TEXT NOT NULL,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(drawer_id, slot_index)
        );
      `);

      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_entry_registry_entry ON entry_registry_links(entry_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_page_usage_segments_user_page ON page_usage_segments(user_id, page);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_page_usage_segments_ended_at ON page_usage_segments(segment_ended_at);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_page_usage_segments_session ON page_usage_segments(session_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_tool_usage_events_tool_id ON tool_usage_events(tool_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_tool_usage_events_launched_at ON tool_usage_events(launched_at);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_tool_usage_events_user_id ON tool_usage_events(user_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_entry_registry_registry ON entry_registry_links(registry_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_entry_registry_type ON entry_registry_links(link_type);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_storage_racks_freezer ON storage_racks(freezer_id, row_index, column_index);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_storage_drawers_rack ON storage_drawers(rack_id, drawer_index);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_storage_assignments_drawer ON storage_registry_assignments(drawer_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_storage_custom_labels_drawer_slot ON storage_drawer_custom_labels(drawer_id, slot_index);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_cryo_containers_parent ON cryo_containers(parent_container_id, sort_order, name);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_cryo_grid_state_container ON cryo_grid_state(container_id, slot_position);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_cryo_grid_events_registry_created ON cryo_grid_events(registry_id, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_cryo_session_load_entries_load ON cryo_session_load_entries(load_container_id, loaded_at DESC, id DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_cryo_session_load_entries_registry ON cryo_session_load_entries(registry_id, loaded_at DESC, id DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_cryo_grid_collection_runs_registry_created ON cryo_grid_collection_runs(registry_id, created_at DESC, id DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_notebook_folders_owner ON notebook_folders(owner_user_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_user_email_aliases_user ON user_email_aliases(user_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_signup_requests_status_requested ON signup_requests(status, requested_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_signup_requests_email_requested ON signup_requests(email, requested_at DESC);"
      );
      await db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_signup_requests_pending_email ON signup_requests(email) WHERE status = 'pending';"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_registry_shares_registry ON registry_shares(registry_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_registry_shares_user ON registry_shares(user_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_papers_doi ON papers(doi);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_registry_paper_links_registry ON registry_paper_links(registry_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_registry_paper_links_paper ON registry_paper_links(paper_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_predictomes_pairs_uniprot_a ON predictomes_pairs(uniprot_a);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_predictomes_pairs_uniprot_b ON predictomes_pairs(uniprot_b);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_predictomes_partner_cache_expires_at ON predictomes_partner_cache(expires_at);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_predictomes_summary_cache_expires_at ON predictomes_summary_cache(expires_at);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_curated_interaction_sets_target_registry ON curated_interaction_sets(target_registry_id, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_curated_interaction_sets_target_uniprot ON curated_interaction_sets(target_uniprot_id, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_curated_interaction_models_set_rank ON curated_interaction_models(set_id, display_rank, id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_instances_user ON agent_instances(user_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_shared_skills_name ON agent_shared_skills(name);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_skill_overrides_user ON agent_user_skill_overrides(user_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_skill_share_requests_user ON agent_skill_share_requests(requesting_user_id, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_skill_share_requests_status ON agent_skill_share_requests(status, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_shared_skill_versions_name ON agent_shared_skill_versions(skill_name, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_capability_packs_name ON agent_capability_packs(name);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_user_capability_installs_user ON agent_user_capability_installs(user_id, capability_name);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_exec_jobs_user_created ON agent_exec_jobs(user_id, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_exec_jobs_status_created ON agent_exec_jobs(status, created_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_web_allowlist_host ON agent_web_allowlist(host_pattern);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_agent_chat_runs_user_started ON agent_chat_runs(user_id, started_at DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_chat_conversations_user_updated ON chat_conversations(user_id, updated_at DESC, id DESC);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_chat_history_messages_user_id ON chat_history_messages(user_id, id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_chat_history_messages_conversation_id ON chat_history_messages(user_id, conversation_id, id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_slack_user_links_labbook_user ON slack_user_links(labbook_user_id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_slack_conversations_lookup ON slack_conversations(team_id, channel_id, conversation_key);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_slack_conversation_messages_conversation ON slack_conversation_messages(conversation_id, id);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_slack_event_receipts_team ON slack_event_receipts(team_id, created_at DESC);"
      );

      const registryColumns = await db.all<{ name: string }[]>(
        "PRAGMA table_info(registry_items)"
      );
      const hasMetadata = registryColumns.some((column) => column.name === "metadata_json");
      if (!hasMetadata) {
        await db.exec("ALTER TABLE registry_items ADD COLUMN metadata_json TEXT");
      }
      const hasRegistryCreatedBy = registryColumns.some((column) => column.name === "created_by");
      if (!hasRegistryCreatedBy) {
        await db.exec("ALTER TABLE registry_items ADD COLUMN created_by INTEGER");
      }
      const hasRegistryIsPublic = registryColumns.some((column) => column.name === "is_public");
      if (!hasRegistryIsPublic) {
        await db.exec("ALTER TABLE registry_items ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0");
      }
      await db.run("UPDATE registry_items SET kind = 'Papers' WHERE kind = 'Paper'");

      const cryoContainerColumns = await db.all<{ name: string }[]>("PRAGMA table_info(cryo_containers)");
      const hasCryoSlotPosition = cryoContainerColumns.some((column) => column.name === "slot_position");
      if (!hasCryoSlotPosition) {
        await db.exec("ALTER TABLE cryo_containers ADD COLUMN slot_position TEXT");
      }
      const hasCryoInstrumentRegistryId = cryoContainerColumns.some((column) => column.name === "instrument_registry_id");
      if (!hasCryoInstrumentRegistryId) {
        await db.exec("ALTER TABLE cryo_containers ADD COLUMN instrument_registry_id INTEGER");
      }
      const hasCryoOwner = cryoContainerColumns.some((column) => column.name === "owner");
      if (!hasCryoOwner) {
        await db.exec("ALTER TABLE cryo_containers ADD COLUMN owner TEXT");
      }
      const hasCryoColor = cryoContainerColumns.some((column) => column.name === "color");
      if (!hasCryoColor) {
        await db.exec("ALTER TABLE cryo_containers ADD COLUMN color TEXT");
      }
      const hasCryoSessionDate = cryoContainerColumns.some((column) => column.name === "session_date");
      if (!hasCryoSessionDate) {
        await db.exec("ALTER TABLE cryo_containers ADD COLUMN session_date TEXT");
      }
      const hasCryoMicroscopeContainerId = cryoContainerColumns.some((column) => column.name === "microscope_container_id");
      if (!hasCryoMicroscopeContainerId) {
        await db.exec("ALTER TABLE cryo_containers ADD COLUMN microscope_container_id TEXT");
      }
      const cryoCollectionRunColumns = await db.all<{ name: string }[]>(
        "PRAGMA table_info(cryo_grid_collection_runs)"
      );
      const hasDoseEPerPixPerS = cryoCollectionRunColumns.some((column) => column.name === "dose_e_per_pix_per_s");
      if (!hasDoseEPerPixPerS) {
        await db.exec("ALTER TABLE cryo_grid_collection_runs ADD COLUMN dose_e_per_pix_per_s REAL");
      }
      const hasExposureTimeS = cryoCollectionRunColumns.some((column) => column.name === "exposure_time_s");
      if (!hasExposureTimeS) {
        await db.exec("ALTER TABLE cryo_grid_collection_runs ADD COLUMN exposure_time_s REAL");
      }
      const hasFractions = cryoCollectionRunColumns.some((column) => column.name === "fractions");
      if (!hasFractions) {
        await db.exec("ALTER TABLE cryo_grid_collection_runs ADD COLUMN fractions INTEGER");
      }
      const hasFrames = cryoCollectionRunColumns.some((column) => column.name === "frames");
      if (!hasFrames) {
        await db.exec("ALTER TABLE cryo_grid_collection_runs ADD COLUMN frames INTEGER");
      }
      const storageFreezerColumns = await db.all<{ name: string }[]>("PRAGMA table_info(storage_freezers)");
      const hasStorageFreezerNotes = storageFreezerColumns.some((column) => column.name === "notes");
      if (!hasStorageFreezerNotes) {
        await db.exec("ALTER TABLE storage_freezers ADD COLUMN notes TEXT");
      }
      const storageRackColumns = await db.all<{ name: string }[]>("PRAGMA table_info(storage_racks)");
      const hasStorageRackOwnerUserId = storageRackColumns.some((column) => column.name === "owner_user_id");
      if (!hasStorageRackOwnerUserId) {
        await db.exec("ALTER TABLE storage_racks ADD COLUMN owner_user_id INTEGER");
      }
      const hasStorageRackOwnerLabel = storageRackColumns.some((column) => column.name === "owner_label");
      if (!hasStorageRackOwnerLabel) {
        await db.exec("ALTER TABLE storage_racks ADD COLUMN owner_label TEXT");
      }
      const storageDrawerColumns = await db.all<{ name: string }[]>("PRAGMA table_info(storage_drawers)");
      const hasStorageDrawerOwnerUserId = storageDrawerColumns.some((column) => column.name === "owner_user_id");
      if (!hasStorageDrawerOwnerUserId) {
        await db.exec("ALTER TABLE storage_drawers ADD COLUMN owner_user_id INTEGER");
      }
      const hasStorageDrawerOwnerLabel = storageDrawerColumns.some((column) => column.name === "owner_label");
      if (!hasStorageDrawerOwnerLabel) {
        await db.exec("ALTER TABLE storage_drawers ADD COLUMN owner_label TEXT");
      }
      const storageAssignmentColumns = await db.all<{ name: string }[]>("PRAGMA table_info(storage_registry_assignments)");
      const hasStorageSlotIndex = storageAssignmentColumns.some((column) => column.name === "slot_index");
      if (!hasStorageSlotIndex) {
        await db.exec("ALTER TABLE storage_registry_assignments ADD COLUMN slot_index INTEGER");
      }
      const hasStorageQuantityLabel = storageAssignmentColumns.some((column) => column.name === "quantity_label");
      if (!hasStorageQuantityLabel) {
        await db.exec("ALTER TABLE storage_registry_assignments ADD COLUMN quantity_label TEXT");
      }
      await db.exec(
        `CREATE TABLE IF NOT EXISTS storage_drawer_custom_labels (
          id TEXT PRIMARY KEY,
          drawer_id TEXT NOT NULL,
          slot_index INTEGER NOT NULL,
          label TEXT NOT NULL,
          created_by INTEGER,
          created_at TEXT NOT NULL,
          updated_at TEXT NOT NULL,
          UNIQUE(drawer_id, slot_index)
        )`
      );
      const storageAssignmentSlots = await db.all<Array<{ registry_id: number; drawer_id: string; slot_index: number | null }>>(
        `SELECT registry_id, drawer_id, slot_index
         FROM storage_registry_assignments
         ORDER BY drawer_id ASC, assigned_at ASC, registry_id ASC`
      );
      const nextSlotIndexByDrawer = new Map<string, number>();
      const usedSlotIndicesByDrawer = new Map<string, Set<number>>();
      for (const assignment of storageAssignmentSlots) {
        const nextSlotIndex = nextSlotIndexByDrawer.get(assignment.drawer_id) ?? 0;
        const usedSlotIndices = usedSlotIndicesByDrawer.get(assignment.drawer_id) ?? new Set<number>();
        let normalizedSlotIndex =
          assignment.slot_index != null && assignment.slot_index >= 0 ? assignment.slot_index : nextSlotIndex;
        while (usedSlotIndices.has(normalizedSlotIndex)) {
          normalizedSlotIndex += 1;
        }
        await db.run(
          `UPDATE storage_registry_assignments
           SET slot_index = ?
           WHERE registry_id = ?`,
          normalizedSlotIndex,
          assignment.registry_id
        );
        usedSlotIndices.add(normalizedSlotIndex);
        usedSlotIndicesByDrawer.set(assignment.drawer_id, usedSlotIndices);
        nextSlotIndexByDrawer.set(assignment.drawer_id, Math.max(nextSlotIndex, normalizedSlotIndex + 1));
      }
      await db.exec(
        "CREATE UNIQUE INDEX IF NOT EXISTS idx_storage_assignments_drawer_slot ON storage_registry_assignments(drawer_id, slot_index);"
      );
      await db.exec(
        "CREATE INDEX IF NOT EXISTS idx_storage_custom_labels_drawer_slot ON storage_drawer_custom_labels(drawer_id, slot_index);"
      );
      await db.exec(
        `UPDATE cryo_containers
         SET color = '#2563eb'
         WHERE type IN ('puck', 'puck_cane')
           AND (color IS NULL OR TRIM(color) = '')`
      );
      await db.exec(
        `UPDATE cryo_containers
         SET slot_position = CAST(sort_order AS TEXT)
         WHERE slot_position IS NULL
           AND parent_container_id IN (SELECT id FROM cryo_containers WHERE type = 'puck')`
      );
      const topLevelCassettes = await db.all<Array<{
        id: string;
        name: string;
        location_label: string | null;
        owner: string | null;
        instrument_registry_id: number | null;
        sort_order: number | null;
        created_by: number | null;
        created_at: string;
        updated_at: string;
      }>>(
        `SELECT id, name, location_label, owner, instrument_registry_id, sort_order, created_by, created_at, updated_at
         FROM cryo_containers
         WHERE type = 'cassette'
           AND parent_container_id IS NULL`
      );
      for (const cassette of topLevelCassettes) {
        const sessionId = `session-${cassette.id}`;
        const existingSession = await db.get<{ id: string }>(
          "SELECT id FROM cryo_containers WHERE id = ?",
          sessionId
        );
        if (!existingSession) {
          const createdDate = String(cassette.created_at ?? "").trim();
          const sessionDate = /^\d{4}-\d{2}-\d{2}/.test(createdDate) ? createdDate.slice(0, 10) : null;
          await db.run(
            `INSERT INTO cryo_containers
             (id, name, type, parent_container_id, slot_position, location_label, capacity, owner, color, session_date, microscope_container_id, instrument_registry_id, sort_order, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            sessionId,
            `${cassette.name} session`,
            "microscope_session",
            null,
            null,
            cassette.location_label,
            null,
            cassette.owner,
            null,
            sessionDate,
            null,
            cassette.instrument_registry_id,
            cassette.sort_order ?? 0,
            cassette.created_by,
            cassette.created_at,
            cassette.updated_at
          );
        }
        await db.run(
          `UPDATE cryo_containers
           SET parent_container_id = ?,
               location_label = NULL
           WHERE id = ?`,
          sessionId,
          cassette.id
        );
      }
      await db.exec(
        `UPDATE cryo_containers
         SET owner = NULL,
             instrument_registry_id = NULL
         WHERE type = 'cassette'
           AND parent_container_id IS NOT NULL`
      );
      await db.exec(
        `UPDATE cryo_containers
         SET type = 'session_load',
             name = CASE
               WHEN LOWER(TRIM(name)) LIKE 'cassette %' THEN REPLACE(name, 'Cassette', 'Load')
               ELSE name
             END
         WHERE type = 'cassette'`
      );

      const activeSessionLoadGrids = await db.all<Array<{
        container_id: string;
        registry_id: number;
        slot_position: string | null;
        updated_by: number | null;
        updated_at: string;
      }>>(
        `SELECT cryo_grid_state.container_id, cryo_grid_state.registry_id, cryo_grid_state.slot_position, cryo_grid_state.updated_by, cryo_grid_state.updated_at
         FROM cryo_grid_state
         INNER JOIN cryo_containers ON cryo_containers.id = cryo_grid_state.container_id
         WHERE cryo_containers.type = 'session_load'`
      );
      for (const row of activeSessionLoadGrids) {
        const activeEntry = await db.get<{ id: number }>(
          `SELECT id
           FROM cryo_session_load_entries
           WHERE load_container_id = ?
             AND registry_id = ?
             AND unloaded_at IS NULL
           LIMIT 1`,
          row.container_id,
          row.registry_id
        );
        if (activeEntry) continue;
        await db.run(
          `INSERT INTO cryo_session_load_entries
           (load_container_id, registry_id, slot_position, loaded_at, unloaded_at, loaded_from_container_id, loaded_from_slot_position, unloaded_to_container_id, unloaded_to_slot_position, notes, created_by, updated_at)
           VALUES (?, ?, ?, ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)`,
          row.container_id,
          row.registry_id,
          row.slot_position ?? "1",
          row.updated_at,
          row.updated_by,
          row.updated_at
        );
      }

      const gridsWithLegacyCollectionMetadata = await db.all<Array<{
        id: number;
        metadata_json: string | null;
        created_by: number | null;
        created_at: string | null;
      }>>(
        `SELECT id, metadata_json, created_by, created_at
         FROM registry_items
         WHERE kind = 'Cryo-EM Grid'`
      );
      for (const row of gridsWithLegacyCollectionMetadata) {
        const existingRun = await db.get<{ id: number }>(
          "SELECT id FROM cryo_grid_collection_runs WHERE registry_id = ? LIMIT 1",
          row.id
        );
        if (existingRun) continue;
        const metadata = parseJsonObject(row.metadata_json);
        const hasCollectionData = [
          metadata.microscope,
          metadata.sessionId,
          metadata.magnification,
          metadata.pixelSizeA,
          metadata.defocusRange,
          metadata.doseEPerA2,
          metadata.doseEPerPixPerS,
          metadata.exposureTimeS,
          metadata.fractions,
          metadata.frames,
          metadata.moviesCollected
        ].some((value) => value !== null && value !== undefined && String(value).trim() !== "");
        if (!hasCollectionData) continue;
        const createdAt = row.created_at ?? new Date().toISOString();
        await db.run(
          `INSERT INTO cryo_grid_collection_runs
           (registry_id, microscope_container_id, microscope_name, session_id, magnification, pixel_size_a, defocus_range, dose_e_per_a2, dose_e_per_pix_per_s, exposure_time_s, fractions, frames, movies_collected, notes, created_by, created_at, updated_at)
           VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, ?)`,
          row.id,
          typeof metadata.microscope === "string" ? metadata.microscope : null,
          typeof metadata.sessionId === "string" ? metadata.sessionId : null,
          typeof metadata.magnification === "number" ? metadata.magnification : Number(metadata.magnification) || null,
          typeof metadata.pixelSizeA === "number" ? metadata.pixelSizeA : Number(metadata.pixelSizeA) || null,
          typeof metadata.defocusRange === "string" ? metadata.defocusRange : null,
          typeof metadata.doseEPerA2 === "number" ? metadata.doseEPerA2 : Number(metadata.doseEPerA2) || null,
          typeof metadata.doseEPerPixPerS === "number" ? metadata.doseEPerPixPerS : Number(metadata.doseEPerPixPerS) || null,
          typeof metadata.exposureTimeS === "number" ? metadata.exposureTimeS : Number(metadata.exposureTimeS) || null,
          typeof metadata.fractions === "number" ? metadata.fractions : Number(metadata.fractions) || null,
          typeof metadata.frames === "number" ? metadata.frames : Number(metadata.frames) || null,
          typeof metadata.moviesCollected === "number" ? metadata.moviesCollected : Number(metadata.moviesCollected) || null,
          row.created_by,
          createdAt,
          createdAt
        );
      }

      const entryColumns = await db.all<{ name: string }[]>("PRAGMA table_info(entries)");
      const hasEntryCreatedBy = entryColumns.some((column) => column.name === "created_by");
      if (!hasEntryCreatedBy) {
        await db.exec("ALTER TABLE entries ADD COLUMN created_by INTEGER");
      }
      const hasEntryWidgets = entryColumns.some((column) => column.name === "widgets_json");
      if (!hasEntryWidgets) {
        await db.exec("ALTER TABLE entries ADD COLUMN widgets_json TEXT NOT NULL DEFAULT '[]'");
      }
      await db.exec("UPDATE entries SET widgets_json = '[]' WHERE widgets_json IS NULL");

      const hasEntryMetadata = entryColumns.some((column) => column.name === "metadata_json");
      if (!hasEntryMetadata) {
        await db.exec("ALTER TABLE entries ADD COLUMN metadata_json TEXT");
      }
      await db.exec("UPDATE entries SET metadata_json = '{}' WHERE metadata_json IS NULL");
      const hasEntryCreatedByUser = entryColumns.some((column) => column.name === "created_by_user_id");
      if (!hasEntryCreatedByUser) {
        await db.exec("ALTER TABLE entries ADD COLUMN created_by_user_id INTEGER");
        await db.exec("UPDATE entries SET created_by_user_id = created_by WHERE created_by_user_id IS NULL");
      }
      const hasEntryCreatedByAgent = entryColumns.some((column) => column.name === "created_by_agent");
      if (!hasEntryCreatedByAgent) {
        await db.exec("ALTER TABLE entries ADD COLUMN created_by_agent TEXT");
      }
      const hasEntryLocked = entryColumns.some((column) => column.name === "is_locked");
      if (!hasEntryLocked) {
        await db.exec("ALTER TABLE entries ADD COLUMN is_locked INTEGER NOT NULL DEFAULT 0");
      }
      const hasEntryLockedBy = entryColumns.some((column) => column.name === "locked_by");
      if (!hasEntryLockedBy) {
        await db.exec("ALTER TABLE entries ADD COLUMN locked_by INTEGER");
      }
      const hasEntryLockedAt = entryColumns.some((column) => column.name === "locked_at");
      if (!hasEntryLockedAt) {
        await db.exec("ALTER TABLE entries ADD COLUMN locked_at TEXT");
      }
      const hasEntryUpdatedByUser = entryColumns.some((column) => column.name === "updated_by_user_id");
      if (!hasEntryUpdatedByUser) {
        await db.exec("ALTER TABLE entries ADD COLUMN updated_by_user_id INTEGER");
        await db.exec("UPDATE entries SET updated_by_user_id = created_by WHERE updated_by_user_id IS NULL");
      }
      const hasEntryUpdatedByAgent = entryColumns.some((column) => column.name === "updated_by_agent");
      if (!hasEntryUpdatedByAgent) {
        await db.exec("ALTER TABLE entries ADD COLUMN updated_by_agent TEXT");
      }

      const templateColumns = await db.all<{ name: string }[]>("PRAGMA table_info(templates)");
      const hasTemplateCreatedBy = templateColumns.some((column) => column.name === "created_by");
      if (!hasTemplateCreatedBy) {
        await db.exec("ALTER TABLE templates ADD COLUMN created_by INTEGER");
      }
      const hasTemplateProject = templateColumns.some((column) => column.name === "project");
      if (!hasTemplateProject) {
        await db.exec("ALTER TABLE templates ADD COLUMN project TEXT");
      }
      const hasTemplateCreatedAt = templateColumns.some((column) => column.name === "created_at");
      if (!hasTemplateCreatedAt) {
        await db.exec("ALTER TABLE templates ADD COLUMN created_at TEXT");
      }
      const hasTemplateUpdatedAt = templateColumns.some((column) => column.name === "updated_at");
      if (!hasTemplateUpdatedAt) {
        await db.exec("ALTER TABLE templates ADD COLUMN updated_at TEXT");
      }
      const nowIso = new Date().toISOString();
      await db.run(
        `UPDATE templates
         SET created_at = COALESCE(created_at, ?),
             updated_at = COALESCE(updated_at, created_at, ?)`,
        nowIso,
        nowIso
      );

      const versionColumns = await db.all<{ name: string }[]>("PRAGMA table_info(entry_versions)");
      const hasVersionWidgets = versionColumns.some((column) => column.name === "widgets_json");
      if (!hasVersionWidgets) {
        await db.exec("ALTER TABLE entry_versions ADD COLUMN widgets_json TEXT NOT NULL DEFAULT '[]'");
      }
      await db.exec("UPDATE entry_versions SET widgets_json = '[]' WHERE widgets_json IS NULL");

      const hasVersionMetadata = versionColumns.some((column) => column.name === "metadata_json");
      if (!hasVersionMetadata) {
        await db.exec("ALTER TABLE entry_versions ADD COLUMN metadata_json TEXT");
      }
      await db.exec("UPDATE entry_versions SET metadata_json = '{}' WHERE metadata_json IS NULL");

      const userColumns = await db.all<{ name: string }[]>("PRAGMA table_info(users)");

      const chatHistoryColumns = await db.all<{ name: string }[]>("PRAGMA table_info(chat_history_messages)");
      const hasChatConversationId = chatHistoryColumns.some((column) => column.name === "conversation_id");
      if (!hasChatConversationId) {
        await db.exec("ALTER TABLE chat_history_messages ADD COLUMN conversation_id INTEGER");
      }
      const refreshedChatHistoryColumns = await db.all<{ name: string }[]>("PRAGMA table_info(chat_history_messages)");
      const chatHistoryHasConversationId = refreshedChatHistoryColumns.some((column) => column.name === "conversation_id");
      const hasChatUiJson = refreshedChatHistoryColumns.some((column) => column.name === "ui_json");
      if (!hasChatUiJson) {
        await db.exec("ALTER TABLE chat_history_messages ADD COLUMN ui_json TEXT");
      }
      const chatHistoryUiRows = await db.all<Array<{ id: number; content: string | null; ui_json: string | null }>>(
        `SELECT id, content, ui_json
         FROM chat_history_messages
         WHERE role = 'assistant'
           AND ui_json IS NOT NULL
           AND TRIM(ui_json) != ''`
      );
      for (const row of chatHistoryUiRows) {
        const storedUi = parseStoredChatMessageUi(row.ui_json);
        if (!storedUi) continue;
        const sanitizedUi = sanitizeAssistantChatMessageUi(String(row.content ?? ""), storedUi);
        const nextUiJson = sanitizedUi ? JSON.stringify(sanitizedUi) : null;
        const currentUiJson = row.ui_json?.trim() || null;
        if (nextUiJson === currentUiJson) continue;
        await db.run(
          `UPDATE chat_history_messages
           SET ui_json = ?
           WHERE id = ?`,
          nextUiJson,
          row.id
        );
      }
      if (chatHistoryHasConversationId) {
        const chatUsersNeedingConversationMigration = await db.all<Array<{ user_id: number }>>(
          `SELECT DISTINCT user_id
           FROM chat_history_messages
           WHERE conversation_id IS NULL`
        );
        for (const row of chatUsersNeedingConversationMigration) {
          const userId = Number(row.user_id);
          if (!Number.isFinite(userId) || userId <= 0) continue;
          const latestMessage = await db.get<{ created_at: string | null }>(
            `SELECT created_at
             FROM chat_history_messages
             WHERE user_id = ?
             ORDER BY id DESC
             LIMIT 1`,
            userId
          );
          const timestamps = await db.get<{ created_at: string | null; updated_at: string | null }>(
            `SELECT created_at, updated_at
             FROM chat_conversations
             WHERE user_id = ?
             ORDER BY id ASC
             LIMIT 1`,
            userId
          );
          const createdAt = timestamps?.created_at ?? latestMessage?.created_at ?? new Date().toISOString();
          const updatedAt = latestMessage?.created_at ?? timestamps?.updated_at ?? createdAt;
          let conversation = await db.get<{ id: number }>(
            `SELECT id
             FROM chat_conversations
             WHERE user_id = ?
             ORDER BY id ASC
             LIMIT 1`,
            userId
          );
          if (!conversation) {
            const inserted = await db.run(
              `INSERT INTO chat_conversations (user_id, title, created_at, updated_at)
               VALUES (?, ?, ?, ?)`,
              userId,
              "General",
              createdAt,
              updatedAt
            );
            conversation = { id: Number(inserted.lastID ?? 0) };
          } else {
            await db.run(
              `UPDATE chat_conversations
               SET updated_at = MAX(updated_at, ?)
               WHERE id = ?`,
              updatedAt,
              conversation.id
            );
          }
          await db.run(
            `UPDATE chat_history_messages
             SET conversation_id = ?
             WHERE user_id = ?
               AND conversation_id IS NULL`,
            conversation.id,
            userId
          );
        }
      } else {
        console.warn("[db] chat_history_messages is missing conversation_id after migration attempt; chat migration skipped.");
      }
      const hasUserInitials = userColumns.some((column) => column.name === "initials");
      if (!hasUserInitials) {
        await db.exec("ALTER TABLE users ADD COLUMN initials TEXT");
      }
      const hasUserRolesJson = userColumns.some((column) => column.name === "roles_json");
      if (!hasUserRolesJson) {
        await db.exec("ALTER TABLE users ADD COLUMN roles_json TEXT");
      }
      const hasUserUiPreferences = userColumns.some((column) => column.name === "ui_preferences_json");
      if (!hasUserUiPreferences) {
        await db.exec("ALTER TABLE users ADD COLUMN ui_preferences_json TEXT");
      }
      await db.exec(
        `UPDATE users
         SET roles_json = CASE
           WHEN role = 'admin' THEN '["Admin"]'
           ELSE '[]'
         END
         WHERE roles_json IS NULL OR TRIM(roles_json) = ''`
      );

      const signupRequestColumns = await db.all<{ name: string }[]>("PRAGMA table_info(signup_requests)");
      const hasSignupRequestRolesJson = signupRequestColumns.some((column) => column.name === "roles_json");
      if (!hasSignupRequestRolesJson) {
        await db.exec("ALTER TABLE signup_requests ADD COLUMN roles_json TEXT");
      }
      await db.exec(
        `UPDATE signup_requests
         SET roles_json = '[]'
         WHERE roles_json IS NULL OR TRIM(roles_json) = ''`
      );

      const seedAdmin = labProfile.auth.seedAdmin;
      if (seedAdmin.enabled) {
        const adminExists = await db.get<{ count: number }>(
          "SELECT COUNT(*) as count FROM users WHERE role = 'admin'"
        );
        if (!adminExists || adminExists.count === 0) {
          const adminEmail = (seedAdmin.emailEnvVar ? process.env[seedAdmin.emailEnvVar] : undefined) ?? seedAdmin.email;
          const adminName = (seedAdmin.nameEnvVar ? process.env[seedAdmin.nameEnvVar] : undefined) ?? seedAdmin.name;
          const adminPassword =
            (seedAdmin.passwordEnvVar ? process.env[seedAdmin.passwordEnvVar] : undefined) ?? seedAdmin.defaultPassword;
          if (!adminPassword) {
            throw new Error(`No seed admin password configured for profile "${labProfile.meta.id}".`);
          }
          const now = new Date().toISOString();
          const passwordHash = await bcrypt.hash(adminPassword, 10);
          await db.run(
            "INSERT INTO users (email, name, password_hash, role, roles_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
            adminEmail,
            adminName,
            passwordHash,
            "admin",
            '["Admin"]',
            now
          );
        }
      }

      const migrationNow = new Date().toISOString();
      await db.run(
        `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
         VALUES (?, NULL, NULL, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           owner_user_id = NULL,
           updated_at = excluded.updated_at`,
        NOTEBOOK_ROOT_PATH,
        migrationNow,
        migrationNow
      );

      const allUsers = await db.all<Array<{ id: number; name: string }>>(
        "SELECT id, name FROM users ORDER BY id ASC"
      );
      const existingOwnerRoots = await db.all<Array<{ owner_user_id: number; path: string }>>(
        `SELECT owner_user_id, path
         FROM notebook_folders
         WHERE owner_user_id IS NOT NULL
           AND LOWER(path) <> LOWER(?)
           AND LOWER(path) NOT LIKE LOWER(?)
         ORDER BY LENGTH(path) ASC, path ASC`,
        NOTEBOOK_TEMPLATES_PATH,
        `${NOTEBOOK_TEMPLATES_PATH}/%`
      );
      const ownerRootById = new Map<number, string>();
      existingOwnerRoots.forEach((row) => {
        if (!ownerRootById.has(row.owner_user_id)) {
          ownerRootById.set(row.owner_user_id, row.path);
        }
      });
      const allFolderRows = await db.all<Array<{ path: string }>>("SELECT path FROM notebook_folders");
      const usedFolderPaths = new Set(allFolderRows.map((row) => row.path.toLowerCase()));

      const resolveUniqueUserRoot = (userId: number, name: string) => {
        const firstName = sanitizePathSegment(name.split(/\s+/)[0] ?? "", `User ${userId}`);
        const base = joinPathSegments([NOTEBOOK_ROOT_PATH, firstName]);
        if (!usedFolderPaths.has(base.toLowerCase())) {
          usedFolderPaths.add(base.toLowerCase());
          return base;
        }
        const withId = joinPathSegments([NOTEBOOK_ROOT_PATH, `${firstName}-${userId}`]);
        if (!usedFolderPaths.has(withId.toLowerCase())) {
          usedFolderPaths.add(withId.toLowerCase());
          return withId;
        }
        let idx = 2;
        while (usedFolderPaths.has(`${withId}-${idx}`.toLowerCase())) {
          idx += 1;
        }
        const fallback = `${withId}-${idx}`;
        usedFolderPaths.add(fallback.toLowerCase());
        return fallback;
      };

      for (const userRow of allUsers) {
        let ownerRoot = ownerRootById.get(userRow.id);
        const ownerRootLower = ownerRoot?.toLowerCase() ?? "";
        if (
          !ownerRoot ||
          !ownerRootLower.startsWith(`${NOTEBOOK_ROOT_PATH.toLowerCase()}/`) ||
          ownerRootLower.startsWith(`${NOTEBOOK_TEMPLATES_PATH.toLowerCase()}/`)
        ) {
          ownerRoot = resolveUniqueUserRoot(userRow.id, userRow.name);
        } else {
          usedFolderPaths.add(ownerRoot.toLowerCase());
        }
        ownerRootById.set(userRow.id, ownerRoot);
        await db.run(
          `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(path) DO UPDATE SET
             owner_user_id = COALESCE(notebook_folders.owner_user_id, excluded.owner_user_id),
             updated_at = excluded.updated_at`,
          ownerRoot,
          userRow.id,
          userRow.id,
          migrationNow,
          migrationNow
        );
      }

      const sharedRoot = NOTEBOOK_SHARED_PATH;
      await db.run(
        `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
         VALUES (?, NULL, NULL, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           owner_user_id = NULL,
           updated_at = excluded.updated_at`,
        sharedRoot,
        migrationNow,
        migrationNow
      );
      await db.run(
        `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
         VALUES (?, NULL, NULL, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           owner_user_id = NULL,
           updated_at = excluded.updated_at`,
        NOTEBOOK_TEMPLATES_PATH,
        migrationNow,
        migrationNow
      );
      const templatesSharedRoot = NOTEBOOK_TEMPLATES_SHARED_PATH;
      await db.run(
        `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
         VALUES (?, NULL, NULL, ?, ?)
         ON CONFLICT(path) DO UPDATE SET
           owner_user_id = NULL,
           updated_at = excluded.updated_at`,
        templatesSharedRoot,
        migrationNow,
        migrationNow
      );
      await db.run(
        `UPDATE notebook_folders
         SET owner_user_id = NULL,
             updated_at = ?
         WHERE owner_user_id IS NOT NULL
           AND LOWER(path) IN (LOWER(?), LOWER(?), LOWER(?), LOWER(?))`,
        migrationNow,
        NOTEBOOK_ROOT_PATH,
        sharedRoot,
        NOTEBOOK_TEMPLATES_PATH,
        templatesSharedRoot
      );

      const resolveUniqueTemplateUserRoot = (userId: number, name: string) => {
        const firstName = sanitizePathSegment(name.split(/\s+/)[0] ?? "", `User ${userId}`);
        const base = joinPathSegments([...splitPathSegments(NOTEBOOK_TEMPLATES_PATH), firstName]);
        if (!usedFolderPaths.has(base.toLowerCase())) {
          usedFolderPaths.add(base.toLowerCase());
          return base;
        }
        const withId = joinPathSegments([...splitPathSegments(NOTEBOOK_TEMPLATES_PATH), `${firstName}-${userId}`]);
        if (!usedFolderPaths.has(withId.toLowerCase())) {
          usedFolderPaths.add(withId.toLowerCase());
          return withId;
        }
        let idx = 2;
        while (usedFolderPaths.has(`${withId}-${idx}`.toLowerCase())) {
          idx += 1;
        }
        const fallback = `${withId}-${idx}`;
        usedFolderPaths.add(fallback.toLowerCase());
        return fallback;
      };

      const cryoContainerCount = await db.get<{ count: number }>(
        "SELECT COUNT(*) as count FROM cryo_containers"
      );
      if (!cryoContainerCount || cryoContainerCount.count === 0) {
        const seedOwnerUserId = allUsers[0]?.id ?? null;
        for (const container of DEFAULT_CRYO_CONTAINERS) {
          await db.run(
            `INSERT INTO cryo_containers
             (id, name, type, parent_container_id, slot_position, location_label, capacity, owner, color, session_date, microscope_container_id, instrument_registry_id, sort_order, created_by, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            container.id,
            container.name,
            container.type,
            container.parentContainerId,
            container.slotPosition,
            container.locationLabel,
            container.capacity,
            container.owner,
            container.color,
            container.sessionDate,
            container.microscopeContainerId,
            container.instrumentRegistryId,
            container.sortOrder,
            seedOwnerUserId,
            migrationNow,
            migrationNow
          );
        }
      }

      for (const userRow of allUsers) {
        const existingTemplateRoot = await db.get<{ path: string }>(
          `SELECT path
           FROM notebook_folders
           WHERE owner_user_id = ?
             AND LOWER(path) LIKE LOWER(?)
             AND LOWER(path) <> LOWER(?)
             AND LOWER(path) <> LOWER(?)
             AND LOWER(path) NOT LIKE LOWER(?)
           ORDER BY LENGTH(path) ASC, path ASC
           LIMIT 1`,
          userRow.id,
          `${NOTEBOOK_TEMPLATES_PATH}/%`,
          NOTEBOOK_TEMPLATES_PATH,
          NOTEBOOK_TEMPLATES_SHARED_PATH,
          `${NOTEBOOK_TEMPLATES_SHARED_PATH}/%`
        );
        const templateRoot = existingTemplateRoot?.path ?? resolveUniqueTemplateUserRoot(userRow.id, userRow.name);
        usedFolderPaths.add(templateRoot.toLowerCase());
        await db.run(
          `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT(path) DO UPDATE SET
             owner_user_id = COALESCE(notebook_folders.owner_user_id, excluded.owner_user_id),
             updated_at = excluded.updated_at`,
          templateRoot,
          userRow.id,
          userRow.id,
          migrationNow,
          migrationNow
        );
      }

      const ensureFolderPath = async (fullPath: string, ownerUserId: number | null, actorUserId: number | null) => {
        const segments = splitPathSegments(fullPath);
        for (let depth = 1; depth <= segments.length; depth += 1) {
          const pathAtDepth = joinPathSegments(segments.slice(0, depth));
          const ownerAtDepth = resolveNotebookFolderOwner(pathAtDepth, depth >= 2 ? ownerUserId : null);
          await db.run(
            `INSERT INTO notebook_folders (path, owner_user_id, created_by_user_id, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(path) DO UPDATE SET
               owner_user_id = COALESCE(notebook_folders.owner_user_id, excluded.owner_user_id),
               updated_at = excluded.updated_at`,
            pathAtDepth,
            ownerAtDepth,
            actorUserId,
            migrationNow,
            migrationNow
          );
        }
      };

      const entryRows = await db.all<
        Array<{ id: number; project: string | null; created_by_user_id: number | null; created_by: number | null }>
      >("SELECT id, project, created_by_user_id, created_by FROM entries");
      for (const row of entryRows) {
        const ownerId = row.created_by_user_id ?? row.created_by ?? null;
        const ownerRoot = ownerId != null ? (ownerRootById.get(ownerId) ?? sharedRoot) : sharedRoot;
        const normalizedProject = normalizeNotebookProjectPath(row.project, ownerRoot);
        if ((row.project ?? "") !== normalizedProject) {
          await db.run("UPDATE entries SET project = ? WHERE id = ?", normalizedProject, row.id);
        }
        await ensureFolderPath(normalizedProject, ownerId, ownerId);
      }

      const versionRows = await db.all<
        Array<{ id: number; project: string | null; owner_user_id: number | null }>
      >(
        `SELECT ev.id, ev.project, COALESCE(e.created_by_user_id, e.created_by) AS owner_user_id
         FROM entry_versions ev
         JOIN entries e ON e.id = ev.entry_id`
      );
      for (const row of versionRows) {
        const ownerRoot = row.owner_user_id != null ? (ownerRootById.get(row.owner_user_id) ?? sharedRoot) : sharedRoot;
        const normalizedProject = normalizeNotebookProjectPath(row.project, ownerRoot);
        if ((row.project ?? "") !== normalizedProject) {
          await db.run("UPDATE entry_versions SET project = ? WHERE id = ?", normalizedProject, row.id);
        }
      }

      const normalizeFolderPath = (rawPath: string, ownerUserId: number | null) => {
        const normalizedRaw = joinPathSegments(splitPathSegments(rawPath));
        if (!normalizedRaw) return null;
        const normalizedRawLower = normalizedRaw.toLowerCase();
        if (normalizedRawLower === NOTEBOOK_ROOT_PATH.toLowerCase()) return NOTEBOOK_ROOT_PATH;
        if (normalizedRawLower === NOTEBOOK_TEMPLATES_PATH.toLowerCase()) return NOTEBOOK_TEMPLATES_PATH;
        const ownerRoot = ownerUserId != null ? (ownerRootById.get(ownerUserId) ?? sharedRoot) : sharedRoot;
        return normalizeNotebookProjectPath(normalizedRaw, ownerRoot);
      };

      // Remove legacy pseudo "Unfiled" folder levels by remapping paths to the normalized structure.
      const folderRows = await db.all<Array<{ path: string; owner_user_id: number | null }>>(
        "SELECT path, owner_user_id FROM notebook_folders ORDER BY LENGTH(path) ASC, path ASC"
      );
      for (const row of folderRows) {
        const normalizedPath = normalizeFolderPath(row.path, row.owner_user_id);
        if (!normalizedPath || normalizedPath === row.path) continue;
        const target = await db.get<{ owner_user_id: number | null }>(
          "SELECT owner_user_id FROM notebook_folders WHERE path = ?",
          normalizedPath
        );
        if (target) {
          await db.run(
            "UPDATE notebook_folders SET owner_user_id = COALESCE(owner_user_id, ?), updated_at = ? WHERE path = ?",
            row.owner_user_id,
            migrationNow,
            normalizedPath
          );
          await db.run("DELETE FROM notebook_folders WHERE path = ?", row.path);
        } else {
          await db.run(
            "UPDATE notebook_folders SET path = ?, updated_at = ? WHERE path = ?",
            normalizedPath,
            migrationNow,
            row.path
          );
        }
      }

      const templateCount = (await db.get<{ count: number }>(
        "SELECT COUNT(*) as count FROM templates"
      )) ?? { count: 0 };
      if (templateCount.count === 0) {
        const now = new Date().toISOString();
        await db.run(
          "INSERT INTO templates (name, project, content_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
          "Experiment Log",
          "General",
          "<h2>Experiment Overview</h2><p><strong>Objective:</strong> </p><p><strong>Date:</strong> </p><h3>Materials</h3><ul><li></li></ul><h3>Procedure</h3><ol><li></li></ol><h3>Observations</h3><p></p><h3>Results</h3><p></p>",
          now,
          now
        );
        await db.run(
          "INSERT INTO templates (name, project, content_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
          "PCR Protocol",
          "Molecular Biology",
          "<h2>PCR Protocol</h2><p><strong>Template:</strong> </p><p><strong>Primers:</strong> </p><p><strong>Polymerase:</strong> </p><h3>Reaction Mix</h3><ul><li></li></ul><h3>Thermocycler</h3><ol><li></li></ol>",
          now,
          now
        );
        await db.run(
          "INSERT INTO templates (name, project, content_html, created_at, updated_at) VALUES (?, ?, ?, ?, ?)",
          "Notebook Entry",
          "General",
          "<h2>Entry</h2><p><strong>Context:</strong> </p><p><strong>Next Steps:</strong> </p>",
          now,
          now
        );
      }

      return db;
    });
  }

  return dbPromise;
}
