import type { Widget } from "./types";
import { normalizeWidgetType } from "./widgetTypes";
import { widgetTypes } from "../../server/src/shared/widgetTypes";
import { asNumber, resolveWidgetMeasurements } from "../../server/src/shared/widgetComputations";

export type WidgetValidationResult = {
  errors: string[];
  fieldErrors: Record<string, string[]>;
};

type FieldDefinition = {
  type: "number" | "string" | "date" | "select" | "object";
  required?: boolean;
  label?: string;
  validation?: { min?: number; max?: number };
};

const widgetTypeMap = new Map(widgetTypes.map((def) => [def.type, def]));

function addFieldError(result: WidgetValidationResult, field: string, message: string) {
  if (!result.fieldErrors[field]) result.fieldErrors[field] = [];
  result.fieldErrors[field].push(message);
}

function hasFieldError(result: WidgetValidationResult, field: string) {
  return (result.fieldErrors[field] ?? []).length > 0;
}

function isEmptyValue(value: unknown, fieldType: FieldDefinition["type"]) {
  if (value == null) return true;
  if (fieldType === "number") return asNumber(value) == null;
  if (fieldType === "string" || fieldType === "date" || fieldType === "select") {
    return String(value).trim() === "";
  }
  if (fieldType === "object") return typeof value !== "object" || value == null;
  return false;
}

export function validateWidget(widget: Widget, contextWidgets: Widget[]): WidgetValidationResult {
  const normalizedType = normalizeWidgetType(widget.type);
  const definition = widgetTypeMap.get(normalizedType);
  const result: WidgetValidationResult = { errors: [], fieldErrors: {} };
  if (!definition?.measurements) return result;

  const resolved = resolveWidgetMeasurements(widget.measurements ?? {}, contextWidgets);

  Object.entries(definition.measurements as Record<string, FieldDefinition>).forEach(([field, def]) => {
    const raw = (resolved as Record<string, unknown>)[field];
    if (def.required && isEmptyValue(raw, def.type)) {
      const label = def.label ?? field;
      addFieldError(result, field, `${label} is required.`);
      return;
    }

    if (def.type === "number" && !isEmptyValue(raw, def.type)) {
      const num = asNumber(raw);
      if (num == null) {
        const label = def.label ?? field;
        addFieldError(result, field, `${label} must be a number.`);
        return;
      }
      if (def.validation?.min != null && num < def.validation.min) {
        const label = def.label ?? field;
        addFieldError(result, field, `${label} must be ≥ ${def.validation.min}.`);
      }
      if (def.validation?.max != null && num > def.validation.max) {
        const label = def.label ?? field;
        addFieldError(result, field, `${label} must be ≤ ${def.validation.max}.`);
      }
    }
  });

  if (normalizedType === "a280Calculator") {
    const epsilon = asNumber(
      (resolved as any)?.molarExtinctionCoeff ?? (resolved as any)?.extinctionCoeff
    );
    if ((epsilon == null || epsilon <= 0) && !hasFieldError(result, "molarExtinctionCoeff")) {
      addFieldError(result, "molarExtinctionCoeff", "ε280 must be > 0.");
    }
    const mw = asNumber((resolved as any)?.molecularWeightDa);
    if ((mw == null || mw <= 0) && !hasFieldError(result, "molecularWeightDa")) {
      addFieldError(result, "molecularWeightDa", "Molecular weight is required.");
    }
  }

  if (normalizedType === "proteinParams") {
    const nameAlias = (resolved as any)?.proteinName;
    if (nameAlias && result.fieldErrors.name) {
      delete result.fieldErrors.name;
    }
    const epsilonAlias = asNumber((resolved as any)?.molarExtinctionCoeff);
    if (epsilonAlias != null && result.fieldErrors.extinctionCoeff) {
      delete result.fieldErrors.extinctionCoeff;
    }
    const epsilon = asNumber((resolved as any)?.extinctionCoeff ?? (resolved as any)?.molarExtinctionCoeff);
    if ((epsilon == null || epsilon <= 0) && !hasFieldError(result, "extinctionCoeff")) {
      addFieldError(result, "extinctionCoeff", "ε280 must be > 0.");
    }
    const mw = asNumber((resolved as any)?.molecularWeightDa);
    if ((mw == null || mw <= 0) && !hasFieldError(result, "molecularWeightDa")) {
      addFieldError(result, "molecularWeightDa", "Molecular weight is required.");
    }
  }

  if (normalizedType === "resultsSummary" || normalizedType === "proteinPrepSummary") {
    const concentrationMgMl = asNumber((resolved as any)?.concentrationMgMl ?? (resolved as any)?.mgMl);
    const concentrationUm = asNumber((resolved as any)?.concentrationUm ?? (resolved as any)?.uM);
    if (concentrationMgMl == null && concentrationUm == null) {
      result.errors.push("Provide a concentration (mg/mL or µM).");
    }
    const volumeMl = asNumber((resolved as any)?.volumeMl ?? (resolved as any)?.volume);
    if (volumeMl == null && !hasFieldError(result, "volumeMl")) {
      addFieldError(result, "volumeMl", "Volume is required.");
    }
  }

  return result;
}
