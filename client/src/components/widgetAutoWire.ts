import type { Widget } from "../types";
import { normalizeWidgetType } from "../widgetTypes";
import { asNumber, computeA280, resolveWidgetMeasurements } from "../../../server/src/shared/widgetComputations";

type AutoWireRule = {
  target: string;
  sources: string[];
  override?: boolean;
};

const AUTO_WIRE_RULES: Record<string, AutoWireRule[]> = {
  a280Calculator: [
    { target: "molarExtinctionCoeff", sources: ["molarExtinctionCoeff", "extinctionCoeff", "epsilon"], override: true },
    { target: "molecularWeightDa", sources: ["molecularWeightDa", "mw", "molecularWeight"], override: true }
  ],
  resultsSummary: [
    { target: "proteinName", sources: ["proteinName", "name"] },
    { target: "concentrationMgMl", sources: ["mgMl", "concentrationMgMl"] },
    { target: "concentrationUm", sources: ["uM", "concentrationUm"] },
    { target: "volumeMl", sources: ["volumeMl", "volume"] },
    { target: "molecularWeightDa", sources: ["molecularWeightDa", "mw"] },
    { target: "aliquotSizeUl", sources: ["aliquotSizeUl", "aliquotSize"] },
    { target: "aliquotCount", sources: ["aliquotCount"] }
  ]
};

const IMPLIED_SOURCE_FIELDS: Record<string, string[]> = {
  a280Calculator: ["uM", "mgMl"]
};

function isEmpty(value: unknown) {
  return value == null || (typeof value === "string" && value.trim() === "");
}

function hydrateWidgetOutputs(widgets: Widget[]) {
  const hydrated: Widget[] = [];

  widgets.forEach((widget) => {
    const normalizedType = normalizeWidgetType(widget.type);
    const rawMeasurements = widget.measurements ?? {};
    const resolved = resolveWidgetMeasurements(rawMeasurements, hydrated);
    let outputs = widget.outputs ?? {};

    if (normalizedType === "a280Calculator") {
      const rawEpsilon = (rawMeasurements as any)?.molarExtinctionCoeff ?? (rawMeasurements as any)?.extinctionCoeff;
      const rawMw = (rawMeasurements as any)?.molecularWeightDa;
      const epsilon = rawEpsilon != null && rawEpsilon !== ""
        ? asNumber((resolved as any)?.molarExtinctionCoeff ?? (resolved as any)?.extinctionCoeff)
        : asNumber(
            (outputs as any)?.molarExtinctionCoeff ??
              (outputs as any)?.extinctionCoeff ??
              (widget.computedFrom as any)?.molarExtinctionCoeff ??
              (widget.computedFrom as any)?.extinctionCoeff
          );
      const mw = rawMw != null && rawMw !== ""
        ? asNumber((resolved as any)?.molecularWeightDa)
        : asNumber((outputs as any)?.molecularWeightDa ?? (widget.computedFrom as any)?.molecularWeightDa);

      const computed = computeA280({
        a280: (resolved as any)?.a280,
        dilutionFactor: (resolved as any)?.dilutionFactor,
        pathLength: (resolved as any)?.pathLength,
        epsilon,
        molecularWeightDa: mw
      });

      outputs = { ...(outputs ?? {}), uM: computed.uM, mgMl: computed.mgMl };
    }

    hydrated.push({ ...widget, outputs });
  });

  return hydrated;
}

function findKey(
  record: Record<string, unknown> | null | undefined,
  candidate: string
) {
  if (!record) return null;
  if (Object.prototype.hasOwnProperty.call(record, candidate)) return candidate;
  const lowered = candidate.toLowerCase();
  const match = Object.keys(record).find((key) => key.toLowerCase() === lowered);
  return match ?? null;
}

function findSourceField(widgets: Widget[], candidates: string[]) {
  for (let i = widgets.length - 1; i >= 0; i -= 1) {
    const widget = widgets[i];
    const normalizedType = normalizeWidgetType(widget.type);
    const outputs = widget.outputs ?? {};
    const measurements = widget.measurements ?? {};
    for (const candidate of candidates) {
      const outKey = findKey(outputs, candidate);
      if (outKey) return { widgetId: widget.id, field: outKey };
      const mKey = findKey(measurements, candidate);
      if (mKey) return { widgetId: widget.id, field: mKey };
      const implied = IMPLIED_SOURCE_FIELDS[normalizedType] ?? [];
      const matchesImplied = implied.some((field) => field.toLowerCase() === candidate.toLowerCase());
      if (matchesImplied) return { widgetId: widget.id, field: candidate };
    }
  }
  return null;
}

function getWidgetRegistryId(widget: Widget) {
  const sourceId = (widget.source as any)?.registryId;
  if (Number.isFinite(sourceId)) return Number(sourceId);
  const fromId = (widget.computedFrom as any)?.registryId;
  if (Number.isFinite(fromId)) return Number(fromId);
  return null;
}

export function autoWireWidget(widget: Widget, contextWidgets: Widget[]) {
  const normalizedType = normalizeWidgetType(widget.type);
  const rules = AUTO_WIRE_RULES[normalizedType];
  if (!rules || rules.length === 0) return widget;

  const hydratedSources = hydrateWidgetOutputs(contextWidgets);
  const widgetRegistryId = getWidgetRegistryId(widget);
  const eligibleSources =
    widgetRegistryId != null
      ? hydratedSources.filter((candidate) => getWidgetRegistryId(candidate) === widgetRegistryId)
      : hydratedSources;

  const nextMeasurements: Record<string, unknown> = { ...(widget.measurements ?? {}) };
  let changed = false;

  rules.forEach((rule) => {
    const current = nextMeasurements[rule.target];
    const hasValue = !isEmpty(current);
    const isLinked = typeof current === "string" && current.trim().startsWith("{{");
    const shouldSet = !hasValue || (rule.override && !isLinked);
    if (!shouldSet) return;
    const sourcePool = eligibleSources;
    if (sourcePool.length === 0) return;
    const source = findSourceField(sourcePool, rule.sources);
    if (!source) return;
    nextMeasurements[rule.target] = `{{w${source.widgetId}.${source.field}}}`;
    changed = true;
  });

  if (!changed) return widget;
  return { ...widget, measurements: nextMeasurements };
}
