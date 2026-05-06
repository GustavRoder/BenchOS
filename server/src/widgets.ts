import { z } from "zod";
import {
  buildExpressionEnv,
  computeA280,
  computeCalculatedValue,
  computeResultsSummary,
  resolveWidgetMeasurements
} from "./shared/widgetComputations.js";
export { widgetTypes } from "./shared/widgetTypes.js";

// =============================================================================
// Types + Schemas
// =============================================================================

export const widgetSourceSchema = z.object({
  registryId: z.number().int().positive(),
  protein: z.string().optional(),
  proteinIndex: z.number().int().nonnegative().optional(),
  useCleaved: z.boolean().optional().default(false),
  additionalSources: z
    .array(
      z.object({
        registryId: z.number().int().positive(),
        alias: z.string().min(1),
        protein: z.string().optional(),
        proteinIndex: z.number().int().nonnegative().optional(),
        useCleaved: z.boolean().optional()
      })
    )
    .optional()
});

export type WidgetSource = z.infer<typeof widgetSourceSchema>;

type JsonValue = string | number | boolean | null | { [key: string]: JsonValue } | JsonValue[];
const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() =>
  z.union([z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(jsonValueSchema)])
);

export const widgetInputSchema = z.object({
  id: z.number().int().nonnegative().optional(),
  key: z.string().min(1).optional(),
  type: z.string().min(1),
  source: widgetSourceSchema.optional(),
  measurements: z.record(jsonValueSchema).optional().default({}),
  createdRegistryId: z.number().int().positive().optional(),
  createdAt: z.string().optional()
});

export type WidgetInput = z.infer<typeof widgetInputSchema>;

export const widgetSchema = widgetInputSchema.extend({
  outputs: z.record(jsonValueSchema).default({}),
  computedAt: z.string().optional(),
  computedFrom: z.record(jsonValueSchema).optional()
});

export type Widget = z.infer<typeof widgetSchema>;

export const widgetComputeRequestSchema = widgetInputSchema;

export type WidgetComputeRequest = z.infer<typeof widgetComputeRequestSchema>;


// =============================================================================
// Computation
// =============================================================================

export class WidgetComputationError extends Error {
  status: number;
  details: Record<string, unknown>;

  constructor(message: string, details: Record<string, unknown>, status = 422) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

type DbLike = {
  get<T = any>(sql: string, ...params: any[]): Promise<T | undefined>;
};

export type WidgetComputationContext = {
  // widgets computed so far (in input order). Used for calculated fields.
  widgets: Widget[];
};

const WIDGET_TYPE_ALIASES: Record<string, string> = {
  proteinMetadata: "proteinParams",
  proteinParameters: "proteinParams",
  proteinPrepSummary: "resultsSummary"
};

function normalizeWidgetType(type: string) {
  return WIDGET_TYPE_ALIASES[type] ?? type;
}

function asNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const num = Number(value);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

function pickMeasurementNumber(widget: WidgetInput, key: string, defaultValue?: number): number {
  const raw = widget.measurements?.[key];
  const parsed = asNumber(raw);
  if (parsed != null) return parsed;
  if (defaultValue != null) return defaultValue;
  throw new WidgetComputationError(`Missing measurement: ${key}`, { field: key, widgetType: widget.type });
}

function pickMeasurementString(widget: WidgetInput, key: string, defaultValue?: string): string {
  const raw = widget.measurements?.[key];
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (trimmed) return trimmed;
  }
  if (defaultValue != null) return defaultValue;
  throw new WidgetComputationError(`Missing measurement: ${key}`, { field: key, widgetType: widget.type });
}

async function fetchRegistryItem(db: DbLike, registryId: number) {
  const row = await db.get<any>(
    "SELECT id, name, kind, description, metadata_json FROM registry_items WHERE id = ?",
    registryId
  );
  if (!row) {
    throw new WidgetComputationError("Registry item not found", { registryId }, 404);
  }
  const meta = row.metadata_json ? safeParseJson(row.metadata_json) : {};
  return { ...row, metadata: meta ?? {} };
}

function safeParseJson(value: string) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function selectEncodedProtein(meta: any, source: WidgetSource) {
  const proteins: any[] = Array.isArray(meta?.encodedProteins) ? meta.encodedProteins : [];
  if (proteins.length === 0) return null;

  if (source.proteinIndex != null) {
    const byIndexField = proteins.find((p) => Number(p?.index) === source.proteinIndex);
    if (byIndexField) return byIndexField;
    const byArrayIndex = proteins[source.proteinIndex];
    if (byArrayIndex) return byArrayIndex;
  }

  if (source.protein) {
    const needle = source.protein.trim().toLowerCase();
    const byName = proteins.find((p) => String(p?.name ?? "").trim().toLowerCase() === needle);
    if (byName) return byName;
  }

  if (proteins.length === 1) return proteins[0];
  const target = proteins.find((p) => p?.isTarget === true);
  return target ?? proteins[0];
}

async function resolveWidgetSourceFields(db: DbLike, source: WidgetSource) {
  const row = await fetchRegistryItem(db, source.registryId);
  const meta = row.metadata ?? {};

  const resolved: Record<string, any> = {
    registryId: row.id,
    registryName: row.name,
    registryKind: row.kind
  };

  if (row.kind === "Plasmid") {
    const protein = selectEncodedProtein(meta, source);
    if (protein) {
      const useCleaved = Boolean(source.useCleaved);
      const mw =
        useCleaved && protein.cleavedMolecularWeightDa != null
          ? protein.cleavedMolecularWeightDa
          : protein.molecularWeightDa ?? null;
      const eps =
        useCleaved && protein.cleavedMolarExtinctionCoeff != null
          ? protein.cleavedMolarExtinctionCoeff
          : protein.molarExtinctionCoeff ?? null;

      resolved.proteinName = protein.name ?? null;
      resolved.tag = protein.tag ?? null;
      resolved.tagLocation = protein.tagLocation ?? null;
      resolved.cleavageSite = protein.cleavageSite ?? null;

      // Aliases for frontend/backwards-compatibility
      resolved.sequenceLength = protein.sequenceLength ?? null;
      resolved.aminoAcids = protein.sequenceLength ?? null;

      resolved.molecularWeightDa = mw;
      resolved.molarExtinctionCoeff = eps;
      resolved.extinctionCoeff = eps;

      // Cleaved parameters (if present in metadata)
      resolved.cleavedMolecularWeightDa = protein.cleavedMolecularWeightDa ?? null;
      resolved.cleavedMolarExtinctionCoeff = protein.cleavedMolarExtinctionCoeff ?? null;
      resolved.cleavedExtinctionCoeff = protein.cleavedMolarExtinctionCoeff ?? null;
    } else {
      resolved.molecularWeightDa = meta.molecularWeightDa ?? null;
      resolved.molarExtinctionCoeff = meta.molarExtinctionCoeff ?? null;
      resolved.extinctionCoeff = meta.molarExtinctionCoeff ?? null;
    }
  } else {
    resolved.molecularWeightDa = meta.molecularWeightDa ?? null;
    resolved.molarExtinctionCoeff = meta.molarExtinctionCoeff ?? null;
    resolved.extinctionCoeff = meta.molarExtinctionCoeff ?? null;
    resolved.concentrationUm = meta.concentrationUm ?? null;
    resolved.concentrationMgMl = meta.concentrationMgMl ?? null;
    resolved.name = row.name;
    resolved.proteinName = row.name;
  }

  return resolved;
}

function round(value: number, precision: number) {
  const factor = Math.pow(10, precision);
  return Math.round(value * factor) / factor;
}

function bufferVolumeSafe(value: number) {
  if (!Number.isFinite(value)) return 0;
  return value < 0 ? 0 : value;
}

export async function computeWidget(
  db: DbLike,
  widget: WidgetInput,
  nowIso?: string,
  context?: WidgetComputationContext
): Promise<Widget> {
  const computedAt = nowIso ?? new Date().toISOString();
  const rawMeasurements = widget.measurements ?? {};
  const contextWidgets = (context?.widgets ?? []).map((item, index) => ({
    ...item,
    id: item.id ?? index
  }));
  const resolvedMeasurements = resolveWidgetMeasurements(rawMeasurements, contextWidgets);
  const normalizedType = normalizeWidgetType(widget.type);
  const base: Widget = {
    id: widget.id ?? 0,
    key: widget.key,
    type: normalizedType,
    source: widget.source,
    measurements: rawMeasurements,
    outputs: {},
    computedAt,
    computedFrom: {},
    createdRegistryId: widget.createdRegistryId,
    createdAt: widget.createdAt
  };

  if (normalizedType === "formField") {
    const inputType = String((rawMeasurements as any)?.inputType ?? "text");
    const rawValue = (resolvedMeasurements as any)?.value;
    const defaultValue = (resolvedMeasurements as any)?.defaultValue;

    const isEmpty = (v: unknown) =>
      v === undefined ||
      v === null ||
      (typeof v === "string" && v.trim() === "");

    const effectiveValue = isEmpty(rawValue) ? (defaultValue ?? null) : rawValue;

    // Default: mirror effectiveValue into outputs.value for easy downstream use.
    base.outputs = { value: effectiveValue == null ? null : effectiveValue };
    base.computedFrom = {};

    if (inputType === "registry") {
      const registryId = asNumber(effectiveValue);
      if (registryId && registryId > 0) {
        const item = await fetchRegistryItem(db, registryId);
        base.outputs = {
          value: item.name,
          registryId: item.id,
          registryName: item.name,
          registryKind: item.kind
        };
        base.computedFrom = {
          registryId: item.id,
          registryName: item.name,
          registryKind: item.kind
        };
      } else {
        base.outputs = { value: null };
      }
    }

    return base;
  }

  if (normalizedType === "calculatedField") {
    const exprRaw = String((rawMeasurements as any)?.expression ?? "").trim();
    if (!exprRaw) {
      base.outputs = { value: null };
      return base;
    }
    const env = buildExpressionEnv(contextWidgets);
    const value = computeCalculatedValue(exprRaw, env, (rawMeasurements as any)?.precision);
    base.outputs = { value: value == null ? null : value };
    return base;
  }

  if (normalizedType === "registryLink") {
    const registryIdRaw = asNumber((resolvedMeasurements as any)?.registryId ?? widget.source?.registryId);
    if (registryIdRaw == null || registryIdRaw <= 0) {
      throw new WidgetComputationError("Missing measurement: registryId", { field: "registryId", widgetType: widget.type });
    }
    const registryId = Math.round(registryIdRaw);

    const overrideKind = typeof (rawMeasurements as any)?.registryKind === "string" ? String((rawMeasurements as any).registryKind).trim() : "";
    const overrideName = typeof (rawMeasurements as any)?.registryName === "string" ? String((rawMeasurements as any).registryName).trim() : "";

    let item: any | null = null;
    if (!overrideKind || !overrideName) {
      item = await fetchRegistryItem(db, registryId);
    }

    const registryKind = overrideKind || item?.kind || "Registry";
    const registryName = overrideName || item?.name || "";

    base.outputs = { registryId, registryKind, registryName };
    base.computedFrom = { registryId, registryKind, registryName };
    return base;
  }

  if (normalizedType === "proteinParams") {
    const name = (() => {
      const n = (resolvedMeasurements as any)?.name;
      if (typeof n === "string" && n.trim()) return n.trim();
      const pn = (resolvedMeasurements as any)?.proteinName;
      if (typeof pn === "string" && pn.trim()) return pn.trim();
      return null;
    })();

    const mw = asNumber((resolvedMeasurements as any)?.molecularWeightDa);
    const epsilon = asNumber(
      (resolvedMeasurements as any)?.extinctionCoeff ?? (resolvedMeasurements as any)?.molarExtinctionCoeff
    );

    if (mw != null && mw <= 0) {
      throw new WidgetComputationError("Invalid molecular weight", {
        field: "molecularWeightDa",
        widgetType: normalizedType
      });
    }
    if (epsilon != null && epsilon < 0) {
      throw new WidgetComputationError("Invalid extinction coefficient", {
        field: "extinctionCoeff",
        widgetType: normalizedType
      });
    }

    const aminoAcids = asNumber(
      (resolvedMeasurements as any)?.aminoAcids ?? (resolvedMeasurements as any)?.sequenceLength
    );
    if (aminoAcids != null && aminoAcids <= 0) {
      throw new WidgetComputationError("Invalid aminoAcids", { field: "aminoAcids", widgetType: normalizedType });
    }

    const pI = asNumber((resolvedMeasurements as any)?.pI);
    if (pI != null && (pI < 0 || pI > 14)) {
      throw new WidgetComputationError("Invalid pI", { field: "pI", widgetType: normalizedType });
    }

    const tag =
      typeof (resolvedMeasurements as any)?.tag === "string" ? String((resolvedMeasurements as any).tag).trim() : "";
    const tagLocation =
      typeof (resolvedMeasurements as any)?.tagLocation === "string"
        ? String((resolvedMeasurements as any).tagLocation).trim()
        : "";
    const cleavageSite =
      typeof (resolvedMeasurements as any)?.cleavageSite === "string"
        ? String((resolvedMeasurements as any).cleavageSite).trim()
        : "";

    const out: Record<string, any> = {
      abs01Percent: null,
      mgPerMlPerAU: null
    };

    if (mw != null && epsilon != null && mw > 0) {
      const abs01Percent = (epsilon / mw) * 10;
      const mgPerMlPerAU = epsilon > 0 ? mw / epsilon : null;
      out.abs01Percent = round(abs01Percent, 3);
      out.mgPerMlPerAU = mgPerMlPerAU == null ? null : round(mgPerMlPerAU, 3);
    }

    // Cleaved protein (optional)
    const cleavedMw = asNumber((resolvedMeasurements as any)?.cleavedMolecularWeightDa);
    const cleavedEps = asNumber(
      (resolvedMeasurements as any)?.cleavedExtinctionCoeff ??
        (resolvedMeasurements as any)?.cleavedMolarExtinctionCoeff
    );

    if (cleavedMw != null && cleavedMw <= 0) {
      throw new WidgetComputationError("Invalid cleavedMolecularWeightDa", {
        field: "cleavedMolecularWeightDa",
        widgetType: normalizedType
      });
    }
    if (cleavedEps != null && cleavedEps < 0) {
      throw new WidgetComputationError("Invalid cleavedExtinctionCoeff", {
        field: "cleavedExtinctionCoeff",
        widgetType: normalizedType
      });
    }

    if (cleavedMw != null && cleavedEps != null && cleavedMw > 0) {
      const cleavedAbs01Percent = (cleavedEps / cleavedMw) * 10;
      const cleavedMgPerMlPerAU = cleavedEps > 0 ? cleavedMw / cleavedEps : null;
      out.cleavedAbs01Percent = round(cleavedAbs01Percent, 3);
      out.cleavedMgPerMlPerAU = cleavedMgPerMlPerAU == null ? null : round(cleavedMgPerMlPerAU, 3);
    } else {
      out.cleavedAbs01Percent = null;
      out.cleavedMgPerMlPerAU = null;
    }

    base.outputs = out;

    const computedFrom: Record<string, any> = {
      ...(name ? { name } : {}),
      ...(mw != null ? { molecularWeightDa: mw } : {}),
      ...(epsilon != null ? { extinctionCoeff: epsilon } : {})
    };
    if (aminoAcids != null) computedFrom.aminoAcids = aminoAcids;
    if (pI != null) computedFrom.pI = pI;
    if (tag) computedFrom.tag = tag;
    if (tagLocation) computedFrom.tagLocation = tagLocation;
    if (cleavageSite) computedFrom.cleavageSite = cleavageSite;

    const cleavedName =
      typeof (resolvedMeasurements as any)?.cleavedName === "string"
        ? String((resolvedMeasurements as any).cleavedName).trim()
        : "";
    const cleavedAminoAcids = asNumber((resolvedMeasurements as any)?.cleavedAminoAcids);
    const cleavedPI = asNumber((resolvedMeasurements as any)?.cleavedPI);

    if (cleavedName) computedFrom.cleavedName = cleavedName;
    if (cleavedAminoAcids != null) computedFrom.cleavedAminoAcids = cleavedAminoAcids;
    if (cleavedMw != null) computedFrom.cleavedMolecularWeightDa = cleavedMw;
    if (cleavedEps != null) computedFrom.cleavedExtinctionCoeff = cleavedEps;
    if (cleavedPI != null) computedFrom.cleavedPI = cleavedPI;

    base.computedFrom = computedFrom;
    return base;
  }

  if (normalizedType === "resultsSummary" || normalizedType === "proteinPrepSummary") {
    const sourceValues = widget.source ? await resolveWidgetSourceFields(db, widget.source) : null;

    const proteinName = (() => {
      const pn = (resolvedMeasurements as any)?.proteinName;
      if (typeof pn === "string" && pn.trim()) return pn.trim();
      const n = (resolvedMeasurements as any)?.name;
      if (typeof n === "string" && n.trim()) return n.trim();
      const fromSource = String(sourceValues?.proteinName ?? sourceValues?.name ?? "").trim();
      return fromSource || null;
    })();

    const mw =
      asNumber((resolvedMeasurements as any)?.molecularWeightDa) ?? asNumber(sourceValues?.molecularWeightDa);

    const measuredUm =
      asNumber((resolvedMeasurements as any)?.concentrationUm ?? (resolvedMeasurements as any)?.uM) ??
      asNumber(sourceValues?.concentrationUm);
    const measuredMgMl =
      asNumber((resolvedMeasurements as any)?.concentrationMgMl ?? (resolvedMeasurements as any)?.mgMl) ??
      asNumber(sourceValues?.concentrationMgMl);
    const volumeMl = asNumber((resolvedMeasurements as any)?.volumeMl ?? (resolvedMeasurements as any)?.volume);

    base.outputs = computeResultsSummary({
      concentrationUm: measuredUm,
      concentrationMgMl: measuredMgMl,
      volumeMl,
      molecularWeightDa: mw
    });

    base.computedFrom = {
      ...(proteinName ? { proteinName } : {}),
      ...(mw != null ? { molecularWeightDa: mw } : {}),
      ...(widget.source
        ? {
            registryId: widget.source.registryId,
            registryName: sourceValues?.registryName ?? null,
            registryKind: sourceValues?.registryKind ?? null,
            proteinName: proteinName ?? sourceValues?.proteinName ?? null,
            tag: sourceValues?.tag ?? null,
            tagLocation: sourceValues?.tagLocation ?? null,
            cleavageSite: sourceValues?.cleavageSite ?? null,
            useCleaved: Boolean(widget.source.useCleaved)
          }
        : {})
    };

    return base;
  }

  if (normalizedType === "a280Calculator") {
    const a280 = asNumber((resolvedMeasurements as any)?.a280);
    const pathLength = asNumber((resolvedMeasurements as any)?.pathLength) ?? 1.0;
    const dilutionFactor = asNumber((resolvedMeasurements as any)?.dilutionFactor) ?? 1;

    const sourceValues = widget.source ? await resolveWidgetSourceFields(db, widget.source) : null;

    const proteinNameRaw = String(
      (resolvedMeasurements as any)?.proteinName ?? sourceValues?.proteinName ?? sourceValues?.name ?? ""
    ).trim();
    const proteinName = proteinNameRaw || null;

    // Accept both extinctionCoeff and molarExtinctionCoeff.
    const epsilon =
      asNumber((resolvedMeasurements as any)?.molarExtinctionCoeff ?? (resolvedMeasurements as any)?.extinctionCoeff) ??
      asNumber(sourceValues?.molarExtinctionCoeff ?? sourceValues?.extinctionCoeff);
    const mw =
      asNumber((resolvedMeasurements as any)?.molecularWeightDa) ?? asNumber(sourceValues?.molecularWeightDa);

    if (epsilon != null && epsilon <= 0) {
      throw new WidgetComputationError("Missing or invalid ε280", {
        field: "molarExtinctionCoeff",
        registryId: widget.source?.registryId,
        widgetType: normalizedType
      });
    }
    if (mw != null && mw <= 0) {
      throw new WidgetComputationError("Missing or invalid molecular weight", {
        field: "molecularWeightDa",
        registryId: widget.source?.registryId,
        widgetType: normalizedType
      });
    }

    const computed = computeA280({
      a280,
      dilutionFactor,
      pathLength,
      epsilon,
      molecularWeightDa: mw
    });

    // Echo protein params to outputs for frontend/backwards-compatibility.
    base.outputs = {
      mgMl: computed.mgMl,
      uM: computed.uM,
      ...(epsilon != null ? { molarExtinctionCoeff: epsilon, extinctionCoeff: epsilon } : {}),
      ...(mw != null ? { molecularWeightDa: mw } : {}),
      ...(proteinName ? { proteinName } : {})
    };

    base.computedFrom = {
      ...(epsilon != null ? { molarExtinctionCoeff: epsilon, extinctionCoeff: epsilon } : {}),
      ...(mw != null ? { molecularWeightDa: mw } : {}),
      ...(proteinName ? { proteinName } : {}),
      ...(widget.source
        ? {
            registryId: widget.source.registryId,
            registryName: sourceValues?.registryName ?? null,
            registryKind: sourceValues?.registryKind ?? null,
            useCleaved: Boolean(widget.source.useCleaved)
          }
        : {})
    };

    return base;
  }

  if (normalizedType === "dilutionCalculator") {
    const source = widget.source ?? null;
    const sourceValues = source ? await resolveWidgetSourceFields(db, source) : null;

    const targetConcentration = asNumber((resolvedMeasurements as any)?.targetConcentration);
    const finalVolume = asNumber((resolvedMeasurements as any)?.finalVolume);

    const stockConc = asNumber(sourceValues?.concentrationUm);

    if (stockConc != null && stockConc <= 0) {
      throw new WidgetComputationError("Missing or invalid stock concentration (µM)", {
        field: "concentrationUm",
        registryId: source?.registryId,
        widgetType: normalizedType
      });
    }

    if (
      targetConcentration == null ||
      finalVolume == null ||
      stockConc == null ||
      stockConc <= 0
    ) {
      base.outputs = {
        stockVolume: null,
        bufferVolume: null
      };
      base.computedFrom = {
        ...(stockConc != null ? { stockConcentrationUm: stockConc } : {}),
        ...(source
          ? {
              registryId: source.registryId,
              registryName: sourceValues?.registryName ?? null,
              registryKind: sourceValues?.registryKind ?? null
            }
          : {})
      };
      return base;
    }

    const stockVolume = (targetConcentration * finalVolume) / stockConc;
    const bufferVolume = finalVolume - stockVolume;

    base.outputs = {
      stockVolume: round(stockVolume, 2),
      bufferVolume: round(bufferVolumeSafe(bufferVolume), 2)
    };
    base.computedFrom = {
      stockConcentrationUm: stockConc,
      registryId: source?.registryId ?? null,
      registryName: sourceValues?.registryName ?? null,
      registryKind: sourceValues?.registryKind ?? null
    };
    return base;
  }

  if (normalizedType === "yieldCalculator") {
    const concentrationMgMl = asNumber(
      (resolvedMeasurements as any)?.concentrationMgMl ?? (resolvedMeasurements as any)?.mgMl
    );
    const volumeMl = asNumber((resolvedMeasurements as any)?.volumeMl ?? (resolvedMeasurements as any)?.volume);

    const totalMg = concentrationMgMl != null && volumeMl != null ? concentrationMgMl * volumeMl : null;

    const sourceValues = widget.source ? await resolveWidgetSourceFields(db, widget.source) : null;
    const mw =
      asNumber((resolvedMeasurements as any)?.molecularWeightDa) ?? asNumber(sourceValues?.molecularWeightDa);

    const totalNmol = totalMg != null && mw != null && mw > 0 ? (totalMg * 1e6) / mw : null;
    const totalPmol = totalNmol != null ? totalNmol * 1e3 : null;

    base.outputs = {
      totalMg: totalMg == null ? null : round(totalMg, 2),
      totalNmol: totalNmol == null ? null : round(totalNmol, 1),
      totalPmol: totalPmol == null ? null : Math.round(totalPmol)
    };

    base.computedFrom = {
      ...(mw != null ? { molecularWeightDa: mw } : {}),
      ...(widget.source
        ? {
            registryId: widget.source.registryId,
            registryName: sourceValues?.registryName ?? null,
            registryKind: sourceValues?.registryKind ?? null
          }
        : {})
    };

    return base;
  }

  // UI-only or custom widgets are persisted as-is even if they don't require server computation.
  base.outputs = {};
  base.computedFrom = {};
  return base;
}

export async function computeWidgets(db: DbLike, widgets: WidgetInput[]) {
  const now = new Date().toISOString();
  const withIds = widgets.map((widget, i) => ({
    ...widget,
    id: widget.id ?? i,
    type: normalizeWidgetType(widget.type)
  }));

  // First pass: compute everything except calculatedField.
  const results: Widget[] = [];
  for (const widget of withIds) {
    if (widget.type === "calculatedField") {
      results.push({
        id: widget.id ?? 0,
        key: widget.key,
        type: widget.type,
        source: widget.source,
        measurements: widget.measurements ?? {},
        outputs: { value: null },
        computedAt: now,
        computedFrom: {},
        createdRegistryId: widget.createdRegistryId,
        createdAt: widget.createdAt
      });
      continue;
    }
    results.push(await computeWidget(db, widget, now, { widgets: results }));
  }

  // Second pass: iteratively compute calculated fields (supports chains).
  for (let iter = 0; iter < 5; iter += 1) {
    let changed = false;
    for (let i = 0; i < withIds.length; i += 1) {
      const widget = withIds[i];
      if (widget.type !== "calculatedField") continue;
      const previous = results[i];
      const computed = await computeWidget(db, widget, now, { widgets: results });
      const prevValue = (previous?.outputs as any)?.value;
      const nextValue = (computed.outputs as any)?.value;
      if (prevValue !== nextValue) {
        changed = true;
      }
      results[i] = computed;
    }
    if (!changed) break;
  }

  return results;
}

// =============================================================================
// Rendering helpers
// =============================================================================

export function renderWidgetStaticHtml(widget: Widget) {
  const title = widget.type;
  const rows: string[] = [];
  const from = widget.computedFrom ?? {};

  const renderRow = (label: string, value: unknown) => {
    if (value == null || value === "") return;
    rows.push(
      `<tr><td class=\"widget-label\">${escapeHtml(label)}</td><td>${escapeHtml(String(value))}</td></tr>`
    );
  };

  renderRow("Source", from.registryName ? `${from.registryName}` : widget.source?.registryId ?? "");

  Object.entries(widget.measurements ?? {}).forEach(([key, value]) => {
    renderRow(key, value);
  });

  Object.entries(widget.outputs ?? {}).forEach(([key, value]) => {
    renderRow(key, value);
  });

  return `
  <div class=\"labbook-widget\" data-widget-rendered=\"${widget.id}\">
    <div class=\"labbook-widget-title\">${escapeHtml(title)}</div>
    <table class=\"labbook-widget-table\">${rows.join("")}</table>
  </div>`;
}

export function injectWidgetsIntoHtml(contentHtml: string, widgets: Widget[]) {
  let html = contentHtml;

  html = html.replace(/<div\s+[^>]*data-widget=\"(\d+)\"[^>]*>\s*<\/div>/g, (_m, idStr) => {
    const id = Number(idStr);
    const widget = widgets.find((w) => w.id === id);
    if (!widget) return "";
    return renderWidgetStaticHtml(widget);
  });
  html = html.replace(/<div\s+[^>]*data-widget='(\d+)'[^>]*>\s*<\/div>/g, (_m, idStr) => {
    const id = Number(idStr);
    const widget = widgets.find((w) => w.id === id);
    if (!widget) return "";
    return renderWidgetStaticHtml(widget);
  });

  html = html.replace(/\{\{\s*widget:(\d+)\s*\}\}/g, (_m, idStr) => {
    const id = Number(idStr);
    const widget = widgets.find((w) => w.id === id);
    if (!widget) return "";
    return renderWidgetStaticHtml(widget);
  });

  return html;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>\"]/g, (char) => {
    switch (char) {
      case "&":
        return "&amp;";
      case "<":
        return "&lt;";
      case ">":
        return "&gt;";
      case "\"":
        return "&quot;";
      default:
        return char;
    }
  });
}
