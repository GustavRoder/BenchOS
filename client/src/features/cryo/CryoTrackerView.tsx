import { Boxes, Database, Edit3, ImagePlus, Plus, RefreshCw, Shuffle, Trash2 } from "lucide-react";
import { useEffect, useMemo, useState, type ChangeEvent, type CSSProperties, type ReactNode } from "react";

import {
  deleteRegistryAttachment,
  fetchRegistry,
  fetchRegistryAttachments,
  toApiUrl,
  updateCryoGridMetadata as saveCryoGridMetadata,
  updateCryoGridStatus as saveCryoGridStatus,
  updateRegistryItem,
  uploadRegistryAttachment
} from "../../api";
import type {
  Attachment,
  CryoContainer,
  CryoGridCollectionRun,
  CryoGridStatus,
  CryoSlotOccupant,
  CryoSessionLoadEntry,
  CryoTrackedGrid,
  RegistryItem
} from "../../types";
import type { CryoTrackerController } from "../../hooks/useCryoTrackerData";
import {
  DEFAULT_PUCK_COLOR,
  formatContainerOccupancy,
  getContainerCapacity,
  getContainerColor
} from "./cryoContainerUtils";

const GRID_STATUSES: Record<CryoGridStatus, { label: string; color: string; bg: string }> = {
  made: { label: "Made", color: "#2563eb", bg: "#dbeafe" },
  clipped: { label: "Clipped", color: "#7c3aed", bg: "#ede9fe" },
  in_facility: { label: "In Facility", color: "#d97706", bg: "#fef3c7" },
  discarded: { label: "Discarded", color: "#b91c1c", bg: "#fee2e2" }
};

const GRID_TYPE_OPTIONS = [
  "UltrAuFoil 2/2",
  "Quantifoil 2/1"
] as const;

const MAGNIFICATION_OPTIONS = [130000, 165000] as const;

const CONTAINER_TYPES: Record<CryoContainer["type"], { label: string; icon: string; slots?: number; parent?: CryoContainer["type"] | null }> = {
  dewar: { label: "Dewar", icon: "◎", parent: null },
  puck_cane: { label: "Puck cane", icon: "┃", parent: "dewar" },
  puck: { label: "Puck", icon: "◉", parent: "puck_cane" },
  grid_box: { label: "Grid box", icon: "▣", slots: 4, parent: "puck" },
  grid_box_12: { label: "Clip box", icon: "◍", slots: 12, parent: "puck" },
  microscope_session: { label: "Microscope session", icon: "◌", parent: null },
  session_load: { label: "Session load", icon: "⊞", slots: 12, parent: "microscope_session" },
  microscope: { label: "Microscope", icon: "🔬", parent: null }
};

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

const DANGER_BUTTON_STYLE = {
  ...BUTTON_STYLE,
  background: "var(--danger-bg)",
  color: "var(--danger-text)",
  border: "1px solid color-mix(in srgb, var(--danger-text) 18%, var(--border))"
} satisfies CSSProperties;

function formatDateTime(value?: string | null) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  });
}

function formatDateOnly(value?: string | null) {
  if (!value) return "—";
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00` : value;
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString([], {
    year: "numeric",
    month: "short",
    day: "numeric"
  });
}

function normalizeEditorText(value: string) {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function normalizeEditorNumber(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

function normalizeEditorInteger(value: string) {
  const parsed = normalizeEditorNumber(value);
  return parsed != null && Number.isInteger(parsed) ? parsed : null;
}

type GridEditorState = {
  name: string;
  description: string;
  status: CryoGridStatus;
  gridProject: string;
  gridType: string;
  sampleConcentration: string;
  appliedVolumeUl: string;
  blotTimeS: string;
  humidityPercent: string;
  iceQuality: string;
  bestAreas: string;
  screeningNotes: string;
};

function createGridEditorState(grid?: CryoTrackedGrid | null): GridEditorState {
  return {
    name: grid?.name ?? "",
    description: grid?.description ?? "",
    status: grid?.currentStatus ?? "made",
    gridProject: String(grid?.metadata?.gridProject ?? ""),
    gridType: String(grid?.metadata?.gridType ?? ""),
    sampleConcentration:
      typeof grid?.metadata?.sampleConcentration === "string" && grid.metadata.sampleConcentration.trim()
        ? grid.metadata.sampleConcentration
        : grid?.metadata?.sampleConcentrationUm != null
          ? `${grid.metadata.sampleConcentrationUm} uM`
          : "",
    appliedVolumeUl: String(grid?.metadata?.appliedVolumeUl ?? ""),
    blotTimeS: String(grid?.metadata?.blotTimeS ?? ""),
    humidityPercent: String(grid?.metadata?.humidityPercent ?? ""),
    iceQuality: String(grid?.metadata?.iceQuality ?? ""),
    bestAreas: String(grid?.metadata?.bestAreas ?? ""),
    screeningNotes: String(grid?.metadata?.screeningNotes ?? "")
  };
}

type CollectionRunEditorState = {
  microscopeContainerId: string;
  microscopeName: string;
  sessionId: string;
  magnification: string;
  pixelSizeA: string;
  defocusRange: string;
  doseEPerA2: string;
  doseEPerPixPerS: string;
  exposureTimeS: string;
  fractions: string;
  frames: string;
  moviesCollected: string;
  notes: string;
};

function createCollectionRunEditorState(run?: CryoGridCollectionRun | null): CollectionRunEditorState {
  return {
    microscopeContainerId: run?.microscopeContainerId ?? "",
    microscopeName: run?.microscopeName ?? "",
    sessionId: run?.sessionId ?? "",
    magnification: run?.magnification != null ? String(run.magnification) : "",
    pixelSizeA: run?.pixelSizeA != null ? String(run.pixelSizeA) : "",
    defocusRange: run?.defocusRange ?? "",
    doseEPerA2: run?.doseEPerA2 != null ? String(run.doseEPerA2) : "",
    doseEPerPixPerS: run?.doseEPerPixPerS != null ? String(run.doseEPerPixPerS) : "",
    exposureTimeS: run?.exposureTimeS != null ? String(run.exposureTimeS) : "",
    fractions: run?.fractions != null ? String(run.fractions) : "",
    frames: run?.frames != null ? String(run.frames) : "",
    moviesCollected: run?.moviesCollected != null ? String(run.moviesCollected) : "",
    notes: run?.notes ?? ""
  };
}

function formatOccupantLabel(occupant: CryoSlotOccupant | null | undefined) {
  if (!occupant) return "Empty";
  if (occupant.isVisible) return occupant.displayName;
  return occupant.ownerName ? `Occupied • ${occupant.ownerName}` : "Occupied";
}

function formatOccupantTitle(occupant: CryoSlotOccupant | null | undefined, emptyLabel: string) {
  if (!occupant) return emptyLabel;
  if (occupant.isVisible) return occupant.displayName;
  return occupant.ownerName ? `Occupied by ${occupant.ownerName}` : "Occupied";
}

function CryoFloatingField({
  label,
  value,
  onChange,
  disabled = false,
  as = "input",
  type = "text",
  rows = 3,
  list,
  children
}: {
  label: string;
  value: string;
  onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => void;
  disabled?: boolean;
  as?: "input" | "textarea" | "select";
  type?: string;
  rows?: number;
  list?: string;
  children?: ReactNode;
}) {
  const hasValue = value.trim() !== "";
  if (as === "select") {
    return (
      <label className="select-field">
        <span className="select-label">{label}</span>
        <select value={value} onChange={onChange} disabled={disabled}>
          {children}
        </select>
      </label>
    );
  }
  return (
    <label className="float-field" data-has-value={hasValue}>
      {as === "textarea" ? (
        <textarea value={value} onChange={onChange} rows={rows} placeholder=" " disabled={disabled} />
      ) : (
        <input value={value} onChange={onChange} placeholder=" " type={type} list={list} disabled={disabled} />
      )}
      <span>{label}</span>
      {children}
    </label>
  );
}

function isImageAttachment(attachment: Attachment) {
  const mime = String(attachment.mimeType ?? "").toLowerCase();
  if (mime.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|bmp|tiff?|svg)$/i.test(attachment.fileName);
}

function GridBox4Svg({
  grids,
  slotOccupants,
  selectedGridId,
  selectedSlot,
  onSlotClick
}: {
  grids: CryoTrackedGrid[];
  slotOccupants: Map<string, CryoSlotOccupant>;
  selectedGridId: number | null;
  selectedSlot?: string | null;
  onSlotClick: (slot: number) => void;
}) {
  const gridMap = new Map(grids.map((grid) => [String(grid.trackerState?.slotPosition ?? ""), grid]));
  const slots = [1, 2, 3, 4];
  return (
    <svg width="220" height="220" viewBox="0 0 220 220" aria-label="4 position grid box">
      <circle cx="110" cy="110" r="88" fill="#f3f6fa" stroke="#64748b" strokeWidth="3" />
      <path d="M90 27 Q100 40 110 40 Q120 40 130 27" fill="#f3f6fa" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
      {slots.map((slot, index) => {
        const grid = gridMap.get(String(slot));
        const occupant = slotOccupants.get(String(slot)) ?? null;
        const status = grid ? GRID_STATUSES[grid.currentStatus] : null;
        const positions = [
          { x: 74, y: 78 },
          { x: 146, y: 78 },
          { x: 74, y: 148 },
          { x: 146, y: 148 }
        ];
        const center = positions[index];
        const fill = grid
          ? status?.color ?? "#2563eb"
          : occupant
            ? "#64748b"
          : selectedSlot === String(slot)
            ? "#1d4ed8"
            : "#cbd5e1";
        const isSelectedGrid = selectedGridId === grid?.id;
        return (
          <g key={slot} onClick={() => onSlotClick(slot)} style={{ cursor: "pointer" }}>
            <rect
              x={center.x - 23}
              y={center.y - 18}
              width={46}
              height={36}
              rx={8}
              fill={fill}
              stroke={isSelectedGrid ? "#0f172a" : "#ffffff"}
              strokeWidth={isSelectedGrid ? 2.6 : 1.6}
              opacity={grid || occupant ? 1 : 0.65}
            />
            <text x={center.x} y={center.y + 4} textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">
              {grid ? grid.name.slice(0, 6) : occupant ? "Occ" : slot}
            </text>
            <title>{formatOccupantTitle(occupant, `Open grid-box position ${slot}`)}</title>
          </g>
        );
      })}
    </svg>
  );
}

function GridBox12Svg({
  grids,
  slotOccupants,
  selectedGridId,
  selectedSlot,
  onSlotClick
}: {
  grids: CryoTrackedGrid[];
  slotOccupants: Map<string, CryoSlotOccupant>;
  selectedGridId: number | null;
  selectedSlot?: string | null;
  onSlotClick: (slot: number) => void;
}) {
  const gridMap = new Map(grids.map((grid) => [String(grid.trackerState?.slotPosition ?? ""), grid]));
  const slots = Array.from({ length: 12 }, (_, index) => ({
    slot: index + 1,
    angle: -70 + index * ((250 - -70) / 11)
  }));
  return (
    <svg width="240" height="240" viewBox="0 0 240 240" aria-label="12 position clip box">
      <circle cx="120" cy="120" r="96" fill="#f3f6fa" stroke="#64748b" strokeWidth="3" />
      <path d="M98 27 Q110 42 120 42 Q130 42 142 27" fill="#f3f6fa" stroke="#64748b" strokeWidth="3" strokeLinecap="round" />
      <circle cx="120" cy="120" r="30" fill="#334155" />
      {slots.map(({ slot, angle }) => {
        const grid = gridMap.get(String(slot));
        const occupant = slotOccupants.get(String(slot)) ?? null;
        const status = grid ? GRID_STATUSES[grid.currentStatus] : null;
        const fill = grid
          ? status?.color ?? "#2563eb"
          : occupant
            ? "#64748b"
          : selectedSlot === String(slot)
            ? "#1d4ed8"
            : "#cbd5e1";
        const radians = angle * (Math.PI / 180);
        const x = 120 + Math.cos(radians) * 72;
        const y = 120 + Math.sin(radians) * 72;
        const isSelectedGrid = selectedGridId === grid?.id;
        return (
          <g key={slot} onClick={() => onSlotClick(slot)} style={{ cursor: "pointer" }}>
            <circle cx={x} cy={y} r="16" fill={fill} stroke={isSelectedGrid ? "#0f172a" : "#ffffff"} strokeWidth={isSelectedGrid ? 2.4 : 1.4} opacity={grid || occupant ? 1 : 0.72} />
            <text x={x} y={y + 4} textAnchor="middle" fontSize="9" fontWeight="700" fill="#fff">
              {grid ? grid.name.slice(0, 4) : occupant ? "Occ" : slot}
            </text>
            <title>{formatOccupantTitle(occupant, `Open clip-box position ${slot}`)}</title>
          </g>
        );
      })}
    </svg>
  );
}

function CassetteSvg({
  grids,
  slotOccupants,
  selectedGridId,
  selectedSlot,
  onSlotClick
}: {
  grids: CryoTrackedGrid[];
  slotOccupants: Map<string, CryoSlotOccupant>;
  selectedGridId: number | null;
  selectedSlot?: string | null;
  onSlotClick: (slot: number) => void;
}) {
  const gridMap = new Map(grids.map((grid) => [String(grid.trackerState?.slotPosition ?? ""), grid]));
  return (
    <svg width="100%" height="84" viewBox="0 0 420 84" aria-label="12 position session load" style={{ maxWidth: 420 }}>
      <rect x="10" y="14" width="400" height="56" rx="7" fill="#f3f6fa" stroke="#64748b" strokeWidth="2.2" />
      {Array.from({ length: 12 }, (_, index) => {
        const slot = index + 1;
        const grid = gridMap.get(String(slot));
        const occupant = slotOccupants.get(String(slot)) ?? null;
        const status = grid ? GRID_STATUSES[grid.currentStatus] : null;
        const fill = grid
          ? status?.color ?? "#2563eb"
          : occupant
            ? "#64748b"
          : selectedSlot === String(slot)
            ? "#1d4ed8"
            : "#cbd5e1";
        const x = 20 + index * 32.5;
        const isSelectedGrid = selectedGridId === grid?.id;
        return (
          <g key={slot} onClick={() => onSlotClick(slot)} style={{ cursor: "pointer" }}>
            <rect x={x} y="26" width="16" height="32" rx="4" fill={fill} stroke={isSelectedGrid ? "#0f172a" : "#ffffff"} strokeWidth={isSelectedGrid ? 2.2 : 1.2} opacity={grid || occupant ? 1 : 0.7} />
            <text x={x + 8} y="46" textAnchor="middle" fontSize="7" fontWeight="700" fill="#fff">
              {grid ? grid.name.slice(0, 3) : occupant ? "Occ" : slot}
            </text>
            <title>{formatOccupantTitle(occupant, `Open session-load position ${slot}`)}</title>
          </g>
        );
      })}
    </svg>
  );
}

function PuckSvg({
  containers,
  slotOccupants,
  accentColor,
  selectedContainerId,
  onContainerClick
}: {
  containers: CryoContainer[];
  slotOccupants: Map<string, CryoSlotOccupant>;
  accentColor?: string | null;
  selectedContainerId: string | null;
  onContainerClick: (containerId: string) => void;
}) {
  const wellPositions = [
    { x: 124, y: 78 },
    { x: 176, y: 78 },
    { x: 98, y: 120 },
    { x: 150, y: 120 },
    { x: 202, y: 120 },
    { x: 72, y: 162 },
    { x: 124, y: 162 },
    { x: 176, y: 162 },
    { x: 228, y: 162 },
    { x: 98, y: 204 },
    { x: 150, y: 204 },
    { x: 202, y: 204 }
  ];
  const containersBySlot = new Map(
    containers
      .map((container) => [Number.parseInt(container.slotPosition ?? "", 10), container] as const)
      .filter(([slot]) => Number.isFinite(slot) && slot > 0)
  );
  const wells = wellPositions.map((position, index) => ({
    slot: index + 1,
    ...position,
    container: containersBySlot.get(index + 1) ?? null
  }));
  const rimColor = accentColor ?? DEFAULT_PUCK_COLOR;

  return (
    <svg width="300" height="300" viewBox="0 0 300 300" aria-label="12 position cryo puck">
      <defs>
        <linearGradient id="puck-shell" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#e6ebf1" />
          <stop offset="55%" stopColor="#c7ced7" />
          <stop offset="100%" stopColor="#a9b3bf" />
        </linearGradient>
        <linearGradient id="puck-inner" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#bcc5d0" />
          <stop offset="100%" stopColor="#8a96a3" />
        </linearGradient>
      </defs>
      <circle cx="150" cy="150" r="139" fill="none" stroke={rimColor} strokeWidth="8" opacity="0.42" />
      <circle cx="150" cy="150" r="136" fill="url(#puck-shell)" stroke={rimColor} strokeWidth="3" />
      <circle cx="150" cy="150" r="118" fill="url(#puck-inner)" stroke={rimColor} strokeWidth="2" opacity="0.78" />
      <circle cx="150" cy="150" r="96" fill="#b2bcc8" stroke="#8793a1" strokeWidth="1.4" opacity="0.9" />
      <circle cx="150" cy="150" r="34" fill="#6b7785" stroke="#475569" strokeWidth="2.4" />
      <circle cx="150" cy="150" r="12" fill="#475569" />
      {wells.map(({ slot, x, y, container }) => {
        const occupant = slotOccupants.get(String(slot)) ?? null;
        const isVisibleContainer = Boolean(container && occupant?.isVisible !== false);
        const isActive = isVisibleContainer && container?.id === selectedContainerId;
        const fill = occupant
          ? occupant.occupantContainerType === "grid_box_12"
            ? "#0f766e"
            : "#2563eb"
          : "#edf2f7";
        return (
          <g
            key={slot}
            onClick={() => {
              if (isVisibleContainer && container) onContainerClick(container.id);
            }}
            style={{ cursor: isVisibleContainer ? "pointer" : "default" }}
          >
            <circle cx={x} cy={y} r="17" fill="#f8fafc" stroke="#8a96a3" strokeWidth="2" />
            <circle cx={x} cy={y} r="11" fill={fill} stroke={isActive ? "#0f172a" : "#ffffff"} strokeWidth={isActive ? 2.2 : 1.1} />
            <text x={x} y={y + 3} textAnchor="middle" fontSize="7.5" fontWeight="700" fill={occupant ? "#ffffff" : "#64748b"}>
              {slot}
            </text>
            {occupant ? (
              <foreignObject x={x - 20} y={y + 15} width="40" height="18" style={{ pointerEvents: "none" }}>
                <div
                  style={{
                    width: "40px",
                    fontSize: "6px",
                    lineHeight: 1.1,
                    textAlign: "center",
                    color: "#0f172a",
                    wordBreak: "break-word"
                  }}
                >
                  {occupant.isVisible ? occupant.displayName : occupant.ownerName ?? "Occupied"}
                </div>
              </foreignObject>
            ) : null}
            <title>{formatOccupantTitle(occupant, `Open puck position ${slot}`)}</title>
          </g>
        );
      })}
      <path
        d="M150 28
           C156 28 161 33 161 39
           L161 52
           C161 58 156 63 150 63
           C144 63 139 58 139 52
           L139 39
           C139 33 144 28 150 28Z"
        fill="#dce3ea"
        stroke="#64748b"
        strokeWidth="1.4"
      />
    </svg>
  );
}

function CaneSvg({
  cane,
  containers,
  selectedContainerId,
  onContainerClick
}: {
  cane: CryoContainer;
  containers: CryoContainer[];
  selectedContainerId: string | null;
  onContainerClick: (containerId: string) => void;
}) {
  const drawerCount = Math.max(1, getContainerCapacity(cane) ?? 10);
  const sortedContainers = [...containers].sort((left, right) => {
    if ((left.sortOrder ?? 0) !== (right.sortOrder ?? 0)) {
      return (left.sortOrder ?? 0) - (right.sortOrder ?? 0);
    }
    return left.name.localeCompare(right.name);
  });
  const drawers = Array.from({ length: drawerCount }, (_, index) => ({
    slot: index + 1,
    container: sortedContainers[index] ?? null
  }));
  const caneColor = getContainerColor(cane) ?? DEFAULT_PUCK_COLOR;
  const cabinetHeight = 28 + drawerCount * 24;

  return (
    <svg
      width="260"
      height={cabinetHeight + 18}
      viewBox={`0 0 260 ${cabinetHeight + 18}`}
      aria-label={`${drawerCount} drawer puck cane`}
    >
      <rect x="34" y="10" width="192" height={cabinetHeight} rx="12" fill="#f8fafc" stroke={caneColor} strokeWidth="3" />
      <rect x="44" y="20" width="172" height={cabinetHeight - 20} rx="10" fill="#e2e8f0" opacity="0.7" />
      {drawers.map(({ slot, container }, index) => {
        const y = 26 + index * 24;
        const puckColor = getContainerColor(container) ?? "#e5e7eb";
        const isActive = container?.id === selectedContainerId;
        return (
          <g
            key={slot}
            onClick={() => {
              if (container) onContainerClick(container.id);
            }}
            style={{ cursor: container ? "pointer" : "default" }}
          >
            <rect
              x="52"
              y={y}
              width="156"
              height="18"
              rx="5"
              fill={container ? puckColor : "#f8fafc"}
              stroke={isActive ? "#0f172a" : caneColor}
              strokeWidth={isActive ? 2.4 : 1.2}
            />
            <rect x="188" y={y + 5} width="10" height="8" rx="4" fill={container ? "#ffffff" : "#94a3b8"} opacity={container ? 0.88 : 0.65} />
            <text x="40" y={y + 12} textAnchor="middle" fontSize="8" fontWeight="700" fill="#475569">
              {slot}
            </text>
            {container ? (
              <foreignObject x="62" y={y + 2} width="116" height="14" style={{ pointerEvents: "none" }}>
                <div
                  style={{
                    width: "116px",
                    height: "14px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: "8px",
                    fontWeight: 700,
                    lineHeight: 1,
                    color: "#ffffff",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap"
                  }}
                >
                  {container.name}
                </div>
              </foreignObject>
            ) : (
              <text x="120" y={y + 12} textAnchor="middle" fontSize="8" fontWeight="600" fill="#94a3b8">
                Empty
              </text>
            )}
            <title>{container ? `${container.name} in drawer ${slot}` : `Open drawer ${slot}`}</title>
          </g>
        );
      })}
    </svg>
  );
}

function DewarSvg({
  dewar,
  containers,
  slotOccupants,
  selectedContainerId,
  onContainerClick
}: {
  dewar: CryoContainer;
  containers: CryoContainer[];
  slotOccupants: Map<string, CryoSlotOccupant>;
  selectedContainerId: string | null;
  onContainerClick: (containerId: string) => void;
}) {
  const slotCount = Math.max(1, getContainerCapacity(dewar) ?? 10);
  const sortedContainers = [...containers].sort((left, right) => {
    const leftSlot = left.slotPosition ? Number.parseInt(left.slotPosition, 10) : Number.NaN;
    const rightSlot = right.slotPosition ? Number.parseInt(right.slotPosition, 10) : Number.NaN;
    if (Number.isFinite(leftSlot) && Number.isFinite(rightSlot) && leftSlot !== rightSlot) {
      return leftSlot - rightSlot;
    }
    if (Number.isFinite(leftSlot) && !Number.isFinite(rightSlot)) {
      return -1;
    }
    if (!Number.isFinite(leftSlot) && Number.isFinite(rightSlot)) {
      return 1;
    }
    if ((left.sortOrder ?? 0) !== (right.sortOrder ?? 0)) {
      return (left.sortOrder ?? 0) - (right.sortOrder ?? 0);
    }
    return left.name.localeCompare(right.name);
  });
  const containersBySlot = new Map<number, CryoContainer>();
  const unplacedContainers: CryoContainer[] = [];
  sortedContainers.forEach((container) => {
    const slot = Number.parseInt(container.slotPosition ?? "", 10);
    if (Number.isFinite(slot) && slot > 0 && slot <= slotCount && !containersBySlot.has(slot)) {
      containersBySlot.set(slot, container);
      return;
    }
    unplacedContainers.push(container);
  });
  const slots = Array.from({ length: slotCount }, (_, index) => {
    const slot = index + 1;
    const angle = -60 + index * (360 / slotCount);
    const radians = angle * (Math.PI / 180);
    return {
      slot,
      x: 150 + Math.cos(radians) * 92,
      y: 150 + Math.sin(radians) * 92,
      container: containersBySlot.get(slot) ?? unplacedContainers.shift() ?? null
    };
  });

  return (
    <svg width="300" height="300" viewBox="0 0 300 300" aria-label={`${slotCount} position dewar`}>
      <defs>
        <linearGradient id="dewar-shell" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor="#f8fafc" />
          <stop offset="100%" stopColor="#cbd5e1" />
        </linearGradient>
      </defs>
      <circle cx="150" cy="150" r="136" fill="url(#dewar-shell)" stroke="#64748b" strokeWidth="3" />
      <circle cx="150" cy="150" r="110" fill="#e2e8f0" stroke="#94a3b8" strokeWidth="2" />
      <circle cx="150" cy="150" r="52" fill="#cbd5e1" stroke="#64748b" strokeWidth="2" />
      <circle cx="150" cy="150" r="18" fill="#64748b" />
      {slots.map(({ slot, x, y, container }) => {
        const occupant = slotOccupants.get(String(slot)) ?? null;
        const isVisibleContainer = Boolean(container && occupant?.isVisible !== false);
        const isActive = isVisibleContainer && container?.id === selectedContainerId;
        const caneColor = occupant ? getContainerColor(container) ?? "#94a3b8" : "#f8fafc";
        return (
          <g
            key={slot}
            onClick={() => {
              if (isVisibleContainer && container) onContainerClick(container.id);
            }}
            style={{ cursor: isVisibleContainer ? "pointer" : "default" }}
          >
            <circle cx={x} cy={y} r="19" fill="#ffffff" stroke="#94a3b8" strokeWidth="2" />
            <circle cx={x} cy={y} r="13" fill={container ? caneColor : "#e2e8f0"} stroke={isActive ? "#0f172a" : "#ffffff"} strokeWidth={isActive ? 2.4 : 1.2} />
            <text x={x} y={y + 3} textAnchor="middle" fontSize="8" fontWeight="700" fill={occupant ? "#ffffff" : "#64748b"}>
              {slot}
            </text>
            <title>{formatOccupantTitle(occupant, `Open dewar position ${slot}`)}</title>
          </g>
        );
      })}
    </svg>
  );
}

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
    <div
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(15, 23, 42, 0.42)",
        backdropFilter: "blur(4px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 100
      }}
      onClick={onClose}
    >
      <div
        style={{
          width: "min(560px, calc(100vw - 32px))",
          maxHeight: "min(82vh, 760px)",
          overflow: "auto",
          background: "var(--panel)",
          color: "var(--ink)",
          borderRadius: 14,
          border: "1px solid var(--panel-border-strong)",
          boxShadow: "var(--shadow)"
        }}
        onClick={(event) => event.stopPropagation()}
      >
        <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <strong style={{ fontSize: 16 }}>{title}</strong>
          <button type="button" onClick={onClose} style={BUTTON_STYLE}>Close</button>
        </div>
        <div style={{ padding: 18 }}>{children}</div>
      </div>
    </div>
  );
}

function Field({
  label,
  children
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label style={{ display: "grid", gap: 6 }}>
      <span style={{ fontSize: 12, color: "var(--muted)", fontWeight: 600 }}>{label}</span>
      {children}
    </label>
  );
}

function inputStyle() {
  return {
    width: "100%",
    minHeight: 34,
    borderRadius: 8,
    border: "1px solid var(--border)",
    padding: "7px 10px",
    background: "var(--panel)",
    color: "var(--ink)"
  } satisfies CSSProperties;
}

function StatusChip({ status }: { status: CryoGridStatus }) {
  const spec = GRID_STATUSES[status];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        padding: "3px 9px",
        borderRadius: 999,
        background: spec.bg,
        color: spec.color,
        fontSize: 11,
        fontWeight: 700
      }}
    >
      {spec.label}
    </span>
  );
}

function ColorSwatch({ color }: { color: string }) {
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-block",
        width: 12,
        height: 12,
        borderRadius: 999,
        background: color,
        border: "1px solid rgba(15, 23, 42, 0.14)",
        boxShadow: "inset 0 0 0 1px rgba(255, 255, 255, 0.25)"
      }}
    />
  );
}

export default function CryoTrackerView({
  cryoTracker
}: {
  cryoTracker: CryoTrackerController;
}) {
  const [createContainerOpen, setCreateContainerOpen] = useState(false);
  const [createGridOpen, setCreateGridOpen] = useState(false);
  const [addExistingGridOpen, setAddExistingGridOpen] = useState(false);
  const [editContainerId, setEditContainerId] = useState<string | null>(null);
  const [loadSessionContainerId, setLoadSessionContainerId] = useState<string | null>(null);
  const [unloadSessionContainerId, setUnloadSessionContainerId] = useState<string | null>(null);
  const [transferGridId, setTransferGridId] = useState<number | null>(null);
  const [transferTarget, setTransferTarget] = useState<{ containerId?: string | null; slotPosition?: string | null } | null>(null);
  const [statusGridId, setStatusGridId] = useState<number | null>(null);
  const [metadataGridId, setMetadataGridId] = useState<number | null>(null);
  const [selectedGridAttachments, setSelectedGridAttachments] = useState<Attachment[]>([]);
  const [selectedGridAttachmentsLoading, setSelectedGridAttachmentsLoading] = useState(false);
  const [atlasUploadBusy, setAtlasUploadBusy] = useState(false);
  const [atlasStatus, setAtlasStatus] = useState<string | null>(null);
  const [gridEditorSaving, setGridEditorSaving] = useState(false);
  const [gridEditorNotice, setGridEditorNotice] = useState<string | null>(null);
  const [gridEditor, setGridEditor] = useState<GridEditorState>(() => createGridEditorState());
  const [selectedCollectionRunId, setSelectedCollectionRunId] = useState<number | "new" | null>(null);
  const [collectionEditorSaving, setCollectionEditorSaving] = useState(false);
  const [collectionEditorNotice, setCollectionEditorNotice] = useState<string | null>(null);
  const [collectionEditor, setCollectionEditor] = useState<CollectionRunEditorState>(() => createCollectionRunEditorState());

  const placeableContainers = useMemo(
    () => cryoTracker.containers.filter((container) => CONTAINER_TYPES[container.type].slots),
    [cryoTracker.containers]
  );
  const storageContainers = useMemo(
    () => placeableContainers.filter((container) => container.type !== "session_load"),
    [placeableContainers]
  );
  const microscopeOptions = useMemo(
    () => cryoTracker.containers.filter((container) => container.type === "microscope"),
    [cryoTracker.containers]
  );

  const visualContainerGrids = useMemo(
    () =>
      cryoTracker.visualContainer
        ? cryoTracker.grids.filter((grid) => grid.trackerState?.containerId === cryoTracker.visualContainer?.id)
        : [],
    [cryoTracker.grids, cryoTracker.visualContainer]
  );
  const visualChildContainers = useMemo(
    () =>
      cryoTracker.visualContainer?.type === "dewar" ||
      cryoTracker.visualContainer?.type === "puck" ||
      cryoTracker.visualContainer?.type === "puck_cane"
        ? cryoTracker.getChildContainers(cryoTracker.visualContainer.id)
        : [],
    [cryoTracker.getChildContainers, cryoTracker.visualContainer]
  );
  const visualSlotOccupants = useMemo(
    () => (cryoTracker.visualContainer ? cryoTracker.getSlotOccupants(cryoTracker.visualContainer.id) : []),
    [cryoTracker, cryoTracker.visualContainer]
  );
  const visualSlotOccupantsByPosition = useMemo(
    () => new Map(visualSlotOccupants.map((occupant) => [occupant.slotPosition, occupant])),
    [visualSlotOccupants]
  );

  const selectedGrid = cryoTracker.selectedGrid;
  const selectedGridCollectionRuns = useMemo(
    () => (selectedGrid ? cryoTracker.getGridCollectionRuns(selectedGrid.id) : []),
    [cryoTracker, selectedGrid]
  );
  const selectedCollectionRun = useMemo(
    () =>
      selectedCollectionRunId === "new"
        ? null
        : selectedGridCollectionRuns.find((run) => run.id === selectedCollectionRunId) ?? null,
    [selectedCollectionRunId, selectedGridCollectionRuns]
  );
  const baselineGridEditor = useMemo(() => createGridEditorState(selectedGrid), [selectedGrid]);
  const gridEditorDirty = useMemo(
    () => JSON.stringify(gridEditor) !== JSON.stringify(baselineGridEditor),
    [baselineGridEditor, gridEditor]
  );
  const baselineCollectionEditor = useMemo(
    () => createCollectionRunEditorState(selectedCollectionRun),
    [selectedCollectionRun]
  );
  const collectionEditorDirty = useMemo(
    () => JSON.stringify(collectionEditor) !== JSON.stringify(baselineCollectionEditor),
    [baselineCollectionEditor, collectionEditor]
  );
  const selectedContainer = cryoTracker.selectedContainer;
  const visualContainer = cryoTracker.visualContainer;
  const activeContainer = selectedContainer ?? visualContainer;
  const activeSlotOccupants = useMemo(
    () => (activeContainer ? cryoTracker.getSlotOccupants(activeContainer.id) : []),
    [activeContainer, cryoTracker]
  );
  const activeSessionLoadEntries = useMemo(
    () => (activeContainer?.type === "session_load" ? cryoTracker.getSessionLoadEntries(activeContainer.id) : []),
    [activeContainer, cryoTracker]
  );
  const activeSessionLoadActiveEntries = useMemo(
    () => activeSessionLoadEntries.filter((entry) => !entry.unloadedAt),
    [activeSessionLoadEntries]
  );
  const gridById = useMemo(() => new Map(cryoTracker.grids.map((grid) => [grid.id, grid])), [cryoTracker.grids]);
  const activeContainerChildCount = useMemo(
    () => (activeContainer ? cryoTracker.getChildContainers(activeContainer.id).length : 0),
    [activeContainer, cryoTracker.getChildContainers]
  );
  const activeContainerGridCount = useMemo(
    () => activeSlotOccupants.filter((occupant) => occupant.itemKind === "grid").length,
    [activeSlotOccupants]
  );
  const activeContainerCapacity = getContainerCapacity(activeContainer);
  const activePuckColor = getContainerColor(activeContainer);
  const visualContainerColor = getContainerColor(visualContainer);
  const activeSession = useMemo(() => {
    if (!activeContainer) return null;
    const chain = cryoTracker.getLocationChain(activeContainer.id);
    return chain.find((container) => container.type === "microscope_session") ?? null;
  }, [activeContainer, cryoTracker.getLocationChain]);
  const activeMicroscope =
    cryoTracker.getContainerById(activeSession?.microscopeContainerId ?? null) ??
    cryoTracker.getRelatedRegistryItem(activeSession?.instrumentRegistryId ?? null);
  const activeSummary = useMemo(() => {
    if (!selectedContainer) return "Select a container from the sidebar to inspect slot occupancy.";
    const parts = [CONTAINER_TYPES[selectedContainer.type].label];
    if (selectedContainer.locationLabel) parts.push(selectedContainer.locationLabel);
    if (selectedContainer.type === "puck" && selectedContainer.owner) parts.push(selectedContainer.owner);
    if (selectedContainer.type === "microscope_session") {
      if (selectedContainer.owner) parts.push(`User: ${selectedContainer.owner}`);
      if (selectedContainer.sessionDate) parts.push(formatDateOnly(selectedContainer.sessionDate));
      if (activeMicroscope?.name) parts.push(activeMicroscope.name);
    }
    if (selectedContainer.type === "session_load" && activeSession) {
      parts.push(activeSession.name);
    }
    return parts.join(" • ");
  }, [activeMicroscope?.name, activeSession, selectedContainer]);
  const selectedGridEvents = selectedGrid ? cryoTracker.getGridEvents(selectedGrid.id) : [];
  const selectedSample = cryoTracker.getRelatedRegistryItem(
    typeof selectedGrid?.metadata?.sampleRefId === "number" ? selectedGrid.metadata.sampleRefId : null
  );
  const atlasAttachments = useMemo(
    () => selectedGridAttachments.filter((attachment) => isImageAttachment(attachment)),
    [selectedGridAttachments]
  );
  const visualSlotRows = useMemo(() => {
    if (!visualContainer) return [] as Array<{
      key: string;
      slotLabel: string;
      primary: string;
      secondary: ReactNode;
      active: boolean;
      onClick?: () => void;
    }>;

    if (visualContainer.type === "dewar" || visualContainer.type === "puck") {
      const slotCount = getContainerCapacity(visualContainer) ?? 0;
      return Array.from({ length: slotCount }, (_, index) => {
        const slot = String(index + 1);
        const occupant = visualSlotOccupantsByPosition.get(slot) ?? null;
        const visibleContainer =
          occupant?.itemKind === "container" && occupant.isVisible
            ? visualChildContainers.find((container) => container.slotPosition === slot) ?? null
            : null;
        return {
          key: `${visualContainer.id}:${slot}`,
          slotLabel: `P${slot}`,
          primary: formatOccupantLabel(occupant),
          secondary: occupant?.itemKind === "container"
            ? occupant.isVisible
              ? CONTAINER_TYPES[
                  (visibleContainer?.type ?? occupant.occupantContainerType ?? "grid_box") as CryoContainer["type"]
                ].label
              : occupant.ownerName || "Another user"
            : "Empty",
          active: Boolean(visibleContainer && selectedContainer?.id === visibleContainer.id),
          onClick: visibleContainer ? () => cryoTracker.handleSelectContainer(visibleContainer.id) : undefined
        };
      }).filter((row) => row.primary !== "Empty");
    }

    if (visualContainer.type === "session_load" || visualContainer.type === "grid_box" || visualContainer.type === "grid_box_12") {
      const slotCount = getContainerCapacity(visualContainer) ?? 0;
      return Array.from({ length: slotCount }, (_, index) => {
        const slot = String(index + 1);
        const occupant = visualSlotOccupantsByPosition.get(slot) ?? null;
        const visibleGrid =
          occupant?.itemKind === "grid" && occupant.isVisible
            ? visualContainerGrids.find((grid) => grid.trackerState?.slotPosition === slot) ?? null
            : null;
        return {
          key: `${visualContainer.id}:${slot}`,
          slotLabel: `P${slot}`,
          primary: formatOccupantLabel(occupant),
          secondary: occupant?.itemKind === "grid"
            ? visibleGrid
              ? <StatusChip status={visibleGrid.currentStatus} />
              : occupant.ownerName || "Another user"
            : "Empty",
          active: Boolean(visibleGrid && selectedGrid?.id === visibleGrid.id),
          onClick: visibleGrid ? () => cryoTracker.handleSelectGrid(visibleGrid.id) : undefined
        };
      }).filter((row) => row.primary !== "Empty");
    }

    if (visualContainer.type === "puck_cane") {
      return visualChildContainers.map((container, index) => ({
        key: container.id,
        slotLabel: `D${index + 1}`,
        primary: container.name,
        secondary: CONTAINER_TYPES[container.type].label,
        active: selectedContainer?.id === container.id,
        onClick: () => cryoTracker.handleSelectContainer(container.id)
      }));
    }

    return [];
  }, [
    cryoTracker,
    selectedContainer?.id,
    selectedGrid?.id,
    visualChildContainers,
    visualContainer,
    visualContainerGrids,
    visualSlotOccupantsByPosition
  ]);

  const loadGridAttachments = async (registryId: number) => {
    const attachments = await fetchRegistryAttachments(registryId);
    setSelectedGridAttachments(attachments);
    return attachments;
  };

  useEffect(() => {
    if (!transferGridId) return;
    const targetGrid = cryoTracker.grids.find((grid) => grid.id === transferGridId);
    if (!targetGrid) setTransferGridId(null);
  }, [cryoTracker.grids, transferGridId]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedGrid) {
      setSelectedGridAttachments([]);
      setAtlasStatus(null);
      return;
    }
    setSelectedGridAttachmentsLoading(true);
    void fetchRegistryAttachments(selectedGrid.id)
      .then((attachments) => {
        if (!cancelled) {
          setSelectedGridAttachments(attachments);
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setSelectedGridAttachments([]);
          setAtlasStatus(error instanceof Error ? error.message : "Unable to load atlas images.");
        }
      })
      .finally(() => {
        if (!cancelled) {
          setSelectedGridAttachmentsLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [selectedGrid]);

  useEffect(() => {
    setGridEditorNotice(null);
    setGridEditor(baselineGridEditor);
  }, [baselineGridEditor]);

  useEffect(() => {
    if (!selectedGrid) {
      setSelectedCollectionRunId(null);
      setCollectionEditorNotice(null);
      setCollectionEditor(createCollectionRunEditorState());
      return;
    }
    if (selectedCollectionRunId === "new") return;
    setSelectedCollectionRunId((current) => {
      if (current && selectedGridCollectionRuns.some((run) => run.id === current)) {
        return current;
      }
      return selectedGridCollectionRuns[0]?.id ?? null;
    });
  }, [selectedCollectionRunId, selectedGrid, selectedGridCollectionRuns]);

  useEffect(() => {
    setCollectionEditorNotice(null);
    setCollectionEditor(baselineCollectionEditor);
  }, [baselineCollectionEditor]);

  const openTransfer = (gridId: number, containerId?: string | null, slotPosition?: string | null) => {
    setTransferGridId(gridId);
    setTransferTarget({ containerId: containerId ?? null, slotPosition: slotPosition ?? null });
  };

  const resetGridEditor = () => {
    setGridEditorNotice(null);
    setGridEditor(baselineGridEditor);
  };

  const saveGridEditor = async () => {
    if (!selectedGrid) return;
    setGridEditorSaving(true);
    setGridEditorNotice(null);
    try {
      const nextMetadata = {
        gridProject: normalizeEditorText(gridEditor.gridProject),
        gridType: normalizeEditorText(gridEditor.gridType),
        sampleConcentration: normalizeEditorText(gridEditor.sampleConcentration),
        sampleConcentrationUm: null,
        appliedVolumeUl: normalizeEditorText(gridEditor.appliedVolumeUl),
        blotTimeS: normalizeEditorNumber(gridEditor.blotTimeS),
        humidityPercent: normalizeEditorNumber(gridEditor.humidityPercent),
        iceQuality: normalizeEditorText(gridEditor.iceQuality),
        bestAreas: normalizeEditorText(gridEditor.bestAreas),
        screeningNotes: normalizeEditorText(gridEditor.screeningNotes)
      };
      await updateRegistryItem(selectedGrid.id, {
        ...selectedGrid,
        name: gridEditor.name.trim() || selectedGrid.name,
        description: normalizeEditorText(gridEditor.description),
        metadata: undefined
      });
      await saveCryoGridMetadata(selectedGrid.id, { metadata: nextMetadata });
      if (gridEditor.status !== selectedGrid.currentStatus) {
        await saveCryoGridStatus(selectedGrid.id, { status: gridEditor.status, notes: null });
      }
      await cryoTracker.refresh();
      setGridEditorNotice("Grid updated.");
    } catch (error) {
      setGridEditorNotice(error instanceof Error ? error.message : "Unable to update grid.");
    } finally {
      setGridEditorSaving(false);
    }
  };

  const resetCollectionEditor = () => {
    setCollectionEditorNotice(null);
    setCollectionEditor(baselineCollectionEditor);
  };

  const saveCollectionEditor = async () => {
    if (!selectedGrid) return;
    const payload = {
      microscopeContainerId: normalizeEditorText(collectionEditor.microscopeContainerId),
      microscopeName:
        normalizeEditorText(collectionEditor.microscopeName) ??
        (collectionEditor.microscopeContainerId
          ? cryoTracker.getContainerById(collectionEditor.microscopeContainerId)?.name ?? null
          : null),
      sessionId: normalizeEditorText(collectionEditor.sessionId),
      magnification: normalizeEditorNumber(collectionEditor.magnification),
      pixelSizeA: normalizeEditorNumber(collectionEditor.pixelSizeA),
      defocusRange: normalizeEditorText(collectionEditor.defocusRange),
      doseEPerA2: normalizeEditorNumber(collectionEditor.doseEPerA2),
      doseEPerPixPerS: normalizeEditorNumber(collectionEditor.doseEPerPixPerS),
      exposureTimeS: normalizeEditorNumber(collectionEditor.exposureTimeS),
      fractions: normalizeEditorInteger(collectionEditor.fractions),
      frames: normalizeEditorInteger(collectionEditor.frames),
      moviesCollected: normalizeEditorInteger(collectionEditor.moviesCollected),
      notes: normalizeEditorText(collectionEditor.notes)
    };
    setCollectionEditorSaving(true);
    setCollectionEditorNotice(null);
    try {
      if (selectedCollectionRunId === "new") {
        await cryoTracker.createGridCollectionRun(selectedGrid.id, payload);
      } else if (selectedCollectionRun) {
        await cryoTracker.updateGridCollectionRun(selectedCollectionRun.id, payload);
      }
      await cryoTracker.refresh();
      setCollectionEditorNotice(selectedCollectionRunId === "new" ? "Collection run created." : "Collection run updated.");
      setSelectedCollectionRunId(null);
    } catch (error) {
      setCollectionEditorNotice(error instanceof Error ? error.message : "Unable to save collection run.");
    } finally {
      setCollectionEditorSaving(false);
    }
  };

  const deleteCollectionRun = async () => {
    if (!selectedCollectionRun || !selectedGrid) return;
    if (!window.confirm("Delete this collection run?")) return;
    setCollectionEditorSaving(true);
    setCollectionEditorNotice(null);
    try {
      await cryoTracker.deleteGridCollectionRun(selectedCollectionRun.id);
      await cryoTracker.refresh();
      setSelectedCollectionRunId(null);
      setCollectionEditorNotice("Collection run deleted.");
    } catch (error) {
      setCollectionEditorNotice(error instanceof Error ? error.message : "Unable to delete collection run.");
    } finally {
      setCollectionEditorSaving(false);
    }
  };

  const selectedGridLocationChain = cryoTracker.getLocationChain(selectedGrid?.trackerState?.containerId ?? null);

  return (
    <section className="cryo-tracker-view content-page">
      <div className="cryo-tracker-toolbar">
        <div className="cryo-tracker-toolbar-actions">
          {cryoTracker.notice ? <div className="status">{cryoTracker.notice}</div> : null}
          <button type="button" style={BUTTON_STYLE} onClick={() => void cryoTracker.refresh()}>
            <RefreshCw size={14} />
            Refresh
          </button>
          <button type="button" style={BUTTON_STYLE} onClick={() => setCreateContainerOpen(true)}>
            <Boxes size={14} />
            Add container
          </button>
          <button type="button" style={BUTTON_STYLE} onClick={() => setAddExistingGridOpen(true)}>
            <Shuffle size={14} />
            Add existing grid
          </button>
          <button
            type="button"
            style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
            onClick={() => setCreateGridOpen(true)}
          >
            <Plus size={14} />
            New grid
          </button>
        </div>
      </div>

      <div className="cryo-layout">
        <div className="cryo-column">
          <div className="cryo-card cryo-overview-card">
            <div className="cryo-card-header">
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <h3>{selectedContainer ? selectedContainer.name : visualContainer?.name ?? "Container overview"}</h3>
                  {activePuckColor ? <ColorSwatch color={activePuckColor} /> : null}
                </div>
                <p>{activeSummary}</p>
              </div>
              {selectedContainer ? (
                <div style={{ display: "flex", gap: 8 }}>
                  {selectedContainer.type === "session_load" ? (
                    <button type="button" style={BUTTON_STYLE} onClick={() => setLoadSessionContainerId(selectedContainer.id)}>
                      <Plus size={14} />
                      Load grids
                    </button>
                  ) : null}
                  {selectedContainer.type === "session_load" && activeSessionLoadActiveEntries.length > 0 ? (
                    <button type="button" style={BUTTON_STYLE} onClick={() => setUnloadSessionContainerId(selectedContainer.id)}>
                      <Shuffle size={14} />
                      Unload grids
                    </button>
                  ) : null}
                  <button type="button" style={BUTTON_STYLE} onClick={() => setEditContainerId(selectedContainer.id)}>
                    <Edit3 size={14} />
                    Edit
                  </button>
                </div>
              ) : null}
            </div>
            <div className="cryo-visual-shell">
              <div
                className={`cryo-visual-stage ${
                  visualContainer?.type === "puck_cane" || visualContainer?.type === "dewar"
                    ? "cryo-visual-stage-compact"
                    : ""
                }`}
              >
                {visualContainer?.type === "grid_box" ? (
                  <GridBox4Svg
                    grids={visualContainerGrids}
                    slotOccupants={visualSlotOccupantsByPosition}
                    selectedGridId={selectedGrid?.id ?? null}
                    selectedSlot={transferTarget?.slotPosition ?? null}
                    onSlotClick={(slot) => {
                      const slotKey = String(slot);
                      const occupant = visualSlotOccupantsByPosition.get(slotKey) ?? null;
                      const hit = visualContainerGrids.find((grid) => String(grid.trackerState?.slotPosition) === slotKey);
                      if (hit) {
                        cryoTracker.handleSelectGrid(hit.id);
                        return;
                      }
                      if (!occupant && selectedGrid) openTransfer(selectedGrid.id, visualContainer.id, slotKey);
                    }}
                  />
                ) : null}
                {visualContainer?.type === "grid_box_12" ? (
                  <GridBox12Svg
                    grids={visualContainerGrids}
                    slotOccupants={visualSlotOccupantsByPosition}
                    selectedGridId={selectedGrid?.id ?? null}
                    selectedSlot={transferTarget?.slotPosition ?? null}
                    onSlotClick={(slot) => {
                      const slotKey = String(slot);
                      const occupant = visualSlotOccupantsByPosition.get(slotKey) ?? null;
                      const hit = visualContainerGrids.find((grid) => String(grid.trackerState?.slotPosition) === slotKey);
                      if (hit) {
                        cryoTracker.handleSelectGrid(hit.id);
                        return;
                      }
                      if (!occupant && selectedGrid) openTransfer(selectedGrid.id, visualContainer.id, slotKey);
                    }}
                  />
                ) : null}
                {visualContainer?.type === "dewar" ? (
                  <DewarSvg
                    dewar={visualContainer}
                    containers={visualChildContainers}
                    slotOccupants={visualSlotOccupantsByPosition}
                    selectedContainerId={selectedContainer?.id ?? null}
                    onContainerClick={(containerId) => cryoTracker.handleSelectContainer(containerId)}
                  />
                ) : null}
                {visualContainer?.type === "puck" ? (
                  <PuckSvg
                    containers={visualChildContainers}
                    slotOccupants={visualSlotOccupantsByPosition}
                    accentColor={visualContainerColor}
                    selectedContainerId={selectedContainer?.id ?? null}
                    onContainerClick={(containerId) => cryoTracker.handleSelectContainer(containerId)}
                  />
                ) : null}
                {visualContainer?.type === "puck_cane" ? (
                  <CaneSvg
                    cane={visualContainer}
                    containers={visualChildContainers}
                    selectedContainerId={selectedContainer?.id ?? null}
                    onContainerClick={(containerId) => cryoTracker.handleSelectContainer(containerId)}
                  />
                ) : null}
                {visualContainer?.type === "session_load" ? (
                  <CassetteSvg
                    grids={visualContainerGrids}
                    slotOccupants={visualSlotOccupantsByPosition}
                    selectedGridId={selectedGrid?.id ?? null}
                    selectedSlot={transferTarget?.slotPosition ?? null}
                    onSlotClick={(slot) => {
                      const slotKey = String(slot);
                      const occupant = visualSlotOccupantsByPosition.get(slotKey) ?? null;
                      const hit = visualContainerGrids.find((grid) => String(grid.trackerState?.slotPosition) === slotKey);
                      if (hit) {
                        cryoTracker.handleSelectGrid(hit.id);
                        return;
                      }
                      if (!occupant && selectedGrid) openTransfer(selectedGrid.id, visualContainer.id, slotKey);
                    }}
                  />
                ) : null}
                {!visualContainer ? <div className="empty">No visual container selected yet.</div> : null}
              </div>
              <div className="cryo-visual-meta">
                <div className="cryo-meta-grid">
                  <div className="cryo-meta-chip">
                    <span>Container type</span>
                    <strong>{activeContainer ? CONTAINER_TYPES[activeContainer.type].label : "—"}</strong>
                  </div>
                  <div className="cryo-meta-chip">
                    <span>Location</span>
                    <strong>{activeContainer?.locationLabel ?? "Nested storage"}</strong>
                  </div>
                  <div className="cryo-meta-chip">
                    <span>Occupancy</span>
                    <strong>{formatContainerOccupancy(activeContainer, activeContainerChildCount, activeContainerGridCount)}</strong>
                  </div>
                  <div className="cryo-meta-chip">
                    <span>Capacity</span>
                    <strong>{activeContainerCapacity ?? "—"}</strong>
                  </div>
                  {activeContainer?.type === "puck" ? (
                    <div className="cryo-meta-chip">
                      <span>Owner</span>
                      <strong>{activeContainer.owner || "—"}</strong>
                    </div>
                  ) : null}
                  {activeContainer?.type === "microscope_session" ? (
                    <div className="cryo-meta-chip">
                      <span>User</span>
                      <strong>{activeContainer.owner || "—"}</strong>
                    </div>
                  ) : null}
                  {activeContainer?.type === "microscope_session" ? (
                    <div className="cryo-meta-chip">
                      <span>Session date</span>
                      <strong>{formatDateOnly(activeContainer.sessionDate)}</strong>
                    </div>
                  ) : null}
                  {activeContainer?.type === "microscope_session" ? (
                    <div className="cryo-meta-chip">
                      <span>Microscope</span>
                      <strong>{activeMicroscope?.name ?? "—"}</strong>
                    </div>
                  ) : null}
                  {(activeContainer?.type === "puck" || activeContainer?.type === "puck_cane") && activePuckColor ? (
                    <div className="cryo-meta-chip">
                      <span>Color</span>
                      <strong style={{ display: "inline-flex", alignItems: "center", gap: 8 }}>
                        <ColorSwatch color={activePuckColor} />
                        {activePuckColor}
                      </strong>
                    </div>
                  ) : null}
                  {activeContainer?.slotPosition ? (
                    <div className="cryo-meta-chip">
                      <span>Parent position</span>
                      <strong>Pos {activeContainer.slotPosition}</strong>
                    </div>
                  ) : null}
                  {activeContainer?.type === "session_load" && activeSession ? (
                    <div className="cryo-meta-chip">
                      <span>Session</span>
                      <strong>{activeSession.name}</strong>
                    </div>
                  ) : null}
                  {activeContainer?.type === "session_load" ? (
                    <div className="cryo-meta-chip">
                      <span>Manifest entries</span>
                      <strong>{activeContainerGridCount}</strong>
                    </div>
                  ) : null}
                  <div className="cryo-meta-chip">
                    <span>Visual target</span>
                    <strong>{visualContainer ? visualContainer.name : "—"}</strong>
                  </div>
                  <div className="cryo-meta-chip">
                    <span>Selected filter</span>
                    <strong>{cryoTracker.quickFilter.replace(/_/g, " ")}</strong>
                  </div>
                </div>
                <div className="cryo-mini-list">
                  {visualSlotRows.map((row) => (
                    <button
                      key={row.key}
                      type="button"
                      className={`cryo-mini-row ${row.active ? "active" : ""}`}
                      onClick={() => row.onClick?.()}
                      disabled={!row.onClick}
                    >
                      <span className="mono">{row.slotLabel}</span>
                      <strong className="mono">{row.primary}</strong>
                      <span>{row.secondary}</span>
                    </button>
                  ))}
                  {visualContainer?.type === "dewar" && visualChildContainers.length === 0 ? <div className="empty">No canes loaded in this dewar.</div> : null}
                  {visualContainer?.type === "puck" && visualSlotRows.length === 0 ? <div className="empty">No boxes loaded in this puck.</div> : null}
                  {visualContainer?.type === "puck_cane" && visualChildContainers.length === 0 ? <div className="empty">No pucks loaded in this cane.</div> : null}
                  {visualContainer?.type === "session_load" && visualSlotRows.length === 0 ? <div className="empty">No grids have been loaded into this session load yet.</div> : null}
                  {visualContainer?.type !== "dewar" && visualContainer?.type !== "puck" && visualContainer?.type !== "puck_cane" && visualContainer?.type !== "session_load" && visualSlotRows.length === 0 ? <div className="empty">No grids in this container.</div> : null}
                </div>
              </div>
            </div>
          </div>

          {activeContainer?.type === "session_load" ? (
            <div className="cryo-card">
              <div className="cryo-card-header">
                <div>
                  <h3>Session Load History</h3>
                  <p>Preserved manifest for this microscope-session load.</p>
                </div>
              </div>
              {activeSessionLoadEntries.length === 0 ? (
                <div className="empty" style={{ padding: 24 }}>No grids have been loaded into this session load.</div>
              ) : (
                <div className="cryo-table-wrap">
                  <table className="cryo-table">
                    <thead>
                      <tr>
                        <th>Slot</th>
                        <th>Grid</th>
                        <th>Loaded</th>
                        <th>Unloaded</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {activeSessionLoadEntries.map((entry) => {
                        const grid = gridById.get(entry.registryId) ?? null;
                        return (
                          <tr key={entry.id} onClick={() => cryoTracker.handleSelectGrid(entry.registryId)}>
                            <td>P{entry.slotPosition}</td>
                            <td>{grid?.name ?? `Grid #${entry.registryId}`}</td>
                            <td>{formatDateTime(entry.loadedAt)}</td>
                            <td>{entry.unloadedAt ? formatDateTime(entry.unloadedAt) : "Active"}</td>
                            <td>{entry.unloadedAt ? "Returned to storage" : "Loaded"}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}

          <div className="cryo-card">
            <div className="cryo-card-header">
              <div>
                <h3>{selectedContainer ? `Grids in ${selectedContainer.name}` : "Grid list"}</h3>
                <p>{cryoTracker.filteredGrids.length} visible after sidebar filter and search.</p>
              </div>
            </div>
            <div className="cryo-table-wrap">
              <table className="cryo-table">
                <thead>
                  <tr>
                    <th>Grid</th>
                    <th>Project</th>
                    <th>Status</th>
                    <th>Location</th>
                    <th>Updated</th>
                  </tr>
                </thead>
                <tbody>
                  {cryoTracker.filteredGrids.map((grid) => (
                    <tr
                      key={grid.id}
                      className={selectedGrid?.id === grid.id ? "active" : ""}
                      onClick={() => cryoTracker.handleSelectGrid(grid.id)}
                    >
                      <td>
                        <div className="cryo-grid-primary">
                          <strong className="mono">{grid.name}</strong>
                          <span>{grid.metadata?.gridType || grid.metadata?.gridId || "Cryo-EM Grid"}</span>
                        </div>
                      </td>
                      <td>{grid.metadata?.gridProject || "—"}</td>
                      <td><StatusChip status={grid.currentStatus} /></td>
                      <td>{grid.currentLocationLabel || "Unassigned"}</td>
                      <td>{formatDateTime(grid.trackerState?.updatedAt ?? grid.createdAt)}</td>
                    </tr>
                  ))}
                  {cryoTracker.filteredGrids.length === 0 ? (
                    <tr>
                      <td colSpan={5}>
                        <div className="empty" style={{ padding: 26 }}>No grids match the current filter.</div>
                      </td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div className="cryo-column cryo-column-detail">
          <div className="cryo-card">
            <div className="cryo-card-header">
              <div>
                <h3>{selectedGrid ? selectedGrid.name : "Grid detail"}</h3>
                <p>{selectedGrid ? "Registry-backed grid metadata and transfer history." : "Select a grid to inspect it."}</p>
              </div>
              {selectedGrid ? <StatusChip status={gridEditor.status} /> : null}
            </div>
            {selectedGrid ? (
              <div className="cryo-detail-body">
                <div className="cryo-detail-actions">
                  <button type="button" style={BUTTON_STYLE} onClick={() => openTransfer(selectedGrid.id)}>
                    <Shuffle size={14} />
                    Transfer
                  </button>
                  <button
                    type="button"
                    style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
                    disabled={gridEditorSaving || !gridEditor.name.trim() || !gridEditorDirty || selectedGrid.canEdit === false}
                    onClick={() => void saveGridEditor()}
                  >
                    <Edit3 size={14} />
                    {gridEditorSaving ? "Saving..." : "Save changes"}
                  </button>
                  <button
                    type="button"
                    style={BUTTON_STYLE}
                    disabled={gridEditorSaving || !gridEditorDirty || selectedGrid.canEdit === false}
                    onClick={resetGridEditor}
                  >
                    Reset
                  </button>
                </div>
                {selectedGrid.canEdit === false ? <div className="status">This grid is read-only.</div> : null}
                {gridEditorNotice ? <div className="status">{gridEditorNotice}</div> : null}
                {selectedGrid.canEdit !== false && gridEditorDirty ? <div className="status">Inline edits are ready to save.</div> : null}

                <div className="cryo-linked-strip">
                  <div className="cryo-link-chip">
                    <span>Registry entry</span>
                    <strong>#{selectedGrid.id}</strong>
                  </div>
                  <div className="cryo-link-chip">
                    <span>Sample</span>
                    <strong>{selectedSample?.name || "Unlinked"}</strong>
                  </div>
                  <div className="cryo-link-chip">
                    <span>Notebook links</span>
                    <strong>{selectedGrid.entryLinks?.length ?? 0}</strong>
                  </div>
                </div>

                <div className="cryo-location-chain">
                  {selectedGridLocationChain.length > 0 ? (
                    selectedGridLocationChain.map((container, index) => (
                      <div key={container.id} className="cryo-location-segment">
                        <span className="cryo-crumb">
                          {CONTAINER_TYPES[container.type].icon} {container.name}
                        </span>
                        {index < selectedGridLocationChain.length - 1 ? <span className="cryo-location-sep">→</span> : null}
                      </div>
                    ))
                  ) : (
                    <span className="cryo-crumb">Unassigned</span>
                  )}
                  {selectedGrid.trackerState?.slotPosition ? (
                    <>
                      <span className="cryo-location-sep">→</span>
                      <span className="cryo-crumb mono">Pos {selectedGrid.trackerState.slotPosition}</span>
                    </>
                  ) : null}
                </div>

                <div className="cryo-grid-inline-layout">
                  <div className="cryo-inline-card cryo-inline-card-wide">
                    <div className="cryo-inline-card-header">
                      <h4>Identity</h4>
                      <StatusChip status={gridEditor.status} />
                    </div>
                    <div className="cryo-form-grid">
                      <CryoFloatingField
                        label="Grid name"
                        value={gridEditor.name}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, name: event.target.value }))}
                      />
                      <CryoFloatingField
                        label="Status"
                        as="select"
                        value={gridEditor.status}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, status: event.target.value as CryoGridStatus }))}
                      >
                          {(Object.keys(GRID_STATUSES) as CryoGridStatus[]).map((status) => (
                            <option key={status} value={status}>{GRID_STATUSES[status].label}</option>
                          ))}
                      </CryoFloatingField>
                      <CryoFloatingField
                        label="Project"
                        value={gridEditor.gridProject}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, gridProject: event.target.value }))}
                      />
                      <CryoFloatingField
                        label="Grid type"
                        value={gridEditor.gridType}
                        list="cryo-grid-type-options-inline"
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, gridType: event.target.value }))}
                      >
                          <datalist id="cryo-grid-type-options-inline">
                            {GRID_TYPE_OPTIONS.map((option) => (
                              <option key={option} value={option} />
                            ))}
                          </datalist>
                      </CryoFloatingField>
                      <CryoFloatingField
                        label="Description"
                        as="textarea"
                        rows={3}
                        value={gridEditor.description}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, description: event.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="cryo-inline-card">
                    <div className="cryo-inline-card-header">
                      <h4>Preparation</h4>
                      <span>{selectedGrid.currentLocationLabel || "Grid prep"}</span>
                    </div>
                    <div className="cryo-form-grid">
                      <CryoFloatingField
                        label="Concentration"
                        value={gridEditor.sampleConcentration}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, sampleConcentration: event.target.value }))}
                      />
                      <CryoFloatingField
                        label="Applied volume (uL)"
                        value={gridEditor.appliedVolumeUl}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, appliedVolumeUl: event.target.value }))}
                      />
                      <CryoFloatingField
                        label="Blot time (s)"
                        value={gridEditor.blotTimeS}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, blotTimeS: event.target.value }))}
                      />
                      <CryoFloatingField
                        label="Humidity (%)"
                        value={gridEditor.humidityPercent}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, humidityPercent: event.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="cryo-inline-card">
                    <div className="cryo-inline-card-header">
                      <h4>Screening</h4>
                      <span>{gridEditor.iceQuality || "Awaiting notes"}</span>
                    </div>
                    <div className="cryo-form-grid">
                      <CryoFloatingField
                        label="Ice quality"
                        value={gridEditor.iceQuality}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, iceQuality: event.target.value }))}
                      />
                      <CryoFloatingField
                        label="Best areas"
                        value={gridEditor.bestAreas}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, bestAreas: event.target.value }))}
                      />
                      <CryoFloatingField
                        label="Screening notes"
                        as="textarea"
                        rows={3}
                        value={gridEditor.screeningNotes}
                        disabled={selectedGrid.canEdit === false || gridEditorSaving}
                        onChange={(event) => setGridEditor((current) => ({ ...current, screeningNotes: event.target.value }))}
                      />
                    </div>
                  </div>

                  <div className="cryo-inline-card cryo-inline-card-wide">
                    <div className="cryo-inline-card-header">
                      <h4>Data Collection</h4>
                      <span>
                        {selectedCollectionRun?.microscopeName ||
                          collectionEditor.microscopeName ||
                          (selectedGridCollectionRuns.length === 0 ? "No runs recorded" : "Collection run")}
                      </span>
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
                      {selectedGridCollectionRuns.map((run, index) => (
                        <button
                          key={run.id}
                          type="button"
                          style={{
                            ...BUTTON_STYLE,
                            background: selectedCollectionRunId === run.id ? "var(--accent)" : "var(--panel)",
                            color: selectedCollectionRunId === run.id ? "var(--primary-text)" : "var(--ink)",
                            borderColor: selectedCollectionRunId === run.id ? "var(--accent)" : "var(--border)"
                          }}
                          onClick={() => setSelectedCollectionRunId(run.id)}
                        >
                          {`Run ${selectedGridCollectionRuns.length - index}`}
                        </button>
                      ))}
                      <button
                        type="button"
                        style={BUTTON_STYLE}
                        disabled={selectedGrid.canEdit === false}
                        onClick={() => {
                          setSelectedCollectionRunId("new");
                          setCollectionEditorNotice(null);
                          setCollectionEditor(createCollectionRunEditorState());
                        }}
                      >
                        <Plus size={14} />
                        Add collection run
                      </button>
                    </div>
                    {collectionEditorNotice ? <div className="status">{collectionEditorNotice}</div> : null}
                    {selectedGridCollectionRuns.length === 0 && selectedCollectionRunId !== "new" ? (
                      <div className="empty" style={{ padding: 8 }}>No data collection runs recorded for this grid yet.</div>
                    ) : null}
                    {selectedCollectionRunId !== null ? (
                      <>
                        <div className="cryo-form-grid">
                          <CryoFloatingField
                            label="Microscope"
                            as="select"
                            value={collectionEditor.microscopeContainerId}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => {
                              const containerId = event.target.value;
                              const microscopeName = containerId
                                ? cryoTracker.getContainerById(containerId)?.name ?? ""
                                : collectionEditor.microscopeName;
                              setCollectionEditor((current) => ({
                                ...current,
                                microscopeContainerId: containerId,
                                microscopeName
                              }));
                            }}
                          >
                            <option value="">Custom / unset</option>
                            {microscopeOptions.map((option) => (
                              <option key={option.id} value={option.id}>{option.name}</option>
                            ))}
                          </CryoFloatingField>
                          <CryoFloatingField
                            label="Microscope label"
                            value={collectionEditor.microscopeName}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, microscopeName: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Session ID"
                            value={collectionEditor.sessionId}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, sessionId: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Magnification"
                            as="select"
                            value={collectionEditor.magnification}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, magnification: event.target.value }))}
                          >
                            <option value="">Select magnification</option>
                            {MAGNIFICATION_OPTIONS.map((option) => (
                              <option key={option} value={String(option)}>{option.toLocaleString()}</option>
                            ))}
                            {collectionEditor.magnification &&
                            !MAGNIFICATION_OPTIONS.includes(Number(collectionEditor.magnification) as (typeof MAGNIFICATION_OPTIONS)[number]) ? (
                              <option value={collectionEditor.magnification}>{`Legacy: ${collectionEditor.magnification}`}</option>
                            ) : null}
                          </CryoFloatingField>
                          <CryoFloatingField
                            label="Pixel size (A)"
                            value={collectionEditor.pixelSizeA}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, pixelSizeA: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Defocus range"
                            value={collectionEditor.defocusRange}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, defocusRange: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Dose (e-/A^2)"
                            value={collectionEditor.doseEPerA2}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, doseEPerA2: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Dose (e/pix/s)"
                            value={collectionEditor.doseEPerPixPerS}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, doseEPerPixPerS: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Exp. time (s)"
                            value={collectionEditor.exposureTimeS}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, exposureTimeS: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Fractions (Nr.)"
                            value={collectionEditor.fractions}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, fractions: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Frames (Nr.)"
                            value={collectionEditor.frames}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, frames: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Movies collected"
                            value={collectionEditor.moviesCollected}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, moviesCollected: event.target.value }))}
                          />
                          <CryoFloatingField
                            label="Collection notes"
                            as="textarea"
                            rows={3}
                            value={collectionEditor.notes}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                            onChange={(event) => setCollectionEditor((current) => ({ ...current, notes: event.target.value }))}
                          />
                        </div>
                        <div className="cryo-detail-actions" style={{ marginTop: 12 }}>
                          <button
                            type="button"
                            style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving || !collectionEditorDirty}
                            onClick={() => void saveCollectionEditor()}
                          >
                            <Edit3 size={14} />
                            {collectionEditorSaving ? "Saving..." : selectedCollectionRunId === "new" ? "Create run" : "Save run"}
                          </button>
                          <button
                            type="button"
                            style={BUTTON_STYLE}
                            disabled={selectedGrid.canEdit === false || collectionEditorSaving || !collectionEditorDirty}
                            onClick={resetCollectionEditor}
                          >
                            Reset
                          </button>
                          {selectedCollectionRun ? (
                            <button
                              type="button"
                              style={DANGER_BUTTON_STYLE}
                              disabled={selectedGrid.canEdit === false || collectionEditorSaving}
                              onClick={() => void deleteCollectionRun()}
                            >
                              <Trash2 size={14} />
                              Delete run
                            </button>
                          ) : null}
                        </div>
                      </>
                    ) : null}
                  </div>
                </div>

                <div className="cryo-history">
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                    <h4>Atlas Images</h4>
                    <label
                      style={{
                        ...BUTTON_STYLE,
                        cursor: atlasUploadBusy ? "wait" : "pointer",
                        opacity: atlasUploadBusy ? 0.7 : 1
                      }}
                    >
                      <ImagePlus size={14} />
                      {atlasUploadBusy ? "Uploading..." : "Upload atlas"}
                      <input
                        type="file"
                        accept="image/*"
                        style={{ display: "none" }}
                        disabled={atlasUploadBusy}
                        onChange={(event) => {
                          const file = event.target.files?.[0];
                          if (!file || !selectedGrid) return;
                          setAtlasUploadBusy(true);
                          setAtlasStatus(null);
                          void uploadRegistryAttachment(selectedGrid.id, file)
                            .then(() => loadGridAttachments(selectedGrid.id))
                            .then(() => setAtlasStatus(`Atlas image "${file.name}" uploaded.`))
                            .catch((error) => {
                              setAtlasStatus(error instanceof Error ? error.message : "Atlas upload failed.");
                            })
                            .finally(() => {
                              setAtlasUploadBusy(false);
                            });
                          event.target.value = "";
                        }}
                      />
                    </label>
                  </div>
                  {atlasStatus ? <div className="status">{atlasStatus}</div> : null}
                  {selectedGridAttachmentsLoading ? (
                    <div className="empty">Loading atlas images…</div>
                  ) : atlasAttachments.length === 0 ? (
                    <div className="empty">No atlas images uploaded for this grid yet.</div>
                  ) : (
                    <div style={{ display: "grid", gap: 12 }}>
                      {atlasAttachments.map((attachment) => (
                        <div
                          key={attachment.id}
                          style={{
                            display: "grid",
                            gap: 10,
                            padding: 12,
                            border: "1px solid var(--panel-border-strong)",
                            borderRadius: 16,
                            background: "color-mix(in srgb, var(--panel) 94%, var(--panel-alt, var(--bg-mid)) 6%)"
                          }}
                        >
                          <a
                            href={toApiUrl(attachment.previewUrl ?? attachment.fileUrl)}
                            target="_blank"
                            rel="noreferrer"
                            style={{ display: "block" }}
                          >
                            <img
                              src={toApiUrl(attachment.previewUrl ?? attachment.fileUrl)}
                              alt={`${selectedGrid.name} atlas`}
                              style={{
                                display: "block",
                                width: "100%",
                                maxHeight: 280,
                                objectFit: "cover",
                                borderRadius: 12,
                                border: "1px solid var(--panel-border-strong)",
                                background: "var(--panel)"
                              }}
                            />
                          </a>
                          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                            <div style={{ display: "grid", gap: 3 }}>
                              <strong>{attachment.fileName}</strong>
                              <span style={{ fontSize: 12, color: "var(--muted)" }}>
                                {attachment.sizeBytes ? `${Math.round(attachment.sizeBytes / 1024)} KB` : "Image attachment"} • {formatDateTime(attachment.createdAt)}
                              </span>
                            </div>
                            <button
                              type="button"
                              style={DANGER_BUTTON_STYLE}
                              onClick={() => {
                                if (!selectedGrid) return;
                                void deleteRegistryAttachment(selectedGrid.id, attachment.id)
                                  .then(() => loadGridAttachments(selectedGrid.id))
                                  .then(() => setAtlasStatus(`Removed "${attachment.fileName}".`))
                                  .catch((error) => {
                                    setAtlasStatus(error instanceof Error ? error.message : "Unable to remove atlas image.");
                                  });
                              }}
                            >
                              <Trash2 size={14} />
                              Remove
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="cryo-history">
                  <h4>History</h4>
                  {selectedGridEvents.length === 0 ? (
                    <div className="empty">No transfer history yet.</div>
                  ) : (
                    selectedGridEvents.map((event, index) => (
                      <div key={event.id} className="cryo-history-row">
                        <div className="cryo-history-line">
                          <span className="cryo-history-dot" />
                          {index < selectedGridEvents.length - 1 ? <span className="cryo-history-stem" /> : null}
                        </div>
                        <div className="cryo-history-copy">
                          <strong>
                            {event.eventType === "transfer"
                              ? "Transferred"
                              : event.eventType === "status"
                                ? `Status → ${event.status ? GRID_STATUSES[event.status].label : "Updated"}`
                                : event.eventType === "metadata"
                                  ? "Metadata updated"
                                  : event.eventType === "collection_run"
                                    ? "Collection run updated"
                                    : "Grid created"}
                          </strong>
                          <span>{formatDateTime(event.createdAt)}</span>
                          <p>
                            {event.fromContainerId || event.toContainerId
                              ? `${event.fromContainerId ? cryoTracker.getContainerById(event.fromContainerId)?.name ?? "Unknown" : "Unassigned"} → ${event.toContainerId ? cryoTracker.getContainerById(event.toContainerId)?.name ?? "Unknown" : "Unassigned"}`
                              : event.notes || "No additional notes."}
                          </p>
                          {event.notes && event.fromContainerId && event.toContainerId ? <p>{event.notes}</p> : null}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ) : (
              <div className="empty" style={{ padding: 28 }}>
                Select a grid from the table or click a filled slot in the container view.
              </div>
            )}
          </div>
        </div>
      </div>

      <CreateContainerModal
        open={createContainerOpen}
        onClose={() => setCreateContainerOpen(false)}
        cryoTracker={cryoTracker}
      />
      <EditContainerModal
        open={Boolean(editContainerId)}
        container={editContainerId ? cryoTracker.getContainerById(editContainerId) : null}
        onClose={() => setEditContainerId(null)}
        cryoTracker={cryoTracker}
      />
      <CreateGridModal
        open={createGridOpen}
        onClose={() => setCreateGridOpen(false)}
        cryoTracker={cryoTracker}
      />
      <AddExistingGridModal
        open={addExistingGridOpen}
        onClose={() => setAddExistingGridOpen(false)}
        cryoTracker={cryoTracker}
        placeableContainers={placeableContainers}
      />
      <TransferGridModal
        open={Boolean(transferGridId)}
        grid={transferGridId ? cryoTracker.grids.find((grid) => grid.id === transferGridId) ?? null : null}
        placeableContainers={placeableContainers}
        initialTarget={transferTarget}
        onClose={() => {
          setTransferGridId(null);
          setTransferTarget(null);
        }}
        cryoTracker={cryoTracker}
      />
      <SessionLoadModal
        open={Boolean(loadSessionContainerId)}
        loadContainer={loadSessionContainerId ? cryoTracker.getContainerById(loadSessionContainerId) : null}
        cryoTracker={cryoTracker}
        onClose={() => setLoadSessionContainerId(null)}
      />
      <SessionUnloadModal
        open={Boolean(unloadSessionContainerId)}
        loadContainer={unloadSessionContainerId ? cryoTracker.getContainerById(unloadSessionContainerId) : null}
        cryoTracker={cryoTracker}
        storageContainers={storageContainers}
        onClose={() => setUnloadSessionContainerId(null)}
      />
      <StatusModal
        open={Boolean(statusGridId)}
        grid={statusGridId ? cryoTracker.grids.find((grid) => grid.id === statusGridId) ?? null : null}
        onClose={() => setStatusGridId(null)}
        cryoTracker={cryoTracker}
      />
      <MetadataModal
        open={Boolean(metadataGridId)}
        grid={metadataGridId ? cryoTracker.grids.find((grid) => grid.id === metadataGridId) ?? null : null}
        onClose={() => setMetadataGridId(null)}
        cryoTracker={cryoTracker}
      />
    </section>
  );
}

function AddExistingGridModal({
  open,
  onClose,
  cryoTracker,
  placeableContainers
}: {
  open: boolean;
  onClose: () => void;
  cryoTracker: CryoTrackerController;
  placeableContainers: CryoContainer[];
}) {
  const [loading, setLoading] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<RegistryItem[]>([]);
  const [selectedRegistryId, setSelectedRegistryId] = useState<number | null>(null);
  const [containerId, setContainerId] = useState("");
  const [slotPosition, setSlotPosition] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery("");
    setError(null);
    setSelectedRegistryId(null);
    const initialSelectedContainer =
      cryoTracker.selectedContainer && CONTAINER_TYPES[cryoTracker.selectedContainer.type].slots
        ? cryoTracker.selectedContainer
        : cryoTracker.visualContainer && CONTAINER_TYPES[cryoTracker.visualContainer.type].slots
          ? cryoTracker.visualContainer
          : null;
    setContainerId(
      initialSelectedContainer?.id ?? ""
    );
    setSlotPosition("");
  }, [cryoTracker.selectedContainer, cryoTracker.visualContainer, open]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timeoutId = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await fetchRegistry({
          kind: "Cryo-EM Grid",
          q: query.trim() || undefined,
          limit: 60
        });
        if (!cancelled) {
          setItems(response.items);
          setSelectedRegistryId((current) => {
            if (current && response.items.some((item) => item.id === current)) return current;
            return response.items[0]?.id ?? null;
          });
        }
      } catch (fetchError) {
        if (!cancelled) {
          setItems([]);
          setError(fetchError instanceof Error ? fetchError.message : "Unable to load registry grids.");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [open, query]);

  const trackedGridIds = useMemo(() => new Set(cryoTracker.grids.map((grid) => grid.id)), [cryoTracker.grids]);
  const registryItems = useMemo(() => {
    const mapped = [...items].sort((left, right) => {
      const leftTracked = trackedGridIds.has(left.id) ? 1 : 0;
      const rightTracked = trackedGridIds.has(right.id) ? 1 : 0;
      if (leftTracked !== rightTracked) return leftTracked - rightTracked;
      return left.name.localeCompare(right.name);
    });
    return mapped;
  }, [items, trackedGridIds]);
  const selectedItem = registryItems.find((item) => item.id === selectedRegistryId) ?? null;
  const selectedTrackedGrid = selectedItem
    ? cryoTracker.grids.find((grid) => grid.id === selectedItem.id) ?? null
    : null;
  const selectedContainer = cryoTracker.getContainerById(containerId);
  const selectedContainerCapacity = getContainerCapacity(selectedContainer);

  return (
    <Modal title="Add existing grid from registry" open={open} onClose={onClose}>
      <div className="cryo-existing-grid-layout">
        <div className="cryo-existing-grid-search">
          <input
            style={inputStyle()}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search by grid name, project, or type"
          />
          {error ? <div className="status">{error}</div> : null}
        </div>

        <div className="cryo-existing-grid-results">
          {loading ? (
            <div className="empty">Loading registry grids…</div>
          ) : registryItems.length === 0 ? (
            <div className="empty">No matching cryo grids found in the registry.</div>
          ) : (
            registryItems.map((item) => {
              const trackedGrid = cryoTracker.grids.find((grid) => grid.id === item.id) ?? null;
              const currentLocation = trackedGrid?.currentLocationLabel ?? "Unassigned";
              const currentProject =
                trackedGrid?.metadata?.gridProject ??
                item.metadata?.gridProject ??
                "—";
              return (
                <button
                  key={item.id}
                  type="button"
                  className={`cryo-existing-grid-row ${selectedRegistryId === item.id ? "active" : ""}`}
                  onClick={() => {
                    setSelectedRegistryId(item.id);
                    if (trackedGrid?.trackerState?.containerId) {
                      setContainerId(trackedGrid.trackerState.containerId);
                    }
                    if (trackedGrid?.trackerState?.slotPosition) {
                      setSlotPosition(trackedGrid.trackerState.slotPosition);
                    }
                  }}
                >
                  <div className="cryo-existing-grid-row-main">
                    <strong className="mono">{item.name}</strong>
                    <span>{item.metadata?.gridType || item.metadata?.gridId || "Cryo-EM Grid"}</span>
                  </div>
                  <div className="cryo-existing-grid-row-side">
                    <span>{currentProject}</span>
                    <em>{currentLocation}</em>
                  </div>
                </button>
              );
            })
          )}
        </div>

        <div className="cryo-existing-grid-detail">
          {selectedItem ? (
            <>
              <div className="cryo-meta-grid">
                <div className="cryo-meta-chip">
                  <span>Registry entry</span>
                  <strong>#{selectedItem.id}</strong>
                </div>
                <div className="cryo-meta-chip">
                  <span>Current location</span>
                  <strong>{selectedTrackedGrid?.currentLocationLabel || "Unassigned"}</strong>
                </div>
              </div>
              <div className="cryo-form-grid">
                <Field label="Destination container">
                  <select style={inputStyle()} value={containerId} onChange={(event) => setContainerId(event.target.value)}>
                    <option value="">Unassigned</option>
                    {placeableContainers.map((container) => (
                      <option key={container.id} value={container.id}>
                        {container.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Slot position">
                  <input
                    style={inputStyle()}
                    value={slotPosition}
                    onChange={(event) => setSlotPosition(event.target.value)}
                    placeholder={selectedContainerCapacity != null ? `1-${selectedContainerCapacity}` : "Optional"}
                  />
                </Field>
              </div>
            </>
          ) : (
            <div className="empty">Select a registry grid to place it into storage.</div>
          )}
        </div>
      </div>
      <div className="cryo-modal-actions">
        <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
        <button
          type="button"
          style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
          disabled={!selectedItem}
          onClick={async () => {
            if (!selectedItem) return;
            await cryoTracker.transferGrid(selectedItem.id, {
              containerId: containerId || null,
              slotPosition: slotPosition.trim() || null
            });
            cryoTracker.handleSelectGrid(selectedItem.id);
            onClose();
          }}
        >
          Place grid
        </button>
      </div>
    </Modal>
  );
}

function CreateContainerModal({
  open,
  onClose,
  cryoTracker
}: {
  open: boolean;
  onClose: () => void;
  cryoTracker: CryoTrackerController;
}) {
  const [name, setName] = useState("");
  const [type, setType] = useState<CryoContainer["type"]>("dewar");
  const [parentContainerId, setParentContainerId] = useState("");
  const [slotPosition, setSlotPosition] = useState("");
  const [locationLabel, setLocationLabel] = useState("");
  const [capacity, setCapacity] = useState("");
  const [owner, setOwner] = useState("");
  const [color, setColor] = useState(DEFAULT_PUCK_COLOR);
  const [sessionDate, setSessionDate] = useState("");
  const [microscopeContainerId, setMicroscopeContainerId] = useState("");

  useEffect(() => {
    if (!open) return;
    setName("");
    setType("dewar");
    setParentContainerId("");
    setSlotPosition("");
    setLocationLabel("");
    setCapacity("");
    setOwner("");
    setColor(DEFAULT_PUCK_COLOR);
    setSessionDate("");
    setMicroscopeContainerId("");
  }, [open]);

  const expectedParent = CONTAINER_TYPES[type].parent ?? null;
  const possibleParents = expectedParent ? cryoTracker.containers.filter((container) => container.type === expectedParent) : [];
  const defaultCapacity = getContainerCapacity({ type, capacity: null });
  const selectedParent = cryoTracker.getContainerById(parentContainerId);
  const parentCapacity = getContainerCapacity(selectedParent);
  const supportsColor = type === "puck" || type === "puck_cane";
  const supportsOwner = type === "puck" || type === "microscope_session";
  const supportsParentPosition = expectedParent === "puck" || expectedParent === "dewar";
  const supportsSessionDate = type === "microscope_session";
  const supportsMicroscope = type === "microscope_session";
  const microscopeOptions = cryoTracker.containers.filter((container) => container.type === "microscope");
  const locationLabelText = type === "microscope_session" ? "Session location" : "Top-level location";
  const ownerLabel = type === "microscope_session" ? "User" : "Owner";

  return (
    <Modal title="Add cryo container" open={open} onClose={onClose}>
      <div className="cryo-form-grid">
        <Field label="Type">
          <select style={inputStyle()} value={type} onChange={(event) => setType(event.target.value as CryoContainer["type"])}>
            {Object.entries(CONTAINER_TYPES).map(([value, spec]) => (
              <option key={value} value={value}>
                {spec.icon} {spec.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Name">
          <input style={inputStyle()} value={name} onChange={(event) => setName(event.target.value)} placeholder="Clip Box 1" />
        </Field>
        {expectedParent ? (
          <Field label="Parent container">
            <select style={inputStyle()} value={parentContainerId} onChange={(event) => setParentContainerId(event.target.value)}>
              <option value="">Select parent</option>
              {possibleParents.map((container) => (
                <option key={container.id} value={container.id}>{container.name}</option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label={locationLabelText}>
            <input style={inputStyle()} value={locationLabel} onChange={(event) => setLocationLabel(event.target.value)} placeholder="Facility downstairs" />
          </Field>
        )}
        {supportsParentPosition ? (
          <Field label="Position in parent">
            <input
              style={inputStyle()}
              value={slotPosition}
              onChange={(event) => setSlotPosition(event.target.value)}
              placeholder={parentCapacity != null ? `1-${parentCapacity}` : "Auto assign"}
            />
          </Field>
        ) : null}
        <Field label="Capacity">
          <input style={inputStyle()} value={capacity} onChange={(event) => setCapacity(event.target.value)} placeholder={defaultCapacity != null ? String(defaultCapacity) : "Optional"} />
        </Field>
        {supportsOwner ? (
          <>
            <Field label={ownerLabel}>
              <input
                style={inputStyle()}
                value={owner}
                onChange={(event) => setOwner(event.target.value)}
                placeholder={type === "microscope_session" ? "Assigned microscope user" : "Assigned user or lab"}
              />
            </Field>
          </>
        ) : null}
        {supportsSessionDate ? (
          <Field label="Session date">
            <input type="date" style={inputStyle()} value={sessionDate} onChange={(event) => setSessionDate(event.target.value)} />
          </Field>
        ) : null}
        {supportsMicroscope ? (
          <Field label="Microscope">
            <select style={inputStyle()} value={microscopeContainerId} onChange={(event) => setMicroscopeContainerId(event.target.value)}>
              <option value="">Select microscope</option>
              {microscopeOptions.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </Field>
        ) : null}
        {supportsColor ? (
          <>
            <Field label="Color">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <input
                  type="color"
                  style={{ ...inputStyle(), padding: 4, minHeight: 40, width: 64 }}
                  value={color}
                  onChange={(event) => setColor(event.target.value)}
                />
                <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>{color}</span>
              </div>
            </Field>
          </>
        ) : null}
      </div>
      <div className="cryo-modal-actions">
        <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
        <button
          type="button"
          style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
          disabled={!name.trim()}
          onClick={async () => {
            await cryoTracker.createContainer({
              name: name.trim(),
              type,
              parentContainerId: parentContainerId || null,
              slotPosition: slotPosition.trim() || null,
              locationLabel: locationLabel.trim() || null,
              capacity: capacity.trim() ? Number(capacity) : defaultCapacity,
              owner: supportsOwner ? owner.trim() || null : null,
              color: supportsColor ? color : null,
              sessionDate: supportsSessionDate ? sessionDate || null : null,
              microscopeContainerId: supportsMicroscope ? microscopeContainerId || null : null,
              instrumentRegistryId: null
            });
            onClose();
          }}
        >
          Save
        </button>
      </div>
    </Modal>
  );
}

function EditContainerModal({
  open,
  container,
  onClose,
  cryoTracker
}: {
  open: boolean;
  container: CryoContainer | null;
  onClose: () => void;
  cryoTracker: CryoTrackerController;
}) {
  const [name, setName] = useState("");
  const [parentContainerId, setParentContainerId] = useState("");
  const [slotPosition, setSlotPosition] = useState("");
  const [locationLabel, setLocationLabel] = useState("");
  const [capacity, setCapacity] = useState("");
  const [owner, setOwner] = useState("");
  const [color, setColor] = useState(DEFAULT_PUCK_COLOR);
  const [sessionDate, setSessionDate] = useState("");
  const [microscopeContainerId, setMicroscopeContainerId] = useState("");

  useEffect(() => {
    if (!container) return;
    setName(container.name);
    setParentContainerId(container.parentContainerId ?? "");
    setSlotPosition(container.slotPosition ?? "");
    setLocationLabel(container.locationLabel ?? "");
    setCapacity(container.capacity != null ? String(container.capacity) : "");
    setOwner(container.owner ?? "");
    setColor(container.color ?? DEFAULT_PUCK_COLOR);
    setSessionDate(container.sessionDate ?? "");
    setMicroscopeContainerId(container.microscopeContainerId ?? "");
  }, [container]);

  if (!container) return null;
  const expectedParent = CONTAINER_TYPES[container.type].parent ?? null;
  const possibleParents = expectedParent ? cryoTracker.containers.filter((entry) => entry.type === expectedParent && entry.id !== container.id) : [];
  const defaultCapacity = getContainerCapacity(container);
  const selectedParent = cryoTracker.getContainerById(parentContainerId);
  const parentCapacity = getContainerCapacity(selectedParent);
  const supportsColor = container.type === "puck" || container.type === "puck_cane";
  const supportsOwner = container.type === "puck" || container.type === "microscope_session";
  const supportsParentPosition = expectedParent === "puck" || expectedParent === "dewar";
  const supportsSessionDate = container.type === "microscope_session";
  const supportsMicroscope = container.type === "microscope_session";
  const microscopeOptions = cryoTracker.containers.filter((entry) => entry.type === "microscope" && entry.id !== container.id);
  const locationLabelText = container.type === "microscope_session" ? "Session location" : "Top-level location";
  const ownerLabel = container.type === "microscope_session" ? "User" : "Owner";

  return (
    <Modal title={`Edit ${container.name}`} open={open} onClose={onClose}>
      <div className="cryo-form-grid">
        <Field label="Type">
          <input style={inputStyle()} value={CONTAINER_TYPES[container.type].label} disabled />
        </Field>
        <Field label="Name">
          <input style={inputStyle()} value={name} onChange={(event) => setName(event.target.value)} />
        </Field>
        {expectedParent ? (
          <Field label="Parent container">
            <select style={inputStyle()} value={parentContainerId} onChange={(event) => setParentContainerId(event.target.value)}>
              <option value="">Select parent</option>
              {possibleParents.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.name}</option>
              ))}
            </select>
          </Field>
        ) : (
          <Field label={locationLabelText}>
            <input style={inputStyle()} value={locationLabel} onChange={(event) => setLocationLabel(event.target.value)} />
          </Field>
        )}
        {supportsParentPosition ? (
          <Field label="Position in parent">
            <input
              style={inputStyle()}
              value={slotPosition}
              onChange={(event) => setSlotPosition(event.target.value)}
              placeholder={parentCapacity != null ? `1-${parentCapacity}` : "Auto assign"}
            />
          </Field>
        ) : null}
        <Field label="Capacity">
          <input style={inputStyle()} value={capacity} onChange={(event) => setCapacity(event.target.value)} placeholder={defaultCapacity != null ? String(defaultCapacity) : "Optional"} />
        </Field>
        {supportsOwner ? (
          <>
            <Field label={ownerLabel}>
              <input style={inputStyle()} value={owner} onChange={(event) => setOwner(event.target.value)} />
            </Field>
          </>
        ) : null}
        {supportsSessionDate ? (
          <Field label="Session date">
            <input type="date" style={inputStyle()} value={sessionDate} onChange={(event) => setSessionDate(event.target.value)} />
          </Field>
        ) : null}
        {supportsMicroscope ? (
          <Field label="Microscope">
            <select style={inputStyle()} value={microscopeContainerId} onChange={(event) => setMicroscopeContainerId(event.target.value)}>
              <option value="">Select microscope</option>
              {microscopeOptions.map((item) => (
                <option key={item.id} value={item.id}>{item.name}</option>
              ))}
            </select>
          </Field>
        ) : null}
        {supportsColor ? (
          <>
            <Field label="Color">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <input
                  type="color"
                  style={{ ...inputStyle(), padding: 4, minHeight: 40, width: 64 }}
                  value={color}
                  onChange={(event) => setColor(event.target.value)}
                />
                <span className="mono" style={{ fontSize: 12, color: "var(--muted)" }}>{color}</span>
              </div>
            </Field>
          </>
        ) : null}
      </div>
      <div className="cryo-modal-actions">
        <button
          type="button"
          style={DANGER_BUTTON_STYLE}
          onClick={async () => {
            if (!window.confirm(`Delete ${container.name}?`)) return;
            await cryoTracker.deleteContainer(container.id);
            onClose();
          }}
        >
          <Trash2 size={14} />
          Delete
        </button>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
          <button
            type="button"
            style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
            onClick={async () => {
              await cryoTracker.updateContainer(container.id, {
                name: name.trim(),
                type: container.type,
                parentContainerId: parentContainerId || null,
                slotPosition: slotPosition.trim() || null,
                locationLabel: locationLabel.trim() || null,
                capacity: capacity.trim() ? Number(capacity) : defaultCapacity,
                owner: supportsOwner ? owner.trim() || null : null,
                color: supportsColor ? color : null,
                sessionDate: supportsSessionDate ? sessionDate || null : null,
                microscopeContainerId: supportsMicroscope ? microscopeContainerId || null : null,
                instrumentRegistryId: null
              });
              onClose();
            }}
          >
            Save
          </button>
        </div>
      </div>
    </Modal>
  );
}

function CreateGridModal({
  open,
  onClose,
  cryoTracker
}: {
  open: boolean;
  onClose: () => void;
  cryoTracker: CryoTrackerController;
}) {
  const [form, setForm] = useState({
    name: "",
    description: "",
    containerId: "",
    slotPosition: "",
    gridProject: "",
    gridType: "",
    sampleConcentration: "",
    appliedVolumeUl: "",
    blotTimeS: "",
    humidityPercent: ""
  });

  useEffect(() => {
    if (!open) return;
    const initialSelectedContainer =
      cryoTracker.selectedContainer && CONTAINER_TYPES[cryoTracker.selectedContainer.type].slots
        ? cryoTracker.selectedContainer
        : cryoTracker.visualContainer && CONTAINER_TYPES[cryoTracker.visualContainer.type].slots
          ? cryoTracker.visualContainer
          : null;
    setForm({
      name: "",
      description: "",
      containerId: initialSelectedContainer?.id ?? "",
      slotPosition: "",
      gridProject: "",
      gridType: "",
      sampleConcentration: "",
      appliedVolumeUl: "",
      blotTimeS: "",
      humidityPercent: ""
    });
  }, [cryoTracker.selectedContainer, cryoTracker.visualContainer, open]);

  const placeableContainers = cryoTracker.containers.filter((container) => CONTAINER_TYPES[container.type].slots);
  const initialContainer = cryoTracker.getContainerById(form.containerId);
  const initialContainerCapacity = getContainerCapacity(initialContainer);

  return (
    <Modal title="Create cryo grid" open={open} onClose={onClose}>
      <div className="cryo-form-grid">
        <Field label="Grid name">
          <input style={inputStyle()} value={form.name} onChange={(event) => setForm((prev) => ({ ...prev, name: event.target.value }))} placeholder="SET2-001" />
        </Field>
        <Field label="Project">
          <input style={inputStyle()} value={form.gridProject} onChange={(event) => setForm((prev) => ({ ...prev, gridProject: event.target.value }))} placeholder="Set2-Nuc" />
        </Field>
        <Field label="Grid type">
          <>
            <input
              list="cryo-grid-type-options"
              style={inputStyle()}
              value={form.gridType}
              onChange={(event) => setForm((prev) => ({ ...prev, gridType: event.target.value }))}
              placeholder="Select or type a grid type"
            />
            <datalist id="cryo-grid-type-options">
              {GRID_TYPE_OPTIONS.map((option) => (
                <option key={option} value={option} />
              ))}
            </datalist>
          </>
        </Field>
        <Field label="Initial container">
          <select style={inputStyle()} value={form.containerId} onChange={(event) => setForm((prev) => ({ ...prev, containerId: event.target.value }))}>
            <option value="">Unassigned</option>
            {placeableContainers.map((container) => (
              <option key={container.id} value={container.id}>{container.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Slot position">
          <input
            style={inputStyle()}
            value={form.slotPosition}
            onChange={(event) => setForm((prev) => ({ ...prev, slotPosition: event.target.value }))}
            placeholder={initialContainerCapacity != null ? `1-${initialContainerCapacity}` : "Optional"}
          />
        </Field>
        <Field label="Sample concentration">
          <input style={inputStyle()} value={form.sampleConcentration} onChange={(event) => setForm((prev) => ({ ...prev, sampleConcentration: event.target.value }))} placeholder="0.8 mg/mL" />
        </Field>
        <Field label="Applied volume (µL)">
          <input style={inputStyle()} value={form.appliedVolumeUl} onChange={(event) => setForm((prev) => ({ ...prev, appliedVolumeUl: event.target.value }))} placeholder="3.0" />
        </Field>
        <Field label="Blot time (s)">
          <input style={inputStyle()} value={form.blotTimeS} onChange={(event) => setForm((prev) => ({ ...prev, blotTimeS: event.target.value }))} placeholder="4" />
        </Field>
        <Field label="Humidity (%)">
          <input style={inputStyle()} value={form.humidityPercent} onChange={(event) => setForm((prev) => ({ ...prev, humidityPercent: event.target.value }))} placeholder="100" />
        </Field>
        <Field label="Description">
          <textarea style={{ ...inputStyle(), minHeight: 76 }} value={form.description} onChange={(event) => setForm((prev) => ({ ...prev, description: event.target.value }))} />
        </Field>
      </div>
      <div className="cryo-modal-actions">
        <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
        <button
          type="button"
          style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
          disabled={!form.name.trim()}
          onClick={async () => {
            await cryoTracker.createGrid({
              name: form.name.trim(),
              description: form.description.trim() || null,
              containerId: form.containerId || null,
              slotPosition: form.slotPosition.trim() || null,
              metadata: {
                gridProject: form.gridProject.trim() || undefined,
                gridType: form.gridType.trim() || undefined,
                sampleConcentration: form.sampleConcentration.trim() || undefined,
                appliedVolumeUl: form.appliedVolumeUl.trim() || undefined,
                blotTimeS: form.blotTimeS.trim() ? Number(form.blotTimeS) : undefined,
                humidityPercent: form.humidityPercent.trim() ? Number(form.humidityPercent) : undefined
              }
            });
            onClose();
          }}
        >
          Create grid
        </button>
      </div>
    </Modal>
  );
}

function TransferGridModal({
  open,
  grid,
  placeableContainers,
  initialTarget,
  onClose,
  cryoTracker
}: {
  open: boolean;
  grid: CryoTrackedGrid | null;
  placeableContainers: CryoContainer[];
  initialTarget: { containerId?: string | null; slotPosition?: string | null } | null;
  onClose: () => void;
  cryoTracker: CryoTrackerController;
}) {
  const [containerId, setContainerId] = useState("");
  const [slotPosition, setSlotPosition] = useState("");
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (!grid) return;
    setContainerId(initialTarget?.containerId ?? grid.trackerState?.containerId ?? "");
    setSlotPosition(initialTarget?.slotPosition ?? grid.trackerState?.slotPosition ?? "");
    setNotes("");
  }, [grid, initialTarget]);

  if (!grid) return null;
  const destinationContainer = cryoTracker.getContainerById(containerId);
  const destinationCapacity = getContainerCapacity(destinationContainer);

  return (
    <Modal title={`Transfer ${grid.name}`} open={open} onClose={onClose}>
      <div className="cryo-form-grid">
        <Field label="Destination container">
          <select style={inputStyle()} value={containerId} onChange={(event) => setContainerId(event.target.value)}>
            <option value="">Unassigned</option>
            {placeableContainers.map((container) => (
              <option key={container.id} value={container.id}>{container.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Slot position">
          <input
            style={inputStyle()}
            value={slotPosition}
            onChange={(event) => setSlotPosition(event.target.value)}
            placeholder={destinationCapacity != null ? `1-${destinationCapacity}` : "Optional"}
          />
        </Field>
        <Field label="Notes">
          <textarea style={{ ...inputStyle(), minHeight: 76 }} value={notes} onChange={(event) => setNotes(event.target.value)} />
        </Field>
      </div>
      <div className="cryo-modal-actions">
        <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
        <button
          type="button"
          style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
          onClick={async () => {
            await cryoTracker.transferGrid(grid.id, {
              containerId: containerId || null,
              slotPosition: slotPosition.trim() || null,
              notes: notes.trim() || null
            });
            onClose();
          }}
        >
          Transfer
        </button>
      </div>
    </Modal>
  );
}

function SessionLoadModal({
  open,
  loadContainer,
  cryoTracker,
  onClose
}: {
  open: boolean;
  loadContainer: CryoContainer | null;
  cryoTracker: CryoTrackerController;
  onClose: () => void;
}) {
  const [slotAssignments, setSlotAssignments] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeEntries = useMemo(
    () => (loadContainer ? cryoTracker.getSessionLoadEntries(loadContainer.id).filter((entry) => !entry.unloadedAt) : []),
    [cryoTracker, loadContainer]
  );
  const activeSlotMap = useMemo(
    () => new Map(activeEntries.map((entry) => [entry.slotPosition, entry.registryId])),
    [activeEntries]
  );
  const availableGrids = useMemo(
    () =>
      cryoTracker.grids.filter(
        (grid) => grid.trackerState?.containerId !== loadContainer?.id
      ),
    [cryoTracker.grids, loadContainer]
  );

  useEffect(() => {
    if (!open || !loadContainer) return;
    setSlotAssignments({});
    setSaving(false);
    setError(null);
  }, [loadContainer, open]);

  if (!loadContainer) return null;
  const slotCount = getContainerCapacity(loadContainer) ?? 12;

  return (
    <Modal title={`Load grids into ${loadContainer.name}`} open={open} onClose={onClose}>
      <div className="cryo-form-grid">
        {Array.from({ length: slotCount }, (_, index) => {
          const slot = String(index + 1);
          const activeRegistryId = activeSlotMap.get(slot) ?? null;
          const activeGrid = activeRegistryId ? cryoTracker.grids.find((grid) => grid.id === activeRegistryId) ?? null : null;
          return (
            <Field key={slot} label={`Slot ${slot}`}>
              {activeGrid ? (
                <input style={inputStyle()} value={activeGrid.name} disabled />
              ) : (
                <select
                  style={inputStyle()}
                  value={slotAssignments[slot] ?? ""}
                  onChange={(event) => setSlotAssignments((current) => ({ ...current, [slot]: event.target.value }))}
                >
                  <option value="">Leave empty</option>
                  {availableGrids.map((grid) => (
                    <option key={grid.id} value={String(grid.id)}>
                      {grid.name} ({grid.currentLocationLabel || "Unassigned"})
                    </option>
                  ))}
                </select>
              )}
            </Field>
          );
        })}
      </div>
      {error ? <div className="status">{error}</div> : null}
      <div className="cryo-modal-actions">
        <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
        <button
          type="button"
          style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
          disabled={saving}
          onClick={async () => {
            const selectedIds = Object.values(slotAssignments).filter(Boolean);
            if (selectedIds.length === 0) {
              setError("Select at least one grid to load.");
              return;
            }
            if (new Set(selectedIds).size !== selectedIds.length) {
              setError("Each grid can only be selected once.");
              return;
            }
            setSaving(true);
            setError(null);
            try {
              for (const [slot, registryId] of Object.entries(slotAssignments)) {
                if (!registryId) continue;
                await cryoTracker.transferGrid(Number(registryId), {
                  containerId: loadContainer.id,
                  slotPosition: slot,
                  notes: `Loaded into ${loadContainer.name}`
                });
              }
              onClose();
            } catch (saveError) {
              setError(saveError instanceof Error ? saveError.message : "Unable to load grids.");
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "Loading..." : "Load selected grids"}
        </button>
      </div>
    </Modal>
  );
}

function SessionUnloadModal({
  open,
  loadContainer,
  cryoTracker,
  storageContainers,
  onClose
}: {
  open: boolean;
  loadContainer: CryoContainer | null;
  cryoTracker: CryoTrackerController;
  storageContainers: CryoContainer[];
  onClose: () => void;
}) {
  const [destinations, setDestinations] = useState<Record<string, { containerId: string; slotPosition: string }>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeEntries = useMemo(
    () =>
      (loadContainer ? cryoTracker.getSessionLoadEntries(loadContainer.id) : [])
        .filter((entry) => !entry.unloadedAt)
        .sort((left, right) => Number(left.slotPosition) - Number(right.slotPosition)),
    [cryoTracker, loadContainer]
  );

  useEffect(() => {
    if (!open) return;
    const initialDestinations: Record<string, { containerId: string; slotPosition: string }> = {};
    activeEntries.forEach((entry) => {
      initialDestinations[String(entry.registryId)] = {
        containerId: entry.loadedFromContainerId ?? "",
        slotPosition: entry.loadedFromSlotPosition ?? ""
      };
    });
    setDestinations(initialDestinations);
    setSaving(false);
    setError(null);
  }, [activeEntries, open]);

  if (!loadContainer) return null;

  return (
    <Modal title={`Unload ${loadContainer.name}`} open={open} onClose={onClose}>
      {activeEntries.length === 0 ? (
        <div className="empty" style={{ padding: 16 }}>No active grids are currently loaded here.</div>
      ) : (
        <div className="cryo-form-grid">
          {activeEntries.map((entry) => {
            const grid = cryoTracker.grids.find((item) => item.id === entry.registryId) ?? null;
            const destination = destinations[String(entry.registryId)] ?? { containerId: "", slotPosition: "" };
            return (
              <div key={entry.id} style={{ display: "grid", gap: 10, padding: 12, border: "1px solid var(--border)", borderRadius: 12 }}>
                <strong>{grid?.name ?? `Grid #${entry.registryId}`}</strong>
                <span style={{ fontSize: 12, color: "var(--muted)" }}>Loaded in slot {entry.slotPosition}</span>
                <Field label="Return to container">
                  <select
                    style={inputStyle()}
                    value={destination.containerId}
                    onChange={(event) =>
                      setDestinations((current) => ({
                        ...current,
                        [String(entry.registryId)]: {
                          ...destination,
                          containerId: event.target.value
                        }
                      }))
                    }
                  >
                    <option value="">Select storage container</option>
                    {storageContainers.map((container) => (
                      <option key={container.id} value={container.id}>{container.name}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Return slot">
                  <input
                    style={inputStyle()}
                    value={destination.slotPosition}
                    onChange={(event) =>
                      setDestinations((current) => ({
                        ...current,
                        [String(entry.registryId)]: {
                          ...destination,
                          slotPosition: event.target.value
                        }
                      }))
                    }
                    placeholder="Required"
                  />
                </Field>
              </div>
            );
          })}
        </div>
      )}
      {error ? <div className="status">{error}</div> : null}
      <div className="cryo-modal-actions">
        <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
        <button
          type="button"
          style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
          disabled={saving || activeEntries.length === 0}
          onClick={async () => {
            const hasMissingDestination = activeEntries.some((entry) => {
              const destination = destinations[String(entry.registryId)];
              return !destination?.containerId || !destination.slotPosition.trim();
            });
            if (hasMissingDestination) {
              setError("Choose a return container and slot for every loaded grid.");
              return;
            }
            setSaving(true);
            setError(null);
            try {
              for (const entry of activeEntries) {
                const destination = destinations[String(entry.registryId)];
                await cryoTracker.transferGrid(entry.registryId, {
                  containerId: destination.containerId,
                  slotPosition: destination.slotPosition.trim(),
                  notes: `Unloaded from ${loadContainer.name}`
                });
              }
              onClose();
            } catch (saveError) {
              setError(saveError instanceof Error ? saveError.message : "Unable to unload grids.");
            } finally {
              setSaving(false);
            }
          }}
        >
          {saving ? "Unloading..." : "Unload grids"}
        </button>
      </div>
    </Modal>
  );
}

function StatusModal({
  open,
  grid,
  onClose,
  cryoTracker
}: {
  open: boolean;
  grid: CryoTrackedGrid | null;
  onClose: () => void;
  cryoTracker: CryoTrackerController;
}) {
  const [notes, setNotes] = useState("");

  useEffect(() => {
    if (open) setNotes("");
  }, [open]);

  if (!grid) return null;

  return (
    <Modal title={`Update status for ${grid.name}`} open={open} onClose={onClose}>
      <div className="cryo-status-grid">
        {(Object.keys(GRID_STATUSES) as CryoGridStatus[]).map((status) => (
          <button
            key={status}
            type="button"
            className={`cryo-status-option ${grid.currentStatus === status ? "active" : ""}`}
            onClick={async () => {
              await cryoTracker.updateGridStatus(grid.id, { status, notes: notes.trim() || null });
              onClose();
            }}
          >
            <span>{GRID_STATUSES[status].label}</span>
          </button>
        ))}
      </div>
      <Field label="Notes">
        <textarea style={{ ...inputStyle(), minHeight: 76 }} value={notes} onChange={(event) => setNotes(event.target.value)} />
      </Field>
    </Modal>
  );
}

function MetadataModal({
  open,
  grid,
  onClose,
  cryoTracker
}: {
  open: boolean;
  grid: CryoTrackedGrid | null;
  onClose: () => void;
  cryoTracker: CryoTrackerController;
}) {
  const [form, setForm] = useState<Record<string, string>>({});

  useEffect(() => {
    if (!grid) return;
    setForm({
      sampleConcentration:
        typeof grid.metadata?.sampleConcentration === "string" && grid.metadata.sampleConcentration.trim()
          ? grid.metadata.sampleConcentration
          : grid.metadata?.sampleConcentrationUm != null
            ? `${grid.metadata.sampleConcentrationUm} uM`
            : "",
      appliedVolumeUl: String(grid.metadata?.appliedVolumeUl ?? ""),
      microscope: String(grid.metadata?.microscope ?? ""),
      sessionId: String(grid.metadata?.sessionId ?? ""),
      magnification: String(grid.metadata?.magnification ?? ""),
      pixelSizeA: String(grid.metadata?.pixelSizeA ?? ""),
      defocusRange: String(grid.metadata?.defocusRange ?? ""),
      doseEPerA2: String(grid.metadata?.doseEPerA2 ?? ""),
      moviesCollected: String(grid.metadata?.moviesCollected ?? ""),
      screeningNotes: String(grid.metadata?.screeningNotes ?? ""),
      iceQuality: String(grid.metadata?.iceQuality ?? ""),
      bestAreas: String(grid.metadata?.bestAreas ?? "")
    });
  }, [grid]);

  if (!grid) return null;

  return (
    <Modal title={`Metadata for ${grid.name}`} open={open} onClose={onClose}>
      <div className="cryo-form-grid">
        <Field label="Sample concentration">
          <input style={inputStyle()} value={form.sampleConcentration ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, sampleConcentration: event.target.value }))} />
        </Field>
        <Field label="Applied volume (uL)">
          <input style={inputStyle()} value={form.appliedVolumeUl ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, appliedVolumeUl: event.target.value }))} />
        </Field>
        <Field label="Microscope">
          <input style={inputStyle()} value={form.microscope ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, microscope: event.target.value }))} />
        </Field>
        <Field label="Session ID">
          <input style={inputStyle()} value={form.sessionId ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, sessionId: event.target.value }))} />
        </Field>
        <Field label="Magnification">
          <input style={inputStyle()} value={form.magnification ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, magnification: event.target.value }))} />
        </Field>
        <Field label="Pixel size (Å/px)">
          <input style={inputStyle()} value={form.pixelSizeA ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, pixelSizeA: event.target.value }))} />
        </Field>
        <Field label="Defocus range">
          <input style={inputStyle()} value={form.defocusRange ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, defocusRange: event.target.value }))} />
        </Field>
        <Field label="Dose (e-/A^2)">
          <input style={inputStyle()} value={form.doseEPerA2 ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, doseEPerA2: event.target.value }))} />
        </Field>
        <Field label="Movies collected">
          <input style={inputStyle()} value={form.moviesCollected ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, moviesCollected: event.target.value }))} />
        </Field>
        <Field label="Ice quality">
          <input style={inputStyle()} value={form.iceQuality ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, iceQuality: event.target.value }))} />
        </Field>
        <Field label="Best areas">
          <input style={inputStyle()} value={form.bestAreas ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, bestAreas: event.target.value }))} />
        </Field>
        <Field label="Screening notes">
          <textarea style={{ ...inputStyle(), minHeight: 86 }} value={form.screeningNotes ?? ""} onChange={(event) => setForm((prev) => ({ ...prev, screeningNotes: event.target.value }))} />
        </Field>
      </div>
      <div className="cryo-modal-actions">
        <button type="button" style={BUTTON_STYLE} onClick={onClose}>Cancel</button>
        <button
          type="button"
          style={{ ...BUTTON_STYLE, background: "var(--accent)", color: "var(--primary-text)", borderColor: "var(--accent)" }}
          onClick={async () => {
            await cryoTracker.updateGridMetadata(grid.id, {
              metadata: {
                sampleConcentration: form.sampleConcentration || undefined,
                sampleConcentrationUm: null,
                appliedVolumeUl: form.appliedVolumeUl || undefined,
                microscope: form.microscope || undefined,
                sessionId: form.sessionId || undefined,
                magnification: form.magnification ? Number(form.magnification) : undefined,
                pixelSizeA: form.pixelSizeA ? Number(form.pixelSizeA) : undefined,
                defocusRange: form.defocusRange || undefined,
                doseEPerA2: form.doseEPerA2 ? Number(form.doseEPerA2) : undefined,
                moviesCollected: form.moviesCollected ? Number(form.moviesCollected) : undefined,
                screeningNotes: form.screeningNotes || undefined,
                iceQuality: form.iceQuality || undefined,
                bestAreas: form.bestAreas || undefined
              }
            });
            onClose();
          }}
        >
          Save
        </button>
      </div>
    </Modal>
  );
}
