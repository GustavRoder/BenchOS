import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Crop, Download, Info, Minus, Plus, RotateCcw, Sparkles, Square, Trash2, Type, Upload, X, ZoomIn, ZoomOut } from "lucide-react";

import { appendEntry, uploadEntryAttachment } from "../../api";
import type { Entry, NotebookFolder } from "../../types";
import type { BenchToolCatalogEntry } from "./toolCatalog";
import {
  buildGelExportFile,
  buildLadderAnnotations,
  buildLaneLabelAnnotations,
  buildProfileSvgPath,
  clamp,
  computeAutoDisplayRange,
  computeIntensityHistogram,
  computeLuminanceBuffer,
  computeSourceAutoDisplayRange,
  cropLoadedGelImage,
  createEmptyDisplaySettings,
  downloadFile,
  GEL_FILE_ACCEPT,
  GEL_LADDER_PRESETS,
  loadGelImageFile,
  quantifyBoxIntensityRegion,
  renderGelVariantToCanvas,
  sampleLineIntensityProfile,
  type GelAnnotation,
  type GelBoxIntensityMetrics,
  type GelBoxAnnotation,
  type GelDisplaySettings,
  type GelDisplayRange,
  type GelExportFormat,
  type GelExportVariant,
  type GelIntensityHistogram,
  type GelLadderPresetId,
  type GelLineIntensityProfileResult,
  type GelLineAnnotation,
  type GelLoadedImage,
  type GelSourceIntensityRange,
  type GelTextAnnotation,
} from "./gelAnnotator";

type GelAnnotatorModalProps = {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
  activeNotebookEntryTitle?: string | null;
  notebookEntries: Entry[];
  notebookFolders: NotebookFolder[];
};

type GelWorkspaceSnapshot = {
  image: GelLoadedImage | null;
  display: GelDisplaySettings;
  displayRange: GelDisplayRange | null;
  appliedDisplayDomain: GelSourceIntensityRange | null;
  annotations: GelAnnotation[];
  selectedAnnotationId: string | null;
};

type NotebookPickerProps = {
  entries: Entry[];
  folders: NotebookFolder[];
  targetFileName: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (entry: Entry) => Promise<void>;
};

type PointerInteraction =
  | {
      annotationId: string;
      mode: "move";
      originX: number;
      originY: number;
      snapshot: GelTextAnnotation | GelBoxAnnotation;
    }
  | {
      annotationId: string;
      mode: "resize";
      originX: number;
      originY: number;
      snapshot: GelTextAnnotation | GelBoxAnnotation;
    }
  | {
      annotationId: string;
      mode: "line-start" | "line-end" | "line-move";
      originX: number;
      originY: number;
      snapshot: GelLineAnnotation;
    };

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function notebookFolderLabel(path: string | null | undefined) {
  const trimmed = (path ?? "").trim();
  if (!trimmed) return "Unfiled";
  return trimmed.split("/").filter(Boolean).pop() ?? trimmed;
}

function createAnnotationId(prefix: string) {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  return `${prefix}-${Date.now()}-${Math.round(Math.random() * 10_000)}`;
}

function createDefaultTextAnnotation(image: GelLoadedImage): GelTextAnnotation {
  return {
    id: createAnnotationId("text"),
    kind: "text",
    x: 0.08,
    y: 0.1,
    width: 0.18,
    height: Math.max(0.07, 68 / Math.max(1, image.height)),
    rotation: 0,
    text: "Band note",
    color: "#0f172a",
    background: "rgba(255,255,255,0.82)",
    fontSize: Math.max(13, Math.round(image.height * 0.028)),
  };
}

function createDefaultBoxAnnotation(): GelBoxAnnotation {
  return {
    id: createAnnotationId("box"),
    kind: "box",
    x: 0.28,
    y: 0.36,
    width: 0.18,
    height: 0.14,
    rotation: 0,
    label: "Band ROI",
    color: "#0b7c50",
    strokeWidth: 3,
  };
}

function createDefaultLineAnnotation(): GelLineAnnotation {
  return {
    id: createAnnotationId("line"),
    kind: "line",
    x1: 0.18,
    y1: 0.7,
    x2: 0.82,
    y2: 0.7,
    label: "Lane profile",
    color: "#c2410c",
    strokeWidth: 3,
  };
}

function getRelativePoint(
  event: Pick<ReactPointerEvent<Element>, "clientX" | "clientY">,
  element: HTMLDivElement,
) {
  const rect = element.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  return {
    x: clamp((event.clientX - rect.left) / width),
    y: clamp((event.clientY - rect.top) / height),
  };
}

function GelNotebookEntryPickerModal(props: NotebookPickerProps) {
  const { entries, folders, targetFileName, busy, onClose, onConfirm } = props;
  const [query, setQuery] = useState("");
  const folderPaths = useMemo(() => {
    const set = new Set<string>();
    set.add("");
    folders.forEach((folder) => {
      if (folder.path?.trim()) set.add(folder.path.trim());
    });
    entries.forEach((entry) => {
      if (entry.project?.trim()) set.add(entry.project.trim());
    });
    return Array.from(set).sort((left, right) => {
      if (!left) return -1;
      if (!right) return 1;
      return left.localeCompare(right);
    });
  }, [entries, folders]);
  const [selectedFolder, setSelectedFolder] = useState("");

  useEffect(() => {
    if (folderPaths.includes(selectedFolder)) return;
    setSelectedFolder(folderPaths[0] ?? "");
  }, [folderPaths, selectedFolder]);

  const filteredEntries = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return entries
      .filter((entry) => (entry.project?.trim() ?? "") === selectedFolder)
      .filter((entry) => (entry.canEdit ?? true) && !entry.isLocked)
      .filter((entry) => {
        if (!normalizedQuery) return true;
        return [entry.title, entry.project ?? "", ...(entry.tags ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery);
      })
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }, [entries, query, selectedFolder]);
  const [selectedEntryId, setSelectedEntryId] = useState<number | null>(null);

  useEffect(() => {
    if (filteredEntries.some((entry) => entry.id === selectedEntryId)) return;
    setSelectedEntryId(null);
  }, [filteredEntries, selectedEntryId]);

  const selectedEntry =
    filteredEntries.find((entry) => entry.id === selectedEntryId) ?? null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div
        className="modal notebook-picker-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="tools-modal-heading">
            <span className="tool-store-emoji" aria-hidden="true">
              📓
            </span>
            <div>
              <h3>Import Into Notebook</h3>
              <p>
                Choose the notebook entry that should receive `{targetFileName}`.
              </p>
            </div>
          </div>
          <button type="button" className="ghost" aria-label="Close picker" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="notebook-picker-layout">
          <div className="notebook-picker-folders">
            <div className="tool-form-field">
              <label htmlFor="gel-picker-search">Search entries</label>
              <input
                id="gel-picker-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Find a notebook entry"
              />
            </div>
            <div className="notebook-picker-folder-list">
              {folderPaths.map((folderPath) => (
                <button
                  key={folderPath || "__unfiled__"}
                  type="button"
                  className={`notebook-picker-folder${selectedFolder === folderPath ? " active" : ""}`}
                  onClick={() => setSelectedFolder(folderPath)}
                >
                  <span>{notebookFolderLabel(folderPath)}</span>
                  <small>{folderPath || "No folder path"}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="notebook-picker-entries">
            <div className="notebook-picker-folder-header">
              <strong>{notebookFolderLabel(selectedFolder)}</strong>
              <span>{filteredEntries.length} entries</span>
            </div>
            <div className="notebook-picker-entry-list">
              {filteredEntries.length ? (
                filteredEntries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`notebook-picker-entry${selectedEntryId === entry.id ? " active" : ""}`}
                    onClick={() => setSelectedEntryId(entry.id)}
                  >
                    <strong>{entry.title}</strong>
                    <span>{entry.updatedAt.slice(0, 10)}</span>
                  </button>
                ))
              ) : (
                <div className="tool-results-placeholder compact">
                  <h4>No writable entries</h4>
                  <p>Choose another folder or search term.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="tool-modal-actions">
          <button type="button" className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || !selectedEntry}
            onClick={() => {
              if (!selectedEntry) return;
              void onConfirm(selectedEntry);
            }}
          >
            {busy ? "Importing..." : "Attach export"}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function GelAnnotatorModal({
  tool,
  onClose,
  activeNotebookEntryTitle,
  notebookEntries,
  notebookFolders,
}: GelAnnotatorModalProps) {
  const viewerRef = useRef<HTMLDivElement | null>(null);
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const exportButtonRef = useRef<HTMLButtonElement | null>(null);
  const [image, setImage] = useState<GelLoadedImage | null>(null);
  const [display, setDisplay] = useState<GelDisplaySettings>(createEmptyDisplaySettings);
  const [displayRange, setDisplayRange] = useState<GelDisplayRange | null>(null);
  const [appliedDisplayDomain, setAppliedDisplayDomain] = useState<GelSourceIntensityRange | null>(null);
  const [annotations, setAnnotations] = useState<GelAnnotation[]>([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);
  const [interaction, setInteraction] = useState<PointerInteraction | null>(null);
  const [laneCount, setLaneCount] = useState("8");
  const [ladderPresetId, setLadderPresetId] = useState<GelLadderPresetId>("precision-plus");
  const [ladderSide, setLadderSide] = useState<"left" | "right">("left");
  const [exportVariant, setExportVariant] = useState<GelExportVariant>("annotated");
  const [exportFormat, setExportFormat] = useState<GelExportFormat>("png");
  const [loadingImage, setLoadingImage] = useState(false);
  const [busy, setBusy] = useState(false);
  const [entryPickerOpen, setEntryPickerOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [minInputValue, setMinInputValue] = useState("0");
  const [maxInputValue, setMaxInputValue] = useState("255");
  const [viewerDragActive, setViewerDragActive] = useState(false);
  const [viewerZoom, setViewerZoom] = useState(1);
  const [zoomInputValue, setZoomInputValue] = useState("100");
  const [undoStack, setUndoStack] = useState<GelWorkspaceSnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<GelWorkspaceSnapshot[]>([]);
  const [exportMenuOpen, setExportMenuOpen] = useState(false);
  const [sectionsOpen, setSectionsOpen] = useState({
    display: true,
    annotations: false,
    formatting: false,
    quantification: false,
  });

  const luminance = useMemo(
    () => (image ? computeLuminanceBuffer(image.imageData) : null),
    [image],
  );
  const displayDomain = appliedDisplayDomain ?? image?.sourceIntensityRange ?? { min: 0, max: 255 };
  const displayWindow = displayRange ?? {
    low: displayDomain.min,
    high: displayDomain.max,
  };
  const intensityHistogram = useMemo<GelIntensityHistogram | null>(
    () =>
      image
        ? computeIntensityHistogram(
            image.sourceIntensityData ?? image.imageData,
            96,
            { min: displayWindow.low, max: displayWindow.high },
            true,
          )
        : null,
    [displayWindow, image],
  );
  const histogramBars = useMemo(() => {
    if (!intensityHistogram) return [];
    const { bins, maxCount } = intensityHistogram;
    return Array.from(bins, (count, index) => ({
      x: (index / bins.length) * 100,
      width: 100 / bins.length,
      height: maxCount > 0 ? (count / maxCount) * 100 : 0,
    }));
  }, [intensityHistogram]);
  const lowMarkerX = 0;
  const highMarkerX = 100;

  const selectedAnnotation =
    annotations.find((annotation) => annotation.id === selectedAnnotationId) ?? null;

  useEffect(() => {
    setMinInputValue(String(Math.round(displayWindow.low)));
    setMaxInputValue(String(Math.round(displayWindow.high)));
  }, [displayWindow.high, displayWindow.low]);

  useEffect(() => {
    setZoomInputValue(String(Math.round(viewerZoom * 100)));
  }, [viewerZoom]);

  useEffect(() => {
    if (!image || !previewCanvasRef.current) return;
    const previewCanvas = renderGelVariantToCanvas({
      image,
      display,
      displayRange,
      annotations: [],
      variant: "adjusted",
    });
    const target = previewCanvasRef.current;
    target.width = previewCanvas.width;
    target.height = previewCanvas.height;
    const context = target.getContext("2d");
    if (!context) return;
    context.clearRect(0, 0, target.width, target.height);
    context.drawImage(previewCanvas, 0, 0);
  }, [display, displayRange, image]);

  useEffect(() => {
    if (!selectedAnnotationId) return;
    if (annotations.some((annotation) => annotation.id === selectedAnnotationId)) return;
    setSelectedAnnotationId(null);
  }, [annotations, selectedAnnotationId]);

  useEffect(() => {
    if (!exportMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (exportButtonRef.current?.parentElement?.contains(target)) return;
      setExportMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [exportMenuOpen]);

  const quantificationValues = image?.sourceIntensityData ?? luminance ?? null;
  const selectedBoxMetrics = useMemo<GelBoxIntensityMetrics | null>(() => {
    if (!image || !quantificationValues || !selectedAnnotation || selectedAnnotation.kind !== "box") return null;
    return quantifyBoxIntensityRegion({
      values: quantificationValues,
      width: image.width,
      height: image.height,
      rect: selectedAnnotation,
    });
  }, [image, quantificationValues, selectedAnnotation]);

  const selectedLineMetrics = useMemo<GelLineIntensityProfileResult | null>(() => {
    if (!image || !quantificationValues || !selectedAnnotation || selectedAnnotation.kind !== "line") return null;
    return sampleLineIntensityProfile({
      values: quantificationValues,
      width: image.width,
      height: image.height,
      line: selectedAnnotation,
    });
  }, [image, quantificationValues, selectedAnnotation]);

  const lineProfilePath = useMemo(
    () =>
      buildProfileSvgPath(
        selectedLineMetrics ? selectedLineMetrics.values.map(() => selectedLineMetrics.averageIntensity) : [],
        220,
        92,
        8,
      ),
    [selectedLineMetrics],
  );

  const handleFileSelection = async (file: File | null) => {
    if (!file) return;
    setViewerDragActive(false);
    setLoadingImage(true);
    setError(null);
    setActionStatus(null);
    try {
      const loaded = await loadGelImageFile(file);
      setImage(loaded);
      setDisplay(createEmptyDisplaySettings());
      setAppliedDisplayDomain(null);
      setViewerZoom(1);
      setDisplayRange(
        loaded.sourceIntensityData
          ? computeSourceAutoDisplayRange(loaded.sourceIntensityData)
          : computeAutoDisplayRange(loaded.imageData),
      );
      setAnnotations([]);
      setSelectedAnnotationId(null);
      setUndoStack([]);
      setRedoStack([]);
      setExportVariant("annotated");
      setExportFormat("png");
      setActionStatus(
        `Loaded ${loaded.fileName} at ${loaded.width} × ${loaded.height} with auto contrast applied.`,
      );
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load the selected gel image.");
    } finally {
      setLoadingImage(false);
    }
  };

  const setDisplayWindow = (nextLow: number, nextHigh: number) => {
    const min = displayDomain.min;
    const max = displayDomain.max;
    const low = Math.max(min, Math.min(max - 1, Math.round(nextLow)));
    const high = Math.max(low + 1, Math.min(max, Math.round(nextHigh)));
    setDisplayRange({ low, high });
  };

  const updateMinimum = (nextLow: number) => {
    setDisplayWindow(nextLow, displayWindow.high);
  };

  const updateMaximum = (nextHigh: number) => {
    setDisplayWindow(displayWindow.low, nextHigh);
  };

  const createWorkspaceSnapshot = (): GelWorkspaceSnapshot => ({
    image,
    display,
    displayRange,
    appliedDisplayDomain,
    annotations,
    selectedAnnotationId,
  });

  const restoreWorkspaceSnapshot = (snapshot: GelWorkspaceSnapshot) => {
    setImage(snapshot.image);
    setDisplay(snapshot.display);
    setDisplayRange(snapshot.displayRange);
    setAppliedDisplayDomain(snapshot.appliedDisplayDomain);
    setAnnotations(snapshot.annotations);
    setSelectedAnnotationId(snapshot.selectedAnnotationId);
  };

  const pushUndoSnapshot = () => {
    setUndoStack((current) => [...current, createWorkspaceSnapshot()]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (!undoStack.length) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((current) => current.slice(0, -1));
    setRedoStack((current) => [...current, createWorkspaceSnapshot()]);
    restoreWorkspaceSnapshot(previous);
  };

  const handleRedo = () => {
    if (!redoStack.length) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((current) => current.slice(0, -1));
    setUndoStack((current) => [...current, createWorkspaceSnapshot()]);
    restoreWorkspaceSnapshot(next);
  };

  const cropSelection = () => {
    if (!image || !selectedAnnotation || selectedAnnotation.kind !== "box") return;
    pushUndoSnapshot();
    const cropped = cropLoadedGelImage(image, selectedAnnotation);
    setImage(cropped);
    setAnnotations([]);
    setSelectedAnnotationId(null);
    setDisplay(createEmptyDisplaySettings());
    setAppliedDisplayDomain(null);
    setViewerZoom(1);
    setDisplayRange(
      cropped.sourceIntensityData
        ? computeSourceAutoDisplayRange(cropped.sourceIntensityData)
        : computeAutoDisplayRange(cropped.imageData),
    );
    setActionStatus(`Cropped image to ${cropped.width} × ${cropped.height}.`);
  };

  const applyDisplayWindow = () => {
    if (!image) return;
    const nextDomain = {
      min: Math.round(displayWindow.low),
      max: Math.round(displayWindow.high),
    };
    setAppliedDisplayDomain(nextDomain);
    setDisplayRange({ low: nextDomain.min, high: nextDomain.max });
    setActionStatus(
      `Applied ${nextDomain.min} to ${nextDomain.max} as the active intensity range.`,
    );
  };

  const updateAnnotation = (
    annotationId: string,
    updater: (annotation: GelAnnotation) => GelAnnotation,
  ) => {
    setAnnotations((current) =>
      current.map((annotation) =>
        annotation.id === annotationId ? updater(annotation) : annotation,
      ),
    );
  };

  const addTextAnnotation = () => {
    if (!image) return;
    const annotation = createDefaultTextAnnotation(image);
    pushUndoSnapshot();
    setAnnotations((current) => [...current, annotation]);
    setSelectedAnnotationId(annotation.id);
  };

  const addBoxAnnotation = () => {
    const annotation = createDefaultBoxAnnotation();
    pushUndoSnapshot();
    setAnnotations((current) => [...current, annotation]);
    setSelectedAnnotationId(annotation.id);
  };

  const addLineAnnotation = () => {
    const annotation = createDefaultLineAnnotation();
    pushUndoSnapshot();
    setAnnotations((current) => [...current, annotation]);
    setSelectedAnnotationId(annotation.id);
  };

  const addLaneLabels = () => {
    if (!image) return;
    const parsedLaneCount = Number(laneCount);
    if (!Number.isFinite(parsedLaneCount) || parsedLaneCount <= 0) {
      setError("Lane count must be a positive number.");
      return;
    }
    const nextAnnotations = buildLaneLabelAnnotations(parsedLaneCount, image.width, image.height).map(
      (annotation) => ({
        ...annotation,
        id: createAnnotationId("lane"),
      }),
    );
    pushUndoSnapshot();
    setAnnotations((current) => [...current, ...nextAnnotations]);
    setSelectedAnnotationId(nextAnnotations[0]?.id ?? null);
    setActionStatus(`Added ${nextAnnotations.length} lane labels.`);
    setError(null);
  };

  const addLadderAnnotations = () => {
    if (!image) return;
    const nextAnnotations = buildLadderAnnotations({
      presetId: ladderPresetId,
      side: ladderSide,
      imageHeight: image.height,
    }).map((annotation) => ({
      ...annotation,
      id: createAnnotationId("ladder"),
    }));
    pushUndoSnapshot();
    setAnnotations((current) => [...current, ...nextAnnotations]);
    setSelectedAnnotationId(nextAnnotations[0]?.id ?? null);
    setActionStatus(`Added ${nextAnnotations.length} ladder labels.`);
    setError(null);
  };

  const removeSelectedAnnotation = () => {
    if (!selectedAnnotationId) return;
    pushUndoSnapshot();
    setAnnotations((current) => current.filter((annotation) => annotation.id !== selectedAnnotationId));
    setSelectedAnnotationId(null);
  };

  const startMoveInteraction = (
    event: ReactPointerEvent<Element>,
    annotation: GelTextAnnotation | GelBoxAnnotation,
    mode: "move" | "resize",
  ) => {
    if (!viewerRef.current) return;
    event.stopPropagation();
    pushUndoSnapshot();
    viewerRef.current.setPointerCapture(event.pointerId);
    const point = getRelativePoint(event, viewerRef.current);
    setSelectedAnnotationId(annotation.id);
    setInteraction({
      annotationId: annotation.id,
      mode,
      originX: point.x,
      originY: point.y,
      snapshot: annotation,
    });
  };

  const startLineInteraction = (
    event: ReactPointerEvent<Element>,
    annotation: GelLineAnnotation,
    mode: "line-start" | "line-end" | "line-move",
  ) => {
    if (!viewerRef.current) return;
    event.stopPropagation();
    pushUndoSnapshot();
    viewerRef.current.setPointerCapture(event.pointerId);
    const point = getRelativePoint(event, viewerRef.current);
    setSelectedAnnotationId(annotation.id);
    setInteraction({
      annotationId: annotation.id,
      mode,
      originX: point.x,
      originY: point.y,
      snapshot: annotation,
    });
  };

  const handleViewerPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!interaction || !viewerRef.current) return;
    const point = getRelativePoint(event, viewerRef.current);
    const deltaX = point.x - interaction.originX;
    const deltaY = point.y - interaction.originY;

    if (interaction.mode === "move" || interaction.mode === "resize") {
      updateAnnotation(interaction.annotationId, (annotation) => {
        if (annotation.kind !== interaction.snapshot.kind) return annotation;
        if (interaction.mode === "move") {
          return {
            ...annotation,
            x: clamp(interaction.snapshot.x + deltaX, 0, 1 - interaction.snapshot.width),
            y: clamp(interaction.snapshot.y + deltaY, 0, 1 - interaction.snapshot.height),
          };
        }
        return {
          ...annotation,
          width: clamp(interaction.snapshot.width + deltaX, 0.04, 1 - interaction.snapshot.x),
          height: clamp(interaction.snapshot.height + deltaY, 0.03, 1 - interaction.snapshot.y),
        };
      });
      return;
    }

    updateAnnotation(interaction.annotationId, (annotation) => {
      if (annotation.kind !== "line") return annotation;
      if (interaction.mode === "line-start") {
        return {
          ...annotation,
          x1: clamp(interaction.snapshot.x1 + deltaX),
          y1: clamp(interaction.snapshot.y1 + deltaY),
        };
      }
      if (interaction.mode === "line-end") {
        return {
          ...annotation,
          x2: clamp(interaction.snapshot.x2 + deltaX),
          y2: clamp(interaction.snapshot.y2 + deltaY),
        };
      }
      const minX = Math.min(interaction.snapshot.x1, interaction.snapshot.x2);
      const maxX = Math.max(interaction.snapshot.x1, interaction.snapshot.x2);
      const minY = Math.min(interaction.snapshot.y1, interaction.snapshot.y2);
      const maxY = Math.max(interaction.snapshot.y1, interaction.snapshot.y2);
      const shiftX = clamp(deltaX, -minX, 1 - maxX);
      const shiftY = clamp(deltaY, -minY, 1 - maxY);
      return {
        ...annotation,
        x1: interaction.snapshot.x1 + shiftX,
        y1: interaction.snapshot.y1 + shiftY,
        x2: interaction.snapshot.x2 + shiftX,
        y2: interaction.snapshot.y2 + shiftY,
      };
    });
  };

  const clearInteraction = (event?: ReactPointerEvent<HTMLDivElement>) => {
    if (event && viewerRef.current?.hasPointerCapture(event.pointerId)) {
      viewerRef.current.releasePointerCapture(event.pointerId);
    }
    setInteraction(null);
  };

  const handleDownload = async () => {
    if (!image) return;
    setBusy(true);
    setError(null);
    try {
      const file = await buildGelExportFile({
        image,
        display,
        displayRange,
        annotations,
        variant: exportVariant,
        format: exportFormat,
      });
      downloadFile(file);
      setActionStatus(`Downloaded ${file.name}.`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Unable to export the gel image.");
    } finally {
      setBusy(false);
    }
  };

  const handleExportOption = async (variant: GelExportVariant, format: GelExportFormat) => {
    setExportVariant(variant);
    setExportFormat(format);
    setExportMenuOpen(false);
    setBusy(true);
    setError(null);
    try {
      const file = await buildGelExportFile({
        image: image!,
        display,
        displayRange,
        annotations,
        variant,
        format,
      });
      downloadFile(file);
      setActionStatus(`Downloaded ${file.name}.`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : "Unable to export the gel image.");
    } finally {
      setBusy(false);
    }
  };

  const handleNotebookImport = async (entry: Entry) => {
    if (!image) return;
    setImportBusy(true);
    setError(null);
    try {
      const exportFile = await buildGelExportFile({
        image,
        display,
        displayRange,
        annotations,
        variant: exportVariant,
        format: exportFormat,
      });
      const uploadedAttachment = await uploadEntryAttachment(entry.id, exportFile);
      const attachmentUrl = `/api/entries/${entry.id}/attachments/${uploadedAttachment.id}/download`;
      let appendHtml = `<p><strong>Gel Annotator export:</strong> ${escapeHtml(exportFile.name)}</p>`;
      if (String(exportFile.type).startsWith("image/")) {
        appendHtml += `<p><img src="${attachmentUrl}" alt="${escapeHtml(exportFile.name)}" /></p>`;
      }
      await appendEntry(entry.id, { appendHtml });
      setEntryPickerOpen(false);
      setActionStatus(
        activeNotebookEntryTitle && entry.title === activeNotebookEntryTitle
          ? `Imported ${exportFile.name} into the current notebook entry.`
          : `Imported ${exportFile.name} into ${entry.title}.`,
      );
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : "Unable to import the gel export.");
    } finally {
      setImportBusy(false);
    }
  };

  const setZoomValue = (nextZoom: number) => {
    setViewerZoom(Math.max(0.5, Math.min(2, Number(nextZoom.toFixed(2)))));
  };

  const toggleSection = (key: keyof typeof sectionsOpen) => {
    setSectionsOpen((current) => ({
      ...current,
      [key]: !current[key],
    }));
  };

  const exportQuantificationData = () => {
    if (selectedBoxMetrics) {
      const rows = [
        ["metric", "value"],
        ["min_intensity", selectedBoxMetrics.minIntensity.toString()],
        ["max_intensity", selectedBoxMetrics.maxIntensity.toString()],
        ["average_intensity", selectedBoxMetrics.averageIntensity.toString()],
        ["box_x", selectedBoxMetrics.bounds.x.toString()],
        ["box_y", selectedBoxMetrics.bounds.y.toString()],
        ["box_width", selectedBoxMetrics.bounds.width.toString()],
        ["box_height", selectedBoxMetrics.bounds.height.toString()],
        ["area_pixels", selectedBoxMetrics.areaPixels.toString()],
        [],
        ["index", "intensity"],
        ...selectedBoxMetrics.values.map((value, index) => [String(index), String(value)]),
      ];
      const csv = rows.map((row) => row.join(",")).join("\n");
      downloadFile(new File([csv], "gel-box-quantification.csv", { type: "text/csv" }));
      setActionStatus("Exported box quantification data.");
      return;
    }
    if (selectedLineMetrics) {
      const rows = [
        ["metric", "value"],
        ["min_intensity", selectedLineMetrics.minIntensity.toString()],
        ["max_intensity", selectedLineMetrics.maxIntensity.toString()],
        ["average_intensity", selectedLineMetrics.averageIntensity.toString()],
        ["length_pixels", selectedLineMetrics.lengthPixels.toString()],
        [],
        ["position_index", "intensity"],
        ...selectedLineMetrics.values.map((value, index) => [String(index), String(value)]),
      ];
      const csv = rows.map((row) => row.join(",")).join("\n");
      downloadFile(new File([csv], "gel-line-profile.csv", { type: "text/csv" }));
      setActionStatus("Exported line profile data.");
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div
        className="modal tools-launch-modal gel-annotator-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="tools-modal-heading">
            <span className="tool-store-emoji" aria-hidden="true">
              {tool.emoji}
            </span>
            <div>
              <h3>{tool.title}</h3>
            </div>
          </div>
          <button type="button" className="ghost" aria-label="Close tool" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="gel-workspace-shell">
          <div className="gel-upload-bar">
            <div className="gel-upload-actions">
              <button
                type="button"
                className="tool-secondary-action gel-toolbar-icon-button"
                disabled={!undoStack.length}
                onClick={handleUndo}
                aria-label="Undo"
                title="Undo"
              >
                <ChevronLeft size={15} />
              </button>
              <button
                type="button"
                className="tool-secondary-action gel-toolbar-icon-button"
                disabled={!redoStack.length}
                onClick={handleRedo}
                aria-label="Redo"
                title="Redo"
              >
                <ChevronRight size={15} />
              </button>
              <button
                type="button"
                className="tool-secondary-action gel-toolbar-icon-button"
                disabled={!image}
                onClick={addTextAnnotation}
                aria-label="Add text box"
                title="Add text box"
              >
                <Type size={15} />
              </button>
              <button
                type="button"
                className="tool-secondary-action gel-toolbar-icon-button"
                disabled={!image}
                onClick={addLineAnnotation}
                aria-label="Draw line"
                title="Draw line"
              >
                <Minus size={15} />
              </button>
              <button
                type="button"
                className="tool-secondary-action gel-toolbar-icon-button"
                disabled={!image}
                onClick={addBoxAnnotation}
                aria-label="Draw box"
                title="Draw box"
              >
                <Square size={15} />
              </button>
              <button
                type="button"
                className="tool-secondary-action gel-toolbar-icon-button"
                disabled={selectedAnnotation?.kind !== "box"}
                onClick={cropSelection}
                aria-label="Crop to selected box"
                title="Crop to selected box"
              >
                <Crop size={15} />
              </button>
            </div>

            <div className="gel-toolbar-status" aria-live="polite">
              {image ? `${image.fileName} (${image.width} × ${image.height})` : "Drop or browse a gel image to begin"}
            </div>

            <div className="gel-toolbar-export">
              <button
                ref={exportButtonRef}
                type="button"
                className="tool-secondary-action"
                disabled={!image || busy || loadingImage}
                onClick={() => setExportMenuOpen((current) => !current)}
                title="Download export"
              >
                <Download size={14} />
                <span>{busy ? "Exporting..." : "Download"}</span>
              </button>
              {exportMenuOpen && image ? (
                <div className="context-menu gel-export-menu">
                  <div className="context-menu-header">
                    <span>Export</span>
                    <strong>{`${exportVariant} ${exportFormat}`}</strong>
                  </div>
                  {([
                    ["annotated", "Annotated"],
                    ["adjusted", "Adjusted"],
                    ["raw", "Raw"],
                  ] as Array<[GelExportVariant, string]>).map(([variant, label]) => (
                    <div key={variant} className="gel-export-menu-group">
                      <span className="gel-export-menu-label">{label}</span>
                      <div className="gel-export-menu-options">
                        {(["png", "jpeg", "svg", "pdf"] as GelExportFormat[]).map((format) => (
                          <button
                            key={`${variant}-${format}`}
                            type="button"
                            className={`tool-secondary-action gel-export-option${exportVariant === variant && exportFormat === format ? " active" : ""}`}
                            onClick={() => void handleExportOption(variant, format)}
                          >
                            {format.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
              <button
                type="button"
                className="tool-secondary-action"
                disabled={!image || importBusy || loadingImage}
                onClick={() => setEntryPickerOpen(true)}
                title={
                  activeNotebookEntryTitle
                    ? `Choose a notebook entry. Current notebook: ${activeNotebookEntryTitle}`
                    : "Choose a notebook entry for this export."
                }
              >
                <BookOpen size={14} />
                <span>{importBusy ? "Importing..." : "Import into notebook"}</span>
              </button>
            </div>
          </div>

          <div className="gel-workspace-body">
            <div className="gel-viewer-panel">
              {image ? (
                <div className="gel-viewer-frame">
                  <div className="gel-viewer-stage-shell">
                    <div
                      ref={viewerRef}
                      className="gel-viewer-stage"
                      style={{
                        aspectRatio: `${image.width} / ${image.height}`,
                        width: `${Math.max(50, Math.round(viewerZoom * 100))}%`,
                      }}
                      onPointerMove={handleViewerPointerMove}
                      onPointerUp={clearInteraction}
                      onPointerCancel={clearInteraction}
                    >
                      <canvas ref={previewCanvasRef} className="gel-viewer-canvas" />

                      <svg
                        className="gel-overlay-svg"
                        viewBox={`0 0 ${image.width} ${image.height}`}
                        preserveAspectRatio="none"
                      >
                        {annotations
                          .filter((annotation): annotation is GelLineAnnotation => annotation.kind === "line")
                          .map((annotation) => {
                            const isSelected = annotation.id === selectedAnnotationId;
                            const centerX = ((annotation.x1 + annotation.x2) / 2) * image.width;
                            const centerY = ((annotation.y1 + annotation.y2) / 2) * image.height;
                            return (
                              <g
                                key={annotation.id}
                                onClick={(event) => {
                                  event.stopPropagation();
                                  setSelectedAnnotationId(annotation.id);
                                }}
                              >
                                <line
                                  x1={annotation.x1 * image.width}
                                  y1={annotation.y1 * image.height}
                                  x2={annotation.x2 * image.width}
                                  y2={annotation.y2 * image.height}
                                  stroke="transparent"
                                  strokeWidth={18}
                                  onPointerDown={(event) => startLineInteraction(event, annotation, "line-move")}
                                />
                                <line
                                  x1={annotation.x1 * image.width}
                                  y1={annotation.y1 * image.height}
                                  x2={annotation.x2 * image.width}
                                  y2={annotation.y2 * image.height}
                                  stroke={annotation.color}
                                  strokeWidth={annotation.strokeWidth}
                                />
                                {annotation.label.trim() ? (
                                  <text
                                    x={centerX}
                                    y={centerY - 10}
                                    className="gel-line-label"
                                    textAnchor="middle"
                                  >
                                    {annotation.label}
                                  </text>
                                ) : null}
                                {isSelected ? (
                                  <>
                                    <circle
                                      cx={annotation.x1 * image.width}
                                      cy={annotation.y1 * image.height}
                                      r="7"
                                      className="gel-line-handle"
                                      onPointerDown={(event) => startLineInteraction(event, annotation, "line-start")}
                                    />
                                    <circle
                                      cx={annotation.x2 * image.width}
                                      cy={annotation.y2 * image.height}
                                      r="7"
                                      className="gel-line-handle"
                                      onPointerDown={(event) => startLineInteraction(event, annotation, "line-end")}
                                    />
                                  </>
                                ) : null}
                              </g>
                            );
                          })}
                      </svg>

                      {annotations
                        .filter(
                          (annotation): annotation is GelTextAnnotation | GelBoxAnnotation =>
                            annotation.kind === "text" || annotation.kind === "box",
                        )
                        .map((annotation) => {
                          const isSelected = annotation.id === selectedAnnotationId;
                          return (
                            <div
                              key={annotation.id}
                              className={`gel-overlay-item gel-overlay-item-${annotation.kind}${isSelected ? " selected" : ""}`}
                              style={{
                                left: `${annotation.x * 100}%`,
                                top: `${annotation.y * 100}%`,
                                width: `${annotation.width * 100}%`,
                                height: `${annotation.height * 100}%`,
                                transform: `rotate(${annotation.rotation}deg)`,
                                color: annotation.color,
                                borderColor:
                                  annotation.kind === "box"
                                    ? annotation.color
                                    : "rgba(15, 23, 42, 0.18)",
                                background:
                                  annotation.kind === "text"
                                    ? annotation.background
                                    : "transparent",
                              }}
                              onPointerDown={(event) => startMoveInteraction(event, annotation, "move")}
                              onClick={(event) => {
                                event.stopPropagation();
                                setSelectedAnnotationId(annotation.id);
                              }}
                            >
                              {annotation.kind === "text" ? (
                                <div className="gel-overlay-text" style={{ fontSize: annotation.fontSize }}>
                                  {annotation.text}
                                </div>
                              ) : (
                                <div className="gel-overlay-box-label">{annotation.label}</div>
                              )}
                              <button
                                type="button"
                                className="gel-overlay-resize"
                                aria-label="Resize annotation"
                                onPointerDown={(event) => startMoveInteraction(event, annotation, "resize")}
                              />
                            </div>
                          );
                        })}
                    </div>
                  </div>
                  <div className="gel-viewer-footer">
                    <div className="gel-viewer-zoom-panel">
                      <button
                        type="button"
                        className="tool-secondary-action gel-viewer-icon-button"
                        disabled={!image}
                        onClick={() => setZoomValue(viewerZoom - 0.1)}
                        title="Zoom out"
                      >
                        <ZoomOut size={14} />
                      </button>
                      <input
                        className="gel-viewer-zoom-slider"
                        type="range"
                        min="0.5"
                        max="2"
                        step="0.05"
                        value={viewerZoom}
                        disabled={!image}
                        onChange={(event) => setZoomValue(Number(event.target.value))}
                        aria-label="Zoom"
                      />
                      <button
                        type="button"
                        className="tool-secondary-action gel-viewer-icon-button"
                        disabled={!image}
                        onClick={() => setZoomValue(viewerZoom + 0.1)}
                        title="Zoom in"
                      >
                        <ZoomIn size={14} />
                      </button>
                      <input
                        className="gel-viewer-zoom-input"
                        type="text"
                        inputMode="numeric"
                        value={zoomInputValue}
                        disabled={!image}
                        aria-label="Zoom percent"
                        onChange={(event) => setZoomInputValue(event.target.value.replace(/[^\d]/g, "").slice(0, 3))}
                        onBlur={() => {
                          const parsed = Number(zoomInputValue);
                          if (Number.isFinite(parsed) && parsed > 0) {
                            setZoomValue(parsed / 100);
                          } else {
                            setZoomInputValue(String(Math.round(viewerZoom * 100)));
                          }
                        }}
                      />
                      <span className="gel-viewer-zoom-suffix">%</span>
                    </div>
                  </div>
                </div>
              ) : (
                <div
                  className={`notebook-splash gel-viewer-splash${viewerDragActive ? " is-drag-over" : ""}`}
                  onDragEnter={(event) => {
                    event.preventDefault();
                    setViewerDragActive(true);
                  }}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setViewerDragActive(true);
                  }}
                  onDragLeave={(event) => {
                    event.preventDefault();
                    if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
                    setViewerDragActive(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setViewerDragActive(false);
                    void handleFileSelection(event.dataTransfer.files?.[0] ?? null);
                  }}
                >
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept={GEL_FILE_ACCEPT}
                    className="gel-viewer-file-input"
                    onChange={(event) => void handleFileSelection(event.target.files?.[0] ?? null)}
                  />
                  <div className="notebook-splash-icon" aria-hidden="true">
                    <Upload size={20} />
                  </div>
                  <h2>Drop a gel image here</h2>
                  <p>
                    Drag and drop `.tiff`, `.gel`, `.png`, `.jpeg`, and other common gel image formats, or browse from your computer.
                  </p>
                  <div className="notebook-splash-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      Browse files
                    </button>
                  </div>
                  <p className="notebook-splash-meta">
                    The gel viewer opens here after import, with annotation, quantification, and export controls ready.
                  </p>
                </div>
              )}
            </div>

            <div className="gel-controls-panel">
              <div className="tool-section-card gel-panel-card">
                <button type="button" className="tool-section-header gel-section-toggle" onClick={() => toggleSection("display")}>
                  <div className="tool-section-heading-copy">
                    <h4>Brightness and Contrast</h4>
                  </div>
                  <ChevronDown size={14} className={`gel-section-caret${sectionsOpen.display ? " open" : ""}`} />
                </button>

                {sectionsOpen.display ? <div className="gel-display-panel">
                  <div className="gel-histogram-card" aria-hidden={!image}>
                    <div className="gel-histogram-frame">
                      {image && intensityHistogram ? (
                        <svg
                          viewBox="0 0 100 100"
                          className="gel-histogram-svg"
                          preserveAspectRatio="none"
                        >
                          {histogramBars.map((bar) => (
                            <rect
                              key={`${bar.x}-${bar.width}`}
                              x={bar.x}
                              y={100 - bar.height}
                              width={Math.max(0.35, bar.width)}
                              height={bar.height}
                              className="gel-histogram-bar"
                            />
                          ))}
                          <line
                            x1={lowMarkerX}
                            x2={lowMarkerX}
                            y1="0"
                            y2="100"
                            className="gel-histogram-boundary"
                          />
                          <line
                            x1={highMarkerX}
                            x2={highMarkerX}
                            y1="0"
                            y2="100"
                            className="gel-histogram-boundary"
                          />
                        </svg>
                      ) : (
                        <div className="gel-histogram-empty">Histogram available after upload</div>
                      )}
                    </div>
                    <div className="gel-histogram-range-labels">
                      <span>{Math.round(displayWindow.low)}</span>
                      <span>{Math.round(displayWindow.high)}</span>
                    </div>
                  </div>

                  <div className="gel-display-grid">
                    <div className="gel-display-row">
                      <label htmlFor="gel-minimum">Minimum</label>
                      <input
                        id="gel-minimum"
                        className="gel-display-number"
                        type="number"
                        min={Math.round(displayDomain.min)}
                        max={Math.round(displayDomain.max - 1)}
                        step="1"
                        inputMode="numeric"
                        value={minInputValue}
                        disabled={!image}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setMinInputValue(nextValue);
                          const parsed = Number(nextValue);
                          if (Number.isFinite(parsed)) {
                            updateMinimum(parsed);
                          }
                        }}
                        onBlur={() => setMinInputValue(String(Math.round(displayWindow.low)))}
                      />
                      <input
                        type="range"
                        min={Math.round(displayDomain.min)}
                        max={Math.round(displayDomain.max - 1)}
                        step="1"
                        value={Math.round(displayWindow.low)}
                        disabled={!image}
                        onChange={(event) => updateMinimum(Number(event.target.value))}
                      />
                    </div>

                    <div className="gel-display-row">
                      <label htmlFor="gel-maximum">Maximum</label>
                      <input
                        id="gel-maximum"
                        className="gel-display-number"
                        type="number"
                        min={Math.round(displayDomain.min + 1)}
                        max={Math.round(displayDomain.max)}
                        step="1"
                        inputMode="numeric"
                        value={maxInputValue}
                        disabled={!image}
                        onChange={(event) => {
                          const nextValue = event.target.value;
                          setMaxInputValue(nextValue);
                          const parsed = Number(nextValue);
                          if (Number.isFinite(parsed)) {
                            updateMaximum(parsed);
                          }
                        }}
                        onBlur={() => setMaxInputValue(String(Math.round(displayWindow.high)))}
                      />
                      <input
                        type="range"
                        min={Math.round(displayDomain.min + 1)}
                        max={Math.round(displayDomain.max)}
                        step="1"
                        value={Math.round(displayWindow.high)}
                        disabled={!image}
                        onChange={(event) => updateMaximum(Number(event.target.value))}
                      />
                    </div>
                  </div>

                  <div className="gel-tone-controls-row">
                    <div className="tool-form-field gel-tone-field">
                      <label htmlFor="gel-brightness">Brightness</label>
                    <input
                      className="gel-compact-range"
                      id="gel-brightness"
                      type="range"
                      min="-100"
                      max="100"
                      step="1"
                      value={display.brightness}
                      disabled={!image}
                      onChange={(event) =>
                        setDisplay((current) => ({
                          ...current,
                          brightness: Number(event.target.value),
                        }))
                      }
                    />
                  </div>

                  <div className="tool-form-field gel-tone-field">
                    <label htmlFor="gel-contrast">Contrast</label>
                    <input
                      className="gel-compact-range"
                      id="gel-contrast"
                      type="range"
                      min="-100"
                      max="100"
                      step="1"
                      value={display.contrast}
                      disabled={!image}
                      onChange={(event) =>
                        setDisplay((current) => ({
                          ...current,
                          contrast: Number(event.target.value),
                        }))
                      }
                    />
                  </div>
                  <button
                    type="button"
                    className="tool-secondary-action gel-inline-action"
                    aria-label="Apply current intensity range"
                    title="Apply current intensity range"
                    disabled={!image}
                    onClick={applyDisplayWindow}
                  >
                    <Check size={14} strokeWidth={2} aria-hidden="true" className="gel-inline-icon" />
                  </button>
                  <button
                    type="button"
                    className={`tool-secondary-action gel-inline-action${display.invert ? " active" : ""}`}
                    aria-label="Invert display"
                    title="Invert display"
                    disabled={!image}
                    onClick={() =>
                      setDisplay((current) => ({
                        ...current,
                        invert: !current.invert,
                      }))
                    }
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true" className="gel-inline-icon">
                      <circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" strokeWidth="1.3" />
                      <path d="M8 1.5a6.5 6.5 0 0 1 0 13Z" fill="currentColor" />
                    </svg>
                  </button>
                  <button
                    type="button"
                    className="tool-secondary-action gel-inline-action"
                    aria-label="Auto contrast"
                    title="Auto contrast"
                    disabled={!image}
                    onClick={() => {
                      if (!image) return;
                      setDisplayRange(
                        image.sourceIntensityData
                          ? computeSourceAutoDisplayRange(image.sourceIntensityData)
                          : computeAutoDisplayRange(image.imageData),
                      );
                      setActionStatus("Applied automatic intensity windowing.");
                    }}
                  >
                    <Sparkles size={14} strokeWidth={1.9} aria-hidden="true" className="gel-inline-icon" />
                  </button>
                  <button
                    type="button"
                    className="tool-secondary-action gel-inline-action"
                    aria-label="Reset display"
                    title="Reset display"
                    disabled={!image}
                    onClick={() => {
                      if (!image) return;
                      setDisplay(createEmptyDisplaySettings());
                      setDisplayRange({
                        low: displayDomain.min,
                        high: displayDomain.max,
                      });
                      setActionStatus("Reset display controls to the default window.");
                    }}
                  >
                    <RotateCcw size={14} strokeWidth={1.9} aria-hidden="true" className="gel-inline-icon" />
                  </button>
                  </div>
                </div> : null}
              </div>

              <div className="tool-section-card gel-panel-card">
                <button type="button" className="tool-section-header gel-section-toggle" onClick={() => toggleSection("annotations")}>
                  <div className="tool-section-heading-copy">
                    <h4>Annotations</h4>
                  </div>
                  <ChevronDown size={14} className={`gel-section-caret${sectionsOpen.annotations ? " open" : ""}`} />
                </button>

                {sectionsOpen.annotations ? <>
                <div className="tool-field-grid">
                  <div className="tool-form-field">
                    <label htmlFor="gel-lane-count">Lane count</label>
                    <input
                      id="gel-lane-count"
                      type="number"
                      min="1"
                      max="24"
                      value={laneCount}
                      disabled={!image}
                      onChange={(event) => setLaneCount(event.target.value)}
                    />
                  </div>
                  <div className="tool-form-field">
                    <label>&nbsp;</label>
                    <button type="button" className="tool-secondary-action" disabled={!image} onClick={addLaneLabels}>
                      <Plus size={14} />
                      <span>Add lane labels</span>
                    </button>
                  </div>
                </div>

                <div className="tool-field-grid">
                  <div className="tool-form-field">
                    <label htmlFor="gel-ladder-preset">Ladder preset</label>
                    <select
                      id="gel-ladder-preset"
                      value={ladderPresetId}
                      disabled={!image}
                      onChange={(event) => setLadderPresetId(event.target.value as GelLadderPresetId)}
                    >
                      {GEL_LADDER_PRESETS.map((preset) => (
                        <option key={preset.id} value={preset.id}>
                          {preset.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="tool-form-field">
                    <label htmlFor="gel-ladder-side">Side</label>
                    <select
                      id="gel-ladder-side"
                      value={ladderSide}
                      disabled={!image}
                      onChange={(event) => setLadderSide(event.target.value as "left" | "right")}
                    >
                      <option value="left">Left</option>
                      <option value="right">Right</option>
                    </select>
                  </div>
                </div>

                <button type="button" className="tool-secondary-action" disabled={!image} onClick={addLadderAnnotations}>
                  <Plus size={14} />
                  <span>Add ladder preset</span>
                </button>
                </> : null}
              </div>

              <div className="tool-section-card gel-panel-card">
                <button type="button" className="tool-section-header gel-section-toggle" onClick={() => toggleSection("formatting")}>
                  <div className="tool-section-heading-copy">
                    <h4>Text and Formatting</h4>
                  </div>
                  <ChevronDown size={14} className={`gel-section-caret${sectionsOpen.formatting ? " open" : ""}`} />
                </button>

                {sectionsOpen.formatting ? (selectedAnnotation ? (
                  <>
                    {selectedAnnotation.kind === "text" ? (
                      <>
                        <div className="tool-form-field">
                          <label htmlFor="gel-text-copy">Text</label>
                          <textarea
                            id="gel-text-copy"
                            value={selectedAnnotation.text}
                            onChange={(event) =>
                              updateAnnotation(selectedAnnotation.id, (annotation) =>
                                annotation.kind === "text"
                                  ? { ...annotation, text: event.target.value }
                                  : annotation,
                              )
                            }
                          />
                        </div>

                        <div className="tool-field-grid">
                          <div className="tool-form-field">
                            <label htmlFor="gel-text-font-size">Font size</label>
                            <input
                              id="gel-text-font-size"
                              type="number"
                              min="10"
                              max="96"
                              value={selectedAnnotation.fontSize}
                              onChange={(event) =>
                                updateAnnotation(selectedAnnotation.id, (annotation) =>
                                  annotation.kind === "text"
                                    ? {
                                        ...annotation,
                                        fontSize: Math.max(10, Number(event.target.value) || annotation.fontSize),
                                      }
                                    : annotation,
                                )
                              }
                            />
                          </div>
                          <div className="tool-form-field">
                            <label htmlFor="gel-text-rotation">Rotation</label>
                            <input
                              id="gel-text-rotation"
                              type="range"
                              min="0"
                              max="360"
                              step="1"
                              value={selectedAnnotation.rotation}
                              onChange={(event) =>
                                updateAnnotation(selectedAnnotation.id, (annotation) =>
                                  annotation.kind === "text"
                                    ? { ...annotation, rotation: Number(event.target.value) }
                                    : annotation,
                                )
                              }
                            />
                          </div>
                        </div>
                      </>
                    ) : null}

                    {selectedAnnotation.kind === "box" ? (
                      <>
                        <div className="tool-form-field">
                          <label htmlFor="gel-box-label">Label</label>
                          <input
                            id="gel-box-label"
                            value={selectedAnnotation.label}
                            onChange={(event) =>
                              updateAnnotation(selectedAnnotation.id, (annotation) =>
                                annotation.kind === "box"
                                  ? { ...annotation, label: event.target.value }
                                  : annotation,
                              )
                            }
                          />
                        </div>
                        <div className="tool-field-grid">
                          <div className="tool-form-field">
                            <label htmlFor="gel-box-rotation">Rotation</label>
                            <input
                              id="gel-box-rotation"
                              type="range"
                              min="0"
                              max="360"
                              step="1"
                              value={selectedAnnotation.rotation}
                              onChange={(event) =>
                                updateAnnotation(selectedAnnotation.id, (annotation) =>
                                  annotation.kind === "box"
                                    ? { ...annotation, rotation: Number(event.target.value) }
                                    : annotation,
                                )
                              }
                            />
                          </div>
                          <div className="tool-form-field">
                            <label htmlFor="gel-box-stroke">Stroke</label>
                            <input
                              id="gel-box-stroke"
                              type="number"
                              min="1"
                              max="12"
                              value={selectedAnnotation.strokeWidth}
                              onChange={(event) =>
                                updateAnnotation(selectedAnnotation.id, (annotation) =>
                                  annotation.kind === "box"
                                    ? {
                                        ...annotation,
                                        strokeWidth: Math.max(1, Number(event.target.value) || annotation.strokeWidth),
                                      }
                                    : annotation,
                                )
                              }
                            />
                          </div>
                        </div>
                      </>
                    ) : null}

                    {selectedAnnotation.kind === "line" ? (
                      <>
                        <div className="tool-form-field">
                          <label htmlFor="gel-line-label">Label</label>
                          <input
                            id="gel-line-label"
                            value={selectedAnnotation.label}
                            onChange={(event) =>
                              updateAnnotation(selectedAnnotation.id, (annotation) =>
                                annotation.kind === "line"
                                  ? { ...annotation, label: event.target.value }
                                  : annotation,
                              )
                            }
                          />
                        </div>
                        <div className="tool-form-field">
                          <label htmlFor="gel-line-stroke">Stroke</label>
                          <input
                            id="gel-line-stroke"
                            type="number"
                            min="1"
                            max="12"
                            value={selectedAnnotation.strokeWidth}
                            onChange={(event) =>
                              updateAnnotation(selectedAnnotation.id, (annotation) =>
                                annotation.kind === "line"
                                  ? {
                                      ...annotation,
                                      strokeWidth: Math.max(1, Number(event.target.value) || annotation.strokeWidth),
                                    }
                                  : annotation,
                              )
                            }
                          />
                        </div>
                      </>
                    ) : null}

                    <button type="button" className="danger tool-secondary-action" onClick={removeSelectedAnnotation}>
                      <Trash2 size={14} />
                      <span>Remove</span>
                    </button>
                  </>
                ) : (
                  <div className="tool-empty-panel"><p>Select an item</p></div>
                )) : null}
              </div>

              <div className="tool-section-card gel-panel-card">
                <button type="button" className="tool-section-header gel-section-toggle" onClick={() => toggleSection("quantification")}>
                  <div className="tool-section-heading-copy">
                    <h4>Quantification</h4>
                  </div>
                  <ChevronDown size={14} className={`gel-section-caret${sectionsOpen.quantification ? " open" : ""}`} />
                </button>

                {sectionsOpen.quantification ? <>
                {selectedBoxMetrics ? (
                  <div className="tool-result-stats gel-result-stats">
                    <div className="tool-result-stat-card">
                      <strong>{selectedBoxMetrics.minIntensity.toFixed(1)}</strong>
                      <span>Min intensity</span>
                    </div>
                    <div className="tool-result-stat-card">
                      <strong>{selectedBoxMetrics.maxIntensity.toFixed(1)}</strong>
                      <span>Max intensity</span>
                    </div>
                    <div className="tool-result-stat-card">
                      <strong>{selectedBoxMetrics.averageIntensity.toFixed(1)}</strong>
                      <span>Avg intensity</span>
                    </div>
                    <div className="tool-result-stat-card">
                      <strong>{`${selectedBoxMetrics.bounds.width}×${selectedBoxMetrics.bounds.height}`}</strong>
                      <span>Box size (px)</span>
                    </div>
                  </div>
                ) : null}

                {selectedLineMetrics ? (
                  <>
                    <div className="tool-result-stats gel-result-stats">
                      <div className="tool-result-stat-card">
                        <strong>{selectedLineMetrics.minIntensity.toFixed(1)}</strong>
                        <span>Min intensity</span>
                      </div>
                      <div className="tool-result-stat-card">
                        <strong>{selectedLineMetrics.maxIntensity.toFixed(1)}</strong>
                        <span>Max intensity</span>
                      </div>
                      <div className="tool-result-stat-card">
                        <strong>{selectedLineMetrics.averageIntensity.toFixed(1)}</strong>
                        <span>Avg intensity</span>
                      </div>
                      <div className="tool-result-stat-card">
                        <strong>{selectedLineMetrics.lengthPixels.toFixed(1)}</strong>
                        <span>Length (px)</span>
                      </div>
                    </div>
                    <div className="gel-profile-chart">
                      <svg viewBox="0 0 260 140" preserveAspectRatio="none" aria-label="Average intensity profile">
                        <line x1="28" y1="108" x2="244" y2="108" className="gel-profile-axis" />
                        <line x1="28" y1="12" x2="28" y2="108" className="gel-profile-axis" />
                        <g transform="translate(28 12)">
                          <path d={lineProfilePath} className="gel-profile-line" />
                        </g>
                        <text x="136" y="130" textAnchor="middle" className="gel-profile-axis-label">
                          Position
                        </text>
                        <text
                          x="12"
                          y="60"
                          textAnchor="middle"
                          transform="rotate(-90 12 60)"
                          className="gel-profile-axis-label"
                        >
                          Intensity
                        </text>
                      </svg>
                    </div>
                  </>
                ) : null}

                {selectedBoxMetrics || selectedLineMetrics ? (
                  <button type="button" className="tool-secondary-action" onClick={exportQuantificationData}>
                    <Download size={14} />
                    <span>Export raw data</span>
                  </button>
                ) : null}

                {!selectedBoxMetrics && !selectedLineMetrics ? (
                  <div className="tool-empty-panel"><p>Select a box or line</p></div>
                ) : null}
                </> : null}
              </div>
              {loadingImage ? <div className="status">Loading gel image...</div> : null}
              {actionStatus ? (
                <div className="tool-inline-notice">
                  <Info size={14} />
                  <span>{actionStatus}</span>
                </div>
              ) : null}
              {error ? <div className="status">{error}</div> : null}
            </div>
          </div>
        </div>
      </div>

      {entryPickerOpen && image ? (
        <GelNotebookEntryPickerModal
          entries={notebookEntries}
          folders={notebookFolders}
          targetFileName={`${image.fileName} (${exportVariant}.${exportFormat})`}
          busy={importBusy}
          onClose={() => {
            if (importBusy) return;
            setEntryPickerOpen(false);
          }}
          onConfirm={handleNotebookImport}
        />
      ) : null}
    </div>
  );
}
