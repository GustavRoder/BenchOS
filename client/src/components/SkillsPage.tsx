import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Power } from "lucide-react";
import {
  fetchAgentSkills,
  fetchSharedSkillContent,
  setAgentSkillOverride,
  type AgentSkillShareRequestSummary,
  type AgentSharedSkillContent,
  type AgentSkillSummary
} from "../api";
import { useLocalWorkspaceSidebar } from "../hooks/useLocalWorkspaceSidebar";
import { useSidebarWidthCompact } from "../hooks/useSidebarWidthCompact";
import WorkspaceSidebarChatAction from "./WorkspaceSidebarChatAction";

type SkillsPageProps = {
  active: boolean;
  isAdmin: boolean;
  refreshTick?: number;
  onOpenChat: () => void;
};

type SkillsTab = "requests" | "shared" | "review";

function skillKey(skill: AgentSkillSummary) {
  return `${skill.scope}:${skill.relativePath}`;
}

function formatDateTime(value?: string | null) {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString();
}

type SkillsDetailFieldProps = {
  label: string;
  value?: string | null;
  children?: ReactNode;
  compact?: boolean;
};

function SkillsDetailField({ label, value, children, compact = false }: SkillsDetailFieldProps) {
  return (
    <div className={`skills-detail-field${compact ? " compact" : ""}`}>
      <strong className="skills-detail-label">{label}:</strong>
      {children ?? <div className="skills-detail-value">{value || "-"}</div>}
    </div>
  );
}

type SkillsDocumentPanelProps = {
  label: string;
  content: string;
  note?: string;
};

function SkillsDocumentPanel({ label, content, note }: SkillsDocumentPanelProps) {
  return (
    <div className="skills-document-panel">
      <div className="skills-section-header">
        <div>
          <strong className="skills-detail-label">{label}</strong>
          {note ? <p className="skills-document-note">{note}</p> : null}
        </div>
      </div>
      <pre className="skills-document-view">{content}</pre>
    </div>
  );
}

export default function SkillsPage({ active, isAdmin, refreshTick = 0, onOpenChat }: SkillsPageProps) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const [skills, setSkills] = useState<AgentSkillSummary[]>([]);
  const [shareRequests, setShareRequests] = useState<AgentSkillShareRequestSummary[]>([]);
  const [selectedSkillKey, setSelectedSkillKey] = useState<string | null>(null);
  const [selectedRequestId, setSelectedRequestId] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [sharedSkillContent, setSharedSkillContent] = useState<AgentSharedSkillContent | null>(null);
  const [sharedSkillContentLoading, setSharedSkillContentLoading] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<SkillsTab>("requests");
  const {
    sidebarCollapsed,
    layoutStyle,
    resizerTitle,
    handleResizePointerDown,
    toggleSidebarCollapsed
  } = useLocalWorkspaceSidebar({
    storageKey: "labbook.skillsSidebar",
    defaultWidth: 300,
    minWidth: 200,
    maxWidth: 400
  });
  const sidebarToolbarCompact = useSidebarWidthCompact(sidebarRef, 290);

  const loadCatalog = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const catalog = await fetchAgentSkills();
      const nextSkills = Array.isArray(catalog.skills) ? catalog.skills : [];
      const nextShareRequests = Array.isArray(catalog.shareRequests) ? catalog.shareRequests : [];
      setSkills(nextSkills.filter((skill) => skill.scope === "shared"));
      setShareRequests(nextShareRequests);
      setSelectedSkillKey((current) => {
        if (current && nextSkills.some((skill) => skillKey(skill) === current)) {
          return current;
        }
        const firstSharedSkill = nextSkills.find((skill) => skill.scope === "shared") ?? null;
        return firstSharedSkill ? skillKey(firstSharedSkill) : null;
      });
      setSelectedRequestId((current) => {
        if (current && nextShareRequests.some((request) => request.id === current)) {
          return current;
        }
        return nextShareRequests[0]?.id ?? null;
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load skills.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void loadCatalog();
  }, [active, loadCatalog, refreshTick]);

  const sharedSkills = useMemo(() => skills.filter((skill) => skill.scope === "shared"), [skills]);
  const selectedSkill = useMemo(
    () => sharedSkills.find((skill) => skillKey(skill) === selectedSkillKey) ?? null,
    [selectedSkillKey, sharedSkills]
  );
  const selectedRequest = useMemo(
    () => shareRequests.find((request) => request.id === selectedRequestId) ?? null,
    [selectedRequestId, shareRequests]
  );
  const pendingRequests = useMemo(() => shareRequests.filter((request) => request.status === "pending"), [shareRequests]);
  const listHeading = tab === "shared" ? "Shared Skills" : tab === "review" ? "Review Queue" : "My Requests";
  const loadingLabel = tab === "shared" ? "Loading shared skills..." : "Loading requests...";
  const emptyLabel = tab === "shared" ? "No shared skills found." : "No share requests recorded.";

  useEffect(() => {
    if (tab === "shared") {
      const next = sharedSkills[0] ?? null;
      if (!selectedSkill && next) {
        setSelectedSkillKey(skillKey(next));
      }
      return;
    }
    const next = shareRequests[0] ?? null;
    if (!selectedRequest && next) {
      setSelectedRequestId(next.id);
    }
  }, [selectedRequest, selectedSkill, shareRequests, sharedSkills, tab]);

  useEffect(() => {
    if (!active || tab !== "shared" || !selectedSkill) {
      setSharedSkillContent(null);
      setSharedSkillContentLoading(false);
      return;
    }
    let cancelled = false;
    setSharedSkillContentLoading(true);
    setError(null);
    fetchSharedSkillContent(selectedSkill.relativePath)
      .then((content) => {
        if (cancelled) return;
        setSharedSkillContent(content);
      })
      .catch((loadError) => {
        if (cancelled) return;
        setSharedSkillContent(null);
        setError(loadError instanceof Error ? loadError.message : "Unable to load shared skill content.");
      })
      .finally(() => {
        if (!cancelled) {
          setSharedSkillContentLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [active, selectedSkill, tab]);

  const handleToggleShared = useCallback(async () => {
    if (!selectedSkill) return;
    setActionBusy(true);
    setError(null);
    setStatus(null);
    try {
      await setAgentSkillOverride(selectedSkill.name, !selectedSkill.effectiveEnabled);
      await loadCatalog();
      setStatus(!selectedSkill.effectiveEnabled ? "Shared skill enabled for you." : "Shared skill disabled for you.");
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : "Unable to update shared skill state.");
    } finally {
      setActionBusy(false);
    }
  }, [loadCatalog, selectedSkill]);

  return (
    <section className="skills-page content-page">
      <div
        className={`skills-page-shell local-workspace-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
        style={layoutStyle}
      >
        <aside ref={sidebarRef} className="sidebar workspace-sidebar-shell skills-sidebar-panel local-workspace-sidebar">
          <div className="sidebar-header minimal">
            <div className="sidebar-heading">
              <h2>Skills</h2>
            </div>
          </div>
          {tab === "shared" && selectedSkill ? (
            <div className="sidebar-toolbar">
              <div className="sidebar-toolbar-actions sidebar-toolbar-actions-single">
                <button
                  className="sidebar-toolbar-button"
                  type="button"
                  onClick={handleToggleShared}
                  disabled={actionBusy}
                  aria-label={selectedSkill.effectiveEnabled ? "Disable shared skill for me" : "Enable shared skill for me"}
                  title={selectedSkill.effectiveEnabled ? "Disable shared skill for me" : "Enable shared skill for me"}
                >
                  <Power size={14} />
                  {!sidebarToolbarCompact ? (
                    <span className="sidebar-toolbar-label">
                      {selectedSkill.effectiveEnabled ? "Disable" : "Enable"}
                    </span>
                  ) : null}
                </button>
              </div>
            </div>
          ) : null}

          <div className="workspace-sidebar-content">
            {error ? <div className="status">{error}</div> : null}
            {status ? <div className="status">{status}</div> : null}

            <div className="sidebar-list tree skills-sidebar-list">
              <div className="sidebar-section">
                <div className="sidebar-section-header">
                  <span>Views</span>
                </div>
                <button className={`entry-row skills-tab ${tab === "requests" ? "active" : ""}`} type="button" onClick={() => setTab("requests")}>
                  <span className="skills-tab-label">My Requests</span>
                  <span className="skills-tab-count">{shareRequests.length}</span>
                </button>
                <button className={`entry-row skills-tab ${tab === "shared" ? "active" : ""}`} type="button" onClick={() => setTab("shared")}>
                  <span className="skills-tab-label">Shared</span>
                  <span className="skills-tab-count">{sharedSkills.length}</span>
                </button>
                {isAdmin ? (
                  <button className={`entry-row skills-tab ${tab === "review" ? "active" : ""}`} type="button" onClick={() => setTab("review")}>
                    <span className="skills-tab-label">Review</span>
                    <span className="skills-tab-count">{pendingRequests.length}</span>
                  </button>
                ) : null}
              </div>

              <div className="sidebar-section">
                <div className="sidebar-section-header">
                  <span>{listHeading}</span>
                </div>
                <div className="skills-list">
                  {loading ? <div className="empty">{loadingLabel}</div> : null}
                  {!loading && tab === "shared" && sharedSkills.length === 0 ? <div className="empty">{emptyLabel}</div> : null}
                  {!loading && tab !== "shared" && shareRequests.length === 0 ? <div className="empty">{emptyLabel}</div> : null}
                  {tab === "shared"
                    ? sharedSkills.map((skill) => (
                        <button
                          key={skillKey(skill)}
                          className={`entry-row skills-list-item ${selectedSkillKey === skillKey(skill) ? "active" : ""}`}
                          type="button"
                          onClick={() => {
                            setSelectedSkillKey(skillKey(skill));
                            setStatus(null);
                            setError(null);
                          }}
                        >
                          <span className="entry-title">{skill.name}</span>
                          <span className="skills-list-item-summary">{skill.description}</span>
                          <span className="skills-list-item-meta">{skill.effectiveEnabled ? "Enabled" : "Disabled"}</span>
                        </button>
                      ))
                    : shareRequests.map((request) => (
                        <button
                          key={request.id}
                          className={`entry-row skills-list-item ${selectedRequestId === request.id ? "active" : ""}`}
                          type="button"
                          onClick={() => {
                            setSelectedRequestId(request.id);
                            setStatus(null);
                            setError(null);
                          }}
                        >
                          <span className="entry-title">{request.skillName}</span>
                          <span className="skills-list-item-summary">{request.relativePath}</span>
                          <span className="skills-list-item-meta">{request.status}</span>
                        </button>
                      ))}
                </div>
              </div>
            </div>
          </div>
          <WorkspaceSidebarChatAction compact={sidebarToolbarCompact} onOpen={onOpenChat} />
        </aside>

        <button
          className="local-workspace-resizer"
          type="button"
          aria-label="Resize skills sidebar"
          title={resizerTitle}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={toggleSidebarCollapsed}
        />

        <div className="skills-main-panel local-workspace-main">
          <div className="skills-main-panel-body">
          {tab === "shared" ? (
            selectedSkill ? (
              <>
                <div className="skills-meta-grid">
                  <div className="skill-stat-card">
                    <SkillsDetailField label="Name" value={selectedSkill.name} compact />
                  </div>
                  <div className="skill-stat-card">
                    <SkillsDetailField label="Relative path" value={selectedSkill.relativePath} compact />
                  </div>
                  <div className="skill-stat-card">
                    <SkillsDetailField
                      label="Status"
                      value={selectedSkill.effectiveEnabled ? "Enabled for you" : "Disabled for you"}
                      compact
                    />
                  </div>
                </div>
                <div className="skills-content-grid">
                  <div className="skills-card-stack">
                    <div className="skills-note-block">
                      <SkillsDetailField label="Description" value={selectedSkill.description} />
                    </div>
                    <div className="skills-note-block">
                      <SkillsDetailField label="Source" value={selectedSkill.source ?? "manual host-managed shared skill"} />
                    </div>
                    <div className="skills-note-block">
                      <SkillsDetailField
                        label="Website restrictions"
                        value="Shared skill files are not editable from the website. They are mounted read-only into user sandboxes after host-side sync."
                      />
                    </div>
                    <div className="skills-note-block">
                      <SkillsDetailField
                        label="Viewer details"
                        value={`Read-only view of ${selectedSkill.relativePath}/SKILL.md${
                          sharedSkillContent ? `, updated ${formatDateTime(sharedSkillContent.modifiedAt)}.` : "."
                        }`}
                      />
                    </div>
                  </div>
                  <SkillsDocumentPanel
                    label="Shared SKILL.md"
                    note={
                      sharedSkillContentLoading
                        ? "Loading shared skill documentation..."
                        : "Read-only shared skill source mounted into the user sandbox."
                    }
                    content={
                      sharedSkillContentLoading
                        ? "Loading shared skill documentation..."
                        : sharedSkillContent?.contentMd || "No shared skill documentation available."
                    }
                  />
                </div>
              </>
            ) : (
              <div className="skills-empty-state">Select a shared skill to inspect its metadata.</div>
            )
          ) : selectedRequest ? (
            <>
              <div className="skills-meta-grid">
                <div className="skill-stat-card">
                  <SkillsDetailField label="Skill" value={selectedRequest.skillName} compact />
                </div>
                <div className="skill-stat-card">
                  <SkillsDetailField label="Submitted" value={formatDateTime(selectedRequest.createdAt)} compact />
                </div>
                <div className="skill-stat-card">
                  <SkillsDetailField label="Status" value={selectedRequest.status} compact />
                </div>
              </div>
              <div className="skills-content-grid">
                <div className="skills-card-stack">
                  <div className="skills-note-block">
                    <SkillsDetailField label="Relative path" value={selectedRequest.relativePath} />
                  </div>
                  {selectedRequest.note ? (
                    <div className="skills-note-block">
                      <SkillsDetailField label="Request note" value={selectedRequest.note} />
                    </div>
                  ) : null}
                  {selectedRequest.decisionNote ? (
                    <div className="skills-note-block">
                      <SkillsDetailField label="Reviewer note" value={selectedRequest.decisionNote} />
                    </div>
                  ) : null}
                  <div className="skills-note-block">
                    <SkillsDetailField
                      label="How to create and share private skills"
                      value={`Create the skill inside your sandbox using chat or benchos-cli skills create ..., test it there, then submit from inside the sandbox with benchos-cli skills request-share --name "${selectedRequest.skillName}" --path "${selectedRequest.relativePath}".`}
                    />
                  </div>
                  {tab === "review" ? (
                    <div className="skills-note-block">
                      <SkillsDetailField
                        label="Host-admin review workflow"
                        value={`1. Manually copy or update the shared skill under data/agents/shared-skills/${selectedRequest.relativePath}. 2. Run npm run skills:admin -- sync-shared in server. 3. Run npm run skills:admin -- approve ${selectedRequest.id} or reject ${selectedRequest.id}.`}
                      />
                    </div>
                  ) : null}
                </div>
                <SkillsDocumentPanel
                  label="Submitted snapshot"
                  note="Frozen content captured when the share request was submitted."
                  content={selectedRequest.submittedContentMd}
                />
              </div>
            </>
          ) : (
            <div className="skills-empty-state">
              <div>
                <p>No share requests selected.</p>
                <p className="muted">Private skills stay inside the agent sandbox. The website only shows request status.</p>
              </div>
            </div>
          )}
          </div>
        </div>
      </div>
    </section>
  );
}
