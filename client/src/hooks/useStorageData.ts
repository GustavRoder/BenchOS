import { useCallback, useEffect, useMemo, useState } from "react";

import {
  assignRegistryItemToStorageDrawer,
  clearStorageDrawerSlot,
  createStorageFreezer,
  deleteStorageFreezer,
  fetchStorageOverview,
  removeRegistryItemFromStorageDrawer,
  updateStorageDrawerOwner,
  updateStorageDrawerSlotCustomLabel,
  updateStorageFreezer,
  updateStorageRackOwner
} from "../api";
import type {
  StorageAssignment,
  StorageDrawer,
  StorageDrawerSlot,
  StorageFreezer,
  StorageLayoutPreset,
  StorageOverview,
  StorageOwnerOption,
  StorageRack,
  StorageAssignableRegistryItem,
  User
} from "../types";

export type StorageQuickFilterId = "all" | "assigned" | "unassigned" | "owned";

export type StorageController = {
  overview: StorageOverview | null;
  loading: boolean;
  notice: string | null;
  searchValue: string;
  quickFilter: StorageQuickFilterId;
  freezers: StorageFreezer[];
  racks: StorageRack[];
  drawers: StorageDrawer[];
  assignments: StorageAssignment[];
  drawerSlots: StorageDrawerSlot[];
  registryItems: StorageAssignableRegistryItem[];
  ownerOptions: StorageOwnerOption[];
  selectedFreezerId: string | null;
  selectedRackId: string | null;
  selectedDrawerId: string | null;
  selectedFreezer: StorageFreezer | null;
  selectedRack: StorageRack | null;
  selectedDrawer: StorageDrawer | null;
  setSearchValue: (value: string) => void;
  setQuickFilter: (value: StorageQuickFilterId) => void;
  handleSelectFreezer: (freezerId: string | null) => void;
  handleSelectRack: (rackId: string | null) => void;
  handleSelectDrawer: (drawerId: string | null) => void;
  getRacksForFreezer: (freezerId: string | null) => StorageRack[];
  getDrawersForRack: (rackId: string | null) => StorageDrawer[];
  getSlotsForDrawer: (drawerId: string | null) => StorageDrawerSlot[];
  getAssignmentsForDrawer: (drawerId: string | null) => StorageAssignment[];
  getDrawerItemCount: (drawerId: string | null) => number;
  getRackItemCount: (rackId: string | null) => number;
  getFreezerItemCount: (freezerId: string | null) => number;
  refresh: () => Promise<void>;
  createFreezer: (payload: { name: string; layoutPreset: StorageLayoutPreset; notes?: string | null }) => Promise<void>;
  updateFreezer: (freezerId: string, payload: { name: string; notes?: string | null }) => Promise<void>;
  deleteFreezer: (freezerId: string) => Promise<void>;
  updateRackOwner: (rackId: string, payload: { ownerUserId?: number | null; ownerLabel?: string | null }) => Promise<void>;
  updateDrawerOwner: (drawerId: string, payload: { ownerUserId?: number | null; ownerLabel?: string | null }) => Promise<void>;
  assignRegistryItem: (payload: {
    registryId: number;
    drawerId: string;
    slotIndex: number;
  }) => Promise<void>;
  updateCustomLabel: (payload: {
    drawerId: string;
    slotIndex: number;
    label: string;
  }) => Promise<void>;
  clearDrawerSlot: (drawerId: string, slotIndex: number) => Promise<void>;
  removeRegistryItem: (registryId: number) => Promise<void>;
};

const VISIBLE_DRAWER_SLOT_COUNT = 4;

function matchesSearch(
  freezer: StorageFreezer,
  racks: StorageRack[],
  drawers: StorageDrawer[],
  assignments: StorageAssignment[],
  drawerSlots: StorageDrawerSlot[],
  registryItemsById: Map<number, StorageAssignableRegistryItem>,
  query: string
) {
  if (!query) return true;
  const haystack = [
    freezer.name,
    freezer.notes,
    ...racks.map((rack) => `${rack.name} ${rack.ownerUserName ?? ""} ${rack.ownerLabel ?? ""}`),
    ...drawers.map((drawer) => `${drawer.name} ${drawer.ownerUserName ?? ""} ${drawer.ownerLabel ?? ""}`),
    ...assignments.map((assignment) => assignment.locationLabel),
    ...drawerSlots.map((slot) =>
      slot.kind === "custom_label"
        ? slot.customLabel ?? ""
        : `${registryItemsById.get(slot.registryId ?? -1)?.name ?? ""} ${registryItemsById.get(slot.registryId ?? -1)?.kind ?? ""}`
    )
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(query);
}

export function useStorageData({
  user,
  activeView,
  onStatusChange,
  onRegistryMutated
}: {
  user: User | null;
  activeView: string;
  onStatusChange: (status: string | null) => void;
  onRegistryMutated?: () => Promise<void> | void;
}): StorageController {
  const [overview, setOverview] = useState<StorageOverview | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [searchValue, setSearchValue] = useState("");
  const [quickFilter, setQuickFilter] = useState<StorageQuickFilterId>("all");
  const [selectedFreezerId, setSelectedFreezerId] = useState<string | null>(null);
  const [selectedRackId, setSelectedRackId] = useState<string | null>(null);
  const [selectedDrawerId, setSelectedDrawerId] = useState<string | null>(null);

  useEffect(() => {
    if (activeView !== "storage") return;
    onStatusChange(null);
  }, [activeView, onStatusChange]);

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
      const nextOverview = await fetchStorageOverview();
      setOverview(nextOverview);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to load storage view.";
      setNotice(message);
    } finally {
      setLoading(false);
    }
  }, [onStatusChange, user]);

  useEffect(() => {
    if (!user || activeView !== "storage") return;
    void refresh();
  }, [activeView, refresh, user]);

  const freezers = overview?.freezers ?? [];
  const racks = overview?.racks ?? [];
  const drawers = overview?.drawers ?? [];
  const assignments = overview?.assignments ?? [];
  const drawerSlots = overview?.drawerSlots ?? [];
  const registryItems = overview?.registryItems ?? [];
  const ownerOptions = overview?.ownerOptions ?? [];

  useEffect(() => {
    if (!freezers.length) {
      setSelectedFreezerId(null);
      setSelectedRackId(null);
      setSelectedDrawerId(null);
      return;
    }
    setSelectedFreezerId((current) => (current && freezers.some((freezer) => freezer.id === current) ? current : freezers[0].id));
  }, [freezers]);

  useEffect(() => {
    if (!selectedFreezerId) {
      setSelectedRackId(null);
      setSelectedDrawerId(null);
      return;
    }
    if (selectedRackId && racks.some((rack) => rack.id === selectedRackId && rack.freezerId === selectedFreezerId)) {
      return;
    }
    setSelectedRackId(null);
    setSelectedDrawerId(null);
  }, [racks, selectedFreezerId, selectedRackId]);

  useEffect(() => {
    if (!selectedRackId) {
      setSelectedDrawerId(null);
      return;
    }
    if (selectedDrawerId && drawers.some((drawer) => drawer.id === selectedDrawerId && drawer.rackId === selectedRackId)) {
      return;
    }
    setSelectedDrawerId(null);
  }, [drawers, selectedDrawerId, selectedRackId]);

  const selectedFreezer = useMemo(
    () => freezers.find((freezer) => freezer.id === selectedFreezerId) ?? null,
    [freezers, selectedFreezerId]
  );
  const selectedRack = useMemo(() => racks.find((rack) => rack.id === selectedRackId) ?? null, [racks, selectedRackId]);
  const selectedDrawer = useMemo(
    () => drawers.find((drawer) => drawer.id === selectedDrawerId) ?? null,
    [drawers, selectedDrawerId]
  );

  const assignmentsByDrawerId = useMemo(() => {
    const next = new Map<string, StorageAssignment[]>();
    assignments.forEach((assignment) => {
      const list = next.get(assignment.drawerId) ?? [];
      list.push(assignment);
      next.set(assignment.drawerId, list);
    });
    next.forEach((list) => list.sort((left, right) => left.slotIndex - right.slotIndex));
    return next;
  }, [assignments]);

  const slotsByDrawerId = useMemo(() => {
    const next = new Map<string, StorageDrawerSlot[]>();
    drawerSlots.forEach((slot) => {
      const list = next.get(slot.drawerId) ?? [];
      list.push(slot);
      next.set(slot.drawerId, list);
    });
    next.forEach((list) => list.sort((left, right) => left.slotIndex - right.slotIndex));
    return next;
  }, [drawerSlots]);

  const drawersByRackId = useMemo(() => {
    const next = new Map<string, StorageDrawer[]>();
    drawers.forEach((drawer) => {
      const list = next.get(drawer.rackId) ?? [];
      list.push(drawer);
      next.set(drawer.rackId, list);
    });
    next.forEach((list) => list.sort((left, right) => left.drawerIndex - right.drawerIndex));
    return next;
  }, [drawers]);

  const racksByFreezerId = useMemo(() => {
    const next = new Map<string, StorageRack[]>();
    racks.forEach((rack) => {
      const list = next.get(rack.freezerId) ?? [];
      list.push(rack);
      next.set(rack.freezerId, list);
    });
    next.forEach((list) => list.sort((left, right) => left.rowIndex - right.rowIndex || left.columnIndex - right.columnIndex));
    return next;
  }, [racks]);

  const registryItemsById = useMemo(() => new Map(registryItems.map((item) => [item.id, item])), [registryItems]);

  const getRacksForFreezer = useCallback(
    (freezerId: string | null) => (freezerId ? racksByFreezerId.get(freezerId) ?? [] : []),
    [racksByFreezerId]
  );

  const getDrawersForRack = useCallback(
    (rackId: string | null) => (rackId ? drawersByRackId.get(rackId) ?? [] : []),
    [drawersByRackId]
  );

  const getSlotsForDrawer = useCallback(
    (drawerId: string | null) => (drawerId ? slotsByDrawerId.get(drawerId) ?? [] : []),
    [slotsByDrawerId]
  );

  const getAssignmentsForDrawer = useCallback(
    (drawerId: string | null) => (drawerId ? assignmentsByDrawerId.get(drawerId) ?? [] : []),
    [assignmentsByDrawerId]
  );

  const getDrawerItemCount = useCallback(
    (drawerId: string | null) =>
      getSlotsForDrawer(drawerId).filter((slot) => slot.slotIndex < VISIBLE_DRAWER_SLOT_COUNT && slot.kind === "registry").length,
    [getSlotsForDrawer]
  );

  const getRackItemCount = useCallback(
    (rackId: string | null) =>
      getDrawersForRack(rackId).reduce((sum, drawer) => sum + getDrawerItemCount(drawer.id), 0),
    [getDrawerItemCount, getDrawersForRack]
  );

  const getFreezerItemCount = useCallback(
    (freezerId: string | null) =>
      getRacksForFreezer(freezerId).reduce((sum, rack) => sum + getRackItemCount(rack.id), 0),
    [getRackItemCount, getRacksForFreezer]
  );

  const visibleFreezers = useMemo(() => {
    const query = searchValue.trim().toLowerCase();
    return freezers.filter((freezer) => {
      const freezerRacks = getRacksForFreezer(freezer.id);
      const freezerDrawers = freezerRacks.flatMap((rack) => getDrawersForRack(rack.id));
      const freezerAssignments = freezerDrawers.flatMap((drawer) => getAssignmentsForDrawer(drawer.id));
      const freezerSlots = freezerDrawers.flatMap((drawer) => getSlotsForDrawer(drawer.id));
      const itemCount = freezerSlots.filter(
        (slot) => slot.slotIndex < VISIBLE_DRAWER_SLOT_COUNT && slot.kind === "registry"
      ).length;
      const hasOwnedNode = freezerRacks.some((rack) => rack.ownerUserId != null || Boolean(rack.ownerLabel));
      if (quickFilter === "assigned" && itemCount === 0) return false;
      if (quickFilter === "unassigned" && itemCount > 0) return false;
      if (quickFilter === "owned" && !hasOwnedNode) return false;
      return matchesSearch(freezer, freezerRacks, freezerDrawers, freezerAssignments, freezerSlots, registryItemsById, query);
    });
  }, [freezers, getAssignmentsForDrawer, getDrawersForRack, getRacksForFreezer, getSlotsForDrawer, quickFilter, registryItemsById, searchValue]);

  useEffect(() => {
    if (!visibleFreezers.length) {
      setSelectedFreezerId(null);
      setSelectedRackId(null);
      setSelectedDrawerId(null);
      return;
    }
    if (!selectedFreezerId || !visibleFreezers.some((freezer) => freezer.id === selectedFreezerId)) {
      setSelectedFreezerId(visibleFreezers[0].id);
      setSelectedRackId(null);
      setSelectedDrawerId(null);
    }
  }, [selectedFreezerId, visibleFreezers]);

  const runMutation = useCallback(
    async (operation: () => Promise<void>) => {
      try {
        await operation();
        await refresh();
        await onRegistryMutated?.();
        setNotice(null);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Storage update failed.";
        setNotice(message);
        throw error;
      }
    },
    [onRegistryMutated, refresh]
  );

  const handleSelectFreezer = useCallback((freezerId: string | null) => {
    setSelectedFreezerId(freezerId);
    setSelectedRackId(null);
    setSelectedDrawerId(null);
  }, []);

  const handleSelectRack = useCallback(
    (rackId: string | null) => {
      setSelectedRackId(rackId);
      setSelectedDrawerId(null);
      if (!rackId) return;
      const rack = racks.find((candidate) => candidate.id === rackId) ?? null;
      if (rack) {
        setSelectedFreezerId(rack.freezerId);
      }
    },
    [racks]
  );

  const handleSelectDrawer = useCallback(
    (drawerId: string | null) => {
      setSelectedDrawerId(drawerId);
      if (!drawerId) return;
      const drawer = drawers.find((candidate) => candidate.id === drawerId) ?? null;
      if (!drawer) return;
      const rack = racks.find((candidate) => candidate.id === drawer.rackId) ?? null;
      if (!rack) return;
      setSelectedRackId(rack.id);
      setSelectedFreezerId(rack.freezerId);
    },
    [drawers, racks]
  );

  return {
    overview,
    loading,
    notice,
    searchValue,
    quickFilter,
    freezers: visibleFreezers,
    racks,
    drawers,
    assignments,
    drawerSlots,
    registryItems,
    ownerOptions,
    selectedFreezerId,
    selectedRackId,
    selectedDrawerId,
    selectedFreezer,
    selectedRack,
    selectedDrawer,
    setSearchValue,
    setQuickFilter,
    handleSelectFreezer,
    handleSelectRack,
    handleSelectDrawer,
    getRacksForFreezer,
    getDrawersForRack,
    getSlotsForDrawer,
    getAssignmentsForDrawer,
    getDrawerItemCount,
    getRackItemCount,
    getFreezerItemCount,
    refresh,
    createFreezer: (payload) => runMutation(async () => {
      await createStorageFreezer(payload);
    }),
    updateFreezer: (freezerId, payload) => runMutation(async () => {
      await updateStorageFreezer(freezerId, payload);
    }),
    deleteFreezer: (freezerId) => runMutation(async () => {
      await deleteStorageFreezer(freezerId);
    }),
    updateRackOwner: (rackId, payload) => runMutation(async () => {
      await updateStorageRackOwner(rackId, payload);
    }),
    updateDrawerOwner: (drawerId, payload) => runMutation(async () => {
      await updateStorageDrawerOwner(drawerId, payload);
    }),
    assignRegistryItem: (payload) => runMutation(async () => {
      await assignRegistryItemToStorageDrawer(payload);
    }),
    updateCustomLabel: (payload) => runMutation(async () => {
      await updateStorageDrawerSlotCustomLabel(payload.drawerId, payload.slotIndex, { label: payload.label });
    }),
    clearDrawerSlot: (drawerId, slotIndex) => runMutation(async () => {
      await clearStorageDrawerSlot(drawerId, slotIndex);
    }),
    removeRegistryItem: (registryId) => runMutation(async () => {
      await removeRegistryItemFromStorageDrawer(registryId);
    })
  };
}
