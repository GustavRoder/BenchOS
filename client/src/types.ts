export type Widget = {
  id: number;
  key?: string;
  type: string;
  source?: Record<string, unknown>;
  measurements?: Record<string, unknown>;
  outputs?: Record<string, unknown>;
  computedAt?: string;
  computedFrom?: Record<string, unknown>;
  createdRegistryId?: number;
  createdAt?: string;
};

export type Entry = {
  id: number;
  title: string;
  project: string | null;
  tags: string[];
  contentHtml: string;
  widgets?: Widget[];
  metadata?: Record<string, unknown>;
  registryLinks?: EntryRegistryLink[];
  isLocked: boolean;
  lockedBy?: number | null;
  lockedAt?: string | null;
  sharedPermission?: "read" | "write" | null;
  canEdit?: boolean;
  createdByUserId?: number | null;
  createdByUserEmail?: string | null;
  createdByAgent?: string | null;
  updatedByUserId?: number | null;
  updatedByUserEmail?: string | null;
  updatedByAgent?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type EntryRegistryLinkInput = {
  registryId: number;
  linkType: "uses" | "produces";
  details: Record<string, unknown>;
};

export type EntryRegistryLinkDraft = EntryRegistryLinkInput & {
  id?: number;
  registryName?: string;
  registryKind?: string;
};

export type EntryRegistryLink = {
  id: number;
  registryId: number;
  registryName: string;
  registryKind: string;
  linkType: "uses" | "produces";
  details: Record<string, unknown>;
};

export type EntryDraft = Omit<
  Entry,
  "id" | "createdAt" | "updatedAt" | "isLocked" | "lockedBy" | "lockedAt" | "registryLinks"
> & {
  registryLinks?: EntryRegistryLinkDraft[];
};

export type EntryAppendPayload = {
  appendHtml: string;
  agentId?: string | null;
};

export type RegistryEntryLink = {
  id: number;
  entryId: number;
  entryTitle: string;
  linkType: "uses" | "produces";
  details: Record<string, unknown>;
  entryDate: string;
};

export type EntryVersion = {
  id: number;
  entryId: number;
  title: string;
  project: string | null;
  tags: string[];
  createdBy: number | null;
  createdAt: string;
};

export type AuditLog = {
  id: number;
  action: string;
  entityType: string;
  entityId: number | null;
  details: Record<string, unknown> | null;
  createdBy: number | null;
  createdAt: string;
  user: { name: string; email: string } | null;
};

export type Attachment = {
  id: number;
  entityType: "entry" | "registry";
  entityId: number;
  fileName: string;
  fileUrl: string;
  previewUrl?: string | null;
  mimeType?: string | null;
  sizeBytes?: number | null;
  createdBy?: number | null;
  createdAt: string;
};

export type EntryImportWarning = {
  code: string;
  message: string;
};

export type EntryImportFileStatus = {
  fileName: string;
  sizeBytes: number;
  stage: "queued" | "extracting" | "creating_entry" | "attaching_assets" | "completed" | "failed";
  message: string | null;
  entryId: number | null;
  warnings: EntryImportWarning[];
  extractedImages: number;
  startedAt: string | null;
  finishedAt: string | null;
};

export type EntryImportJobStatus = {
  id: string;
  status: "queued" | "running" | "completed" | "failed";
  message: string | null;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  finishedAt: string | null;
  project: string | null;
  totalFiles: number;
  completedFiles: number;
  failedFiles: number;
  files: EntryImportFileStatus[];
};

export type Template = {
  id: number;
  name: string;
  project?: string | null;
  contentHtml: string;
  createdAt?: string;
  updatedAt?: string;
  canEdit?: boolean;
  canShare?: boolean;
  createdByUserId?: number | null;
  sharedPermission?: "read" | "write" | null;
};

export type Share = {
  id: number;
  userId: number;
  userEmail: string;
  userName?: string | null;
  permission: "read" | "write";
  createdAt: string;
};

export type Paper = {
  id: number;
  title: string;
  authors: string[];
  journal?: string | null;
  year?: number | null;
  doi?: string | null;
  url?: string | null;
  pdfUrl?: string | null;
  abstract?: string | null;
  source?: string | null;
  externalId?: string | null;
  createdAt: string;
  updatedAt: string;
  linkedAt?: string;
  linkNotes?: string | null;
};

export type RegistryItem = {
  id: number;
  name: string;
  kind: string;
  description?: string | null;
  isPublic?: boolean;
  sharedPermission?: "read" | "write" | null;
  canEdit?: boolean;
  createdByUserId?: number | null;
  entryLinks?: RegistryEntryLink[];
  storageAssignment?: StorageAssignment | null;
  metadata?: {
    insert?: string;
    backbone?: string;
    resistance?: string;
    status?: string;
    location?: string;
    primers?: string;
    concentrationNgUl?: number;
    sequenced?: boolean;
    sequenceAA?: string;
    sequence?: string;
    proteinChains?: {
      name: string;
      sequence: string;
    }[];
    uniprotId?: string;
    complexMembers?: {
      name?: string;
      uniprotId?: string;
      stoichiometry?: number;
    }[];
    comments?: string;
    plasmidId?: string;
    benchosId?: string;
    encodedProteins?: {
      name: string;
      gene?: string;
      product?: string;
      sequenceAA?: string;
      sequenceLength?: number;
      molecularWeightDa?: number;
      molarExtinctionCoeff?: number;
      cleavedSequenceLength?: number;
      cleavedMolecularWeightDa?: number;
      cleavedMolarExtinctionCoeff?: number;
      tag?: string | null;
      tagLocation?: "N" | "C" | null;
      cleavageSite?: string | null;
      isTarget?: boolean;
      uniprotId?: string;
      relatedRegistryIds?: number[];
      domains?: {
        id?: string;
        name?: string;
        start: number;
        end: number;
        color?: string;
        description?: string;
        status?: string;
      }[];
      tracks?: {
        id?: string;
        label?: string;
        color?: string;
        items?: {
          id?: string;
          position?: number;
          start?: number;
          end?: number;
          label?: string;
          color?: string;
          description?: string;
        }[];
      }[];
      constructs?: {
        id?: string;
        label?: string;
        range?: string;
        system?: string;
        status?: string;
        color?: string;
      }[];
      keyResidues?: {
        id?: string;
        position?: number;
        start?: number;
        end?: number;
        label?: string;
        color?: string;
        description?: string;
      }[];
      mutations?: {
        id?: string;
        position?: number;
        start?: number;
        end?: number;
        label?: string;
        color?: string;
        description?: string;
      }[];
      crosslinks?: {
        id?: string;
        position?: number;
        start?: number;
        end?: number;
        label?: string;
        color?: string;
        description?: string;
      }[];
      interactions?: {
        id?: string;
        position?: number;
        start?: number;
        end?: number;
        label?: string;
        color?: string;
        description?: string;
      }[];
    }[];
    aliquotLabel?: string;
    proteinName?: string;
    concentrationMgMl?: number;
    concentrationUm?: number;
    a260a280?: number;
    volumeMl?: number;
    totalMg?: number;
    totalNmol?: number;
    molecularWeightDa?: number;
    molarExtinctionCoeff?: number;
    storageBuffer?: string;
    aliquotSizeUl?: number;
    proteinRefId?: number;
    plasmidRefId?: number;
    expressionSystem?: string;
    species?: string;
    available?: boolean;
    preppedBy?: string;
    preppedOn?: string;
    aliquotCount?: number;
    aliquotUsageTotal?: number;
    aliquotUsageHistory?: {
      at?: string;
      entryId?: number;
      delta?: number;
      previousUsage?: number;
      nextUsage?: number;
      beforeAliquotCount?: number;
      afterAliquotCount?: number;
    }[];
    expressionPlasmidRefId?: number;
    expressionStrain?: string;
    virusRefId?: number;
    virusVolume?: number;
    startDate?: string;
    harvestDate?: string;
    volumePerFlaskL?: number;
    media?: string;
    totalVolumeL?: number;
    iptgMm?: number;
    odInduction?: number;
    temperature?: number;
    inductionTime?: string;
    aliquot?: string;
    yfpAtHarvest?: string;
    purified?: boolean;
    expressionComment?: string;
    primerId?: string;
    primerType?: string;
    primerSequence?: string;
    primerLength?: number;
    primerMw?: number;
    primerGcContent?: number;
    primerTm?: number;
    primerCompany?: string;
    primerPurification?: string;
    primerScaleUmol?: number;
    primerYieldUg?: number;
    primerYieldNmol?: number;
    primerConcentrationUm?: number;
    primerConcentrationNgUl?: number;
    primerComment?: string;
    substrateType?:
      | "plasmid"
      | "linear_dna"
      | "pcr_product"
      | "transcription_bubble"
      | "mismatch_bubble"
      | "replication_fork";
    sequenceTopology?: "linear" | "circular";
    sequenceMoleculeType?: "dsDNA" | "ssDNA" | "RNA" | "protein";
    sequenceConstructs?: {
      id?: string;
      type?: "transcription_bubble" | "mismatch_bubble" | "replication_fork";
      label?: string;
      bubble?: { start: number; end: number };
      templateStrand?: 1 | -1;
      rnaSequence?: string;
      rnaStartInBubble?: number;
      direction?: 1 | -1;
      topStrandOverride?: string;
      bottomStrandOverride?: string;
      topStrand?: string;
      bottomStrand?: string;
      leadingColor?: string;
      laggingColor?: string;
      primers?: {
        sequence: string;
        strand: "leading" | "lagging";
        isRNA: boolean;
        renderStart?: number;
        color?: string;
      }[];
    }[];
    gridId?: string;
    gridProject?: string;
    gridType?: string;
    gridMaterial?: string;
    gridMeshSize?: string;
    gridHoleSize?: string;
    gridThickness?: string;
    gridLotNumber?: string;
    gridStorageLocation?: string;
    gridStatus?: string;
    sampleRefId?: number;
    sampleConcentration?: string;
    sampleConcentrationUm?: number;
    sampleBuffer?: string;
    sampleAdditives?: string;
    appliedVolumeUl?: string | number;
    blotTimeS?: number;
    blotForce?: string;
    humidityPercent?: number;
    temperatureC?: number;
    plungeMedium?: string;
    glowDischarge?: string;
    iceQuality?: string;
    microscope?: string;
    sessionId?: string;
    magnification?: number;
    pixelSizeA?: number;
    defocusRange?: string;
    doseEPerA2?: number;
    moviesCollected?: number;
    screeningNotes?: string;
    bestAreas?: string;
    issues?: string;
    linkedDatasets?: string;
    linkedReports?: string;
    paperTitle?: string;
    paperAuthors?: string;
    paperJournal?: string;
    paperYear?: number;
    paperDoi?: string;
    paperUrl?: string;
    paperPdfUrl?: string;
    paperAbstract?: string;
    domains?: {
      id?: string;
      name?: string;
      start: number;
      end: number;
      color?: string;
      description?: string;
      status?: string;
    }[];
    tracks?: {
      id?: string;
      label?: string;
      color?: string;
      items?: {
        id?: string;
        position?: number;
        start?: number;
        end?: number;
        label?: string;
        color?: string;
        description?: string;
      }[];
    }[];
    constructs?: {
      id?: string;
      label?: string;
      range?: string;
      system?: string;
      status?: string;
      color?: string;
    }[];
    keyResidues?: {
      id?: string;
      position?: number;
      start?: number;
      end?: number;
      label?: string;
      color?: string;
      description?: string;
    }[];
    mutations?: {
      id?: string;
      position?: number;
      start?: number;
      end?: number;
      label?: string;
      color?: string;
      description?: string;
    }[];
    crosslinks?: {
      id?: string;
      position?: number;
      start?: number;
      end?: number;
      label?: string;
      color?: string;
      description?: string;
    }[];
    interactions?: {
      id?: string;
      position?: number;
      start?: number;
      end?: number;
      label?: string;
      color?: string;
      description?: string;
    }[];
    relatedRegistryIds?: number[];
    parentRegistryIds?: number[];
    parentLinks?: {
      parentRegistryId: number;
      relation?: string;
    }[];
    parentRelation?: string;
    sourceEntryId?: number;
    sourceWidgetId?: number;
  } | null;
  createdAt: string;
};

export type CryoContainerType =
  | "dewar"
  | "puck_cane"
  | "puck"
  | "grid_box"
  | "grid_box_12"
  | "microscope_session"
  | "session_load"
  | "microscope";

export type CryoGridStatus =
  | "made"
  | "clipped"
  | "in_facility"
  | "discarded";

export type CryoContainer = {
  id: string;
  name: string;
  type: CryoContainerType;
  parentContainerId: string | null;
  slotPosition?: string | null;
  locationLabel?: string | null;
  capacity?: number | null;
  owner?: string | null;
  color?: string | null;
  sessionDate?: string | null;
  microscopeContainerId?: string | null;
  instrumentRegistryId?: number | null;
  sortOrder: number;
  createdByUserId?: number | null;
  createdByUserName?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CryoGridState = {
  registryId: number;
  containerId: string | null;
  slotPosition: string | null;
  status: CryoGridStatus;
  updatedByUserId?: number | null;
  updatedAt: string;
};

export type CryoGridEvent = {
  id: number;
  registryId: number;
  eventType: "created" | "transfer" | "status" | "metadata" | "collection_run";
  fromContainerId?: string | null;
  fromSlotPosition?: string | null;
  toContainerId?: string | null;
  toSlotPosition?: string | null;
  status?: CryoGridStatus | null;
  notes?: string | null;
  metadata?: Record<string, unknown> | null;
  createdByUserId?: number | null;
  createdAt: string;
};

export type CryoSessionLoadEntry = {
  id: number;
  loadContainerId: string;
  registryId: number;
  slotPosition: string;
  loadedAt: string;
  unloadedAt?: string | null;
  loadedFromContainerId?: string | null;
  loadedFromSlotPosition?: string | null;
  unloadedToContainerId?: string | null;
  unloadedToSlotPosition?: string | null;
  notes?: string | null;
  createdByUserId?: number | null;
  updatedAt: string;
};

export type CryoGridCollectionRun = {
  id: number;
  registryId: number;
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
  createdByUserId?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type CryoSlotOccupant = {
  containerId: string;
  slotPosition: string;
  itemKind: "grid" | "container";
  occupantId: string | number;
  occupantContainerType?: CryoContainerType | null;
  displayName: string;
  ownerName?: string | null;
  createdByUserId?: number | null;
  isVisible: boolean;
};

export type CryoTrackedGrid = RegistryItem & {
  trackerState: CryoGridState | null;
  currentStatus: CryoGridStatus;
  currentLocationLabel: string | null;
  latestCollectionRun?: CryoGridCollectionRun | null;
};

export type CryoTrackerOverview = {
  containers: CryoContainer[];
  grids: CryoTrackedGrid[];
  events: CryoGridEvent[];
  sessionLoadEntries: CryoSessionLoadEntry[];
  collectionRuns: CryoGridCollectionRun[];
  slotOccupants: CryoSlotOccupant[];
  relatedRegistryItems: Array<Pick<RegistryItem, "id" | "name" | "kind">>;
};

export type StorageLayoutPreset = "mixed_5_6" | "all_5";

export type StorageOwner = {
  userId?: number | null;
  userName?: string | null;
  ownerLabel?: string | null;
  displayName: string | null;
};

export type StorageFreezerRowConfig = {
  rowIndex: number;
  rackCount: number;
  drawersPerRack: number;
};

export type StorageFreezer = {
  id: string;
  name: string;
  layoutPreset: StorageLayoutPreset;
  notes?: string | null;
  rows: StorageFreezerRowConfig[];
  createdByUserId?: number | null;
  createdAt: string;
  updatedAt: string;
};

export type StorageRack = {
  id: string;
  freezerId: string;
  rowIndex: number;
  columnIndex: number;
  name: string;
  drawerCount: number;
  ownerUserId?: number | null;
  ownerUserName?: string | null;
  ownerLabel?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StorageDrawer = {
  id: string;
  rackId: string;
  drawerIndex: number;
  name: string;
  ownerUserId?: number | null;
  ownerUserName?: string | null;
  ownerLabel?: string | null;
  createdAt: string;
  updatedAt: string;
};

export type StorageAssignment = {
  registryId: number;
  drawerId: string;
  slotIndex: number;
  notes?: string | null;
  quantityLabel?: string | null;
  assignedByUserId?: number | null;
  assignedAt: string;
  updatedAt: string;
  freezerId: string;
  freezerName: string;
  rowIndex: number;
  rackId: string;
  rackName: string;
  columnIndex: number;
  drawerName: string;
  drawerIndex: number;
  locationLabel: string;
};

export type StorageDrawerSlot = {
  drawerId: string;
  slotIndex: number;
  kind: "registry" | "custom_label";
  registryId: number | null;
  customLabel: string | null;
  updatedAt: string;
};

export type StorageAssignableRegistryItem = Pick<
  RegistryItem,
  "id" | "name" | "kind" | "description" | "createdByUserId" | "createdAt" | "metadata" | "storageAssignment"
>;

export type StorageOwnerOption = {
  id: number;
  name: string;
  email: string;
};

export type StorageOverview = {
  freezers: StorageFreezer[];
  racks: StorageRack[];
  drawers: StorageDrawer[];
  assignments: StorageAssignment[];
  drawerSlots: StorageDrawerSlot[];
  registryItems: StorageAssignableRegistryItem[];
  ownerOptions: StorageOwnerOption[];
};

export type UserRoleTag = "Admin" | "Group Leader" | "Postdoc" | "Student" | "Rotation Student";

export type User = {
  id: number;
  email: string;
  name: string;
  role: "admin" | "user";
  roles: UserRoleTag[];
};

export type PageUsagePage =
  | "home"
  | "notebook"
  | "sequence"
  | "registry"
  | "storage"
  | "cryo"
  | "templates"
  | "calendar"
  | "equipment-calendar"
  | "universe"
  | "tools"
  | "chat"
  | "skills"
  | "help"
  | "settings";

export type PageUsagePageSummary = {
  page: PageUsagePage;
  label: string;
  visits: number;
  activeSeconds: number;
  userCount: number;
  averageActiveSecondsPerVisit: number;
};

export type PageUsageUserPageSummary = {
  page: PageUsagePage;
  label: string;
  visits: number;
  activeSeconds: number;
};

export type PageUsageUserSummary = {
  userId: number;
  userName: string;
  userEmail: string;
  visits: number;
  activeSeconds: number;
  pages: PageUsageUserPageSummary[];
};

export type PageUsageSummary = {
  generatedAt: string;
  days: number;
  totals: {
    visits: number;
    activeSeconds: number;
    userCount: number;
  };
  pages: PageUsagePageSummary[];
  users: PageUsageUserSummary[];
};

export type ToolUsageToolSummary = {
  toolId: string;
  label?: string;
  category?: string;
  launches: number;
  userCount: number;
};

export type ToolUsageUserToolSummary = {
  toolId: string;
  label?: string;
  category?: string;
  launches: number;
};

export type ToolUsageUserSummary = {
  userId: number;
  userName: string;
  userEmail: string;
  launches: number;
  tools: ToolUsageUserToolSummary[];
};

export type ToolUsageSummary = {
  generatedAt: string;
  days: number;
  totals: {
    launches: number;
    userCount: number;
    toolCount: number;
  };
  tools: ToolUsageToolSummary[];
  users: ToolUsageUserSummary[];
};

export type SignupRequest = {
  id: number;
  name: string;
  initials: string;
  email: string;
  roles: UserRoleTag[];
  status: "pending" | "approved" | "denied";
  decisionNote: string | null;
  reviewedByUserId: number | null;
  reviewedByName: string | null;
  approvedUserId: number | null;
  requestedAt: string;
  reviewedAt: string | null;
};

export type NotebookFolder = {
  path: string;
  ownerUserId: number | null;
  depth?: number;
};
