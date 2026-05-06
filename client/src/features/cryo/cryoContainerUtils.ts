import type { CryoContainer } from "../../types";

const DEFAULT_CAPACITY_BY_TYPE: Partial<Record<CryoContainer["type"], number>> = {
  dewar: 10,
  puck_cane: 10,
  puck: 12,
  grid_box: 4,
  grid_box_12: 12,
  session_load: 12
};

export const DEFAULT_PUCK_COLOR = "#2563eb";

export function getContainerCapacity(
  container: Pick<CryoContainer, "type" | "capacity"> | null | undefined
) {
  if (!container) return null;
  return container.capacity ?? DEFAULT_CAPACITY_BY_TYPE[container.type] ?? null;
}

export function getContainerColor(
  container: Pick<CryoContainer, "type" | "color"> | null | undefined
) {
  if (!container || (container.type !== "puck" && container.type !== "puck_cane")) return null;
  const normalized = typeof container.color === "string" ? container.color.trim() : "";
  return normalized || DEFAULT_PUCK_COLOR;
}

export function getContainerOccupancyCount(
  container: Pick<CryoContainer, "type"> | null | undefined,
  childContainerCount: number,
  directGridCount: number
) {
  if (!container) return 0;
  if (
    container.type === "grid_box" ||
    container.type === "grid_box_12" ||
    container.type === "session_load" ||
    container.type === "microscope"
  ) {
    return directGridCount;
  }
  return childContainerCount;
}

export function formatContainerOccupancy(
  container: Pick<CryoContainer, "type" | "capacity"> | null | undefined,
  childContainerCount: number,
  directGridCount: number
) {
  if (!container) return "—";
  const occupied = getContainerOccupancyCount(container, childContainerCount, directGridCount);
  const capacity = getContainerCapacity(container);
  return capacity != null ? `${occupied}/${capacity}` : String(occupied);
}
