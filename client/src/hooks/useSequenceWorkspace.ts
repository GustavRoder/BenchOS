import { useCallback, useEffect, useMemo, useState } from "react";

import type { Attachment, RegistryItem } from "../types";
import type { SeqVizPayload } from "../api";
import type { SequenceDraftSeed, SequenceMoleculeType, SequenceSubstrateType, SequenceTopology } from "../features/sequence/substrateTypes";
import { inferSubstrateFromRegistry } from "../features/sequence/substrateTypes";
import type { SequenceConstruct } from "../features/sequence/constructTypes";
import { mergeAutoDetectedAnnotations, stripAutoDetectedAnnotations } from "../features/sequence/autoDetectFeatures";
import { resolveSequenceMetadataState } from "../features/sequence/sequenceState";

export type SequenceTabSource = "draft" | "registry";

export type SequenceWorkspaceTab = {
  key: string;
  source: SequenceTabSource;
  title: string;
  registryId: number | null;
  registryKind: string | null;
  registryMetadata: RegistryItem["metadata"] | null;
  sequence: string;
  annotations: SeqVizPayload["annotations"];
  attachments: Attachment[];
  sourceAttachmentId: number | null;
  isLocked: boolean;
  canEdit: boolean;
  dirty: boolean;
  loading: boolean;
  error: string | null;
  primerTargetStart: number | null;
  primerTargetEnd: number | null;
  substrateType: SequenceSubstrateType;
  topology: SequenceTopology;
  moleculeType: SequenceMoleculeType;
  constructs: SequenceConstruct[];
};

export type SequenceOpenRegistryRequest = {
  registryId: number;
  token: number;
} | null;

export type SequenceWorkspaceController = {
  tabs: SequenceWorkspaceTab[];
  activeTabKey: string | null;
  activeTab: SequenceWorkspaceTab | null;
  inspectorOpen: boolean;
  createDraft: (seed?: Partial<SequenceDraftSeed>) => void;
  activateTab: (key: string) => void;
  closeTab: (key: string) => void;
  openRegistryItem: (item: Pick<RegistryItem, "id" | "name" | "kind" | "canEdit" | "metadata">) => void;
  applyRegistryPayload: (
    item: Pick<RegistryItem, "id" | "name" | "kind" | "canEdit" | "metadata">,
    payload: SeqVizPayload | null,
    attachments: Attachment[],
    sourceAttachmentId: number | null
  ) => void;
  setTabError: (key: string, error: string | null) => void;
  setTabLoading: (key: string, loading: boolean) => void;
  updateActiveSequence: (sequence: string) => void;
  updateActiveTitle: (title: string) => void;
  updateActiveAnnotations: (annotations: SeqVizPayload["annotations"]) => void;
  updateActiveSubstrate: (payload: {
    substrateType: SequenceSubstrateType;
    topology: SequenceTopology;
    moleculeType: SequenceMoleculeType;
    constructs?: SequenceConstruct[];
  }) => void;
  updateActivePrimerTarget: (field: "start" | "end", value: number | null) => void;
  updateActiveConstructs: (constructs: SequenceConstruct[], options?: { sequence?: string }) => void;
  markActiveSaved: (payload?: {
    title?: string;
    registryKind?: string;
    registryMetadata?: RegistryItem["metadata"] | null;
    attachments?: Attachment[];
    sourceAttachmentId?: number | null;
  }) => void;
  setInspectorOpen: (open: boolean) => void;
  toggleInspectorOpen: () => void;
  toggleActiveLock: () => void;
};

function createSequenceTabKey(prefix: string) {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildPrimerDefaults(sequenceLength: number) {
  if (sequenceLength <= 0) {
    return { start: null, end: null };
  }
  if (sequenceLength <= 250) {
    return { start: 1, end: sequenceLength };
  }
  return {
    start: Math.max(1, Math.floor(sequenceLength * 0.2)),
    end: Math.min(sequenceLength, Math.ceil(sequenceLength * 0.8)),
  };
}

export function useSequenceWorkspace(): SequenceWorkspaceController {
  const [tabs, setTabs] = useState<SequenceWorkspaceTab[]>([]);
  const [activeTabKey, setActiveTabKey] = useState<string | null>(null);
  const [inspectorOpen, setInspectorOpen] = useState(true);

  const activeTab = useMemo(
    () => tabs.find((tab) => tab.key === activeTabKey) ?? null,
    [activeTabKey, tabs]
  );

  useEffect(() => {
    setTabs((current) => {
      let changed = false;
      const next = current.map((tab) => {
        if (tab.sourceAttachmentId == null) return tab;
        const cleanedAnnotations = stripAutoDetectedAnnotations(tab.annotations);
        if (cleanedAnnotations.length === tab.annotations.length || cleanedAnnotations.length === 0) return tab;
        changed = true;
        return {
          ...tab,
          annotations: cleanedAnnotations,
        };
      });
      return changed ? next : current;
    });
  }, []);

  const createDraft = useCallback((seed?: Partial<SequenceDraftSeed>) => {
    const key = createSequenceTabKey("sequence-draft");
    setTabs((current) => [
      ...current,
      {
        key,
        source: "draft",
        title: seed?.title?.trim() || `Untitled sequence ${current.filter((tab) => tab.source === "draft").length + 1}`,
        registryId: null,
        registryKind: null,
        registryMetadata: null,
        sequence: seed?.sequence ?? "",
        annotations: mergeAutoDetectedAnnotations(seed?.sequence ?? "", []),
        attachments: [],
        sourceAttachmentId: null,
        isLocked: false,
        canEdit: true,
        dirty: false,
        loading: false,
        error: null,
        primerTargetStart: null,
        primerTargetEnd: null,
        substrateType: seed?.substrateType ?? "plasmid",
        topology: seed?.topology ?? "circular",
        moleculeType: seed?.moleculeType ?? "dsDNA",
        constructs: seed?.constructs ?? [],
      },
    ]);
    setActiveTabKey(key);
  }, []);

  const activateTab = useCallback((key: string) => {
    setActiveTabKey(key);
  }, []);

  const closeTab = useCallback((key: string) => {
    setTabs((current) => {
      const next = current.filter((tab) => tab.key !== key);
      setActiveTabKey((active) => {
        if (active !== key) return active;
        return next[next.length - 1]?.key ?? null;
      });
      return next;
    });
  }, []);

  const openRegistryItem = useCallback((item: Pick<RegistryItem, "id" | "name" | "kind" | "canEdit" | "metadata">) => {
    setTabs((current) => {
      const existing = current.find((tab) => tab.registryId === item.id);
      if (existing) {
        setActiveTabKey(existing.key);
        return current;
      }
      const key = createSequenceTabKey(`sequence-registry-${item.id}`);
      const inferred = inferSubstrateFromRegistry(item.kind);
      const metadata = item.metadata ?? null;
      const resolved = resolveSequenceMetadataState(metadata, inferred, "");
      const nextTab: SequenceWorkspaceTab = {
        key,
        source: "registry",
        title: item.name,
        registryId: item.id,
        registryKind: item.kind,
        registryMetadata: metadata,
        sequence: "",
        annotations: [],
        attachments: [],
        sourceAttachmentId: null,
        isLocked: false,
        canEdit: item.canEdit !== false,
        dirty: false,
        loading: true,
        error: null,
        primerTargetStart: null,
        primerTargetEnd: null,
        substrateType: resolved.substrateType,
        topology: resolved.topology,
        moleculeType: resolved.moleculeType,
        constructs: resolved.constructs,
      };
      setActiveTabKey(key);
      return [...current, nextTab];
    });
  }, []);

  const applyRegistryPayload = useCallback((
    item: Pick<RegistryItem, "id" | "name" | "kind" | "canEdit" | "metadata">,
    payload: SeqVizPayload | null,
    attachments: Attachment[],
    sourceAttachmentId: number | null
  ) => {
    setTabs((current) =>
      current.map((tab) => {
        if (tab.registryId !== item.id) return tab;
        const primerDefaults = buildPrimerDefaults(payload?.seq.length ?? 0);
        const metadata = item.metadata ?? null;
        const inferred = inferSubstrateFromRegistry(item.kind);
        const nextSequence = payload?.seq ?? tab.sequence;
        const payloadAnnotations = payload?.annotations ?? [];
        const nextAnnotations = payloadAnnotations.length > 0
          ? stripAutoDetectedAnnotations(payloadAnnotations)
          : mergeAutoDetectedAnnotations(nextSequence, [], { includeProteinFeatures: false });
        const resolved = resolveSequenceMetadataState(metadata, inferred, nextSequence);
        return {
          ...tab,
          title: item.name,
          registryKind: item.kind,
          registryMetadata: metadata,
          sequence: nextSequence,
          annotations: nextAnnotations,
          attachments,
          sourceAttachmentId,
          canEdit: item.canEdit !== false,
          loading: false,
          error: payload ? null : tab.error,
          primerTargetStart: primerDefaults.start,
          primerTargetEnd: primerDefaults.end,
          substrateType: resolved.substrateType,
          topology: resolved.topology,
          moleculeType: resolved.moleculeType,
          constructs: resolved.constructs,
        };
      })
    );
  }, []);

  const setTabError = useCallback((key: string, error: string | null) => {
    setTabs((current) =>
      current.map((tab) => (tab.key === key ? { ...tab, error, loading: false } : tab))
    );
  }, []);

  const setTabLoading = useCallback((key: string, loading: boolean) => {
    setTabs((current) =>
      current.map((tab) => (tab.key === key ? { ...tab, loading } : tab))
    );
  }, []);

  const updateActiveSequence = useCallback((sequence: string) => {
    setTabs((current) =>
      current.map((tab) => {
        if (tab.key !== activeTabKey) return tab;
        const defaults = buildPrimerDefaults(sequence.length);
        const includeProteinFeatures = tab.sourceAttachmentId == null;
        return {
          ...tab,
          sequence,
          annotations: mergeAutoDetectedAnnotations(sequence, tab.annotations, { includeProteinFeatures }),
          dirty: true,
          primerTargetStart: tab.primerTargetStart ?? defaults.start,
          primerTargetEnd: tab.primerTargetEnd ?? defaults.end,
        };
      })
    );
  }, [activeTabKey]);

  const updateActiveTitle = useCallback((title: string) => {
    setTabs((current) =>
      current.map((tab) => (tab.key === activeTabKey ? { ...tab, title, dirty: true } : tab))
    );
  }, [activeTabKey]);

  const updateActiveAnnotations = useCallback((annotations: SeqVizPayload["annotations"]) => {
    setTabs((current) =>
      current.map((tab) =>
        tab.key === activeTabKey
          ? {
              ...tab,
              annotations,
              dirty: true,
            }
          : tab
      )
    );
  }, [activeTabKey]);

  const updateActiveSubstrate = useCallback((payload: {
    substrateType: SequenceSubstrateType;
    topology: SequenceTopology;
    moleculeType: SequenceMoleculeType;
    constructs?: SequenceConstruct[];
  }) => {
    setTabs((current) =>
      current.map((tab) =>
        tab.key === activeTabKey
          ? {
              ...tab,
              substrateType: payload.substrateType,
              topology: payload.topology,
              moleculeType: payload.moleculeType,
              constructs: payload.constructs ?? tab.constructs,
              dirty: true,
            }
          : tab
      )
    );
  }, [activeTabKey]);

  const updateActivePrimerTarget = useCallback((field: "start" | "end", value: number | null) => {
    setTabs((current) =>
      current.map((tab) =>
        tab.key === activeTabKey
          ? {
              ...tab,
              primerTargetStart: field === "start" ? value : tab.primerTargetStart,
              primerTargetEnd: field === "end" ? value : tab.primerTargetEnd,
            }
          : tab
      )
    );
  }, [activeTabKey]);

  const updateActiveConstructs = useCallback((constructs: SequenceConstruct[], options?: { sequence?: string }) => {
    setTabs((current) =>
      current.map((tab) =>
        tab.key === activeTabKey
          ? {
              ...tab,
              constructs,
              sequence: options?.sequence ?? tab.sequence,
              annotations:
                options?.sequence != null
                  ? mergeAutoDetectedAnnotations(options.sequence, tab.annotations, {
                      includeProteinFeatures: tab.sourceAttachmentId == null,
                    })
                  : tab.annotations,
              dirty: true,
            }
          : tab
      )
    );
  }, [activeTabKey]);

  const markActiveSaved = useCallback((payload?: {
    title?: string;
    registryKind?: string;
    registryMetadata?: RegistryItem["metadata"] | null;
    attachments?: Attachment[];
    sourceAttachmentId?: number | null;
  }) => {
    setTabs((current) =>
      current.map((tab) =>
        tab.key === activeTabKey
          ? {
              ...tab,
              title: payload?.title ?? tab.title,
              registryKind: payload?.registryKind ?? tab.registryKind,
              registryMetadata:
                payload && "registryMetadata" in payload ? payload.registryMetadata ?? null : tab.registryMetadata,
              attachments: payload?.attachments ?? tab.attachments,
              sourceAttachmentId:
                payload && "sourceAttachmentId" in payload ? payload.sourceAttachmentId ?? tab.sourceAttachmentId : tab.sourceAttachmentId,
              dirty: false,
            }
          : tab
      )
    );
  }, [activeTabKey]);

  const toggleInspectorOpen = useCallback(() => {
    setInspectorOpen((current) => !current);
  }, []);

  const toggleActiveLock = useCallback(() => {
    setTabs((current) =>
      current.map((tab) =>
        tab.key === activeTabKey ? { ...tab, isLocked: !tab.isLocked } : tab
      )
    );
  }, [activeTabKey]);

  return {
    tabs,
    activeTabKey,
    activeTab,
    inspectorOpen,
    createDraft,
    activateTab,
    closeTab,
    openRegistryItem,
    applyRegistryPayload,
    setTabError,
    setTabLoading,
    updateActiveSequence,
    updateActiveTitle,
    updateActiveAnnotations,
    updateActiveSubstrate,
    updateActivePrimerTarget,
    updateActiveConstructs,
    markActiveSaved,
    setInspectorOpen,
    toggleInspectorOpen,
    toggleActiveLock,
  };
}
