import { injectWidgetsIntoHtml, nextWidgetId, shiftWidgetIds } from "../../widgets";
import type { RegistryItem, Widget } from "../../types";

export type TemplateVariableMode = "text" | "registry";
export type TemplateApplyMode = "replace" | "insert";

export type TemplateVariable = {
  name: string;
  mode: TemplateVariableMode;
  value: string;
  registryId: string;
  field: string;
};

const templateVarPattern = /\{\{\s*([^}]+?)\s*\}\}/g;

export function extractTemplateVariables(html: string): string[] {
  const matches = Array.from(html.matchAll(templateVarPattern));
  const variables = new Set<string>();
  matches.forEach((match) => {
    const key = match[1]?.trim() ?? "";
    if (!key) return;
    if (key.startsWith("registry:")) return;
    if (key.startsWith("widget:")) return;
    variables.add(key);
  });
  return Array.from(variables);
}

export function createTemplateVariableItems(names: string[]): TemplateVariable[] {
  return names.map((name) => ({
    name,
    mode: "text",
    value: "",
    registryId: "",
    field: "name"
  }));
}

export function getRegistryFieldOptions(kind: string | null) {
  const base = [
    { id: "name", label: "Name" },
    { id: "kind", label: "Kind" },
    { id: "description", label: "Description" }
  ];
  if (kind === "Plasmid") {
    base.push(
      { id: "plasmidId", label: "Plasmid ID" },
      { id: "insert", label: "Insert" },
      { id: "backbone", label: "Backbone" },
      { id: "resistance", label: "Resistance" },
      { id: "status", label: "Status" },
      { id: "location", label: "Location" },
      { id: "primers", label: "Primers" },
      { id: "concentrationNgUl", label: "Concentration (ng/uL)" },
      { id: "sequenced", label: "Sequenced?" },
      { id: "sequenceAA", label: "Sequence (AA)" },
      { id: "comments", label: "Comments" }
    );
  }
  if (kind === "Protein preparation") {
    base.push(
      { id: "aliquotLabel", label: "Aliquot label" },
      { id: "proteinRefId", label: "Theoretical Protein" },
      { id: "concentrationMgMl", label: "Concentration (mg/mL)" },
      { id: "concentrationUm", label: "Concentration (uM)" },
      { id: "a260a280", label: "A260/A280" },
      { id: "storageBuffer", label: "Storage buffer" },
      { id: "aliquotSizeUl", label: "Aliquot size (uL)" },
      { id: "plasmidRefId", label: "Plasmid" },
      { id: "expressionSystem", label: "Expression system" },
      { id: "species", label: "Species" },
      { id: "available", label: "Available?" },
      { id: "preppedBy", label: "Prepped by" },
      { id: "preppedOn", label: "Prepped on" },
      { id: "aliquotCount", label: "# Aliquots" },
      { id: "location", label: "Location" }
    );
  }
  if (kind === "Expression") {
    base.push(
      { id: "expressionPlasmidRefId", label: "Plasmid" },
      { id: "expressionStrain", label: "Expression strain" },
      { id: "virusRefId", label: "Virus used" },
      { id: "virusVolume", label: "Volume of virus used" },
      { id: "startDate", label: "Start date" },
      { id: "harvestDate", label: "Harvest date" },
      { id: "volumePerFlaskL", label: "Volume per flask (L)" },
      { id: "media", label: "Media" },
      { id: "totalVolumeL", label: "Total volume (L)" },
      { id: "iptgMm", label: "[IPTG] induction (mM)" },
      { id: "odInduction", label: "OD induction" },
      { id: "temperature", label: "Temperature" },
      { id: "inductionTime", label: "Induction time" },
      { id: "aliquot", label: "Aliquot" },
      { id: "yfpAtHarvest", label: "YFP at harvest" },
      { id: "purified", label: "Purified?" },
      { id: "expressionComment", label: "Comment" },
      { id: "location", label: "Location" }
    );
  }
  if (kind === "Papers") {
    base.push(
      { id: "paperTitle", label: "Title" },
      { id: "paperAuthors", label: "Authors" },
      { id: "paperJournal", label: "Journal" },
      { id: "paperYear", label: "Year" },
      { id: "paperDoi", label: "DOI" },
      { id: "paperUrl", label: "Paper URL" },
      { id: "paperPdfUrl", label: "PDF URL" },
      { id: "paperAbstract", label: "Abstract" }
    );
  }
  if (kind === "Primers") {
    base.push(
      { id: "primerId", label: "ID" },
      { id: "primerType", label: "Type" },
      { id: "primerSequence", label: "Sequence" },
      { id: "primerLength", label: "Length" },
      { id: "primerMw", label: "MW" },
      { id: "primerGcContent", label: "GC content" },
      { id: "primerTm", label: "Melting T (°C)" },
      { id: "primerCompany", label: "Company" },
      { id: "primerPurification", label: "Purification" },
      { id: "primerScaleUmol", label: "Scale (µmol)" },
      { id: "primerYieldUg", label: "Yield (µg)" },
      { id: "primerYieldNmol", label: "Yield (nmol)" },
      { id: "primerConcentrationUm", label: "Concentration (µM)" },
      { id: "primerConcentrationNgUl", label: "Concentration (ng/µL)" },
      { id: "primerComment", label: "Comment" }
    );
  }
  if (kind === "Cryo-EM Grid") {
    base.push(
      { id: "gridId", label: "Grid ID" },
      { id: "gridProject", label: "Project" },
      { id: "gridType", label: "Grid type" },
      { id: "gridMaterial", label: "Material" },
      { id: "gridMeshSize", label: "Mesh size" },
      { id: "gridHoleSize", label: "Hole size" },
      { id: "gridThickness", label: "Thickness" },
      { id: "gridLotNumber", label: "Lot number" },
      { id: "gridStorageLocation", label: "Storage location" },
      { id: "gridStatus", label: "Status" },
      { id: "sampleRefId", label: "Sample (Protein prep)" },
      { id: "sampleConcentration", label: "Sample concentration" },
      { id: "sampleBuffer", label: "Sample buffer" },
      { id: "sampleAdditives", label: "Sample additives" },
      { id: "appliedVolumeUl", label: "Applied volume (uL)" },
      { id: "blotTimeS", label: "Blot time (s)" },
      { id: "blotForce", label: "Blot force" },
      { id: "humidityPercent", label: "Humidity (%)" },
      { id: "temperatureC", label: "Temperature (C)" },
      { id: "plungeMedium", label: "Plunge medium" },
      { id: "glowDischarge", label: "Glow discharge" },
      { id: "iceQuality", label: "Ice quality" },
      { id: "microscope", label: "Microscope" },
      { id: "sessionId", label: "Session ID" },
      { id: "magnification", label: "Magnification" },
      { id: "pixelSizeA", label: "Pixel size (A)" },
      { id: "defocusRange", label: "Defocus range" },
      { id: "doseEPerA2", label: "Dose (e-/A^2)" },
      { id: "moviesCollected", label: "Movies collected" },
      { id: "screeningNotes", label: "Screening notes" },
      { id: "bestAreas", label: "Best areas" },
      { id: "issues", label: "Issues" },
      { id: "linkedDatasets", label: "Linked datasets" },
      { id: "linkedReports", label: "Linked reports" }
    );
  }
  return base;
}

export function updateTemplateVariableItem(
  items: TemplateVariable[],
  index: number,
  updater: (item: TemplateVariable) => TemplateVariable
): TemplateVariable[] {
  return items.map((item, itemIndex) => (itemIndex === index ? updater(item) : item));
}

export function buildTemplateVariablePayload(items: TemplateVariable[]):
  | { ok: true; variables: Record<string, string | number | boolean | { registryId: number; field: string }> }
  | { ok: false; error: string } {
  const variables: Record<string, string | number | boolean | { registryId: number; field: string }> = {};
  for (const item of items) {
    if (item.mode === "registry") {
      if (!item.registryId || !item.field) {
        return { ok: false, error: "Select a registry item and field for every registry variable." };
      }
      variables[item.name] = { registryId: Number(item.registryId), field: item.field };
      continue;
    }
    variables[item.name] = item.value;
  }
  return { ok: true, variables };
}

export function applyRenderedTemplateHtml(
  renderedHtml: string,
  widgets: Widget[],
  draftContentHtml: string,
  mode: TemplateApplyMode
): string {
  const offset = mode === "insert" ? nextWidgetId(draftContentHtml) : 0;
  const shifted = shiftWidgetIds(renderedHtml, widgets, offset);
  const hydrated = injectWidgetsIntoHtml(shifted.renderedHtml, shifted.widgets);
  return mode === "replace" || !draftContentHtml ? hydrated : `${draftContentHtml}${hydrated}`;
}

export function getSelectedRegistryItem(registry: RegistryItem[], registryId: string): RegistryItem | null {
  if (!registryId) return null;
  return registry.find((item) => item.id === Number(registryId)) ?? null;
}
