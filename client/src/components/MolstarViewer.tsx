import { useEffect, useMemo, useRef, useState } from "react";
import "molstar/build/viewer/molstar.css";
import { Color } from "molstar/lib/mol-util/color/index.js";

export type MolstarColorMode = "alphafold" | "domain-map";

type DomainColorRange = {
  start: number;
  end: number;
  color: string;
};

type MolstarRuntimeViewer = {
  dispose: () => void;
  handleResize: () => void;
  loadPdb: (pdbId: string) => Promise<void>;
  loadAlphaFoldDb: (uniprotId: string) => Promise<void>;
  structureInteractivity: (params: {
    action: "highlight" | "select" | "focus";
    elements?: unknown;
    applyGranularity?: boolean;
    focusOptions?: {
      minRadius?: number;
      extraRadius?: number;
      durationMs?: number;
    };
  }) => void;
  plugin: {
    clear: (resetViewportSettings?: boolean) => Promise<void>;
    canvas3d?: {
      setProps: (props: {
        renderer?: {
          highlightColor?: number;
        };
        marking?: {
          highlightEdgeColor?: number;
        };
      }) => void;
    };
    managers?: {
      camera?: {
        reset?: (snapshot?: unknown, durationMs?: number) => void;
      };
      structure?: {
        hierarchy?: {
          current?: {
            structures?: Array<{
              components?: unknown[];
            }>;
          };
        };
      };
    };
    builders?: {
      data?: {
        download?: (source: { url: string; isBinary: boolean }, options?: unknown) => Promise<unknown>;
      };
      structure?: {
        parseTrajectory?: (data: unknown, format: "pdb" | "mmcif") => Promise<unknown>;
        hierarchy?: {
          applyPreset?: (trajectory: unknown, preset: string, options?: unknown) => Promise<unknown>;
        };
      };
    };
  };
};

export type MolstarStructureSource =
  | {
      type: "pdb";
      id: string;
    }
  | {
      type: "alphafold";
      id: string;
    }
  | {
      type: "url";
      id: string;
      url: string;
      format: "pdb" | "mmcif";
    };

type MolstarViewerProps = {
  source: MolstarStructureSource | null;
  highlightedRange?: {
    start: number;
    end: number;
  } | null;
  highlightColor?: string | null;
  colorMode?: MolstarColorMode;
  domainColorRanges?: DomainColorRange[];
  viewerHeight?: number | string;
  className?: string;
};

function sourceKey(source: MolstarStructureSource | null) {
  if (!source) return "";
  if (source.type === "url") return `${source.type}:${source.id}`;
  return `${source.type}:${source.id.toUpperCase()}`;
}

function buildRangeSchema(start: number, end: number) {
  return {
    items: [
      { beg_auth_seq_id: start, end_auth_seq_id: end },
      { beg_label_seq_id: start, end_label_seq_id: end }
    ]
  };
}

function colorStringToRgbInt(value: string | null | undefined) {
  const text = (value ?? "").trim();
  if (!text) return undefined;
  if (text.startsWith("#")) {
    const hex = text.slice(1);
    if (/^[0-9a-fA-F]{3}$/.test(hex)) {
      const expanded = hex
        .split("")
        .map((ch) => ch + ch)
        .join("");
      return Number.parseInt(expanded, 16);
    }
    if (/^[0-9a-fA-F]{6}$/.test(hex)) {
      return Number.parseInt(hex, 16);
    }
    return undefined;
  }
  const rgbMatch = text.match(/^rgba?\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)/i);
  if (!rgbMatch) return undefined;
  const r = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[1]))));
  const g = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[2]))));
  const b = Math.max(0, Math.min(255, Math.round(Number(rgbMatch[3]))));
  return (r << 16) | (g << 8) | b;
}

export default function MolstarViewer({
  source,
  highlightedRange = null,
  highlightColor = null,
  colorMode = "alphafold",
  domainColorRanges = [],
  viewerHeight = 380,
  className = ""
}: MolstarViewerProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<MolstarRuntimeViewer | null>(null);
  const [viewerReady, setViewerReady] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [loadedStructureKey, setLoadedStructureKey] = useState("");
  const normalizedSource = useMemo<MolstarStructureSource | null>(() => {
    if (!source?.id) return null;
    if (source.type === "url") {
      return {
        ...source,
        id: source.id.trim(),
        url: source.url.trim(),
      };
    }
    return { ...source, id: source.id.trim().toUpperCase() };
  }, [source]);
  const normalizedSourceKey = useMemo(() => sourceKey(normalizedSource), [normalizedSource]);

  useEffect(() => {
    let cancelled = false;
    const init = async () => {
      if (!mountRef.current || viewerRef.current) return;
      try {
        const { Viewer } = await import("molstar/lib/apps/viewer/app.js");
        if (cancelled || !mountRef.current) return;
        const viewer = await Viewer.create(mountRef.current, {
          layoutIsExpanded: false,
          layoutShowControls: false,
          layoutShowLeftPanel: false,
          layoutShowSequence: false,
          layoutShowLog: false,
          collapseLeftPanel: true,
          collapseRightPanel: true,
          viewportShowExpand: false,
          viewportShowSettings: false,
          viewportShowSelectionMode: false,
          viewportShowAnimation: false,
          viewportShowTrajectoryControls: false
        });
        if (cancelled) {
          viewer.dispose();
          return;
        }
        viewerRef.current = viewer as unknown as MolstarRuntimeViewer;
        setViewerReady(true);
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : String(err);
          setError(`Mol* failed to initialize: ${message}`);
        }
      }
    };
    void init();
    return () => {
      cancelled = true;
      viewerRef.current?.dispose();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const element = mountRef.current;
    const viewer = viewerRef.current;
    if (!element || !viewer) return;
    const observer = new ResizeObserver(() => {
      viewer.handleResize();
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, [viewerReady]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewerReady || !viewer) return;
    let cancelled = false;
    const load = async () => {
      if (!normalizedSource) {
        setError("");
        setLoading(false);
        setLoadedStructureKey("");
        await viewer.plugin.clear();
        return;
      }
      setLoading(true);
      setError("");
      try {
        await viewer.plugin.clear();
        if (normalizedSource.type === "pdb") {
          await viewer.loadPdb(normalizedSource.id);
        } else if (normalizedSource.type === "alphafold") {
          await viewer.loadAlphaFoldDb(normalizedSource.id);
        } else {
          const data = await viewer.plugin.builders?.data?.download?.(
            { url: normalizedSource.url, isBinary: false },
            {}
          );
          if (!data) {
            throw new Error("Mol* data loader is unavailable.");
          }
          const trajectory = await viewer.plugin.builders?.structure?.parseTrajectory?.(
            data,
            normalizedSource.format
          );
          if (!trajectory) {
            throw new Error("Mol* trajectory parser is unavailable.");
          }
          await viewer.plugin.builders?.structure?.hierarchy?.applyPreset?.(trajectory, "default", {
            structure: {
              name: normalizedSource.id,
              label: normalizedSource.id,
              params: {}
            },
            showUnitcell: false
          });
        }
        if (!cancelled) setLoadedStructureKey(sourceKey(normalizedSource));
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : String(err);
          setError(`Could not load structure: ${message}`);
          setLoadedStructureKey("");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [viewerReady, normalizedSource, normalizedSourceKey]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewerReady || !viewer || !loadedStructureKey) return;
    const start = Math.floor(Number(highlightedRange?.start ?? 0));
    const end = Math.floor(Number(highlightedRange?.end ?? 0));
    const hasRange = Number.isFinite(start) && Number.isFinite(end) && start > 0 && end >= start;

    // Clear prior domain highlight first so updates stay in sync with UI selection.
    viewer.structureInteractivity({ action: "highlight" });
    if (!hasRange) {
      viewer.plugin.managers?.camera?.reset?.(undefined, 350);
      return;
    }

    viewer.structureInteractivity({
      action: "highlight",
      applyGranularity: true,
      elements: buildRangeSchema(start, end)
    });

    viewer.structureInteractivity({
      action: "focus",
      elements: buildRangeSchema(start, end),
      focusOptions: {
        minRadius: 4,
        extraRadius: 6,
        durationMs: 350
      }
    });
  }, [viewerReady, loadedStructureKey, highlightedRange?.start, highlightedRange?.end]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewerReady || !viewer) return;
    const color = colorStringToRgbInt(highlightColor);
    if (color == null) return;
    viewer.plugin.canvas3d?.setProps({
      renderer: { highlightColor: color },
      marking: { highlightEdgeColor: color }
    });
  }, [viewerReady, highlightColor]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewerReady || !viewer || !loadedStructureKey) return;
    let cancelled = false;

    const applyColorMode = async () => {
      const components =
        viewer.plugin.managers?.structure?.hierarchy?.current?.structures?.flatMap((structure) => structure.components ?? []) ??
        [];
      if (components.length === 0) return;

      const { clearStructureOverpaint, setStructureOverpaint } = await import(
        "molstar/lib/mol-plugin-state/helpers/structure-overpaint.js"
      );
      await clearStructureOverpaint(viewer.plugin as never, components as never);
      if (cancelled || colorMode !== "domain-map") return;

      const { StructureElement } = await import("molstar/lib/mol-model/structure.js");
      const normalizedRanges = domainColorRanges
        .map((range) => {
          const start = Math.floor(Number(range.start));
          const end = Math.floor(Number(range.end));
          const color = colorStringToRgbInt(range.color);
          if (!Number.isFinite(start) || !Number.isFinite(end) || start <= 0 || end < start || color == null) return null;
          return { start, end, color };
        })
        .filter(Boolean) as Array<{ start: number; end: number; color: number }>;

      for (const range of normalizedRanges) {
        if (cancelled) return;
        await setStructureOverpaint(
          viewer.plugin as never,
          components as never,
          Color(range.color),
          async (structure: unknown) =>
            StructureElement.Loci.fromSchema(structure as never, buildRangeSchema(range.start, range.end))
        );
      }
    };

    void applyColorMode().catch((err) => {
      if (!cancelled) {
        const message = err instanceof Error ? err.message : String(err);
        setError(`Could not apply color mode: ${message}`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [viewerReady, loadedStructureKey, colorMode, domainColorRanges]);

  return (
    <div
      data-molstar-root="true"
      className={`relative overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg-mid)] ${className}`}
    >
      <div ref={mountRef} data-molstar-canvas="true" className="w-full" style={{ height: viewerHeight }} />
      {loading ? (
        <div className="pointer-events-none absolute inset-x-3 top-3 rounded-md bg-[var(--panel)]/90 px-3 py-2 text-[11px] text-[var(--muted)]">
          Loading structure...
        </div>
      ) : null}
      {error ? (
        <div className="pointer-events-none absolute inset-x-3 bottom-3 rounded-md border border-[var(--border)] bg-[var(--panel)]/95 px-3 py-2 text-[11px] text-[var(--ink)]">
          {error}
        </div>
      ) : null}
      {!normalizedSource && !loading ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4 text-center text-[11px] text-[var(--muted)]">
          Add a UniProt or PDB identifier to view a 3D structure.
        </div>
      ) : null}
    </div>
  );
}
