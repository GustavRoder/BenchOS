import { ChevronDown, ChevronRight, PencilLine, Tags } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";

import type { RegistryItem, StorageDrawer, StorageDrawerSlot, StorageRack } from "../../types";
import type { StorageController } from "../../hooks/useStorageData";
import { getStorageRackDisplayName } from "./storageDisplay";

const BUTTON_STYLE = {
  height: 30,
  borderRadius: 6,
  border: "1px solid var(--border)",
  background: "var(--panel)",
  color: "var(--ink)",
  padding: "0 12px",
  fontSize: 12,
  display: "inline-flex",
  alignItems: "center",
  gap: 6
} satisfies CSSProperties;

const SUBTLE_BUTTON_STYLE = {
  ...BUTTON_STYLE,
  height: 28,
  background: "var(--ui-subtle)"
} satisfies CSSProperties;

const DANGER_BUTTON_STYLE = {
  ...SUBTLE_BUTTON_STYLE,
  color: "var(--danger-text)",
  border: "1px solid color-mix(in srgb, var(--danger-text) 18%, var(--border))"
} satisfies CSSProperties;

const SLOT_BUTTON_STYLE = {
  ...SUBTLE_BUTTON_STYLE,
  height: 24,
  borderRadius: 10,
  padding: "0 10px",
  fontSize: 10
} satisfies CSSProperties;

const SLOT_DANGER_BUTTON_STYLE = {
  ...SLOT_BUTTON_STYLE,
  color: "var(--danger-text)",
  border: "1px solid color-mix(in srgb, var(--danger-text) 18%, var(--border))"
} satisfies CSSProperties;

type SlotTarget = {
  drawer: StorageDrawer;
  slotIndex: number;
  slot: StorageDrawerSlot | null;
};

function Modal({
  title,
  open,
  onClose,
  children
}: {
  title: string;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal cryo-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <h3>{title}</h3>
          <button type="button" style={BUTTON_STYLE} onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function OwnerForm(props: {
  currentUserId: number | null | undefined;
  ownerOptions: StorageController["ownerOptions"];
  onSave: (payload: { ownerUserId?: number | null; ownerLabel?: string | null }) => Promise<void>;
}) {
  const { currentUserId, ownerOptions, onSave } = props;
  const [ownerUserId, setOwnerUserId] = useState(currentUserId != null ? String(currentUserId) : "");

  useEffect(() => {
    setOwnerUserId(currentUserId != null ? String(currentUserId) : "");
  }, [currentUserId]);

  return (
    <div className="storage-owner-form">
      <label>
        <span>Linked user</span>
        <div className="storage-owner-form-row">
          <select value={ownerUserId} onChange={(event) => setOwnerUserId(event.target.value)}>
            <option value="">None</option>
            {ownerOptions.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.name}
              </option>
            ))}
          </select>
          <button
            type="button"
            style={BUTTON_STYLE}
            onClick={() =>
              void onSave({
                ownerUserId: ownerUserId ? Number(ownerUserId) : null,
                ownerLabel: null
              })
            }
          >
            Save owner
          </button>
        </div>
      </label>
    </div>
  );
}

function formatStoragePosition(rack: StorageRack) {
  return `Row ${rack.rowIndex + 1}, Position ${rack.columnIndex + 1}`;
}

function formatStorageColumnPosition(columnIndex: number) {
  return `Position ${columnIndex + 1}`;
}

function formatDateLabel(value: unknown) {
  if (typeof value !== "string" || !value.trim()) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString();
}

function getRegistryMetadataHighlights(item: Pick<RegistryItem, "metadata"> | null) {
  const metadata = item?.metadata ?? null;
  if (!metadata) return [];
  const highlights: Array<{ label: string; value: string }> = [];
  if (metadata.concentrationUm != null) {
    highlights.push({ label: "Concentration", value: `${metadata.concentrationUm} uM` });
  }
  const purifiedDate = formatDateLabel(metadata.preppedOn ?? metadata.harvestDate);
  if (purifiedDate) {
    highlights.push({ label: "Date purified", value: purifiedDate });
  }
  if (metadata.aliquotCount != null) {
    highlights.push({ label: "# Aliquots", value: `${metadata.aliquotCount}` });
  }
  return highlights;
}

function getRackCapacityStatus(occupiedSlots: number, totalSlots: number) {
  if (totalSlots <= 0) {
    return { label: "No storage", tone: "empty" as const, detail: "0%" };
  }
  const fillRatio = occupiedSlots / totalSlots;
  if (fillRatio >= 1) {
    return { label: "Full", tone: "full" as const, detail: "100%" };
  }
  if (fillRatio >= 0.7) {
    return { label: "Limited space", tone: "limited" as const, detail: `${Math.round(fillRatio * 100)}%` };
  }
  if (fillRatio > 0) {
    return { label: "Space available", tone: "available" as const, detail: `${Math.round(fillRatio * 100)}%` };
  }
  return { label: "Open space", tone: "open" as const, detail: "0%" };
}

export default function StorageView({
  storage,
  isAdmin
}: {
  storage: StorageController;
  isAdmin: boolean;
}) {
  const freezer = storage.selectedFreezer;
  const selectedRack = storage.selectedRack;
  const freezerRacks = storage.getRacksForFreezer(freezer?.id ?? null);
  const rackDrawers = storage.getDrawersForRack(selectedRack?.id ?? null);
  const registryItemsById = useMemo(() => new Map(storage.registryItems.map((item) => [item.id, item])), [storage.registryItems]);
  const rackOccupancyById = useMemo(() => {
    const next = new Map<
      string,
      {
        occupiedSlots: number;
        totalSlots: number;
      }
    >();
    freezerRacks.forEach((rack) => {
      const drawers = storage.getDrawersForRack(rack.id);
      const totalSlots = drawers.length * 4;
      const occupiedSlots = drawers.reduce(
        (sum, drawer) =>
          sum +
          storage.getSlotsForDrawer(drawer.id).filter((slot) => slot.slotIndex < 4 && (slot.kind === "registry" || slot.kind === "custom_label"))
            .length,
        0
      );
      next.set(rack.id, { occupiedSlots, totalSlots });
    });
    return next;
  }, [freezerRacks, storage]);

  const [labelTarget, setLabelTarget] = useState<SlotTarget | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [assignmentTarget, setAssignmentTarget] = useState<SlotTarget | null>(null);
  const [registrySearch, setRegistrySearch] = useState("");
  const [registryKindFilter, setRegistryKindFilter] = useState("all");
  const [registrySortMode, setRegistrySortMode] = useState<"kind" | "name">("kind");
  const [selectedRegistryId, setSelectedRegistryId] = useState("");
  const [expandedDrawerId, setExpandedDrawerId] = useState<string | null>(null);
  const drawerRowRefs = useRef<Record<string, HTMLElement | null>>({});

  const registryKinds = useMemo(
    () => Array.from(new Set(storage.registryItems.map((item) => item.kind).filter(Boolean))).sort((left, right) => left.localeCompare(right)),
    [storage.registryItems]
  );

  const visibleRegistryItems = useMemo(() => {
    const query = registrySearch.trim().toLowerCase();
    return [...storage.registryItems]
      .filter((item) => (registryKindFilter === "all" ? true : item.kind === registryKindFilter))
      .filter((item) => {
        if (!query) return true;
        return `${item.name} ${item.kind} ${item.description ?? ""}`.toLowerCase().includes(query);
      })
      .sort((left, right) => {
        if (registrySortMode === "name") {
          return left.name.localeCompare(right.name) || left.kind.localeCompare(right.kind);
        }
        return left.kind.localeCompare(right.kind) || left.name.localeCompare(right.name);
      });
  }, [registryKindFilter, registrySearch, registrySortMode, storage.registryItems]);

  useEffect(() => {
    if (!labelTarget) return;
    setLabelDraft(labelTarget.slot?.kind === "custom_label" ? labelTarget.slot.customLabel ?? "" : "");
  }, [labelTarget]);

  useEffect(() => {
    if (!assignmentTarget) return;
    const currentRegistryId =
      assignmentTarget.slot?.kind === "registry" && assignmentTarget.slot.registryId != null
        ? String(assignmentTarget.slot.registryId)
        : visibleRegistryItems[0]
      ? String(visibleRegistryItems[0].id)
      : "";
    setSelectedRegistryId(currentRegistryId);
  }, [assignmentTarget, visibleRegistryItems]);

  const rackDrawerKey = useMemo(() => rackDrawers.map((drawer) => drawer.id).join("|"), [rackDrawers]);

  useEffect(() => {
    setExpandedDrawerId(rackDrawers[0]?.id ?? null);
  }, [rackDrawerKey, selectedRack?.id, rackDrawers]);

  const scrollDrawerRowIntoView = (drawerId: string) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        drawerRowRefs.current[drawerId]?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      });
    });
  };

  const selectedRegistryItem = selectedRegistryId ? registryItemsById.get(Number(selectedRegistryId)) ?? null : null;

  return (
    <section className="storage-view content-page">
      <div className="storage-layout">
        <div className="storage-column">
          <div className="cryo-card">
            <div className="cryo-card-header">
              <div>
                <h3>{freezer ? freezer.name : "Freezer workspace"}</h3>
              </div>
            </div>
            {freezer ? (
              <div className="storage-freezer-rows">
                {freezer.rows.map((row) => (
                  <div key={row.rowIndex} className="storage-freezer-row">
                    <div className="storage-rack-grid">
                      {freezerRacks
                        .filter((candidate) => candidate.rowIndex === row.rowIndex)
                        .map((candidate) => (
                          (() => {
                            const occupancy = rackOccupancyById.get(candidate.id) ?? { occupiedSlots: 0, totalSlots: 0 };
                            const capacityStatus = getRackCapacityStatus(occupancy.occupiedSlots, occupancy.totalSlots);
                            return (
                              <button
                                key={candidate.id}
                                type="button"
                                className={`storage-rack-tile ${selectedRack?.id === candidate.id ? "active" : ""}`}
                                onClick={() => storage.handleSelectRack(candidate.id)}
                              >
                                <div className="storage-rack-tile-body">
                                  <strong className="storage-tile-title">{formatStorageColumnPosition(candidate.columnIndex)}</strong>
                                  <span className="storage-rack-owner-line">{getStorageRackDisplayName(candidate)}</span>
                                  <span className="storage-rack-capacity-line">
                                    {occupancy.occupiedSlots}/{occupancy.totalSlots} slots used
                                  </span>
                                </div>
                                <span className={`storage-rack-capacity-badge storage-rack-capacity-badge-${capacityStatus.tone}`}>
                                  {capacityStatus.label}
                                </span>
                              </button>
                            );
                          })()
                        ))}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty">No freezers yet.</div>
            )}
          </div>
        </div>

        <div className="storage-column storage-detail-column">
          <div className="cryo-card storage-rack-workspace">
            {freezer ? selectedRack ? (
              <div className="cryo-card-header">
                <div>
                  <h3>{`Freezer location (${formatStoragePosition(selectedRack)})`}</h3>
                  <p>Search, add, and update entries here.</p>
                </div>
              </div>
            ) : null : (
              <div className="cryo-card-header">
                <div>
                  <h3>Storage</h3>
                  <p>Choose a freezer from the sidebar to begin.</p>
                </div>
              </div>
            )}

            {freezer ? (
              <div className="storage-rack-workspace-body">
                {!selectedRack ? (
                  <section className="storage-splash-panel">
                    <p>{`Welcome to ${freezer.name}. Search, add, and update entries here.`}</p>
                  </section>
                ) : (
                  <>
                    <section className="storage-rack-detail-stack">
                      <div className="storage-rack-summary-card">
                        <div className="storage-rack-summary-header">
                          <div>
                            <h4>{getStorageRackDisplayName(selectedRack)}</h4>
                            <p>{formatStoragePosition(selectedRack)}</p>
                          </div>
                        </div>
                        {isAdmin ? (
                          <OwnerForm
                            currentUserId={selectedRack.ownerUserId}
                            ownerOptions={storage.ownerOptions}
                            onSave={(payload) => storage.updateRackOwner(selectedRack.id, payload)}
                          />
                        ) : null}
                      </div>
                      <div className="storage-drawer-inline-list">
                        {rackDrawers.map((drawer, drawerIndex) => {
                          const drawerSlots = storage.getSlotsForDrawer(drawer.id);
                          const isExpanded = expandedDrawerId === drawer.id;
                          return (
                            <article
                              key={drawer.id}
                              ref={(element) => {
                                drawerRowRefs.current[drawer.id] = element;
                              }}
                              className={`storage-drawer-inline-row ${isExpanded ? "expanded" : "collapsed"}`}
                            >
                              <button
                                type="button"
                                className="storage-drawer-inline-toggle"
                                onClick={() =>
                                  setExpandedDrawerId((current) => {
                                    const nextDrawerId = current === drawer.id ? null : drawer.id;
                                    if (nextDrawerId) {
                                      scrollDrawerRowIntoView(nextDrawerId);
                                    }
                                    return nextDrawerId;
                                  })
                                }
                              >
                                <div className="storage-drawer-inline-label">
                                  <strong>{drawer.name}</strong>
                                </div>
                                {isExpanded ? <ChevronDown size={18} /> : <ChevronRight size={18} />}
                              </button>
                              {isExpanded ? (
                                <div className="storage-drawer-inline-content">
                                  <div className="storage-drawer-inline-positions">
                                    {Array.from({ length: 4 }, (_, slotIndex) => {
                                      const slot = drawerSlots.find((candidate) => candidate.slotIndex === slotIndex) ?? null;
                                      const isCustomLabel = slot?.kind === "custom_label";
                                      const registryEntry =
                                        slot?.kind === "registry" && slot.registryId != null
                                          ? registryItemsById.get(slot.registryId) ?? null
                                          : null;
                                      const hasRegistryEntry = registryEntry !== null;
                                      const metadataHighlights = getRegistryMetadataHighlights(registryEntry);
                                      return (
                                        <div key={`${drawer.id}-${slotIndex}`} className="storage-slot-card">
                                          <div className="storage-slot-card-top">
                                            <div className="storage-slot-card-header">
                                              <div className="storage-slot-card-title">
                                                <div className="storage-slot-card-title-row">
                                                  <strong>{`Position ${slotIndex + 1}`}</strong>
                                                  {isCustomLabel ? <PencilLine size={12} /> : null}
                                                  {hasRegistryEntry ? <Tags size={12} /> : null}
                                                </div>
                                                {isCustomLabel ? <span>Custom label</span> : null}
                                                {hasRegistryEntry ? <span>{registryEntry.kind}</span> : null}
                                              </div>
                                            </div>
                                            <div className="storage-slot-actions">
                                              <button
                                                type="button"
                                                style={SLOT_BUTTON_STYLE}
                                                onClick={() => setLabelTarget({ drawer, slotIndex, slot })}
                                              >
                                                <PencilLine size={14} />
                                                Custom
                                              </button>
                                              <button
                                                type="button"
                                                style={SLOT_BUTTON_STYLE}
                                                onClick={() => setAssignmentTarget({ drawer, slotIndex, slot })}
                                              >
                                                <Tags size={14} />
                                                Registry
                                              </button>
                                              {slot ? (
                                                <button
                                                  type="button"
                                                  style={SLOT_DANGER_BUTTON_STYLE}
                                                  onClick={() => void storage.clearDrawerSlot(drawer.id, slotIndex)}
                                                >
                                                  Clear
                                                </button>
                                              ) : null}
                                            </div>
                                          </div>

                                          <div className="storage-slot-card-body">
                                            {isCustomLabel ? (
                                              <div className="storage-slot-primary">{slot.customLabel}</div>
                                            ) : hasRegistryEntry ? (
                                              <div className="storage-slot-content">
                                                <div className="storage-slot-primary">{registryEntry.name}</div>
                                                {metadataHighlights.length > 0 ? (
                                                  <div className="storage-slot-metadata">
                                                    {metadataHighlights.map((highlight) => (
                                                      <div key={highlight.label} className="storage-slot-metadata-chip">
                                                        <span>{highlight.label}</span>
                                                        <strong>{highlight.value}</strong>
                                                      </div>
                                                    ))}
                                                  </div>
                                                ) : null}
                                              </div>
                                            ) : (
                                              <div className="storage-slot-empty">Empty</div>
                                            )}
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                </div>
                              ) : null}
                            </article>
                          );
                        })}
                      </div>
                    </section>
                  </>
                )}
              </div>
            ) : (
              <div className="empty">Choose a freezer from the sidebar to begin.</div>
            )}
          </div>
        </div>
      </div>

      <Modal
        title={
          labelTarget ? `${labelTarget.drawer.name} • Position ${labelTarget.slotIndex + 1} • Custom label` : "Custom label"
        }
        open={Boolean(labelTarget)}
        onClose={() => setLabelTarget(null)}
      >
        <div className="storage-form-grid">
          <label>
            <span>Label</span>
            <input value={labelDraft} onChange={(event) => setLabelDraft(event.target.value)} placeholder="Enter a custom label" />
          </label>
          <div className="storage-inline-actions">
            <button
              type="button"
              style={BUTTON_STYLE}
              disabled={!labelTarget || !labelDraft.trim()}
              onClick={async () => {
                if (!labelTarget || !labelDraft.trim()) return;
                await storage.updateCustomLabel({
                  drawerId: labelTarget.drawer.id,
                  slotIndex: labelTarget.slotIndex,
                  label: labelDraft.trim()
                });
                setLabelTarget(null);
              }}
            >
              Save label
            </button>
          </div>
        </div>
      </Modal>

      <Modal
        title={
          assignmentTarget
            ? `${assignmentTarget.drawer.name} • Position ${assignmentTarget.slotIndex + 1} • Assign registry entry`
            : "Assign registry entry"
        }
        open={Boolean(assignmentTarget)}
        onClose={() => setAssignmentTarget(null)}
      >
        <div className="storage-form-grid">
          <label>
            <span>Search registry</span>
            <input value={registrySearch} onChange={(event) => setRegistrySearch(event.target.value)} placeholder="Search by name or kind" />
          </label>
          <div className="storage-assignment-filters">
            <label>
              <span>Kind</span>
              <select value={registryKindFilter} onChange={(event) => setRegistryKindFilter(event.target.value)}>
                <option value="all">All kinds</option>
                {registryKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {kind}
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Sort</span>
              <select value={registrySortMode} onChange={(event) => setRegistrySortMode(event.target.value as "kind" | "name")}>
                <option value="kind">Kind</option>
                <option value="name">Name</option>
              </select>
            </label>
          </div>
          <label>
            <span>Registry entry</span>
            <select value={selectedRegistryId} onChange={(event) => setSelectedRegistryId(event.target.value)} size={Math.min(Math.max(visibleRegistryItems.length, 4), 10)}>
              {visibleRegistryItems.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name} ({item.kind})
                  {item.storageAssignment ? ` • ${item.storageAssignment.locationLabel}` : ""}
                </option>
              ))}
            </select>
          </label>
          {selectedRegistryItem ? (
            <div className="storage-slot-picker-preview">
              <strong>{selectedRegistryItem.name}</strong>
              <span>{selectedRegistryItem.kind}</span>
              <div className="storage-slot-metadata">
                {getRegistryMetadataHighlights(selectedRegistryItem).map((highlight) => (
                  <div key={highlight.label} className="storage-slot-metadata-chip">
                    <span>{highlight.label}</span>
                    <strong>{highlight.value}</strong>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
          <div className="storage-inline-actions">
            <button
              type="button"
              style={BUTTON_STYLE}
              disabled={!assignmentTarget || !selectedRegistryId}
              onClick={async () => {
                if (!assignmentTarget || !selectedRegistryId) return;
                await storage.assignRegistryItem({
                  registryId: Number(selectedRegistryId),
                  drawerId: assignmentTarget.drawer.id,
                  slotIndex: assignmentTarget.slotIndex
                });
                setAssignmentTarget(null);
              }}
            >
              Assign registry entry
            </button>
          </div>
        </div>
      </Modal>
    </section>
  );
}
