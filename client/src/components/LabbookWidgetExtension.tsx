import React from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import { NodeViewWrapper, ReactNodeViewRenderer } from "@tiptap/react";
import { Plugin, PluginKey, TextSelection } from "prosemirror-state";
import { SeqViz } from "seqviz";
import { fetchRegistryAttachmentSeqviz, fetchRegistryAttachments, type SeqVizPayload } from "../api";
import type { Attachment, Widget, RegistryItem } from "../types";
import { decodeWidget, encodeWidget } from "../widgets";
import { normalizeWidgetType } from "../widgetTypes";
import { validateWidget } from "../widgetValidation";
import { computeAbs01Percent } from "./widgetMath";
import {
  asNumber,
  buildExpressionEnv,
  computeA280,
  computeCalculatedValue,
  computeResultsSummary,
  parseWidgetReference,
  resolveWidgetMeasurements,
  resolveWidgetReferenceValue,
  round
} from "../../../server/src/shared/widgetComputations";

export type WidgetRegistryPrefill = {
  proteinName?: string;
  concentrationMgMl?: number | null;
  concentrationUm?: number | null;
  volumeMl?: number | null;
  molecularWeightDa?: number | null;
  aliquotSizeUl?: number | null;
  aliquotCount?: number | null;
};

declare global {
  interface Window {
    __labbookRegistryItems?: RegistryItem[];
  }
}

const plasmidMapCache = new Map<number, SeqVizPayload | null>();
const plasmidMapExtPattern = /\.(gb|gbk|genbank|ape|dna)$/i;

const normalizeRegistryKind = (kind: string) => kind.trim().toLowerCase().replace(/\s+/g, " ");
const isPlasmidKind = (kind: string) => normalizeRegistryKind(kind) === "plasmid";
const isProteinPrepKind = (kind: string) => {
  const normalized = normalizeRegistryKind(kind);
  return normalized === "protein preparation" || normalized === "protein prep";
};

function pickPlasmidMapAttachment(attachments: Attachment[]) {
  return attachments.find((attachment) => plasmidMapExtPattern.test(attachment.fileName)) ?? null;
}

function summarizeRegistryMetadata(kind: string, metadata: Record<string, unknown> | null | undefined) {
  const source = metadata && typeof metadata === "object" ? metadata : {};
  const rows: Array<{ label: string; value: string }> = [];
  const normalizedKind = normalizeRegistryKind(kind);
  const push = (label: string, raw: unknown) => {
    if (raw == null) return;
    if (typeof raw === "string") {
      const trimmed = raw.trim();
      if (!trimmed) return;
      rows.push({ label, value: trimmed });
      return;
    }
    if (typeof raw === "number") {
      if (!Number.isFinite(raw)) return;
      rows.push({ label, value: String(raw) });
      return;
    }
    if (typeof raw === "boolean") {
      rows.push({ label, value: raw ? "Yes" : "No" });
      return;
    }
    if (Array.isArray(raw)) {
      const compact = raw
        .map((item) => (typeof item === "string" || typeof item === "number" ? String(item).trim() : ""))
        .filter(Boolean)
        .slice(0, 4);
      if (compact.length > 0) {
        rows.push({ label, value: compact.join(", ") });
      }
      return;
    }
  };

  if (normalizedKind === "plasmid") {
    push("Plasmid ID", source.plasmidId);
    push("Insert", source.insert);
    push("Backbone", source.backbone);
    push("Resistance", source.resistance);
    push("Status", source.status);
    push("Location", source.location);
    return rows;
  }

  if (isProteinPrepKind(normalizedKind)) {
    push("Protein", source.proteinName);
    push("Aliquot label", source.aliquotLabel);
    push("Concentration (mg/mL)", source.concentrationMgMl);
    push("Concentration (uM)", source.concentrationUm);
    push("Aliquot size (uL)", source.aliquotSizeUl);
    push("# Aliquots", source.aliquotCount);
    push("Total volume (mL)", source.volumeMl);
    push("Total amount (mg)", source.totalMg);
    push("Total amount (nmol)", source.totalNmol);
    push("Storage buffer", source.storageBuffer);
    push("Prepped on", source.preppedOn);
    push("Prepped by", source.preppedBy);
    push("Location", source.location);
    return rows;
  }

  const keys = Object.keys(source);
  keys.forEach((key) => {
    if (rows.length >= 12) return;
    const label = key
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/[_-]+/g, " ")
      .trim();
    push(label ? label.charAt(0).toUpperCase() + label.slice(1) : key, (source as Record<string, unknown>)[key]);
  });
  return rows;
}

function recomputeWidgetOutputs(widgets: Widget[]) {
  const ordered = [...widgets];
  const results: Widget[] = [];

  const isEmpty = (value: unknown) =>
    value == null || (typeof value === "string" && value.trim() === "");

  for (const widget of ordered) {
    const normalizedType = normalizeWidgetType(widget.type);
    const rawMeasurements = widget.measurements ?? {};
    const resolved = resolveWidgetMeasurements(rawMeasurements, results);
    let outputs = widget.outputs ?? {};

    if (normalizedType === "formField") {
      const inputType = String((rawMeasurements as any)?.inputType ?? "text").trim();
      const rawValue = (resolved as any)?.value;
      const defaultValue = (resolved as any)?.defaultValue;
      const effectiveValue = isEmpty(rawValue) ? (defaultValue ?? null) : rawValue;

      if (inputType === "registry") {
        const registryId = asNumber(effectiveValue);
        const all = window.__labbookRegistryItems ?? [];
        const item = registryId != null ? all.find((it) => it.id === registryId) ?? null : null;
        if (registryId && registryId > 0) {
          outputs = {
            value: item?.name ?? (outputs as any)?.registryName ?? null,
            registryId,
            registryName: item?.name ?? (outputs as any)?.registryName ?? null,
            registryKind: item?.kind ?? (outputs as any)?.registryKind ?? null
          };
        } else {
          outputs = { value: null };
        }
      } else {
        outputs = { ...(outputs ?? {}), value: effectiveValue == null ? null : effectiveValue };
      }
    }

    if (normalizedType === "proteinParams") {
      const epsilon = asNumber((resolved as any)?.extinctionCoeff ?? (resolved as any)?.molarExtinctionCoeff);
      const mw = asNumber((resolved as any)?.molecularWeightDa);
      const abs01Raw = computeAbs01Percent(epsilon, mw);
      const abs01Percent = abs01Raw == null ? null : round(abs01Raw, 3);
      const mgPerMlPerAU =
        epsilon != null && mw != null && epsilon > 0 ? round(mw / epsilon, 3) : null;

      const cleavedEps = asNumber(
        (resolved as any)?.cleavedExtinctionCoeff ?? (resolved as any)?.cleavedMolarExtinctionCoeff
      );
      const cleavedMw = asNumber((resolved as any)?.cleavedMolecularWeightDa);
      const cleavedAbs01Raw = computeAbs01Percent(cleavedEps, cleavedMw);
      const cleavedAbs01Percent = cleavedAbs01Raw == null ? null : round(cleavedAbs01Raw, 3);
      const cleavedMgPerMlPerAU =
        cleavedEps != null && cleavedMw != null && cleavedEps > 0 ? round(cleavedMw / cleavedEps, 3) : null;

      outputs = {
        ...(outputs ?? {}),
        abs01Percent,
        mgPerMlPerAU,
        cleavedAbs01Percent,
        cleavedMgPerMlPerAU
      };
    }

    if (normalizedType === "a280Calculator") {
      const rawEpsilon =
        (rawMeasurements as any)?.molarExtinctionCoeff ?? (rawMeasurements as any)?.extinctionCoeff;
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
        : asNumber(
            (outputs as any)?.molecularWeightDa ?? (widget.computedFrom as any)?.molecularWeightDa
          );

      const proteinNameRaw =
        (rawMeasurements as any)?.proteinName ??
        (outputs as any)?.proteinName ??
        (widget.computedFrom as any)?.proteinName ??
        (widget.computedFrom as any)?.registryName;
      const proteinName = typeof proteinNameRaw === "string" ? proteinNameRaw.trim() : "";

      const computed = computeA280({
        a280: (resolved as any)?.a280,
        dilutionFactor: (resolved as any)?.dilutionFactor,
        pathLength: (resolved as any)?.pathLength,
        epsilon,
        molecularWeightDa: mw
      });
      const volumeUl = asNumber((resolved as any)?.volumeUl ?? (resolved as any)?.volume);
      const volumeMl = volumeUl != null ? volumeUl / 1000 : null;
      const summary = computeResultsSummary({
        concentrationMgMl: computed.mgMl,
        concentrationUm: computed.uM,
        volumeMl,
        molecularWeightDa: mw
      });

      outputs = {
        ...(outputs ?? {}),
        uM: computed.uM,
        mgMl: computed.mgMl,
        totalMg: summary.totalMg,
        totalNmol: summary.totalNmol,
        ...(epsilon != null ? { molarExtinctionCoeff: epsilon, extinctionCoeff: epsilon } : {}),
        ...(mw != null ? { molecularWeightDa: mw } : {}),
        ...(proteinName ? { proteinName } : {})
      };
    }

    if (normalizedType === "yieldCalculator") {
      const concentrationMgMl = asNumber((resolved as any)?.concentrationMgMl ?? (resolved as any)?.mgMl);
      const volumeMl = asNumber((resolved as any)?.volumeMl ?? (resolved as any)?.volume);
      const mw = asNumber((resolved as any)?.molecularWeightDa);
      const totalMg =
        concentrationMgMl != null && volumeMl != null ? concentrationMgMl * volumeMl : null;
      const totalNmol = totalMg != null && mw != null && mw > 0 ? (totalMg * 1e6) / mw : null;
      const totalPmol = totalNmol != null ? totalNmol * 1e3 : null;

      outputs = {
        ...(outputs ?? {}),
        totalMg: totalMg == null ? null : round(totalMg, 2),
        totalNmol: totalNmol == null ? null : round(totalNmol, 1),
        totalPmol: totalPmol == null ? null : Math.round(totalPmol)
      };
    }

    if (normalizedType === "resultsSummary" || normalizedType === "proteinPrepSummary") {
      const summary = computeResultsSummary({
        concentrationMgMl: (resolved as any)?.concentrationMgMl ?? (resolved as any)?.mgMl,
        concentrationUm: (resolved as any)?.concentrationUm ?? (resolved as any)?.uM,
        volumeMl: (resolved as any)?.volumeMl ?? (resolved as any)?.volume,
        molecularWeightDa: (resolved as any)?.molecularWeightDa
      });
      outputs = { ...(outputs ?? {}), ...summary };
    }

    if (normalizedType === "calculatedField") {
      const expr = String((rawMeasurements as any)?.expression ?? "").trim();
      const env = buildExpressionEnv(results);
      const value = computeCalculatedValue(expr, env, (rawMeasurements as any)?.precision);
      outputs = { ...(outputs ?? {}), value: value == null ? null : value };
    }

    results.push({ ...widget, outputs });
  }

  return results;
}

function collectWidgetContext(editor: any, currentPos?: number | null, currentId?: number) {
  if (!editor) return [];
  const widgets: Array<{ widget: Widget; pos: number }> = [];
  editor.state.doc.descendants((node: any, pos: number) => {
    if (node.type?.name !== "labbookWidget") return true;
    const encoded = node.attrs?.widgetJson as string | undefined;
    const decoded = encoded ? decodeWidget(encoded) : null;
    if (!decoded) return true;
    const widgetId = Number(node.attrs?.widgetId ?? decoded.id ?? pos);
    widgets.push({ widget: { ...decoded, id: widgetId }, pos });
    return true;
  });
  const filtered = widgets.filter(({ widget }) => {
    if (!Number.isFinite(widget.id)) return false;
    if (currentId != null) return widget.id !== currentId;
    return true;
  });
  filtered.sort((a, b) => a.pos - b.pos);
  return filtered.map((item) => item.widget);
}

function isLinkedValue(value: unknown) {
  return parseWidgetReference(value) != null;
}

function getDisplayValue(rawValue: unknown, resolvedValue: unknown) {
  if (isLinkedValue(rawValue)) {
    return resolvedValue ?? "";
  }
  return rawValue ?? "";
}

type ChainField = { key: string; label: string };

function getChainTargets(normalizedType: string, measurements: Record<string, unknown>): ChainField[] {
  if (normalizedType === "formField") {
    const inputType = String((measurements as any)?.inputType ?? "text").trim();
    if (inputType === "registry") return [];
    const label = String((measurements as any)?.label ?? "Value").trim();
    return [{ key: "value", label: label || "Value" }];
  }
  if (normalizedType === "a280Calculator") {
    return [
      { key: "a280", label: "A280" },
      { key: "dilutionFactor", label: "Dilution" },
      { key: "pathLength", label: "Path length" },
      { key: "volumeUl", label: "Volume (µL)" },
      { key: "aliquotSizeUl", label: "Aliquot size (µL)" },
      { key: "aliquotCount", label: "Aliquot count" },
      { key: "molarExtinctionCoeff", label: "ε280" },
      { key: "molecularWeightDa", label: "Molecular weight" }
    ];
  }
  if (normalizedType === "yieldCalculator") {
    return [
      { key: "concentrationMgMl", label: "Concentration (mg/mL)" },
      { key: "volumeMl", label: "Volume (mL)" },
      { key: "molecularWeightDa", label: "Molecular weight (Da)" }
    ];
  }
  if (normalizedType === "resultsSummary" || normalizedType === "proteinPrepSummary") {
    return [
      { key: "proteinName", label: "Protein name" },
      { key: "concentrationMgMl", label: "Concentration (mg/mL)" },
    { key: "concentrationUm", label: "Concentration (uM)" },
      { key: "volumeMl", label: "Volume (mL)" },
      { key: "molecularWeightDa", label: "Molecular weight (Da)" },
      { key: "aliquotSizeUl", label: "Aliquot size (µL)" },
      { key: "aliquotCount", label: "Aliquot count" }
    ];
  }
  return [];
}

function getWidgetDisplayName(widget: Widget) {
  const key = String(widget.key ?? "").trim();
  if (key) return `${key} (#${widget.id})`;
  const type = normalizeWidgetType(widget.type);
  return `${type} (#${widget.id})`;
}

const ignoredSourceKeys = new Set([
  "label",
  "inputType",
  "optionsCsv",
  "unit",
  "defaultValue",
  "registryKind",
  "showLabel",
  "hideLabel",
  "precision",
  "expression"
]);

function getChainSourceFields(widget: Widget): ChainField[] {
  const fields: ChainField[] = [];
  const outputs = widget.outputs ?? {};
  const measurements = widget.measurements ?? {};

  Object.keys(outputs).forEach((key) => {
    fields.push({ key, label: `${key} (output)` });
  });

  Object.keys(measurements).forEach((key) => {
    if (ignoredSourceKeys.has(key)) return;
    if (outputs && Object.prototype.hasOwnProperty.call(outputs, key)) return;
    fields.push({ key, label: `${key} (input)` });
  });

  return fields;
}

function computeOutputsForChain(
  widget: Widget,
  normalizedType: string,
  nextMeasurements: Record<string, unknown>,
  contextWidgets: Widget[],
  from: Record<string, unknown>,
  outputs: Record<string, unknown>
) {
  const resolved = resolveWidgetMeasurements(nextMeasurements, contextWidgets);
  if (normalizedType === "formField") {
    const inputType = String((nextMeasurements as any)?.inputType ?? "text").trim();
    if (inputType === "registry") return outputs;
    const resolvedValue = resolveWidgetReferenceValue((nextMeasurements as any)?.value, contextWidgets);
    return { ...(outputs ?? {}), value: resolvedValue == null ? null : resolvedValue };
  }
  if (normalizedType === "a280Calculator") {
    const epsilon = asNumber(
      (resolved as any)?.molarExtinctionCoeff ??
        (resolved as any)?.extinctionCoeff ??
        (from as any)?.molarExtinctionCoeff ??
        (from as any)?.extinctionCoeff ??
        (outputs as any)?.molarExtinctionCoeff ??
        (outputs as any)?.extinctionCoeff
    );
    const mw = asNumber(
      (resolved as any)?.molecularWeightDa ??
        (from as any)?.molecularWeightDa ??
        (outputs as any)?.molecularWeightDa
    );
    const computed = computeA280({
      a280: (resolved as any)?.a280,
      dilutionFactor: (resolved as any)?.dilutionFactor,
      pathLength: (resolved as any)?.pathLength,
      epsilon,
      molecularWeightDa: mw
    });
    const volumeUl = asNumber((resolved as any)?.volumeUl ?? (resolved as any)?.volume);
    const volumeMl = volumeUl != null ? volumeUl / 1000 : null;
    const summary = computeResultsSummary({
      concentrationMgMl: computed.mgMl,
      concentrationUm: computed.uM,
      volumeMl,
      molecularWeightDa: mw
    });
    return {
      ...(outputs ?? {}),
      uM: computed.uM,
      mgMl: computed.mgMl,
      totalMg: summary.totalMg,
      totalNmol: summary.totalNmol,
      ...(epsilon != null ? { molarExtinctionCoeff: epsilon, extinctionCoeff: epsilon } : {}),
      ...(mw != null ? { molecularWeightDa: mw } : {})
    };
  }
  if (normalizedType === "yieldCalculator") {
    const concentrationMgMl = asNumber((resolved as any)?.concentrationMgMl ?? (resolved as any)?.mgMl);
    const volumeMl = asNumber((resolved as any)?.volumeMl ?? (resolved as any)?.volume);
    const mw = asNumber(
      (resolved as any)?.molecularWeightDa ??
        (outputs as any)?.molecularWeightDa ??
        (from as any)?.molecularWeightDa
    );
    const totalMg =
      concentrationMgMl != null && volumeMl != null ? concentrationMgMl * volumeMl : null;
    const totalNmol = totalMg != null && mw != null && mw > 0 ? (totalMg * 1e6) / mw : null;
    const totalPmol = totalNmol != null ? totalNmol * 1e3 : null;
    return {
      ...(outputs ?? {}),
      totalMg: totalMg == null ? null : totalMg,
      totalNmol: totalNmol == null ? null : totalNmol,
      totalPmol: totalPmol == null ? null : totalPmol
    };
  }
  if (normalizedType === "resultsSummary" || normalizedType === "proteinPrepSummary") {
    const summary = computeResultsSummary({
      concentrationMgMl: (resolved as any)?.concentrationMgMl ?? (resolved as any)?.mgMl,
      concentrationUm: (resolved as any)?.concentrationUm ?? (resolved as any)?.uM,
      volumeMl: (resolved as any)?.volumeMl ?? (resolved as any)?.volume,
      molecularWeightDa: (resolved as any)?.molecularWeightDa
    });
    return { ...(outputs ?? {}), ...summary };
  }
  return outputs;
}

const calculatedPluginKey = new PluginKey("labbookWidgetComputed");

function outputsEqual(a: Record<string, unknown> | null | undefined, b: Record<string, unknown> | null | undefined) {
  const left = a ?? {};
  const right = b ?? {};
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  if (leftKeys.length !== rightKeys.length) return false;
  for (const key of leftKeys) {
    if (!(key in right)) return false;
    if ((left as any)[key] !== (right as any)[key]) return false;
  }
  return true;
}

const WidgetOutputPlugin = new Plugin({
  key: calculatedPluginKey,
  appendTransaction(transactions, _oldState, newState) {
    if (!transactions.some((tr) => tr.docChanged)) return null;

    const widgets: Array<{ pos: number; node: any; widget: Widget }> = [];

    newState.doc.descendants((node: any, pos: number) => {
      if (node.type?.name !== "labbookWidget") return;
      const encoded = node.attrs?.widgetJson as string | undefined;
      const decoded = encoded ? decodeWidget(encoded) : null;
      if (!decoded) return;
      const widgetId = Number(node.attrs?.widgetId ?? decoded.id);
      const widget = { ...decoded, id: widgetId };
      widgets.push({ pos, node, widget });
    });

    if (widgets.length === 0) return null;

    const recomputed = recomputeWidgetOutputs(widgets.map((item) => item.widget));
    const byId = new Map<number, Widget>();
    recomputed.forEach((w) => byId.set(w.id, w));

    let tr = newState.tr;
    let changed = false;

    widgets.forEach((item) => {
      const next = byId.get(item.widget.id);
      if (!next) return;
      const prevOutputs = item.widget.outputs ?? {};
      const nextOutputs = next.outputs ?? {};
      if (outputsEqual(prevOutputs, nextOutputs)) return;
      changed = true;
      tr = tr.setNodeMarkup(item.pos, undefined, {
        ...item.node.attrs,
        widgetJson: encodeWidget(next)
      });
    });

    return changed ? tr : null;
  }
});

function LabbookWidgetView(props: any) {
  const widgetId = Number(props.node.attrs.widgetId ?? 0);
  const encoded = props.node.attrs.widgetJson as string | null;
  const decoded = encoded ? decodeWidget(encoded) : null;

  const widget: Widget = decoded
    ? { ...decoded, id: widgetId }
    : { id: widgetId, type: "unknown", measurements: {}, outputs: {} };
  const normalizedType = normalizeWidgetType(widget.type);

  const editable = props.editor?.isEditable === true;
  const widgetDataAttrs = {
    "data-widget": widgetId,
    "data-widget-id": widgetId,
    "data-widget-json": encoded ?? undefined
  };

  const updateWidgetJson = (nextWidget: Widget) => {
    props.updateAttributes({ widgetJson: encodeWidget({ ...nextWidget, id: widgetId }) });
  };

  const moveCursorAfterWidget = () => {
    if (!editable || typeof props.getPos !== "function" || !props.editor) return;
    const pos = props.getPos();
    if (typeof pos !== "number") return;
    const { state, view } = props.editor;
    const insertPos = pos + props.node.nodeSize;
    const nodeAfter = state.doc.nodeAt(insertPos);
    let tr = state.tr;
    if (!nodeAfter || nodeAfter.type.name !== "paragraph") {
      tr = tr.insert(insertPos, state.schema.nodes.paragraph.create());
    }
    tr = tr.setSelection(TextSelection.create(tr.doc, insertPos + 1));
    view.dispatch(tr);
    props.editor.commands.focus();
  };

  const handleWidgetInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!editable) return;
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      moveCursorAfterWidget();
      return;
    }
    if (event.key === "Escape") {
      event.preventDefault();
      moveCursorAfterWidget();
    }
  };

  const from: any = widget.computedFrom ?? {};
  const outputs: any = widget.outputs ?? {};
  const rawMeasurements: any = widget.measurements ?? {};
  const measuredWidgetWidth = asNumber(rawMeasurements.widgetWidth);
  const measuredWidgetHeight = asNumber(rawMeasurements.widgetHeight);
  const clampedMeasuredWidgetWidth =
    measuredWidgetWidth == null ? null : Math.max(280, Math.min(1400, Math.round(measuredWidgetWidth)));
  const clampedMeasuredWidgetHeight =
    measuredWidgetHeight == null ? null : Math.max(140, Math.min(1800, Math.round(measuredWidgetHeight)));
  const widgetWidth = clampedMeasuredWidgetWidth;
  const widgetHeight = clampedMeasuredWidgetHeight;
  const widgetSizeStyle =
    widgetWidth != null || widgetHeight != null
      ? {
          ...(widgetWidth != null ? { width: `${widgetWidth}px` } : {}),
          ...(widgetHeight != null ? { height: `${widgetHeight}px` } : {}),
          maxWidth: "100%"
        }
      : undefined;
  const widgetRef = React.useRef<HTMLDivElement | null>(null);
  const lastCommittedWidthRef = React.useRef<number | null>(clampedMeasuredWidgetWidth);
  const lastCommittedHeightRef = React.useRef<number | null>(clampedMeasuredWidgetHeight);
  const currentPos = typeof props.getPos === "function" ? props.getPos() : null;
  const contextWidgets = collectWidgetContext(props.editor, currentPos, widgetId);
  const resolvedMeasurements: any = resolveWidgetMeasurements(rawMeasurements, contextWidgets);
  const measurements = rawMeasurements;
  const validation = React.useMemo(
    () => validateWidget(widget, contextWidgets),
    [widget, contextWidgets]
  );
  const fieldErrors = validation.fieldErrors ?? {};
  const errorFor = (field: string) => (fieldErrors[field] ?? [])[0] ?? null;
  const hasError = (field: string) => Boolean(errorFor(field));
  const renderFieldError = (field: string) => {
    const message = errorFor(field);
    if (!message) return null;
    return <span className="labbook-widget-error">{message}</span>;
  };
  const renderErrorList = (excludeFields: string[] = []) => {
    const messages: string[] = [...(validation.errors ?? [])];
    Object.entries(fieldErrors).forEach(([field, items]) => {
      if (excludeFields.includes(field)) return;
      items.forEach((item) => messages.push(item));
    });
    const unique = Array.from(new Set(messages)).filter(Boolean);
    if (unique.length === 0) return null;
    return (
      <div className="labbook-widget-errors">
        {unique.map((msg) => (
          <span key={msg} className="labbook-widget-error">
            {msg}
          </span>
        ))}
      </div>
    );
  };
  const [chainOpen, setChainOpen] = React.useState(false);
  const [chainTarget, setChainTarget] = React.useState("");
  const [chainSourceId, setChainSourceId] = React.useState("");
  const [chainSourceField, setChainSourceField] = React.useState("");

  const chainTargets = React.useMemo(
    () => getChainTargets(normalizedType, rawMeasurements ?? {}),
    [normalizedType, rawMeasurements]
  );
  const chainSources = contextWidgets;
  const canChain = editable && chainTargets.length > 0;

  React.useEffect(() => {
    if (!chainOpen) return;
    if (!chainTarget && chainTargets[0]) {
      setChainTarget(chainTargets[0].key);
    }
    if (!chainSourceId && chainSources[0]) {
      setChainSourceId(String(chainSources[0].id));
    }
  }, [chainOpen, chainTarget, chainTargets, chainSourceId, chainSources]);

  const selectedTarget = chainTargets.find((target) => target.key === chainTarget) ?? chainTargets[0] ?? null;
  const selectedSource =
    chainSources.find((candidate) => candidate.id === Number(chainSourceId)) ?? chainSources[0] ?? null;
  const sourceFields = React.useMemo(
    () => (selectedSource ? getChainSourceFields(selectedSource) : []),
    [selectedSource]
  );

  React.useEffect(() => {
    if (!chainOpen) return;
    if (!sourceFields.length) {
      if (chainSourceField) setChainSourceField("");
      return;
    }
    if (!sourceFields.find((field) => field.key === chainSourceField)) {
      setChainSourceField(sourceFields[0].key);
    }
  }, [chainOpen, sourceFields, chainSourceField]);

  const applyChain = () => {
    if (!selectedTarget || !selectedSource || !chainSourceField) return;
    const token = `{{w${selectedSource.id}.${chainSourceField}}}`;
    const nextMeasurements = { ...measurements, [selectedTarget.key]: token };
    const nextOutputs = computeOutputsForChain(
      widget,
      normalizedType,
      nextMeasurements,
      contextWidgets,
      from,
      outputs
    );
    updateWidgetJson({ ...widget, measurements: nextMeasurements, outputs: nextOutputs });
    setChainOpen(false);
  };

  const clearChain = () => {
    if (!selectedTarget) return;
    const nextMeasurements = { ...measurements, [selectedTarget.key]: null };
    const nextOutputs = computeOutputsForChain(
      widget,
      normalizedType,
      nextMeasurements,
      contextWidgets,
      from,
      outputs
    );
    updateWidgetJson({ ...widget, measurements: nextMeasurements, outputs: nextOutputs });
    setChainOpen(false);
  };

  const renderChainButton = () => {
    if (!canChain) return null;
    const disabled = chainSources.length === 0;
    return (
      <button
        type="button"
        className="ghost small labbook-widget-chain-toggle"
        onClick={() => setChainOpen((prev) => !prev)}
        disabled={disabled}
        title={disabled ? "No earlier widgets to link from" : "Link this widget to another widget"}
      >
        Chain
      </button>
    );
  };

  const renderChainPanel = () => {
    if (!canChain || !chainOpen) return null;
    if (chainSources.length === 0) {
      return (
        <div className="labbook-widget-chain-panel">
          <div className="labbook-widget-chain-empty">Add a widget above to link values.</div>
        </div>
      );
    }
    const currentValue = selectedTarget ? (measurements as any)?.[selectedTarget.key] : null;
    const currentLink = typeof currentValue === "string" && parseWidgetReference(currentValue) ? currentValue : null;
    return (
      <div className="labbook-widget-chain-panel">
        <div className="labbook-widget-chain-row">
          <label>Field</label>
          <select
            className="labbook-widget-input labbook-widget-input--select"
            value={selectedTarget?.key ?? ""}
            onChange={(event) => setChainTarget(event.target.value)}
          >
            {chainTargets.map((target) => (
              <option key={target.key} value={target.key}>
                {target.label}
              </option>
            ))}
          </select>
        </div>
        <div className="labbook-widget-chain-row">
          <label>From</label>
          <select
            className="labbook-widget-input labbook-widget-input--select"
            value={selectedSource ? String(selectedSource.id) : ""}
            onChange={(event) => setChainSourceId(event.target.value)}
          >
            {chainSources.map((source) => (
              <option key={source.id} value={source.id}>
                {getWidgetDisplayName(source)}
              </option>
            ))}
          </select>
        </div>
        <div className="labbook-widget-chain-row">
          <label>Value</label>
          <select
            className="labbook-widget-input labbook-widget-input--select"
            value={chainSourceField}
            onChange={(event) => setChainSourceField(event.target.value)}
          >
            {sourceFields.map((field) => (
              <option key={field.key} value={field.key}>
                {field.label}
              </option>
            ))}
          </select>
        </div>
        {currentLink ? <div className="labbook-widget-chain-current">Current: {currentLink}</div> : null}
        <div className="labbook-widget-chain-actions">
          <button type="button" className="ghost small" onClick={applyChain}>
            Link
          </button>
          <button type="button" className="ghost small" onClick={clearChain}>
            Clear
          </button>
        </div>
      </div>
    );
  };

  const [registryViewTab, setRegistryViewTab] = React.useState<
    "snapshot" | "live" | "map" | "sequence" | "features"
  >("snapshot");
  const [plasmidMapPayload, setPlasmidMapPayload] = React.useState<SeqVizPayload | null>(null);
  const [plasmidMapLoading, setPlasmidMapLoading] = React.useState(false);
  const [plasmidMapError, setPlasmidMapError] = React.useState<string | null>(null);

  const registrySnapshotSourceId = asNumber(
    (widget.source as any)?.registryId ?? resolvedMeasurements.registryId ?? (measurements as any)?.registryId
  );
  const registrySnapshotLiveItem =
    normalizedType === "registrySnapshot" && registrySnapshotSourceId != null
      ? (window.__labbookRegistryItems ?? []).find((item) => item.id === registrySnapshotSourceId) ?? null
      : null;
  const registrySnapshotKind = String(
    registrySnapshotLiveItem?.kind ?? (measurements as any)?.snapshot?.kind ?? ""
  ).trim();
  const registrySnapshotIsPlasmid = isPlasmidKind(registrySnapshotKind);

  React.useEffect(() => {
    if (normalizedType !== "registrySnapshot") return;
    setRegistryViewTab("snapshot");
  }, [normalizedType, widgetId]);

  React.useEffect(() => {
    if (normalizedType !== "registrySnapshot") return;
    const needsPlasmidPayload =
      registryViewTab === "map" || registryViewTab === "sequence" || registryViewTab === "features";
    if (!registrySnapshotIsPlasmid || !needsPlasmidPayload || registrySnapshotSourceId == null) {
      return;
    }
    let cancelled = false;
    const cached = plasmidMapCache.get(registrySnapshotSourceId);
    if (plasmidMapCache.has(registrySnapshotSourceId)) {
      const cachedPayload = cached ?? null;
      setPlasmidMapPayload(cachedPayload);
      setPlasmidMapError(cachedPayload ? null : "No plasmid map attachment found (.gb/.gbk/.genbank/.ape/.dna).");
      setPlasmidMapLoading(false);
      return;
    }
    setPlasmidMapLoading(true);
    setPlasmidMapError(null);
    setPlasmidMapPayload(null);

    const load = async () => {
      try {
        const attachments = await fetchRegistryAttachments(registrySnapshotSourceId);
        if (cancelled) return;
        const selected = pickPlasmidMapAttachment(attachments);
        if (!selected) {
          plasmidMapCache.set(registrySnapshotSourceId, null);
          setPlasmidMapPayload(null);
          setPlasmidMapError("No plasmid map attachment found (.gb/.gbk/.genbank/.ape/.dna).");
          return;
        }
        const payload = await fetchRegistryAttachmentSeqviz(registrySnapshotSourceId, selected.id);
        if (cancelled) return;
        plasmidMapCache.set(registrySnapshotSourceId, payload);
        setPlasmidMapPayload(payload);
      } catch (error) {
        if (cancelled) return;
        setPlasmidMapError(error instanceof Error ? error.message : "Unable to load plasmid map.");
      } finally {
        if (!cancelled) {
          setPlasmidMapLoading(false);
        }
      }
    };

    void load();
    return () => {
      cancelled = true;
    };
  }, [normalizedType, registrySnapshotIsPlasmid, registryViewTab, registrySnapshotSourceId]);

  const formatInt = (value: unknown) => {
    const n = asNumber(value);
    if (n == null) return "—";
    return n.toLocaleString(undefined, { maximumFractionDigits: 0 });
  };

  const formatFixed = (value: unknown, digits: number) => {
    const n = asNumber(value);
    if (n == null) return "—";
    return n.toLocaleString(undefined, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits
    });
  };

  const buildProteinDisplayName = () => {
    const proteinName = String(from.proteinName ?? from.name ?? from.registryName ?? "").trim();
    const tag = String(from.tag ?? "").trim();
    const cleavage = String(from.cleavageSite ?? "").trim();
    const parts = [tag, cleavage, proteinName].filter((p) => p && p !== "null" && p !== "undefined");
    return parts.join("-") || proteinName || "Protein";
  };

  const renderBadge = (label: string, icon?: React.ReactNode) => (
    <span className="labbook-widget-badge">
      {icon}
      {label}
    </span>
  );

  const renderDebugId = () =>
    editable ? <span className="labbook-widget-debug">#{widgetId}</span> : null;

  React.useEffect(() => {
    lastCommittedWidthRef.current = clampedMeasuredWidgetWidth;
    lastCommittedHeightRef.current = clampedMeasuredWidgetHeight;
  }, [clampedMeasuredWidgetWidth, clampedMeasuredWidgetHeight, widgetId]);

  React.useEffect(() => {
    if (!editable) return;
    if (typeof ResizeObserver === "undefined") return;
    const node = widgetRef.current;
    if (!node) return;

    let raf = 0;
    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (!entry) return;
      const measuredWidth = Math.round(entry.contentRect.width);
      const measuredHeight = Math.round(entry.contentRect.height);
      if (!Number.isFinite(measuredWidth) || !Number.isFinite(measuredHeight)) return;
      const nextWidth = Math.max(280, Math.min(1400, measuredWidth));
      const nextHeight = Math.max(140, Math.min(1800, measuredHeight));
      const previousWidth = lastCommittedWidthRef.current;
      const previousHeight = lastCommittedHeightRef.current;
      const widthChanged = previousWidth == null || Math.abs(previousWidth - nextWidth) >= 2;
      const heightChanged = previousHeight == null || Math.abs(previousHeight - nextHeight) >= 2;
      if (!widthChanged && !heightChanged) return;

      if (raf) window.cancelAnimationFrame(raf);
      raf = window.requestAnimationFrame(() => {
        const latestPreviousWidth = lastCommittedWidthRef.current;
        const latestPreviousHeight = lastCommittedHeightRef.current;
        const latestWidthChanged = latestPreviousWidth == null || Math.abs(latestPreviousWidth - nextWidth) >= 2;
        const latestHeightChanged = latestPreviousHeight == null || Math.abs(latestPreviousHeight - nextHeight) >= 2;
        if (!latestWidthChanged && !latestHeightChanged) return;
        lastCommittedWidthRef.current = nextWidth;
        lastCommittedHeightRef.current = nextHeight;
        const nextMeasurements = {
          ...(widget.measurements ?? {}),
          widgetWidth: nextWidth,
          widgetHeight: nextHeight
        };
        updateWidgetJson({
          ...widget,
          measurements: nextMeasurements
        });
      });
    });

    observer.observe(node);
    return () => {
      observer.disconnect();
      if (raf) window.cancelAnimationFrame(raf);
    };
  }, [editable, widget, updateWidgetJson]);

  if (normalizedType === "registrySnapshot") {
    const sourceId = registrySnapshotSourceId;
    const snapshotRaw = (measurements as any)?.snapshot;
    const snapshot =
      snapshotRaw && typeof snapshotRaw === "object" ? (snapshotRaw as Record<string, unknown>) : null;
    const snapshotName = String(snapshot?.name ?? "").trim();
    const snapshotKind = String(snapshot?.kind ?? "").trim();
    const snapshotDescription = String(snapshot?.description ?? "").trim();
    const snapshotMetadata =
      snapshot && typeof snapshot.metadata === "object" && snapshot.metadata != null
        ? (snapshot.metadata as Record<string, unknown>)
        : null;
    const snapshotTakenAt = String((measurements as any)?.snapshotTakenAt ?? "").trim();

    const liveItem = registrySnapshotLiveItem;
    const liveName = String(liveItem?.name ?? "").trim();
    const liveKind = String(liveItem?.kind ?? "").trim();
    const liveDescription = String(liveItem?.description ?? "").trim();
    const liveMetadata = liveItem?.metadata ?? null;

    const displayName = liveName || snapshotName || "Registry item";
    const displayKind = liveKind || snapshotKind || "Registry";
    const summaryRows =
      registryViewTab === "live"
        ? summarizeRegistryMetadata(displayKind, liveMetadata)
        : summarizeRegistryMetadata(snapshotKind || displayKind, snapshotMetadata);
    const usageValue = asNumber((measurements as any)?.aliquotsUsed) ?? 0;
    const showUsageInput = isProteinPrepKind(displayKind) && sourceId != null;
    const widthForContent = widgetWidth ?? 760;
    const mapViewerHeight = Math.max(300, Math.min(620, Math.round(widthForContent * 0.55)));
    const sequenceViewerHeight = Math.max(180, Math.min(380, Math.round(widthForContent * 0.33)));
    const formattedSequence = plasmidMapPayload?.seq
      ? plasmidMapPayload.seq
          .replace(/\s+/g, "")
          .match(/.{1,80}/g)
          ?.join("\n") ?? ""
      : "";
    const plasmidFeatures = (plasmidMapPayload?.annotations ?? [])
      .map((annotation) => ({
        name: String(annotation.name ?? "").trim() || "Unnamed feature",
        start: Math.max(0, Number(annotation.start ?? 0)),
        end: Math.max(0, Number(annotation.end ?? 0)),
        direction: Number(annotation.direction ?? 0),
        type: String(annotation.type ?? "").trim()
      }))
      .sort((a, b) => a.start - b.start);

    const handleUsageChange = (nextRaw: string) => {
      if (!editable || sourceId == null) return;
      const trimmed = nextRaw.trim();
      const parsed = trimmed === "" ? 0 : Number(trimmed);
      if (!Number.isFinite(parsed) || parsed < 0) return;
      const nextAliquots = Math.round(parsed);
      const nextMeasurements = {
        ...(widget.measurements ?? {}),
        aliquotsUsed: nextAliquots
      };
      updateWidgetJson({
        ...widget,
        measurements: nextMeasurements
      });
      const onRegistryUsageChange = props.extension?.options?.onRegistryUsageChange;
      onRegistryUsageChange?.(sourceId, nextAliquots);
    };

    return (
      <NodeViewWrapper
        ref={widgetRef}
        className="labbook-widget labbook-widget-gold labbook-widget-registry-snapshot"
        data-widget-type="registrySnapshot"
        data-editable={editable ? "true" : "false"}
        data-show-label="false"
        style={widgetSizeStyle}
        {...widgetDataAttrs}
      >
        {renderBadge(displayKind || "Registry")}
        {renderDebugId()}
        <div className="labbook-widget-content">
          <span className="labbook-widget-value">{displayName}</span>
          {sourceId != null ? <span className="labbook-widget-link">Registry #{sourceId}</span> : null}
        </div>
        <div className="labbook-widget-registry-tabs">
          <button
            type="button"
            className={registryViewTab === "snapshot" ? "active" : ""}
            onClick={() => setRegistryViewTab("snapshot")}
          >
            Snapshot
          </button>
          <button
            type="button"
            className={registryViewTab === "live" ? "active" : ""}
            onClick={() => setRegistryViewTab("live")}
          >
            Live
          </button>
          {registrySnapshotIsPlasmid ? (
            <button
              type="button"
              className={registryViewTab === "map" ? "active" : ""}
              onClick={() => setRegistryViewTab("map")}
            >
              Map
            </button>
          ) : null}
          {registrySnapshotIsPlasmid ? (
            <button
              type="button"
              className={registryViewTab === "sequence" ? "active" : ""}
              onClick={() => setRegistryViewTab("sequence")}
            >
              Sequence
            </button>
          ) : null}
          {registrySnapshotIsPlasmid ? (
            <button
              type="button"
              className={registryViewTab === "features" ? "active" : ""}
              onClick={() => setRegistryViewTab("features")}
            >
              Features
            </button>
          ) : null}
        </div>
        {registryViewTab === "snapshot" ? (
          <div className="labbook-widget-registry-panel">
            <div className="labbook-widget-registry-meta">
              <span>Captured</span>
              <strong>{snapshotTakenAt ? new Date(snapshotTakenAt).toLocaleString() : "Unknown"}</strong>
            </div>
            {snapshotDescription ? (
              <div className="labbook-widget-registry-meta">
                <span>Description</span>
                <strong>{snapshotDescription}</strong>
              </div>
            ) : null}
            <div className="labbook-widget-registry-grid">
              {summaryRows.length > 0 ? (
                summaryRows.map((row) => (
                  <div key={`snapshot-${row.label}`}>
                    <span>{row.label}</span>
                    <strong>{row.value}</strong>
                  </div>
                ))
              ) : (
                <div>
                  <span>Metadata</span>
                  <strong>No snapshot metadata.</strong>
                </div>
              )}
            </div>
          </div>
        ) : null}
        {registryViewTab === "live" ? (
          <div className="labbook-widget-registry-panel">
            {!liveItem ? (
              <div className="labbook-widget-registry-meta">
                <span>Live data</span>
                <strong>Registry item not available in current view.</strong>
              </div>
            ) : (
              <>
                {liveDescription ? (
                  <div className="labbook-widget-registry-meta">
                    <span>Description</span>
                    <strong>{liveDescription}</strong>
                  </div>
                ) : null}
                <div className="labbook-widget-registry-grid">
                  {summaryRows.length > 0 ? (
                    summaryRows.map((row) => (
                      <div key={`live-${row.label}`}>
                        <span>{row.label}</span>
                        <strong>{row.value}</strong>
                      </div>
                    ))
                  ) : (
                    <div>
                      <span>Metadata</span>
                      <strong>No live metadata.</strong>
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        ) : null}
        {registryViewTab === "map" && registrySnapshotIsPlasmid ? (
          <div className="labbook-widget-registry-panel">
            {plasmidMapLoading ? (
              <div className="empty">Loading plasmid map…</div>
            ) : plasmidMapError ? (
              <div className="status">{plasmidMapError}</div>
            ) : plasmidMapPayload ? (
              <>
                <div className="registry-plasmid-map-viewer">
                  <SeqViz
                    name={plasmidMapPayload.name || displayName}
                    seq={plasmidMapPayload.seq}
                    annotations={plasmidMapPayload.annotations}
                    viewer="circular"
                    showComplement={false}
                    showIndex={true}
                    style={{ width: "100%", height: `${mapViewerHeight}px` }}
                  />
                </div>
              </>
            ) : (
              <div className="empty">No plasmid map available.</div>
            )}
          </div>
        ) : null}
        {registryViewTab === "sequence" && registrySnapshotIsPlasmid ? (
          <div className="labbook-widget-registry-panel">
            {plasmidMapLoading ? (
              <div className="empty">Loading sequence…</div>
            ) : plasmidMapError ? (
              <div className="status">{plasmidMapError}</div>
            ) : plasmidMapPayload ? (
              <>
                <div className="registry-plasmid-sequence-viewer">
                  <SeqViz
                    name={plasmidMapPayload.name || displayName}
                    seq={plasmidMapPayload.seq}
                    annotations={plasmidMapPayload.annotations}
                    viewer="linear"
                    showComplement={true}
                    showIndex={true}
                    style={{ width: "100%", height: `${sequenceViewerHeight}px` }}
                  />
                </div>
                <div className="labbook-widget-registry-meta">
                  <span>Length</span>
                  <strong>{formatInt(plasmidMapPayload.seq.length)} bp</strong>
                </div>
                <pre className="labbook-widget-registry-sequence">{formattedSequence}</pre>
              </>
            ) : (
              <div className="empty">No plasmid sequence available.</div>
            )}
          </div>
        ) : null}
        {registryViewTab === "features" && registrySnapshotIsPlasmid ? (
          <div className="labbook-widget-registry-panel">
            {plasmidMapLoading ? (
              <div className="empty">Loading features…</div>
            ) : plasmidMapError ? (
              <div className="status">{plasmidMapError}</div>
            ) : plasmidFeatures.length > 0 ? (
              <div className="labbook-widget-registry-features">
                {plasmidFeatures.map((feature, index) => (
                  <div key={`${feature.name}-${feature.start}-${feature.end}-${index}`}>
                    <span>{feature.type || "Feature"}</span>
                    <strong>{feature.name}</strong>
                    <em>
                      {formatInt(feature.start)} - {formatInt(feature.end)}
                      {feature.direction < 0 ? " (reverse)" : feature.direction > 0 ? " (forward)" : ""}
                    </em>
                  </div>
                ))}
              </div>
            ) : (
              <div className="empty">No annotated features found.</div>
            )}
          </div>
        ) : null}
        {showUsageInput ? (
          <div className="labbook-widget-registry-usage">
            <label htmlFor={`registry-usage-${widgetId}`}>Aliquots used in this entry</label>
            <input
              id={`registry-usage-${widgetId}`}
              className="labbook-widget-input labbook-widget-input--number"
              type="number"
              min={0}
              step={1}
              value={usageValue}
              disabled={!editable}
              onChange={(event) => handleUsageChange(event.target.value)}
            />
          </div>
        ) : null}
      </NodeViewWrapper>
    );
  }

  // ---------------------------------------------------------------------------
  // Registry link widget (gold)
  // ---------------------------------------------------------------------------
  if (normalizedType === "registryLink") {
    const sourceId = asNumber(
      (widget.source as any)?.registryId ?? outputs.registryId ?? resolvedMeasurements.registryId
    );
    const all = window.__labbookRegistryItems ?? [];
    const item = sourceId != null ? all.find((it) => it.id === sourceId) ?? null : null;

    const kind = String(item?.kind ?? from.registryKind ?? outputs.registryKind ?? "Registry").trim();
    const name = String(item?.name ?? from.registryName ?? outputs.registryName ?? outputs.value ?? "").trim();

    return (
      <NodeViewWrapper
        ref={widgetRef}
        className="labbook-widget labbook-widget-gold"
        data-widget-type="registryLink"
        data-editable={editable ? "true" : "false"}
        data-show-label="false"
        style={widgetSizeStyle}
        {...widgetDataAttrs}
      >
        {renderBadge(
          kind || "Registry",
          <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth="2"
              d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
            />
          </svg>
        )}
        {renderDebugId()}
        <div className="labbook-widget-content">
          <span className="labbook-widget-value">{name || "—"}</span>
          {sourceId != null ? <span className="labbook-widget-link">Registry #{sourceId}</span> : null}
        </div>
      </NodeViewWrapper>
    );
  }

  // ---------------------------------------------------------------------------
  // Protein parameters (proteinMetadata)
  // ---------------------------------------------------------------------------
  if (normalizedType === "proteinParams") {
    const proteinDisplay = buildProteinDisplayName();

    const seqLen = from.sequenceLength ?? from.aminoAcids ?? outputs.sequenceLength ?? outputs.aminoAcids;
    const mw = from.molecularWeightDa ?? outputs.molecularWeightDa;
    const epsilon =
      from.molarExtinctionCoeff ?? from.extinctionCoeff ?? outputs.molarExtinctionCoeff ?? outputs.extinctionCoeff;
    const pI = from.pI ?? outputs.pI;

    const abs01 = (() => {
      const out = outputs.absorbance01Percent ?? outputs.abs01Percent ?? outputs.abs01 ?? outputs.abs_01;
      const numOut = asNumber(out);
      if (numOut != null) return numOut;
      const e = asNumber(epsilon);
      const m = asNumber(mw);
      return computeAbs01Percent(e, m);
    })();

    // Cleaved / after-cleavage parameters (optional)
    const cleavedName = String(from.cleavedName ?? outputs.cleavedName ?? "").trim();
    const cleavedSeqLen =
      from.cleavedAminoAcids ?? from.cleavedSequenceLength ?? outputs.cleavedAminoAcids ?? outputs.cleavedSequenceLength;
    const cleavedMw = from.cleavedMolecularWeightDa ?? outputs.cleavedMolecularWeightDa;
    const cleavedEpsilon =
      from.cleavedExtinctionCoeff ??
      from.cleavedMolarExtinctionCoeff ??
      outputs.cleavedExtinctionCoeff ??
      outputs.cleavedMolarExtinctionCoeff;
    const cleavedPI = from.cleavedPI ?? outputs.cleavedPI;

    const cleavedAbs01 = (() => {
      const out = outputs.cleavedAbs01Percent ?? outputs.cleavedAbsorbance01Percent;
      const numOut = asNumber(out);
      if (numOut != null) return numOut;
      const e = asNumber(cleavedEpsilon);
      const m = asNumber(cleavedMw);
      return computeAbs01Percent(e, m);
    })();

    const hasCleaved =
      !!cleavedName ||
      cleavedSeqLen != null ||
      cleavedMw != null ||
      cleavedEpsilon != null ||
      cleavedPI != null ||
      cleavedAbs01 != null;

    return (
      <NodeViewWrapper
        ref={widgetRef}
        className="labbook-widget labbook-widget-protein"
        data-widget-type={widget.type}
        data-editable={editable ? "true" : "false"}
        data-show-label="false"
        style={widgetSizeStyle}
        {...widgetDataAttrs}
      >
        <div className="labbook-widget-protein-header">
          {renderBadge("Protein")}
          {renderDebugId()}
          <span className="labbook-widget-protein-name">{proteinDisplay}</span>
        </div>
        <div className="labbook-widget-protein-grid">
          <span className="labbook-widget-protein-label">Amino acids</span>
          <span className="labbook-widget-protein-value">{seqLen != null ? formatInt(seqLen) : "—"}</span>

          <span className="labbook-widget-protein-label">MW</span>
          <span className="labbook-widget-protein-value">{mw != null ? `${formatInt(mw)} Da` : "—"}</span>

          <span className="labbook-widget-protein-label">ε280</span>
          <span className="labbook-widget-protein-value">{epsilon != null ? `${formatInt(epsilon)} M⁻¹cm⁻¹` : "—"}</span>

          <span className="labbook-widget-protein-label">Abs 0.1%</span>
          <span className="labbook-widget-protein-value">{abs01 != null ? formatFixed(abs01, 3) : "—"}</span>

          <span className="labbook-widget-protein-label">pI</span>
          <span className="labbook-widget-protein-value">{pI != null ? formatFixed(pI, 1) : "—"}</span>
        </div>

        {hasCleaved ? (
          <>
            <div className="labbook-widget-protein-header" style={{ marginTop: 10 }}>
              {renderBadge("Cleaved")}
              <span className="labbook-widget-protein-name">{cleavedName || "After cleavage"}</span>
            </div>
            <div className="labbook-widget-protein-grid">
              <span className="labbook-widget-protein-label">Amino acids</span>
              <span className="labbook-widget-protein-value">
                {cleavedSeqLen != null ? formatInt(cleavedSeqLen) : "—"}
              </span>

              <span className="labbook-widget-protein-label">MW</span>
              <span className="labbook-widget-protein-value">{cleavedMw != null ? `${formatInt(cleavedMw)} Da` : "—"}</span>

              <span className="labbook-widget-protein-label">ε280</span>
              <span className="labbook-widget-protein-value">
                {cleavedEpsilon != null ? `${formatInt(cleavedEpsilon)} M⁻¹cm⁻¹` : "—"}
              </span>

              <span className="labbook-widget-protein-label">Abs 0.1%</span>
              <span className="labbook-widget-protein-value">
                {cleavedAbs01 != null ? formatFixed(cleavedAbs01, 3) : "—"}
              </span>

              <span className="labbook-widget-protein-label">pI</span>
              <span className="labbook-widget-protein-value">{cleavedPI != null ? formatFixed(cleavedPI, 1) : "—"}</span>
            </div>
          </>
        ) : null}
        {renderErrorList()}
      </NodeViewWrapper>
    );
  }

  // ---------------------------------------------------------------------------
  // A280 calculator
  // ---------------------------------------------------------------------------
  if (normalizedType === "a280Calculator") {
    const proteinDisplay = buildProteinDisplayName();

    const epsilon = asNumber(
      from.molarExtinctionCoeff ?? from.extinctionCoeff ?? outputs.molarExtinctionCoeff ?? outputs.extinctionCoeff
    );
    const mw = asNumber(from.molecularWeightDa ?? outputs.molecularWeightDa);

    const a280Resolved = asNumber(resolvedMeasurements.a280);
    const dilutionResolved = asNumber(resolvedMeasurements.dilutionFactor) ?? 1;
    const pathLengthResolved = asNumber(resolvedMeasurements.pathLength) ?? 1;
    const a280Display = getDisplayValue(measurements.a280, resolvedMeasurements.a280);
    const dilutionDisplay = getDisplayValue(measurements.dilutionFactor, resolvedMeasurements.dilutionFactor);
    const volumeRaw = measurements.volumeUl ?? measurements.volume;
    const volumeDisplay = getDisplayValue(volumeRaw, resolvedMeasurements.volumeUl ?? resolvedMeasurements.volume);
    const aliquotSizeDisplay = getDisplayValue(
      measurements.aliquotSizeUl ?? measurements.aliquotSize,
      resolvedMeasurements.aliquotSizeUl ?? resolvedMeasurements.aliquotSize
    );
    const aliquotCountDisplay = getDisplayValue(
      measurements.aliquotCount,
      resolvedMeasurements.aliquotCount
    );
    const a280Linked = isLinkedValue(measurements.a280);
    const dilutionLinked = isLinkedValue(measurements.dilutionFactor);
    const volumeLinked = isLinkedValue(volumeRaw);
    const aliquotSizeLinked = isLinkedValue(measurements.aliquotSizeUl ?? measurements.aliquotSize);
    const aliquotCountLinked = isLinkedValue(measurements.aliquotCount);

    const derived = computeA280({
      a280: a280Resolved,
      dilutionFactor: dilutionResolved,
      pathLength: pathLengthResolved,
      epsilon,
      molecularWeightDa: mw
    });
    const uM = asNumber(outputs.uM) ?? derived.uM;
    const mgMl = asNumber(outputs.mgMl) ?? derived.mgMl;
    const volumeUlResolved = asNumber(resolvedMeasurements.volumeUl ?? resolvedMeasurements.volume);
    const volumeMlResolved = volumeUlResolved != null ? volumeUlResolved / 1000 : null;
    const totals = computeResultsSummary({
      concentrationMgMl: mgMl,
      concentrationUm: uM,
      volumeMl: volumeMlResolved,
      molecularWeightDa: mw
    });
    const totalMg = asNumber(outputs.totalMg) ?? totals.totalMg;
    const totalNmol = asNumber(outputs.totalNmol) ?? totals.totalNmol;

    const updateNumberMeasurement = (key: string, raw: string) => {
      const trimmed = raw.trim();
      const parsed = trimmed ? Number(trimmed) : NaN;
      const nextMeasurements = { ...measurements };
      (nextMeasurements as any)[key] = Number.isFinite(parsed) ? parsed : null;

      const nextOut = computeA280({
        a280: nextMeasurements.a280,
        dilutionFactor: nextMeasurements.dilutionFactor,
        pathLength: nextMeasurements.pathLength ?? pathLengthResolved,
        epsilon,
        molecularWeightDa: mw
      });
      const nextVolumeUl = asNumber(nextMeasurements.volumeUl ?? nextMeasurements.volume ?? volumeUlResolved);
      const nextVolumeMl = nextVolumeUl != null ? nextVolumeUl / 1000 : null;
      const nextTotals = computeResultsSummary({
        concentrationMgMl: nextOut.mgMl,
        concentrationUm: nextOut.uM,
        volumeMl: nextVolumeMl,
        molecularWeightDa: mw
      });

      updateWidgetJson({
        ...widget,
        measurements: nextMeasurements,
        outputs: {
          ...(widget.outputs ?? {}),
          uM: nextOut.uM,
          mgMl: nextOut.mgMl,
          totalMg: nextTotals.totalMg,
          totalNmol: nextTotals.totalNmol
        }
      });
    };
    const openRegistryFromWidget = props.extension?.options?.onOpenRegistryFromWidget;
    const canCreateRegistry = editable;
    const getLatestWidgetState = () => {
      if (!props.editor || typeof props.getPos !== "function") {
        return { widget, resolved: resolvedMeasurements };
      }
      const pos = props.getPos();
      if (typeof pos !== "number") {
        return { widget, resolved: resolvedMeasurements };
      }
      const node = props.editor.state.doc.nodeAt(pos);
      if (!node) {
        return { widget, resolved: resolvedMeasurements };
      }
      const encoded = node.attrs?.widgetJson as string | undefined;
      const decoded = encoded ? decodeWidget(encoded) : null;
      const currentWidget: Widget = decoded ? { ...decoded, id: widgetId } : widget;
      const context = collectWidgetContext(props.editor, pos, widgetId);
      const resolved = resolveWidgetMeasurements(currentWidget.measurements ?? {}, context);
      return { widget: currentWidget, resolved };
    };
    const handleCreateProteinPrep = () => {
      if (!openRegistryFromWidget) return;
      const { widget: latestWidget, resolved } = getLatestWidgetState();
      const latestMeasurements = latestWidget.measurements ?? {};
      const latestOutputs = latestWidget.outputs ?? {};
      const latestFrom: any = latestWidget.computedFrom ?? {};
      const rawEpsilon =
        (latestMeasurements as any)?.molarExtinctionCoeff ?? (latestMeasurements as any)?.extinctionCoeff;
      const rawMw = (latestMeasurements as any)?.molecularWeightDa;
      const latestEpsilon = rawEpsilon != null && rawEpsilon !== ""
        ? asNumber((resolved as any)?.molarExtinctionCoeff ?? (resolved as any)?.extinctionCoeff)
        : asNumber(
            (latestOutputs as any)?.molarExtinctionCoeff ??
              (latestOutputs as any)?.extinctionCoeff ??
              latestFrom.molarExtinctionCoeff ??
              latestFrom.extinctionCoeff
          );
      const latestMw = rawMw != null && rawMw !== ""
        ? asNumber((resolved as any)?.molecularWeightDa)
        : asNumber((latestOutputs as any)?.molecularWeightDa ?? latestFrom.molecularWeightDa);
      const latestProteinNameRaw =
        (resolved as any)?.proteinName ??
        (latestMeasurements as any)?.proteinName ??
        latestFrom.proteinName ??
        latestFrom.registryName ??
        (latestOutputs as any)?.proteinName ??
        "";
      const latestProteinName = String(latestProteinNameRaw ?? "").trim() || "Protein prep";
      const computed = computeA280({
        a280: (resolved as any)?.a280,
        dilutionFactor: (resolved as any)?.dilutionFactor,
        pathLength: (resolved as any)?.pathLength,
        epsilon: latestEpsilon,
        molecularWeightDa: latestMw
      });
      const volumeMl = asNumber((resolved as any)?.volumeMl ?? (resolved as any)?.volume);
      const prefill: WidgetRegistryPrefill = {
        proteinName: latestProteinName,
        concentrationMgMl: computed.mgMl,
        concentrationUm: computed.uM,
        volumeMl,
        molecularWeightDa: latestMw,
        aliquotSizeUl: asNumber((resolved as any)?.aliquotSizeUl ?? (resolved as any)?.aliquotSize),
        aliquotCount: asNumber((resolved as any)?.aliquotCount)
      };
      openRegistryFromWidget(latestWidget, prefill);
    };

    return (
      <NodeViewWrapper
        ref={widgetRef}
        className="labbook-widget labbook-widget-calc"
        data-widget-type="a280Calculator"
        data-editable={editable ? "true" : "false"}
        data-show-label="false"
        style={widgetSizeStyle}
        {...widgetDataAttrs}
      >
        <div className="labbook-widget-calc-header">
          {renderBadge(
            "A280",
            <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                d="M9 7h6m0 10v-3m-3 3h.01M9 17h.01M9 14h.01M12 14h.01M15 11h.01M12 11h.01M9 11h.01M7 21h10a2 2 0 002-2V5a2 2 0 00-2-2H7a2 2 0 00-2 2v14a2 2 0 002 2z"
              />
            </svg>
          )}
          {renderDebugId()}
          <span className="labbook-widget-calc-protein-name">{proteinDisplay}</span>
          <span className="labbook-widget-link" style={{ marginLeft: "auto" }}>
            ε = {epsilon != null ? formatInt(epsilon) : "—"} · MW = {mw != null ? formatInt(mw) : "—"}
          </span>
          {canCreateRegistry ? (
            <button
              type="button"
              className="ghost small"
              onClick={handleCreateProteinPrep}
              title="Create protein preparation registry entry"
            >
              Create prep
            </button>
          ) : null}
          {renderChainButton()}
        </div>
        {renderChainPanel()}
        {renderErrorList(["a280", "dilutionFactor", "pathLength", "volumeUl", "aliquotSizeUl", "aliquotCount"])}
        <div className="labbook-widget-calc-body">
          <div className="labbook-widget-calc-inputs">
            <div className="labbook-widget-calc-field">
              <label>A280</label>
              <input
                type="number"
                step="0.001"
                className={`labbook-widget-input${hasError("a280") ? " labbook-widget-input--error" : ""}`}
                value={a280Display == null ? "" : String(a280Display)}
                disabled={!editable || a280Linked}
                onChange={(event) => updateNumberMeasurement("a280", event.target.value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("a280")}
            </div>
            <div className="labbook-widget-calc-field">
              <label>Dilution</label>
              <input
                type="number"
                className={`labbook-widget-input${hasError("dilutionFactor") ? " labbook-widget-input--error" : ""}`}
                value={dilutionDisplay == null ? "" : String(dilutionDisplay)}
                disabled={!editable || dilutionLinked}
                onChange={(event) => updateNumberMeasurement("dilutionFactor", event.target.value)}
                onKeyDown={handleWidgetInputKeyDown}
                style={{ width: 50 }}
              />
              {renderFieldError("dilutionFactor")}
            </div>
            <div className="labbook-widget-calc-field">
              <label>
                Volume (<span className="labbook-widget-unit">µL</span>)
              </label>
              <input
                type="number"
                step="0.01"
                className={`labbook-widget-input labbook-widget-input--number${hasError("volumeUl") ? " labbook-widget-input--error" : ""}`}
                value={volumeDisplay == null ? "" : String(volumeDisplay)}
                disabled={!editable || volumeLinked}
                onChange={(event) => updateNumberMeasurement("volumeUl", event.target.value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("volumeUl")}
            </div>
            <div className="labbook-widget-calc-field">
              <label>
                Aliquot size (<span className="labbook-widget-unit">µL</span>)
              </label>
              <input
                type="number"
                step="0.01"
                className={`labbook-widget-input labbook-widget-input--number${hasError("aliquotSizeUl") ? " labbook-widget-input--error" : ""}`}
                value={aliquotSizeDisplay == null ? "" : String(aliquotSizeDisplay)}
                disabled={!editable || aliquotSizeLinked}
                onChange={(event) => updateNumberMeasurement("aliquotSizeUl", event.target.value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("aliquotSizeUl")}
            </div>
            <div className="labbook-widget-calc-field">
              <label>Aliquot count</label>
              <input
                type="number"
                className={`labbook-widget-input labbook-widget-input--number${hasError("aliquotCount") ? " labbook-widget-input--error" : ""}`}
                value={aliquotCountDisplay == null ? "" : String(aliquotCountDisplay)}
                disabled={!editable || aliquotCountLinked}
                onChange={(event) => updateNumberMeasurement("aliquotCount", event.target.value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("aliquotCount")}
            </div>
          </div>
          <span className="labbook-widget-calc-arrow">→</span>
          <div className="labbook-widget-calc-results">
            <div className="labbook-widget-calc-result">
              <span className="labbook-widget-calc-result-value">{uM != null ? formatFixed(uM, 2) : "—"}</span>
              <span className="labbook-widget-calc-result-unit">uM</span>
            </div>
            <div className="labbook-widget-calc-result">
              <span className="labbook-widget-calc-result-value">{mgMl != null ? formatFixed(mgMl, 2) : "—"}</span>
              <span className="labbook-widget-calc-result-unit">mg/mL</span>
            </div>
            <div className="labbook-widget-calc-result">
              <span className="labbook-widget-calc-result-value">{totalMg != null ? formatFixed(totalMg, 2) : "—"}</span>
              <span className="labbook-widget-calc-result-unit">mg</span>
            </div>
            <div className="labbook-widget-calc-result">
              <span className="labbook-widget-calc-result-value">{totalNmol != null ? formatFixed(totalNmol, 1) : "—"}</span>
              <span className="labbook-widget-calc-result-unit">nmol</span>
            </div>
          </div>
        </div>
      </NodeViewWrapper>
    );
  }

  // ---------------------------------------------------------------------------
  // Results summary
  // ---------------------------------------------------------------------------
  if (normalizedType === "resultsSummary" || normalizedType === "proteinPrepSummary") {
    const proteinNameRaw = String(
      resolvedMeasurements.proteinName ??
        measurements.proteinName ??
        from.proteinName ??
        from.registryName ??
        outputs.proteinName ??
        ""
    ).trim();
    const proteinName = proteinNameRaw || "Protein prep";

    const concentrationMgMlResolved = asNumber(
      resolvedMeasurements.concentrationMgMl ?? resolvedMeasurements.mgMl
    );
    const concentrationUmResolved = asNumber(
      resolvedMeasurements.concentrationUm ?? resolvedMeasurements.uM
    );
    const volumeResolved = asNumber(resolvedMeasurements.volumeMl ?? resolvedMeasurements.volume);
    const mwResolved = asNumber(resolvedMeasurements.molecularWeightDa);

    const derived = computeResultsSummary({
      concentrationMgMl: concentrationMgMlResolved,
      concentrationUm: concentrationUmResolved,
      volumeMl: volumeResolved,
      molecularWeightDa: mwResolved
    });

    const concentrationMgMlOut = asNumber(outputs.concentrationMgMl) ?? derived.concentrationMgMl;
    const concentrationUmOut = asNumber(outputs.concentrationUm) ?? derived.concentrationUm;
    const totalMgOut = asNumber(outputs.totalMg) ?? derived.totalMg;
    const totalNmolOut = asNumber(outputs.totalNmol) ?? derived.totalNmol;

    const concentrationMgMlDisplay = getDisplayValue(
      measurements.concentrationMgMl,
      resolvedMeasurements.concentrationMgMl ?? resolvedMeasurements.mgMl
    );
    const concentrationUmDisplay = getDisplayValue(
      measurements.concentrationUm,
      resolvedMeasurements.concentrationUm ?? resolvedMeasurements.uM
    );
    const volumeRaw = measurements.volumeMl ?? measurements.volume;
    const volumeDisplay = getDisplayValue(volumeRaw, resolvedMeasurements.volumeMl ?? resolvedMeasurements.volume);
    const mwDisplay = getDisplayValue(measurements.molecularWeightDa, resolvedMeasurements.molecularWeightDa);
    const aliquotSizeDisplay = getDisplayValue(
      measurements.aliquotSizeUl ?? measurements.aliquotSize,
      resolvedMeasurements.aliquotSizeUl ?? resolvedMeasurements.aliquotSize
    );
    const aliquotCountDisplay = getDisplayValue(
      measurements.aliquotCount,
      resolvedMeasurements.aliquotCount
    );

    const updateNumberMeasurement = (key: string, raw: string) => {
      const trimmed = raw.trim();
      const parsed = trimmed ? Number(trimmed) : NaN;
      const nextMeasurements = { ...measurements };
      (nextMeasurements as any)[key] = Number.isFinite(parsed) ? parsed : null;
      updateWidgetJson({ ...widget, measurements: nextMeasurements });
    };

    const resolvedAliquotSize = asNumber(
      resolvedMeasurements.aliquotSizeUl ?? resolvedMeasurements.aliquotSize
    );
    const resolvedAliquotCount = asNumber(resolvedMeasurements.aliquotCount);
    const createdRegistryId = widget.createdRegistryId;
    const openRegistryFromWidget = props.extension?.options?.onOpenRegistryFromWidget;
    const getLatestWidgetState = () => {
      if (!props.editor || typeof props.getPos !== "function") {
        return { widget, resolved: resolvedMeasurements };
      }
      const pos = props.getPos();
      if (typeof pos !== "number") {
        return { widget, resolved: resolvedMeasurements };
      }
      const node = props.editor.state.doc.nodeAt(pos);
      if (!node) {
        return { widget, resolved: resolvedMeasurements };
      }
      const encoded = node.attrs?.widgetJson as string | undefined;
      const decoded = encoded ? decodeWidget(encoded) : null;
      const currentWidget: Widget = decoded ? { ...decoded, id: widgetId } : widget;
      const context = collectWidgetContext(props.editor, pos, widgetId);
      const resolved = resolveWidgetMeasurements(currentWidget.measurements ?? {}, context);
      return { widget: currentWidget, resolved };
    };
    const handleCreateProteinPrep = () => {
      if (!openRegistryFromWidget) return;
      const { widget: latestWidget, resolved } = getLatestWidgetState();
      const latestMeasurements = latestWidget.measurements ?? {};
      const latestOutputs = latestWidget.outputs ?? {};
      const latestFrom: any = latestWidget.computedFrom ?? {};
      const domValues = (() => {
        if (!props.editor) return {};
        const domNode = props.editor.view.dom.querySelector(
          `[data-widget="${widgetId}"]`
        ) as HTMLElement | null;
        if (!domNode) return {};
        const inputs = Array.from(domNode.querySelectorAll<HTMLInputElement>(".labbook-widget-results-inputs input"));
        const parseInput = (index: number) => {
          const value = inputs[index]?.value?.trim();
          if (!value) return null;
          const parsed = Number(value);
          return Number.isFinite(parsed) ? parsed : null;
        };
        return {
          concentrationMgMl: parseInput(0),
          concentrationUm: parseInput(1),
          volumeMl: parseInput(2),
          molecularWeightDa: parseInput(3),
          aliquotSizeUl: parseInput(4),
          aliquotCount: parseInput(5)
        };
      })();
      const latestProteinNameRaw = String(
        (resolved as any).proteinName ??
          (latestMeasurements as any).proteinName ??
          latestFrom.proteinName ??
          latestFrom.registryName ??
          (latestOutputs as any).proteinName ??
          ""
      ).trim();
      const latestProteinName = latestProteinNameRaw || "Protein prep";
      const latestConcentrationMgMlResolved =
        asNumber((resolved as any).concentrationMgMl ?? (resolved as any).mgMl) ??
        asNumber((domValues as any).concentrationMgMl);
      const latestConcentrationUmResolved =
        asNumber((resolved as any).concentrationUm ?? (resolved as any).uM) ??
        asNumber((domValues as any).concentrationUm);
      const latestVolumeResolved =
        asNumber((resolved as any).volumeMl ?? (resolved as any).volume) ??
        asNumber((domValues as any).volumeMl);
      const latestMwResolved =
        asNumber((resolved as any).molecularWeightDa) ??
        asNumber((domValues as any).molecularWeightDa);
      const latestDerived = computeResultsSummary({
        concentrationMgMl: latestConcentrationMgMlResolved,
        concentrationUm: latestConcentrationUmResolved,
        volumeMl: latestVolumeResolved,
        molecularWeightDa: latestMwResolved
      });
      const latestConcentrationMgMlOut =
        asNumber((latestOutputs as any).concentrationMgMl) ?? latestDerived.concentrationMgMl;
      const latestConcentrationUmOut =
        asNumber((latestOutputs as any).concentrationUm) ?? latestDerived.concentrationUm;
      const latestAliquotSize =
        asNumber((resolved as any).aliquotSizeUl ?? (resolved as any).aliquotSize) ??
        asNumber((domValues as any).aliquotSizeUl);
      const latestAliquotCount =
        asNumber((resolved as any).aliquotCount) ?? asNumber((domValues as any).aliquotCount);
      const prefill: WidgetRegistryPrefill = {
        proteinName: latestProteinName,
        concentrationMgMl: latestConcentrationMgMlOut ?? latestConcentrationMgMlResolved,
        concentrationUm: latestConcentrationUmOut ?? latestConcentrationUmResolved,
        volumeMl: latestVolumeResolved,
        molecularWeightDa: latestMwResolved,
        aliquotSizeUl: latestAliquotSize,
        aliquotCount: latestAliquotCount
      };
      openRegistryFromWidget(latestWidget, prefill);
    };
    const canCreateRegistry = editable && !createdRegistryId;

    return (
      <NodeViewWrapper
        ref={widgetRef}
        className="labbook-widget labbook-widget-results"
        data-widget-type={widget.type}
        data-editable={editable ? "true" : "false"}
        data-show-label="false"
        style={widgetSizeStyle}
        {...widgetDataAttrs}
      >
        <div className="labbook-widget-results-header">
          {renderBadge("Results")}
          {renderDebugId()}
          <span className="labbook-widget-results-name">{proteinName}</span>
          {createdRegistryId ? (
            <span className="labbook-widget-link">Registry #{createdRegistryId}</span>
          ) : null}
          {canCreateRegistry ? (
            <button
              type="button"
              className="ghost small"
              onClick={handleCreateProteinPrep}
              title="Create protein preparation registry entry"
            >
              Create prep
            </button>
          ) : null}
          {renderChainButton()}
        </div>
        {renderChainPanel()}
        {validation.errors.length > 0 ? (
          <div className="labbook-widget-errors">
            {validation.errors.map((msg) => (
              <span key={msg} className="labbook-widget-error">
                {msg}
              </span>
            ))}
          </div>
        ) : null}
        <div className="labbook-widget-results-body">
          <div className="labbook-widget-results-inputs">
            <div className="labbook-widget-results-field">
              <label>Conc (mg/mL)</label>
              <input
                type="number"
                className={`labbook-widget-input labbook-widget-input--number${hasError("concentrationMgMl") ? " labbook-widget-input--error" : ""}`}
                value={concentrationMgMlDisplay == null ? "" : String(concentrationMgMlDisplay)}
                disabled={!editable || isLinkedValue(measurements.concentrationMgMl)}
                onInput={(event) => updateNumberMeasurement("concentrationMgMl", (event.currentTarget as HTMLInputElement).value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("concentrationMgMl")}
            </div>
            <div className="labbook-widget-results-field">
              <label>
                Conc (<span className="labbook-widget-unit">µM</span>)
              </label>
              <input
                type="number"
                className={`labbook-widget-input labbook-widget-input--number${hasError("concentrationUm") ? " labbook-widget-input--error" : ""}`}
                value={concentrationUmDisplay == null ? "" : String(concentrationUmDisplay)}
                disabled={!editable || isLinkedValue(measurements.concentrationUm)}
                onInput={(event) => updateNumberMeasurement("concentrationUm", (event.currentTarget as HTMLInputElement).value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("concentrationUm")}
            </div>
            <div className="labbook-widget-results-field">
              <label>Volume (mL)</label>
              <input
                type="number"
                className={`labbook-widget-input labbook-widget-input--number${hasError("volumeMl") ? " labbook-widget-input--error" : ""}`}
                value={volumeDisplay == null ? "" : String(volumeDisplay)}
                disabled={!editable || isLinkedValue(volumeRaw)}
                onInput={(event) => updateNumberMeasurement("volumeMl", (event.currentTarget as HTMLInputElement).value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("volumeMl")}
            </div>
            <div className="labbook-widget-results-field">
              <label>MW (Da)</label>
              <input
                type="number"
                className={`labbook-widget-input labbook-widget-input--number${hasError("molecularWeightDa") ? " labbook-widget-input--error" : ""}`}
                value={mwDisplay == null ? "" : String(mwDisplay)}
                disabled={!editable || isLinkedValue(measurements.molecularWeightDa)}
                onInput={(event) => updateNumberMeasurement("molecularWeightDa", (event.currentTarget as HTMLInputElement).value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("molecularWeightDa")}
            </div>
            <div className="labbook-widget-results-field">
              <label>
                Aliquot size (<span className="labbook-widget-unit">µL</span>)
              </label>
              <input
                type="number"
                className={`labbook-widget-input labbook-widget-input--number${hasError("aliquotSizeUl") ? " labbook-widget-input--error" : ""}`}
                value={aliquotSizeDisplay == null ? "" : String(aliquotSizeDisplay)}
                disabled={!editable || isLinkedValue(measurements.aliquotSizeUl ?? measurements.aliquotSize)}
                onInput={(event) => updateNumberMeasurement("aliquotSizeUl", (event.currentTarget as HTMLInputElement).value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("aliquotSizeUl")}
            </div>
            <div className="labbook-widget-results-field">
              <label>Aliquot count</label>
              <input
                type="number"
                className={`labbook-widget-input labbook-widget-input--number${hasError("aliquotCount") ? " labbook-widget-input--error" : ""}`}
                value={aliquotCountDisplay == null ? "" : String(aliquotCountDisplay)}
                disabled={!editable || isLinkedValue(measurements.aliquotCount)}
                onInput={(event) => updateNumberMeasurement("aliquotCount", (event.currentTarget as HTMLInputElement).value)}
                onKeyDown={handleWidgetInputKeyDown}
              />
              {renderFieldError("aliquotCount")}
            </div>
          </div>
          <div className="labbook-widget-results-outputs">
            <div className="labbook-widget-results-output">
              <span className="labbook-widget-results-label">Conc (mg/mL)</span>
              <span className="labbook-widget-results-value">
                {concentrationMgMlOut != null ? formatFixed(concentrationMgMlOut, 2) : "—"}
              </span>
              <span className="labbook-widget-results-unit">mg/mL</span>
            </div>
            <div className="labbook-widget-results-output">
              <span className="labbook-widget-results-label">
                Conc (<span className="labbook-widget-unit">µM</span>)
              </span>
              <span className="labbook-widget-results-value">
                {concentrationUmOut != null ? formatFixed(concentrationUmOut, 2) : "—"}
              </span>
              <span className="labbook-widget-results-unit">µM</span>
            </div>
            <div className="labbook-widget-results-output">
              <span className="labbook-widget-results-label">Total</span>
              <span className="labbook-widget-results-value">
                {totalMgOut != null ? formatFixed(totalMgOut, 2) : "—"}
              </span>
              <span className="labbook-widget-results-unit">mg</span>
            </div>
            <div className="labbook-widget-results-output">
              <span className="labbook-widget-results-label">Total</span>
              <span className="labbook-widget-results-value">
                {totalNmolOut != null ? formatFixed(totalNmolOut, 1) : "—"}
              </span>
              <span className="labbook-widget-results-unit">nmol</span>
            </div>
          </div>
        </div>
      </NodeViewWrapper>
    );
  }

  // ---------------------------------------------------------------------------
  // Form field
  // ---------------------------------------------------------------------------
  if (normalizedType === "formField") {
    const label = String(measurements?.label ?? "Field").trim();
    const unit = String(measurements?.unit ?? "").trim();
    const showLabel = measurements?.showLabel === true;
    const hideLabel = measurements?.hideLabel === true;

    const inputType = String(measurements?.inputType ?? "text").trim();
    const optionsCsv = String(measurements?.optionsCsv ?? "");
    const registryKind = String(measurements?.registryKind ?? "").trim();
    const value = measurements?.value ?? "";
    const linkedValue = isLinkedValue(value);
    const resolvedValue = resolveWidgetReferenceValue(value, contextWidgets);
    const displayValue = getDisplayValue(value, resolvedValue);
    const inputErrorClass = hasError("value") ? " labbook-widget-input--error" : "";

    const options = optionsCsv
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);

    const setValue = (nextValue: unknown) => {
      const nextMeasurements = { ...(widget.measurements ?? {}), value: nextValue };
      const nextWidget: Widget = { ...widget, id: widgetId, measurements: nextMeasurements };

      if (inputType === "registry") {
        const id = asNumber(nextValue);
        const all = window.__labbookRegistryItems ?? [];
        const selected = id != null ? all.find((item) => item.id === id) ?? null : null;
        nextWidget.outputs = {
          ...(nextWidget.outputs ?? {}),
          value: selected?.name ?? null,
          registryId: selected?.id ?? null,
          registryName: selected?.name ?? null,
          registryKind: selected?.kind ?? null
        };
      } else {
        nextWidget.outputs = { ...(nextWidget.outputs ?? {}), value: nextValue == null ? null : nextValue };
      }

      updateWidgetJson(nextWidget);
    };

    const renderDisplay = (display: string) => {
      const trimmed = display.trim();
      if (!trimmed) {
        return <span className="labbook-widget-display labbook-widget-display--empty">—</span>;
      }
      return <span className="labbook-widget-display">{trimmed}</span>;
    };

    const renderInput = () => {
      if (!editable) {
        if (inputType === "registry") {
          const display = String(outputs?.registryName ?? outputs?.value ?? "");
          return renderDisplay(display);
        }
        return renderDisplay(displayValue == null ? "" : String(displayValue));
      }

      if (linkedValue) {
        return renderDisplay(displayValue == null ? "" : String(displayValue));
      }

      if (inputType === "select") {
        return (
          <select
            className={`labbook-widget-input labbook-widget-input--select${inputErrorClass}`}
            aria-label={label || "Select"}
            value={typeof value === "string" ? value : String(value ?? "")}
            onChange={(event) => setValue(event.target.value)}
          >
            <option value="">Select…</option>
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        );
      }

      if (inputType === "date") {
        return (
          <input
            className={`labbook-widget-input labbook-widget-input--date${inputErrorClass}`}
            aria-label={label || "Date"}
            type="date"
            value={typeof value === "string" ? value : ""}
            onChange={(event) => setValue(event.target.value)}
          />
        );
      }

      if (inputType === "number") {
        return (
          <input
            className={`labbook-widget-input labbook-widget-input--number${inputErrorClass}`}
            aria-label={label || "Number"}
            type="number"
            value={value == null ? "" : String(value)}
            onChange={(event) => {
              const raw = event.target.value;
              if (!raw.trim()) {
                setValue(null);
                return;
              }
              const parsed = Number(raw);
              setValue(Number.isFinite(parsed) ? parsed : null);
            }}
          />
        );
      }

      if (inputType === "registry") {
        const all = window.__labbookRegistryItems ?? [];
        const filtered = registryKind ? all.filter((item) => item.kind === registryKind) : all;
        const selected = asNumber(value);
        return (
          <select
            className={`labbook-widget-input labbook-widget-input--registry${inputErrorClass}`}
            aria-label={label || "Registry"}
            value={selected != null ? String(selected) : ""}
            onChange={(event) => {
              const raw = event.target.value;
              if (!raw) {
                setValue(null);
                return;
              }
              const parsed = Number(raw);
              setValue(Number.isFinite(parsed) ? parsed : null);
            }}
          >
            <option value="">Select…</option>
            {filtered.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        );
      }

      return (
        <input
          className={`labbook-widget-input labbook-widget-input--text${inputErrorClass}`}
          aria-label={label || "Text"}
          type="text"
          value={typeof value === "string" ? value : String(value ?? "")}
          onChange={(event) => setValue(event.target.value)}
        />
      );
    };

    const shouldRenderLabel = !!label && !hideLabel;
    const labelText = label && !label.endsWith(":") ? `${label}:` : label;

    const registryIcon = (
      <svg fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <path
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="2"
          d="M19 11H5m14 0a2 2 0 012 2v6a2 2 0 01-2 2H5a2 2 0 01-2-2v-6a2 2 0 012-2m14 0V9a2 2 0 00-2-2M5 11V9a2 2 0 012-2m0 0V5a2 2 0 012-2h6a2 2 0 012 2v2M7 7h10"
        />
      </svg>
    );

    const isRegistry = inputType === "registry";
    const badgeLabel = isRegistry
      ? String(outputs?.registryKind ?? registryKind ?? "Registry").trim() || "Registry"
      : "Field";
    const wrapperClassName = isRegistry ? "labbook-widget labbook-widget-gold" : "labbook-widget";

    // In read-only mode, render registry pickers as gold link widgets.
    if (!editable && inputType === "registry" && outputs?.registryId) {
      const kind = String(outputs.registryKind ?? registryKind ?? "Registry").trim();
      const name = String(outputs.registryName ?? outputs.value ?? "").trim();
      const id = asNumber(outputs.registryId);
      return (
        <NodeViewWrapper
          ref={widgetRef}
          className="labbook-widget labbook-widget-gold"
          data-widget-type="registryLink"
          data-editable={editable ? "true" : "false"}
          data-show-label={showLabel ? "true" : "false"}
          style={widgetSizeStyle}
          {...widgetDataAttrs}
        >
          {renderBadge(kind || "Registry", registryIcon)}
          {renderDebugId()}
          <div className="labbook-widget-content">
            <span className="labbook-widget-value">{name || "—"}</span>
            {id != null ? <span className="labbook-widget-link">Registry #{id}</span> : null}
          </div>
        </NodeViewWrapper>
      );
    }

    return (
      <NodeViewWrapper
        ref={widgetRef}
        className={wrapperClassName}
        data-widget-type="formField"
        data-input-type={inputType}
        data-editable={editable ? "true" : "false"}
        data-show-label={showLabel ? "true" : "false"}
        style={widgetSizeStyle}
        {...widgetDataAttrs}
      >
        {renderBadge(badgeLabel, isRegistry ? registryIcon : undefined)}
        {renderDebugId()}
        {shouldRenderLabel ? <span className="labbook-widget-label">{labelText}</span> : null}
        {renderInput()}
        {renderFieldError("value")}
        {unit ? <span className="labbook-widget-unit">{unit}</span> : null}
        {renderChainButton()}
        {renderChainPanel()}
        {renderErrorList(["value"])}
      </NodeViewWrapper>
    );
  }

  // ---------------------------------------------------------------------------
  // Calculated field
  // ---------------------------------------------------------------------------
  if (normalizedType === "calculatedField") {
    const label = String(measurements?.label ?? "Calculated").trim();
    const unit = String(measurements?.unit ?? "").trim();
    const showLabel = measurements?.showLabel === true;
    const hideLabel = measurements?.hideLabel === true;

    const value = outputs?.value;
    const hasValue = !(value == null || value === "");
    const shouldRenderLabel = !!label && !hideLabel;
    const labelText = label && !label.endsWith(":") ? `${label}:` : label;

    return (
      <NodeViewWrapper
        ref={widgetRef}
        className="labbook-widget"
        data-widget-type="calculatedField"
        data-editable={editable ? "true" : "false"}
        data-show-label={showLabel ? "true" : "false"}
        style={widgetSizeStyle}
        {...widgetDataAttrs}
      >
        {renderBadge("Calc")}
        {renderDebugId()}
        {shouldRenderLabel ? <span className="labbook-widget-label">{labelText}</span> : null}
        <span className={hasValue ? "labbook-widget-output" : "labbook-widget-output labbook-widget-display--empty"}>
          {hasValue ? String(value) : "—"}
        </span>
        {unit ? <span className="labbook-widget-unit">{unit}</span> : null}
        {renderErrorList()}
      </NodeViewWrapper>
    );
  }

  // ---------------------------------------------------------------------------
  // Fallback
  // ---------------------------------------------------------------------------
  return (
    <NodeViewWrapper
      ref={widgetRef}
      className="labbook-widget"
      data-widget-type={widget.type}
      data-editable={editable ? "true" : "false"}
      data-show-label="true"
      style={widgetSizeStyle}
      {...widgetDataAttrs}
    >
      {renderBadge("Widget")}
      {renderDebugId()}
      <span className="labbook-widget-label">{widget.type || `Widget #${widgetId}`}</span>
      {editable ? (
        <button
          type="button"
          className="ghost small"
          onClick={() =>
            updateWidgetJson({
              ...widget,
              type: "formField",
              measurements: { label: `Field ${widgetId}`, inputType: "text", value: "" },
              outputs: { value: "" }
            })
          }
        >
          Initialize
        </button>
      ) : null}
    </NodeViewWrapper>
  );
}

export const LabbookWidgetExtension = Node.create({
  name: "labbookWidget",
  group: "block",
  atom: true,
  selectable: true,
  addOptions() {
    return {
      onOpenRegistryFromWidget: null as ((widget: Widget, prefill: WidgetRegistryPrefill) => void) | null,
      onRegistryUsageChange: null as ((registryId: number, aliquotsUsed: number) => void) | null
    };
  },

  addAttributes() {
    return {
      widgetId: {
        default: 0,
        parseHTML: (element) => element.getAttribute("data-widget"),
        renderHTML: (attributes) => ({
          "data-widget": attributes.widgetId
        })
      },
      widgetJson: {
        default: null,
        parseHTML: (element) => element.getAttribute("data-widget-json"),
        renderHTML: (attributes) =>
          attributes.widgetJson
            ? { "data-widget-json": attributes.widgetJson }
            : {}
      }
    };
  },

  parseHTML() {
    return [{ tag: "div[data-widget]" }];
  },

  renderHTML({ HTMLAttributes }) {
    return ["div", mergeAttributes(HTMLAttributes)];
  },

  addNodeView() {
    return ReactNodeViewRenderer(LabbookWidgetView);
  },

  addProseMirrorPlugins() {
    return [WidgetOutputPlugin];
  }
});
