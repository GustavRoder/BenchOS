import type { RegistryItem, Widget } from "../types";
import { normalizeWidgetType } from "../widgetTypes";

export function buildWidgetFromRegistry(type: string, registry: RegistryItem): Widget {
  const normalizedType = normalizeWidgetType(type);
  const meta: any = registry.metadata ?? {};
  const encodedRaw = meta.encodedProteins;
  const encodedParsed =
    typeof encodedRaw === "string"
      ? (() => {
          try {
            return JSON.parse(encodedRaw);
          } catch {
            return null;
          }
        })()
      : encodedRaw;
  const encodedProteins = Array.isArray(encodedParsed)
    ? encodedParsed
    : Array.isArray((registry as any).encodedProteins)
      ? (registry as any).encodedProteins
      : [];
  const computedTargets = Array.isArray((registry as any).targetProteins) ? (registry as any).targetProteins : [];
  const proteinPool = encodedProteins.length ? encodedProteins : computedTargets;
  const targetProtein = proteinPool.find((protein: any) => protein?.isTarget) ?? proteinPool[0];
  const proteinName = targetProtein?.name ?? meta.insert ?? registry.name;
  const sequenceAA = typeof meta.sequenceAA === "string" ? meta.sequenceAA.replace(/\s+/g, "") : "";
  const sequenceLength =
    targetProtein?.sequenceLength ?? meta.sequenceLength ?? meta.aminoAcids ?? (sequenceAA ? sequenceAA.length : undefined);
  const fallbackMw = (registry as any).totalTargetMW ?? meta.molecularWeightDa;
  const fallbackEpsilon = (registry as any).totalTargetEpsilon ?? meta.molarExtinctionCoeff;

  const keyBase = String(registry.name ?? "registry")
    .toLowerCase()
    .replace(/\s+/g, "_")
    .replace(/[^a-z0-9_]+/g, "")
    .slice(0, 64);

  switch (normalizedType) {
    case "registryLink":
      return {
        id: 0,
        type: "registryLink",
        key: `registry_${registry.id}`,
        source: { registryId: registry.id },
        measurements: { registryId: registry.id },
        outputs: {}
      };

    case "registrySnapshot":
      return {
        id: 0,
        type: "registrySnapshot",
        key: `${keyBase}_snapshot`,
        source: { registryId: registry.id },
        measurements: {
          registryId: registry.id,
          snapshotTakenAt: new Date().toISOString(),
          snapshot: {
            id: registry.id,
            name: registry.name,
            kind: registry.kind,
            description: registry.description ?? null,
            metadata: registry.metadata ?? {}
          },
          aliquotsUsed: 0
        },
        outputs: {}
      };

    case "proteinParams":
      return {
        id: 0,
        type: "proteinParams",
        key: `${keyBase}_params`,
        source: { registryId: registry.id },
        computedFrom: {
          registryId: registry.id,
          registryKind: registry.kind,
          registryName: registry.name,
          proteinName,
          tag: targetProtein?.tag ?? meta.tag,
          cleavageSite: targetProtein?.cleavageSite ?? meta.cleavageSite,
          aminoAcids: targetProtein?.sequenceLength ?? sequenceLength,
          sequenceLength: targetProtein?.sequenceLength ?? sequenceLength,
          molecularWeightDa: targetProtein?.molecularWeightDa ?? fallbackMw,
          molarExtinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon,
          extinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon,
          pI: targetProtein?.pI ?? meta.pI,
          cleavedName: meta.cleavedName,
          cleavedAminoAcids:
            targetProtein?.cleavedSequenceLength ?? meta.cleavedSequenceLength ?? meta.cleavedAminoAcids,
          cleavedSequenceLength: targetProtein?.cleavedSequenceLength ?? meta.cleavedSequenceLength,
          cleavedMolecularWeightDa: targetProtein?.cleavedMolecularWeightDa ?? meta.cleavedMolecularWeightDa,
          cleavedMolarExtinctionCoeff:
            targetProtein?.cleavedMolarExtinctionCoeff ??
            targetProtein?.cleavedExtinctionCoefficient ??
            meta.cleavedMolarExtinctionCoeff,
          cleavedExtinctionCoeff:
            targetProtein?.cleavedMolarExtinctionCoeff ??
            targetProtein?.cleavedExtinctionCoefficient ??
            meta.cleavedMolarExtinctionCoeff,
          cleavedPI: targetProtein?.cleavedPI ?? targetProtein?.cleavedPi ?? meta.cleavedPI
        },
        measurements: {
          name: proteinName,
          proteinName,
          aminoAcids: targetProtein?.sequenceLength ?? sequenceLength ?? null,
          sequenceLength: targetProtein?.sequenceLength ?? sequenceLength ?? null,
          molecularWeightDa: targetProtein?.molecularWeightDa ?? fallbackMw ?? null,
          extinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon ?? null,
          molarExtinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon ?? null,
          pI: targetProtein?.pI ?? meta.pI ?? null,
          tag: targetProtein?.tag ?? meta.tag ?? null,
          cleavageSite: targetProtein?.cleavageSite ?? meta.cleavageSite ?? null,
          cleavedName: meta.cleavedName ?? null,
          cleavedAminoAcids: targetProtein?.cleavedSequenceLength ?? meta.cleavedSequenceLength ?? meta.cleavedAminoAcids ?? null,
          cleavedSequenceLength: targetProtein?.cleavedSequenceLength ?? meta.cleavedSequenceLength ?? null,
          cleavedMolecularWeightDa: targetProtein?.cleavedMolecularWeightDa ?? meta.cleavedMolecularWeightDa ?? null,
          cleavedMolarExtinctionCoeff:
            targetProtein?.cleavedMolarExtinctionCoeff ??
            targetProtein?.cleavedExtinctionCoefficient ??
            meta.cleavedMolarExtinctionCoeff ??
            null,
          cleavedExtinctionCoeff:
            targetProtein?.cleavedMolarExtinctionCoeff ??
            targetProtein?.cleavedExtinctionCoefficient ??
            meta.cleavedMolarExtinctionCoeff ??
            null,
          cleavedPI: targetProtein?.cleavedPI ?? targetProtein?.cleavedPi ?? meta.cleavedPI ?? null
        },
        outputs: {}
      };

    case "a280Calculator":
      return {
        id: 0,
        type: "a280Calculator",
        key: `${keyBase}_a280`,
        source: { registryId: registry.id },
        computedFrom: {
          registryId: registry.id,
          registryKind: registry.kind,
          registryName: registry.name,
          proteinName,
          molecularWeightDa: targetProtein?.molecularWeightDa ?? fallbackMw,
          molarExtinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon,
          extinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon
        },
        measurements: {
          a280: null,
          dilutionFactor: 1,
          pathLength: 1,
          proteinName,
          volumeUl: (meta as any).volumeUl ?? (meta.volumeMl != null ? meta.volumeMl * 1000 : null),
          aliquotSizeUl: meta.aliquotSizeUl ?? null,
          aliquotCount: meta.aliquotCount ?? null,
          molecularWeightDa: targetProtein?.molecularWeightDa ?? fallbackMw ?? null,
          molarExtinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon ?? null,
          extinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon ?? null
        },
        outputs: { uM: null, mgMl: null, totalMg: null, totalNmol: null }
      };

    case "resultsSummary":
      return {
        id: 0,
        type: "resultsSummary",
        key: `${keyBase}_summary`,
        source: { registryId: registry.id },
        computedFrom: {
          registryId: registry.id,
          registryKind: registry.kind,
          registryName: registry.name,
          proteinName,
          molecularWeightDa: targetProtein?.molecularWeightDa ?? fallbackMw,
          molarExtinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon,
          extinctionCoeff: targetProtein?.molarExtinctionCoeff ?? fallbackEpsilon
        },
        measurements: {
          proteinName,
          concentrationMgMl: meta.concentrationMgMl ?? null,
          concentrationUm: meta.concentrationUm ?? null,
          volumeMl: meta.volumeMl ?? null,
          molecularWeightDa: targetProtein?.molecularWeightDa ?? fallbackMw ?? null,
          aliquotSizeUl: meta.aliquotSizeUl ?? null,
          aliquotCount: meta.aliquotCount ?? null
        },
        outputs: {}
      };

    default:
      return {
        id: 0,
        type: "registryLink",
        key: `registry_${registry.id}`,
        source: { registryId: registry.id },
        measurements: { registryId: registry.id },
        outputs: {}
      };
  }
}

export function buildWidgetShell(type: string, widgetId: number): Widget {
  const normalizedType = normalizeWidgetType(type);
  const base: Widget = {
    id: widgetId,
    type: normalizedType,
    key: `widget_${widgetId}`,
    source: {},
    measurements: {},
    outputs: {}
  };

  switch (normalizedType) {
    case "registryLink":
      return {
        ...base,
        key: `registry_${widgetId}`,
        measurements: { registryId: null }
      };
    case "registrySnapshot":
      return {
        ...base,
        key: `registry_${widgetId}_snapshot`,
        measurements: {
          registryId: null,
          snapshotTakenAt: new Date().toISOString(),
          snapshot: null,
          aliquotsUsed: 0
        }
      };
    case "proteinParams":
      return base;
    case "a280Calculator":
      return {
        ...base,
        measurements: {
          a280: null,
          dilutionFactor: 1,
          pathLength: 1,
          volumeUl: null,
          aliquotSizeUl: null,
          aliquotCount: null
        },
        outputs: { uM: null, mgMl: null, totalMg: null, totalNmol: null }
      };
    case "resultsSummary":
      return {
        ...base,
        measurements: {
          proteinName: null,
          concentrationMgMl: null,
          concentrationUm: null,
          volumeMl: null,
          molecularWeightDa: null,
          aliquotSizeUl: null,
          aliquotCount: null
        },
        outputs: {
          concentrationMgMl: null,
          concentrationUm: null,
          totalMg: null,
          totalNmol: null
        }
      };
    default:
      return base;
  }
}

export function buildWidgetShellWithRegistry(type: string, widgetId: number, registryId: number): Widget {
  const shell = buildWidgetShell(type, widgetId);
  return {
    ...shell,
    source: { ...(shell.source ?? {}), registryId },
    computedFrom: { ...(shell.computedFrom ?? {}), registryId }
  };
}

export function buildWidgetForInsert(
  type: string,
  widgetId: number,
  registryItems: RegistryItem[],
  registryId?: number | null
): Widget {
  const registry = registryId != null ? registryItems.find((item) => item.id === registryId) ?? null : null;
  if (registry) {
    return { ...buildWidgetFromRegistry(type, registry), id: widgetId };
  }
  if (registryId != null) {
    return buildWidgetShellWithRegistry(type, widgetId, registryId);
  }
  return buildWidgetShell(type, widgetId);
}

export function mergeWidgetWithRegistry(existing: Widget, registry: RegistryItem): Widget {
  const normalizedType = normalizeWidgetType(existing.type);
  const base = buildWidgetFromRegistry(normalizedType, registry);
  const mergedMeasurements = { ...(base.measurements ?? {}) };
  Object.entries(existing.measurements ?? {}).forEach(([key, value]) => {
    if (value != null) {
      (mergedMeasurements as Record<string, unknown>)[key] = value;
    }
  });
  return {
    ...base,
    id: existing.id,
    type: normalizedType,
    measurements: mergedMeasurements,
    outputs: base.outputs ?? {}
  };
}
