export type WidgetTypeDefinition = {
  type: string;
  name: string;
  description: string;
  measurements?: Record<
    string,
    {
      type: "number" | "string" | "date" | "select" | "object";
      required?: boolean;
      label?: string;
      unit?: string;
      default?: unknown;
      options?: Array<{ label: string; value: string }>;
      validation?: { min?: number; max?: number };
    }
  >;
  outputs?: Record<string, { type: "number" | "string" | "object"; unit?: string; precision?: number }>;
};

export const widgetTypes: WidgetTypeDefinition[] = [
  {
    type: "a280Calculator",
    name: "A280 Concentration Calculator",
    description: "Calculate protein concentration from A280 reading",
    measurements: {
      a280: { type: "number", required: true, label: "A280 reading", validation: { min: 0, max: 100 } },
      dilutionFactor: { type: "number", required: false, label: "Dilution factor", default: 1 },
      pathLength: { type: "number", required: false, label: "Path length (cm)", default: 1.0 },
      // Optional: allow using the calculator without a registry source
      proteinName: { type: "string", required: false, label: "Protein name" },
      volumeUl: { type: "number", required: false, label: "Volume", unit: "µL", validation: { min: 0 } },
      aliquotSizeUl: { type: "number", required: false, label: "Aliquot size", unit: "µL", validation: { min: 0 } },
      aliquotCount: { type: "number", required: false, label: "Aliquot count", validation: { min: 0 } },
      molecularWeightDa: { type: "number", required: false, label: "Molecular weight", unit: "Da", validation: { min: 1 } },
      // Canonical field name
      molarExtinctionCoeff: {
        type: "number",
        required: false,
        label: "Extinction coefficient (ε280)",
        unit: "M⁻¹cm⁻¹",
        validation: { min: 0 }
      },
      // Backwards-compatible alias
      extinctionCoeff: {
        type: "number",
        required: false,
        label: "Extinction coefficient (ε280) (alias)",
        unit: "M⁻¹cm⁻¹",
        validation: { min: 0 }
      }
    },
    outputs: {
      mgMl: { type: "number", unit: "mg/mL", precision: 2 },
      uM: { type: "number", unit: "µM", precision: 2 },
      totalMg: { type: "number", unit: "mg", precision: 2 },
      totalNmol: { type: "number", unit: "nmol", precision: 1 },
      // Echo protein params for frontend/backwards-compatibility
      molarExtinctionCoeff: { type: "number", unit: "M⁻¹cm⁻¹" },
      extinctionCoeff: { type: "number", unit: "M⁻¹cm⁻¹" },
      molecularWeightDa: { type: "number", unit: "Da" },
      proteinName: { type: "string" }
    }
  },
  {
    type: "dilutionCalculator",
    name: "Dilution Calculator",
    description: "Calculate stock volume needed for target concentration",
    measurements: {
      targetConcentration: { type: "number", required: true, label: "Target concentration", unit: "µM" },
      finalVolume: { type: "number", required: true, label: "Final volume", unit: "µL" }
    },
    outputs: {
      stockVolume: { type: "number", unit: "µL", precision: 2 },
      bufferVolume: { type: "number", unit: "µL", precision: 2 }
    }
  },
  {
    type: "yieldCalculator",
    name: "Yield Calculator",
    description: "Calculate total yield from concentration and volume",
    measurements: {
      concentrationMgMl: { type: "number", required: true, label: "Concentration", unit: "mg/mL" },
      volumeMl: { type: "number", required: true, label: "Volume", unit: "mL" },
      molecularWeightDa: { type: "number", required: false, label: "Molecular weight", unit: "Da", validation: { min: 1 } }
    },
    outputs: {
      totalMg: { type: "number", unit: "mg", precision: 2 },
      totalNmol: { type: "number", unit: "nmol", precision: 1 },
      totalPmol: { type: "number", unit: "pmol", precision: 0 }
    }
  },
  {
    type: "proteinParams",
    name: "Protein Parameters",
    description: "Store protein parameters and compute Abs 0.1% and mg/mL per AU",
    measurements: {
      name: { type: "string", required: true, label: "Protein name" },
      aminoAcids: { type: "number", required: false, label: "Sequence length", unit: "aa", validation: { min: 1 } },
      molecularWeightDa: { type: "number", required: true, label: "Molecular weight", unit: "Da", validation: { min: 1 } },
      extinctionCoeff: {
        type: "number",
        required: true,
        label: "Extinction coefficient (ε280)",
        unit: "M⁻¹cm⁻¹",
        validation: { min: 0 }
      },
      pI: { type: "number", required: false, label: "pI", validation: { min: 0, max: 14 } },
      tag: { type: "string", required: false, label: "Tag" },
      tagLocation: { type: "string", required: false, label: "Tag location (N/C)" },
      cleavageSite: { type: "string", required: false, label: "Cleavage site" },

      // Cleaved protein parameters
      cleavedName: { type: "string", required: false, label: "Cleaved protein name" },
      cleavedAminoAcids: { type: "number", required: false, label: "Cleaved sequence length", unit: "aa", validation: { min: 1 } },
      cleavedMolecularWeightDa: {
        type: "number",
        required: false,
        label: "Cleaved molecular weight",
        unit: "Da",
        validation: { min: 1 }
      },
      cleavedExtinctionCoeff: {
        type: "number",
        required: false,
        label: "Cleaved extinction coefficient (ε280)",
        unit: "M⁻¹cm⁻¹",
        validation: { min: 0 }
      },
      cleavedPI: { type: "number", required: false, label: "Cleaved pI", validation: { min: 0, max: 14 } }
    },
    outputs: {
      abs01Percent: { type: "number", unit: "(unitless)", precision: 3 },
      mgPerMlPerAU: { type: "number", unit: "mg/mL/AU", precision: 3 },
      cleavedAbs01Percent: { type: "number", unit: "(unitless)", precision: 3 },
      cleavedMgPerMlPerAU: { type: "number", unit: "mg/mL/AU", precision: 3 }
    }
  },
  {
    type: "registryLink",
    name: "Registry Link",
    description: "Link to a LabBook registry item (resolved name/kind)",
    measurements: {
      registryId: { type: "number", required: true, label: "Registry ID", validation: { min: 1 } },
      registryKind: { type: "string", required: false, label: "Registry kind (override)" },
      registryName: { type: "string", required: false, label: "Registry name (override)" }
    },
    outputs: {
      registryId: { type: "number" },
      registryKind: { type: "string" },
      registryName: { type: "string" }
    }
  },
  {
    type: "formField",
    name: "Template Field",
    description: "Template form field (text/number/select/date/registry) stored in entry widgets",
    measurements: {
      label: { type: "string", required: true, label: "Label" },
      inputType: {
        type: "select",
        required: true,
        label: "Input type",
        options: [
          { label: "Text", value: "text" },
          { label: "Number", value: "number" },
          { label: "Dropdown", value: "select" },
          { label: "Date", value: "date" },
          { label: "Registry picker", value: "registry" }
        ]
      },
      value: { type: "string", required: false, label: "Value" },
      defaultValue: { type: "string", required: false, label: "Default value" },
      unit: { type: "string", required: false, label: "Unit" },
      optionsCsv: { type: "string", required: false, label: "Options (CSV for dropdown)" },
      registryKind: { type: "string", required: false, label: "Registry kind filter (optional)" }
    },
    outputs: {
      value: { type: "string" }
    }
  },
  {
    type: "calculatedField",
    name: "Calculated Field",
    description: "Auto-computed field from other widget values",
    measurements: {
      label: { type: "string", required: true, label: "Label" },
      expression: { type: "string", required: true, label: "Expression" },
      precision: { type: "number", required: false, label: "Precision" },
      unit: { type: "string", required: false, label: "Unit" }
    },
    outputs: {
      value: { type: "number" }
    }
  },
  {
    type: "resultsSummary",
    name: "Results Summary",
    description: "Summarize concentration and yield for protein prep",
    measurements: {
      proteinName: { type: "string", required: false, label: "Protein name" },
      concentrationMgMl: {
        type: "number",
        required: false,
        label: "Concentration (mg/mL)",
        unit: "mg/mL",
        validation: { min: 0 }
      },
      concentrationUm: {
        type: "number",
        required: false,
        label: "Concentration (µM)",
        unit: "µM",
        validation: { min: 0 }
      },
      volumeMl: { type: "number", required: false, label: "Volume (mL)", unit: "mL", validation: { min: 0 } },
      molecularWeightDa: { type: "number", required: false, label: "Molecular weight", unit: "Da", validation: { min: 1 } },
      aliquotSizeUl: { type: "number", required: false, label: "Aliquot size", unit: "µL", validation: { min: 0 } },
      aliquotCount: { type: "number", required: false, label: "Aliquot count", validation: { min: 0 } }
    },
    outputs: {
      concentrationMgMl: { type: "number", unit: "mg/mL", precision: 2 },
      concentrationUm: { type: "number", unit: "µM", precision: 2 },
      totalMg: { type: "number", unit: "mg", precision: 2 },
      totalNmol: { type: "number", unit: "nmol", precision: 1 }
    }
  },
  {
    type: "proteinPrepSummary",
    name: "Protein Prep Summary",
    description: "Alias of results summary for protein prep",
    measurements: {
      proteinName: { type: "string", required: false, label: "Protein name" },
      concentrationMgMl: {
        type: "number",
        required: false,
        label: "Concentration (mg/mL)",
        unit: "mg/mL",
        validation: { min: 0 }
      },
      concentrationUm: {
        type: "number",
        required: false,
        label: "Concentration (µM)",
        unit: "µM",
        validation: { min: 0 }
      },
      volumeMl: { type: "number", required: false, label: "Volume (mL)", unit: "mL", validation: { min: 0 } },
      molecularWeightDa: { type: "number", required: false, label: "Molecular weight", unit: "Da", validation: { min: 1 } },
      aliquotSizeUl: { type: "number", required: false, label: "Aliquot size", unit: "µL", validation: { min: 0 } },
      aliquotCount: { type: "number", required: false, label: "Aliquot count", validation: { min: 0 } }
    },
    outputs: {
      concentrationMgMl: { type: "number", unit: "mg/mL", precision: 2 },
      concentrationUm: { type: "number", unit: "µM", precision: 2 },
      totalMg: { type: "number", unit: "mg", precision: 2 },
      totalNmol: { type: "number", unit: "nmol", precision: 1 }
    }
  }
];
