import type { RegistryItem } from "../types";

export type RegistryField = {
  id: string;
  label: string;
};

const baseFields: RegistryField[] = [
  { id: "name", label: "Name" },
  { id: "kind", label: "Kind" },
  { id: "description", label: "Description" },
  { id: "storageLocation", label: "Freezer location" }
];

const plasmidFields: RegistryField[] = [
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
  { id: "uniprotId", label: "UniProt ID" },
  { id: "comments", label: "Comments" }
];

const proteinPreparationFields: RegistryField[] = [
  { id: "aliquotLabel", label: "Aliquot label" },
  { id: "proteinRefId", label: "Protein" },
  { id: "concentrationMgMl", label: "Concentration (mg/mL)" },
  { id: "concentrationUm", label: "Concentration (uM)" },
  { id: "a260a280", label: "A260/A280" },
  { id: "molecularWeightDa", label: "Molecular weight (Da)" },
  { id: "molarExtinctionCoeff", label: "Molar extinction coeff (M-1 cm-1)" },
  { id: "storageBuffer", label: "Storage buffer" },
  { id: "aliquotSizeUl", label: "Aliquot size (uL)" },
  { id: "plasmidRefId", label: "Plasmid" },
  { id: "expressionSystem", label: "Expression system" },
  { id: "species", label: "Species" },
  { id: "uniprotId", label: "Primary UniProt ID" },
  { id: "complexMembers", label: "Complex members" },
  { id: "available", label: "Available?" },
  { id: "preppedBy", label: "Prepped by" },
  { id: "preppedOn", label: "Prepped on" },
  { id: "aliquotCount", label: "# Aliquots" },
  { id: "location", label: "Location" }
];

const expressionFields: RegistryField[] = [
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
];

const proteinFields: RegistryField[] = [
  { id: "proteinChains", label: "Chains" }
];

const primerFields: RegistryField[] = [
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
];

const cryoFields: RegistryField[] = [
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
];

export function getRegistryFields(item: RegistryItem | null): RegistryField[] {
  if (!item) return baseFields;
  if (item.kind === "Protein") return baseFields.concat(proteinFields);
  if (item.kind === "Plasmid") return baseFields.concat(plasmidFields);
  if (item.kind === "Protein preparation") return baseFields.concat(proteinPreparationFields);
  if (item.kind === "Expression") return baseFields.concat(expressionFields);
  if (item.kind === "Primers") return baseFields.concat(primerFields);
  if (item.kind === "Cryo-EM Grid") return baseFields.concat(cryoFields);
  return baseFields;
}

const resolveRegistryName = (id: number | null | undefined, registryItems?: RegistryItem[]) => {
  if (id == null) return "";
  const linked = registryItems?.find((candidate) => candidate.id === id) ?? null;
  return linked ? linked.name : `#${id}`;
};

const formatComplexMembers = (
  members: NonNullable<RegistryItem["metadata"]>["complexMembers"]
) => {
  if (!Array.isArray(members) || members.length === 0) return "";
  return members
    .map((member) => {
      const name = typeof member?.name === "string" ? member.name.trim() : "";
      const uniprotId = typeof member?.uniprotId === "string" ? member.uniprotId.trim() : "";
      const stoichiometry =
        typeof member?.stoichiometry === "number" && Number.isFinite(member.stoichiometry)
          ? member.stoichiometry
          : null;
      if (!name && !uniprotId && stoichiometry == null) return "";
      const base = [name, uniprotId].filter(Boolean).join(" ");
      const withStoich = stoichiometry != null ? `${base || "Subunit"} x${stoichiometry}` : base;
      return withStoich.trim();
    })
    .filter(Boolean)
    .join(", ");
};

export function getRegistryFieldValue(item: RegistryItem, field: string, registryItems?: RegistryItem[]): string {
  const meta = item.metadata ?? {};
  switch (field) {
    case "name":
      return item.name ?? "";
    case "kind":
      return item.kind ?? "";
    case "description":
      return item.description ?? "";
    case "plasmidId":
      return meta.plasmidId ?? "";
    case "insert":
      return meta.insert ?? "";
    case "backbone":
      return meta.backbone ?? "";
    case "resistance":
      return meta.resistance ?? "";
    case "status":
      return meta.status ?? "";
    case "location":
      return item.storageAssignment?.locationLabel ?? meta.location ?? "";
    case "storageLocation":
      return item.storageAssignment?.locationLabel ?? "";
    case "primers":
      return meta.primers ?? "";
    case "concentrationNgUl":
      return meta.concentrationNgUl != null ? `${meta.concentrationNgUl}` : "";
    case "sequenced":
      return meta.sequenced ? "Yes" : "No";
    case "sequenceAA":
      return meta.sequenceAA ?? "";
    case "sequence":
      return meta.sequence ?? "";
    case "proteinChains":
      return Array.isArray(meta.proteinChains)
        ? meta.proteinChains.map((chain) => `${chain.name}: ${chain.sequence}`).join("\n")
        : "";
    case "uniprotId":
      return meta.uniprotId ?? "";
    case "complexMembers":
      return formatComplexMembers(meta.complexMembers);
    case "comments":
      return meta.comments ?? "";
    case "aliquotLabel":
      return meta.aliquotLabel ?? "";
    case "concentrationMgMl":
      return meta.concentrationMgMl != null ? `${meta.concentrationMgMl}` : "";
    case "concentrationUm":
      return meta.concentrationUm != null ? `${meta.concentrationUm}` : "";
    case "a260a280":
      return meta.a260a280 != null ? `${meta.a260a280}` : "";
    case "molecularWeightDa":
      return meta.molecularWeightDa != null ? `${meta.molecularWeightDa}` : "";
    case "molarExtinctionCoeff":
      return meta.molarExtinctionCoeff != null ? `${meta.molarExtinctionCoeff}` : "";
    case "storageBuffer":
      return meta.storageBuffer ?? "";
    case "aliquotSizeUl":
      return meta.aliquotSizeUl != null ? `${meta.aliquotSizeUl}` : "";
    case "proteinRefId":
      return resolveRegistryName(meta.proteinRefId, registryItems);
    case "plasmidRefId":
      return resolveRegistryName(meta.plasmidRefId, registryItems);
    case "expressionSystem":
      return meta.expressionSystem ?? "";
    case "species":
      return meta.species ?? "";
    case "available":
      return meta.available ? "Yes" : "No";
    case "preppedBy":
      return meta.preppedBy ?? "";
    case "preppedOn":
      return meta.preppedOn ?? "";
    case "aliquotCount":
      return meta.aliquotCount != null ? `${meta.aliquotCount}` : "";
    case "expressionPlasmidRefId":
      return resolveRegistryName(meta.expressionPlasmidRefId, registryItems);
    case "expressionStrain":
      return meta.expressionStrain ?? "";
    case "virusRefId":
      return resolveRegistryName(meta.virusRefId, registryItems);
    case "virusVolume":
      return meta.virusVolume != null ? `${meta.virusVolume}` : "";
    case "startDate":
      return meta.startDate ?? "";
    case "harvestDate":
      return meta.harvestDate ?? "";
    case "volumePerFlaskL":
      return meta.volumePerFlaskL != null ? `${meta.volumePerFlaskL}` : "";
    case "media":
      return meta.media ?? "";
    case "totalVolumeL":
      return meta.totalVolumeL != null ? `${meta.totalVolumeL}` : "";
    case "iptgMm":
      return meta.iptgMm != null ? `${meta.iptgMm}` : "";
    case "odInduction":
      return meta.odInduction != null ? `${meta.odInduction}` : "";
    case "temperature":
      return meta.temperature != null ? `${meta.temperature}` : "";
    case "inductionTime":
      return meta.inductionTime ?? "";
    case "aliquot":
      return meta.aliquot ?? "";
    case "yfpAtHarvest":
      return meta.yfpAtHarvest ?? "";
    case "purified":
      return meta.purified ? "Yes" : "No";
    case "expressionComment":
      return meta.expressionComment ?? "";
    case "primerId":
      return meta.primerId ?? "";
    case "primerType":
      return meta.primerType ?? "";
    case "primerSequence":
      return meta.primerSequence ?? "";
    case "primerLength":
      return meta.primerLength != null ? `${meta.primerLength}` : "";
    case "primerMw":
      return meta.primerMw != null ? `${meta.primerMw}` : "";
    case "primerGcContent":
      return meta.primerGcContent != null ? `${meta.primerGcContent}` : "";
    case "primerTm":
      return meta.primerTm != null ? `${meta.primerTm}` : "";
    case "primerCompany":
      return meta.primerCompany ?? "";
    case "primerPurification":
      return meta.primerPurification ?? "";
    case "primerScaleUmol":
      return meta.primerScaleUmol != null ? `${meta.primerScaleUmol}` : "";
    case "primerYieldUg":
      return meta.primerYieldUg != null ? `${meta.primerYieldUg}` : "";
    case "primerYieldNmol":
      return meta.primerYieldNmol != null ? `${meta.primerYieldNmol}` : "";
    case "primerConcentrationUm":
      return meta.primerConcentrationUm != null ? `${meta.primerConcentrationUm}` : "";
    case "primerConcentrationNgUl":
      return meta.primerConcentrationNgUl != null ? `${meta.primerConcentrationNgUl}` : "";
    case "primerComment":
      return meta.primerComment ?? "";
    case "gridId":
      return meta.gridId ?? "";
    case "gridProject":
      return meta.gridProject ?? "";
    case "gridType":
      return meta.gridType ?? "";
    case "gridMaterial":
      return meta.gridMaterial ?? "";
    case "gridMeshSize":
      return meta.gridMeshSize ?? "";
    case "gridHoleSize":
      return meta.gridHoleSize ?? "";
    case "gridThickness":
      return meta.gridThickness ?? "";
    case "gridLotNumber":
      return meta.gridLotNumber ?? "";
    case "gridStorageLocation":
      return item.storageAssignment?.locationLabel ?? meta.gridStorageLocation ?? "";
    case "gridStatus":
      return meta.gridStatus ?? "";
    case "sampleRefId":
      return resolveRegistryName(meta.sampleRefId, registryItems);
    case "sampleConcentration":
      return meta.sampleConcentration ?? "";
    case "sampleBuffer":
      return meta.sampleBuffer ?? "";
    case "sampleAdditives":
      return meta.sampleAdditives ?? "";
    case "appliedVolumeUl":
      return meta.appliedVolumeUl != null ? `${meta.appliedVolumeUl}` : "";
    case "blotTimeS":
      return meta.blotTimeS != null ? `${meta.blotTimeS}` : "";
    case "blotForce":
      return meta.blotForce ?? "";
    case "humidityPercent":
      return meta.humidityPercent != null ? `${meta.humidityPercent}` : "";
    case "temperatureC":
      return meta.temperatureC != null ? `${meta.temperatureC}` : "";
    case "plungeMedium":
      return meta.plungeMedium ?? "";
    case "glowDischarge":
      return meta.glowDischarge ?? "";
    case "iceQuality":
      return meta.iceQuality ?? "";
    case "microscope":
      return meta.microscope ?? "";
    case "sessionId":
      return meta.sessionId ?? "";
    case "magnification":
      return meta.magnification != null ? `${meta.magnification}` : "";
    case "pixelSizeA":
      return meta.pixelSizeA != null ? `${meta.pixelSizeA}` : "";
    case "defocusRange":
      return meta.defocusRange ?? "";
    case "doseEPerA2":
      return meta.doseEPerA2 != null ? `${meta.doseEPerA2}` : "";
    case "moviesCollected":
      return meta.moviesCollected != null ? `${meta.moviesCollected}` : "";
    case "screeningNotes":
      return meta.screeningNotes ?? "";
    case "bestAreas":
      return meta.bestAreas ?? "";
    case "issues":
      return meta.issues ?? "";
    case "linkedDatasets":
      return meta.linkedDatasets ?? "";
    case "linkedReports":
      return meta.linkedReports ?? "";
    default:
      return "";
  }
}

export function formatRegistryValueWithUnit(field: string, value: string): string {
  if (!value) return "";
  switch (field) {
    case "concentrationNgUl":
      return `${value} ng/uL`;
    case "concentrationMgMl":
      return `${value} mg/mL`;
    case "concentrationUm":
      return `${value} uM`;
    case "molecularWeightDa":
      return `${value} Da`;
    case "molarExtinctionCoeff":
      return `${value} M-1 cm-1`;
    case "aliquotSizeUl":
      return `${value} uL`;
    case "volumePerFlaskL":
      return `${value} L`;
    case "totalVolumeL":
      return `${value} L`;
    case "iptgMm":
      return `${value} mM`;
    case "primerConcentrationUm":
      return `${value} µM`;
    case "primerConcentrationNgUl":
      return `${value} ng/µL`;
    case "appliedVolumeUl":
      return `${value} uL`;
    case "blotTimeS":
      return `${value} s`;
    case "humidityPercent":
      return `${value} %`;
    case "temperatureC":
      return `${value} C`;
    case "pixelSizeA":
      return `${value} A`;
    case "doseEPerA2":
      return `${value} e-/A^2`;
    default:
      return value;
  }
}
