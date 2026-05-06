import { useCallback, useEffect, useMemo, useState } from "react";

import {
  createCryoContainer,
  createCryoGridCollectionRun,
  createCryoGrid,
  deleteCryoGridCollectionRun,
  deleteCryoContainer,
  fetchCryoTrackerOverview,
  transferCryoGrid,
  updateCryoContainer,
  updateCryoGridCollectionRun,
  updateCryoGridMetadata,
  updateCryoGridStatus
} from "../api";
import type {
  CryoContainer,
  CryoGridCollectionRun,
  CryoGridEvent,
  CryoSlotOccupant,
  CryoGridStatus,
  CryoSessionLoadEntry,
  CryoTrackedGrid,
  CryoTrackerOverview,
  RegistryItem,
  User
} from "../types";

export type CryoQuickFilterId =
  | "storage"
  | "made"
  | "clipped"
  | "in_facility"
  | "discarded"
  | "needs_metadata";

export type CryoTrackerController = {
  overview: CryoTrackerOverview | null;
  loading: boolean;
  notice: string | null;
  searchValue: string;
  quickFilter: CryoQuickFilterId;
  selectedContainerId: string | null;
  selectedGridId: number | null;
  containers: CryoContainer[];
  grids: CryoTrackedGrid[];
  events: CryoGridEvent[];
  sessionLoadEntries: CryoSessionLoadEntry[];
  collectionRuns: CryoGridCollectionRun[];
  slotOccupants: CryoSlotOccupant[];
  filteredGrids: CryoTrackedGrid[];
  selectedContainer: CryoContainer | null;
  selectedGrid: CryoTrackedGrid | null;
  visualContainer: CryoContainer | null;
  counts: {
    total: number;
    made: number;
    clipped: number;
    inFacility: number;
    discarded: number;
    needsMetadata: number;
  };
  quickFilterCounts: Record<CryoQuickFilterId, number>;
  setSearchValue: (value: string) => void;
  setQuickFilter: (value: CryoQuickFilterId) => void;
  handleSelectContainer: (containerId: string | null) => void;
  handleSelectGrid: (gridId: number | null) => void;
  getContainerById: (containerId: string | null | undefined) => CryoContainer | null;
  getChildContainers: (parentContainerId: string | null) => CryoContainer[];
  getLocationChain: (containerId: string | null | undefined) => CryoContainer[];
  getGridEvents: (registryId: number) => CryoGridEvent[];
  getSessionLoadEntries: (loadContainerId: string) => CryoSessionLoadEntry[];
  getGridCollectionRuns: (registryId: number) => CryoGridCollectionRun[];
  getSlotOccupants: (containerId: string | null | undefined) => CryoSlotOccupant[];
  getSlotOccupant: (containerId: string | null | undefined, slotPosition: string | null | undefined) => CryoSlotOccupant | null;
  getRelatedRegistryItem: (registryId: number | null | undefined) => Pick<RegistryItem, "id" | "name" | "kind"> | null;
  refresh: () => Promise<void>;
  createContainer: (payload: {
    name: string;
    type: CryoContainer["type"];
    parentContainerId?: string | null;
    slotPosition?: string | null;
    locationLabel?: string | null;
    capacity?: number | null;
    owner?: string | null;
    color?: string | null;
    sessionDate?: string | null;
    microscopeContainerId?: string | null;
    instrumentRegistryId?: number | null;
  }) => Promise<void>;
  updateContainer: (containerId: string, payload: {
    name: string;
    type: CryoContainer["type"];
    parentContainerId?: string | null;
    slotPosition?: string | null;
    locationLabel?: string | null;
    capacity?: number | null;
    owner?: string | null;
    color?: string | null;
    sessionDate?: string | null;
    microscopeContainerId?: string | null;
    instrumentRegistryId?: number | null;
  }) => Promise<void>;
  deleteContainer: (containerId: string) => Promise<void>;
  createGrid: (payload: {
    name: string;
    description?: string | null;
    containerId?: string | null;
    slotPosition?: string | null;
    status?: CryoGridStatus;
    metadata?: RegistryItem["metadata"] | null;
    isPublic?: boolean;
  }) => Promise<void>;
  transferGrid: (registryId: number, payload: { containerId?: string | null; slotPosition?: string | null; notes?: string | null }) => Promise<void>;
  updateGridStatus: (registryId: number, payload: { status: CryoGridStatus; notes?: string | null }) => Promise<void>;
  updateGridMetadata: (registryId: number, payload: { metadata: RegistryItem["metadata"] | Record<string, unknown> }) => Promise<void>;
  createGridCollectionRun: (registryId: number, payload: {
    microscopeContainerId?: string | null;
    microscopeName?: string | null;
    sessionId?: string | null;
    magnification?: number | null;
    pixelSizeA?: number | null;
    defocusRange?: string | null;
    doseEPerA2?: number | null;
    doseEPerPixPerS?: number | null;
    exposureTimeS?: number | null;
    fractions?: number | null;
    frames?: number | null;
    moviesCollected?: number | null;
    notes?: string | null;
  }) => Promise<void>;
  updateGridCollectionRun: (runId: number, payload: {
    microscopeContainerId?: string | null;
    microscopeName?: string | null;
    sessionId?: string | null;
    magnification?: number | null;
    pixelSizeA?: number | null;
    defocusRange?: string | null;
    doseEPerA2?: number | null;
    doseEPerPixPerS?: number | null;
    exposureTimeS?: number | null;
    fractions?: number | null;
    frames?: number | null;
    moviesCollected?: number | null;
    notes?: string | null;
  }) => Promise<void>;
  deleteGridCollectionRun: (runId: number) => Promise<void>;
};

type UseCryoTrackerDataOptions = {
  user: User | null;
  activeView: string;
  onStatusChange: (status: string | null) => void;
  onRegistryMutated?: () => Promise<void> | void;
};

function matchesSearch(grid: CryoTrackedGrid, query: string) {
  if (!query) return true;
  const haystack = [
    grid.name,
    grid.description,
    grid.metadata?.gridId,
    grid.metadata?.gridProject,
    grid.metadata?.gridType,
    grid.metadata?.gridStorageLocation,
    grid.metadata?.screeningNotes,
    grid.currentLocationLabel,
    grid.latestCollectionRun?.microscopeName,
    grid.latestCollectionRun?.sessionId
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

function needsMetadata(grid: CryoTrackedGrid) {
  const run = grid.latestCollectionRun;
  if (!run) return false;
  return !run.microscopeName || !run.magnification || !run.pixelSizeA || !run.moviesCollected;
}

function matchesQuickFilter(grid: CryoTrackedGrid, filter: CryoQuickFilterId) {
  switch (filter) {
    case "made":
      return grid.currentStatus === "made";
    case "clipped":
      return grid.currentStatus === "clipped";
    case "in_facility":
      return grid.currentStatus === "in_facility";
    case "discarded":
      return grid.currentStatus === "discarded";
    case "needs_metadata":
      return needsMetadata(grid);
    case "storage":
    default:
      return true;
  }
}

function sortContainers(containers: CryoContainer[]) {
  return [...containers].sort((left, right) => {
    if (left.parentContainerId === right.parentContainerId) {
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
    }
    if ((left.sortOrder ?? 0) !== (right.sortOrder ?? 0)) {
      return (left.sortOrder ?? 0) - (right.sortOrder ?? 0);
    }
    return left.name.localeCompare(right.name);
  });
}

export function useCryoTrackerData({
  user,
  activeView,
  onStatusChange,
  onRegistryMutated
}: UseCryoTrackerDataOptions): CryoTrackerController {
  const [overview, setOverview] = useState<CryoTrackerOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [searchValue, setSearchValue] = useState("");
  const [quickFilter, setQuickFilter] = useState<CryoQuickFilterId>("storage");
  const [selectedContainerId, setSelectedContainerId] = useState<string | null>(null);
  const [selectedGridId, setSelectedGridId] = useState<number | null>(null);

  useEffect(() => {
    if (!notice) return undefined;
    const timeoutId = window.setTimeout(() => setNotice(null), 3200);
    return () => window.clearTimeout(timeoutId);
  }, [notice]);

  const refresh = useCallback(async () => {
    if (!user) {
      setOverview(null);
      return;
    }
    setLoading(true);
    try {
      const nextOverview = await fetchCryoTrackerOverview();
      setOverview(nextOverview);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load cryo tracker.";
      setNotice(message);
      onStatusChange(message);
    } finally {
      setLoading(false);
    }
  }, [onStatusChange, user]);

  useEffect(() => {
    if (!user || activeView !== "cryo") return;
    void refresh();
  }, [activeView, refresh, user]);

  const containers = useMemo(
    () => sortContainers(overview?.containers ?? []),
    [overview?.containers]
  );
  const grids = useMemo(() => overview?.grids ?? [], [overview?.grids]);
  const events = useMemo(() => overview?.events ?? [], [overview?.events]);
  const sessionLoadEntries = useMemo(() => overview?.sessionLoadEntries ?? [], [overview?.sessionLoadEntries]);
  const collectionRuns = useMemo(() => overview?.collectionRuns ?? [], [overview?.collectionRuns]);
  const slotOccupants = useMemo(() => overview?.slotOccupants ?? [], [overview?.slotOccupants]);

  const containerById = useMemo(() => new Map(containers.map((container) => [container.id, container])), [containers]);
  const relatedRegistryById = useMemo(
    () => new Map((overview?.relatedRegistryItems ?? []).map((item) => [item.id, item])),
    [overview?.relatedRegistryItems]
  );
  const slotOccupantsByContainerId = useMemo(() => {
    const next = new Map<string, CryoSlotOccupant[]>();
    slotOccupants.forEach((occupant) => {
      const entries = next.get(occupant.containerId) ?? [];
      entries.push(occupant);
      next.set(occupant.containerId, entries);
    });
    next.forEach((entries) => {
      entries.sort((left, right) => {
        const leftSlot = Number.parseInt(left.slotPosition, 10);
        const rightSlot = Number.parseInt(right.slotPosition, 10);
        if (Number.isFinite(leftSlot) && Number.isFinite(rightSlot) && leftSlot !== rightSlot) {
          return leftSlot - rightSlot;
        }
        return left.slotPosition.localeCompare(right.slotPosition);
      });
    });
    return next;
  }, [slotOccupants]);

  useEffect(() => {
    if (!containers.length) {
      if (selectedContainerId !== null) setSelectedContainerId(null);
      return;
    }
    if (selectedContainerId && containerById.has(selectedContainerId)) return;
    const firstVisual =
      containers.find((container) => container.type === "dewar" || container.type === "puck_cane" || container.type === "grid_box" || container.type === "grid_box_12" || container.type === "session_load") ??
      containers[0] ??
      null;
    setSelectedContainerId(firstVisual?.id ?? null);
  }, [containerById, containers, selectedContainerId]);

  const filteredGrids = useMemo(() => {
    const normalizedQuery = searchValue.trim().toLowerCase();
    return grids.filter((grid) => {
      if (!matchesQuickFilter(grid, quickFilter)) return false;
      if (selectedContainerId && quickFilter === "storage" && grid.trackerState?.containerId !== selectedContainerId) {
        let cursor = grid.trackerState?.containerId ?? null;
        let matchesSelectedContainer = false;
        while (cursor) {
          if (cursor === selectedContainerId) {
            matchesSelectedContainer = true;
            break;
          }
          cursor = containerById.get(cursor)?.parentContainerId ?? null;
        }
        if (!matchesSelectedContainer) {
          return false;
        }
      }
      return matchesSearch(grid, normalizedQuery);
    });
  }, [containerById, grids, quickFilter, searchValue, selectedContainerId]);

  useEffect(() => {
    if (!filteredGrids.length) {
      if (selectedGridId !== null) setSelectedGridId(null);
      return;
    }
    if (selectedGridId && filteredGrids.some((grid) => grid.id === selectedGridId)) return;
    setSelectedGridId(filteredGrids[0]?.id ?? null);
  }, [filteredGrids, selectedGridId]);

  const selectedContainer = selectedContainerId ? containerById.get(selectedContainerId) ?? null : null;
  const selectedGrid = selectedGridId ? grids.find((grid) => grid.id === selectedGridId) ?? null : null;
  const visualContainer = useMemo(() => {
    const isVisualContainer = (container: CryoContainer | null | undefined) =>
      Boolean(
        container &&
          (container.type === "dewar" ||
            container.type === "puck_cane" ||
            container.type === "puck" ||
            container.type === "grid_box" ||
            container.type === "grid_box_12" ||
            container.type === "session_load")
      );

    if (selectedContainer) {
      if (isVisualContainer(selectedContainer)) {
        return selectedContainer;
      }
      const descendant = containers.find((container) => {
        if (!isVisualContainer(container)) return false;
        let cursor = container.parentContainerId;
        while (cursor) {
          if (cursor === selectedContainer.id) return true;
          cursor = containerById.get(cursor)?.parentContainerId ?? null;
        }
        return false;
      });
      return descendant ?? null;
    }

    return containers.find((container) => isVisualContainer(container)) ?? null;
  }, [containerById, containers, selectedContainer]);

  const counts = useMemo(() => ({
    total: grids.length,
    made: grids.filter((grid) => matchesQuickFilter(grid, "made")).length,
    clipped: grids.filter((grid) => matchesQuickFilter(grid, "clipped")).length,
    inFacility: grids.filter((grid) => matchesQuickFilter(grid, "in_facility")).length,
    discarded: grids.filter((grid) => matchesQuickFilter(grid, "discarded")).length,
    needsMetadata: grids.filter((grid) => matchesQuickFilter(grid, "needs_metadata")).length
  }), [grids]);

  const quickFilterCounts = useMemo(
    () => ({
      storage: grids.length,
      made: counts.made,
      clipped: counts.clipped,
      in_facility: counts.inFacility,
      discarded: counts.discarded,
      needs_metadata: counts.needsMetadata
    }),
    [counts, grids.length]
  );

  const getContainerById = useCallback((containerId: string | null | undefined) => {
    if (!containerId) return null;
    return containerById.get(containerId) ?? null;
  }, [containerById]);

  const getChildContainers = useCallback((parentContainerId: string | null) => {
    return containers.filter((container) => container.parentContainerId === parentContainerId);
  }, [containers]);

  const getLocationChain = useCallback((containerId: string | null | undefined) => {
    const chain: CryoContainer[] = [];
    let currentId = containerId ?? null;
    while (currentId) {
      const container = containerById.get(currentId);
      if (!container) break;
      chain.unshift(container);
      currentId = container.parentContainerId;
    }
    return chain;
  }, [containerById]);

  const getGridEvents = useCallback((registryId: number) => {
    return events
      .filter((event) => event.registryId === registryId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt));
  }, [events]);

  const getSessionLoadEntries = useCallback((loadContainerId: string) => {
    return sessionLoadEntries
      .filter((entry) => entry.loadContainerId === loadContainerId)
      .sort((left, right) => {
        const leftSlot = Number.parseInt(left.slotPosition, 10);
        const rightSlot = Number.parseInt(right.slotPosition, 10);
        if (Number.isFinite(leftSlot) && Number.isFinite(rightSlot) && leftSlot !== rightSlot) {
          return leftSlot - rightSlot;
        }
        return right.loadedAt.localeCompare(left.loadedAt);
      });
  }, [sessionLoadEntries]);

  const getGridCollectionRuns = useCallback((registryId: number) => {
    return collectionRuns
      .filter((run) => run.registryId === registryId)
      .sort((left, right) => right.createdAt.localeCompare(left.createdAt) || right.id - left.id);
  }, [collectionRuns]);

  const getSlotOccupants = useCallback((containerId: string | null | undefined) => {
    if (!containerId) return [];
    return slotOccupantsByContainerId.get(containerId) ?? [];
  }, [slotOccupantsByContainerId]);

  const getSlotOccupant = useCallback((containerId: string | null | undefined, slotPosition: string | null | undefined) => {
    if (!containerId || !slotPosition) return null;
    return (slotOccupantsByContainerId.get(containerId) ?? []).find((occupant) => occupant.slotPosition === slotPosition) ?? null;
  }, [slotOccupantsByContainerId]);

  const getRelatedRegistryItem = useCallback((registryId: number | null | undefined) => {
    if (registryId == null) return null;
    return relatedRegistryById.get(registryId) ?? null;
  }, [relatedRegistryById]);

  const runMutation = useCallback(async (message: string, action: () => Promise<unknown>) => {
    try {
      await action();
      await refresh();
      await onRegistryMutated?.();
      setNotice(message);
      onStatusChange(null);
    } catch (error) {
      const errorMessage = error instanceof Error ? error.message : "Cryo tracker action failed.";
      setNotice(errorMessage);
      onStatusChange(errorMessage);
      throw error;
    }
  }, [onRegistryMutated, onStatusChange, refresh]);

  const createContainerAction = useCallback(async (payload: {
    name: string;
    type: CryoContainer["type"];
    parentContainerId?: string | null;
    slotPosition?: string | null;
    locationLabel?: string | null;
    capacity?: number | null;
    owner?: string | null;
    color?: string | null;
    sessionDate?: string | null;
    microscopeContainerId?: string | null;
    instrumentRegistryId?: number | null;
  }) => {
    await runMutation(`Container "${payload.name}" created.`, () => createCryoContainer(payload));
  }, [runMutation]);

  const updateContainerAction = useCallback(async (containerId: string, payload: {
    name: string;
    type: CryoContainer["type"];
    parentContainerId?: string | null;
    slotPosition?: string | null;
    locationLabel?: string | null;
    capacity?: number | null;
    owner?: string | null;
    color?: string | null;
    sessionDate?: string | null;
    microscopeContainerId?: string | null;
    instrumentRegistryId?: number | null;
  }) => {
    await runMutation(`Container "${payload.name}" updated.`, () => updateCryoContainer(containerId, payload));
  }, [runMutation]);

  const deleteContainerAction = useCallback(async (containerId: string) => {
    await runMutation("Container removed.", () => deleteCryoContainer(containerId));
  }, [runMutation]);

  const createGridAction = useCallback(async (payload: {
    name: string;
    description?: string | null;
    containerId?: string | null;
    slotPosition?: string | null;
    status?: CryoGridStatus;
    metadata?: RegistryItem["metadata"] | null;
    isPublic?: boolean;
  }) => {
    await runMutation(`Grid "${payload.name}" created.`, () => createCryoGrid(payload));
  }, [runMutation]);

  const transferGridAction = useCallback(async (registryId: number, payload: {
    containerId?: string | null;
    slotPosition?: string | null;
    notes?: string | null;
  }) => {
    await runMutation("Grid transferred.", () => transferCryoGrid(registryId, payload));
  }, [runMutation]);

  const updateGridStatusAction = useCallback(async (registryId: number, payload: {
    status: CryoGridStatus;
    notes?: string | null;
  }) => {
    await runMutation("Grid status updated.", () => updateCryoGridStatus(registryId, payload));
  }, [runMutation]);

  const updateGridMetadataAction = useCallback(async (registryId: number, payload: {
    metadata: RegistryItem["metadata"] | Record<string, unknown>;
  }) => {
    await runMutation("Grid metadata saved.", () => updateCryoGridMetadata(registryId, payload));
  }, [runMutation]);

  const createGridCollectionRunAction = useCallback(async (registryId: number, payload: {
    microscopeContainerId?: string | null;
    microscopeName?: string | null;
    sessionId?: string | null;
    magnification?: number | null;
    pixelSizeA?: number | null;
    defocusRange?: string | null;
    doseEPerA2?: number | null;
    doseEPerPixPerS?: number | null;
    exposureTimeS?: number | null;
    fractions?: number | null;
    frames?: number | null;
    moviesCollected?: number | null;
    notes?: string | null;
  }) => {
    await runMutation("Collection run created.", () => createCryoGridCollectionRun(registryId, payload));
  }, [runMutation]);

  const updateGridCollectionRunAction = useCallback(async (runId: number, payload: {
    microscopeContainerId?: string | null;
    microscopeName?: string | null;
    sessionId?: string | null;
    magnification?: number | null;
    pixelSizeA?: number | null;
    defocusRange?: string | null;
    doseEPerA2?: number | null;
    doseEPerPixPerS?: number | null;
    exposureTimeS?: number | null;
    fractions?: number | null;
    frames?: number | null;
    moviesCollected?: number | null;
    notes?: string | null;
  }) => {
    await runMutation("Collection run updated.", () => updateCryoGridCollectionRun(runId, payload));
  }, [runMutation]);

  const deleteGridCollectionRunAction = useCallback(async (runId: number) => {
    await runMutation("Collection run deleted.", () => deleteCryoGridCollectionRun(runId));
  }, [runMutation]);

  return {
    overview,
    loading,
    notice,
    searchValue,
    quickFilter,
    selectedContainerId,
    selectedGridId,
    containers,
    grids,
    events,
    sessionLoadEntries,
    collectionRuns,
    slotOccupants,
    filteredGrids,
    selectedContainer,
    selectedGrid,
    visualContainer,
    counts,
    quickFilterCounts,
    setSearchValue,
    setQuickFilter: (value) => {
      setQuickFilter(value);
      if (value !== "storage") {
        setSelectedContainerId(null);
      }
    },
    handleSelectContainer: (containerId) => {
      setSelectedContainerId(containerId);
      setQuickFilter("storage");
    },
    handleSelectGrid: setSelectedGridId,
    getContainerById,
    getChildContainers,
    getLocationChain,
    getGridEvents,
    getSessionLoadEntries,
    getGridCollectionRuns,
    getSlotOccupants,
    getSlotOccupant,
    getRelatedRegistryItem,
    refresh,
    createContainer: createContainerAction,
    updateContainer: updateContainerAction,
    deleteContainer: deleteContainerAction,
    createGrid: createGridAction,
    transferGrid: transferGridAction,
    updateGridStatus: updateGridStatusAction,
    updateGridMetadata: updateGridMetadataAction,
    createGridCollectionRun: createGridCollectionRunAction,
    updateGridCollectionRun: updateGridCollectionRunAction,
    deleteGridCollectionRun: deleteGridCollectionRunAction
  };
}
