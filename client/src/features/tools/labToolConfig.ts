export const BIGBAC_VECTOR_OPTIONS = [
  { id: "a", label: "pBIG1a" },
  { id: "b", label: "pBIG1b" },
  { id: "c", label: "pBIG1c" },
  { id: "d", label: "pBIG1d" },
  { id: "e", label: "pBIG1e" },
] as const;

export const PLASMID_BACKBONE_OPTIONS = [
  { id: "438-A", label: "438-A" },
  { id: "438-B", label: "438-B" },
  { id: "438-C", label: "438-C" },
  { id: "1-B", label: "1-B" },
  { id: "1-C", label: "1-C" },
  { id: "1-O", label: "1-O" },
] as const;

export const BUFFER_STOCK_SOLUTIONS = {
  "HEPES-NaOH (pH 7.4)": { concentration: 1, unit: "M" },
  "HEPES-NaOH (pH 7.5)": { concentration: 1, unit: "M" },
  "HEPES-NaOH (pH 8.0)": { concentration: 1, unit: "M" },
  "Tris-HCl (pH 7.4)": { concentration: 1, unit: "M" },
  "Tris-HCl (pH 8.0)": { concentration: 1, unit: "M" },
  "Tris-HCl (pH 8.5)": { concentration: 1, unit: "M" },
  NaCl: { concentration: 5, unit: "M" },
  KCl: { concentration: 2, unit: "M" },
  MgCl2: { concentration: 1, unit: "M" },
  CaCl2: { concentration: 1, unit: "M" },
  "Glycerol, 100%": { concentration: 100, unit: "%" },
  "Glycerol, 50%": { concentration: 50, unit: "%" },
  Imidazole: { concentration: 2, unit: "M" },
  EDTA: { concentration: 0.5, unit: "M" },
  DTT: { concentration: 1, unit: "M" },
  TCEP: { concentration: 0.5, unit: "M" },
  "Protease Inhibitor": { concentration: 100, unit: "X" },
  PMSF: { concentration: 100, unit: "mM" },
  "Triton X-100": { concentration: 20, unit: "%" },
  "NP-40": { concentration: 20, unit: "%" },
  SDS: { concentration: 20, unit: "%" },
  "β-Mercaptoethanol": { concentration: 14.3, unit: "M" },
  "Sodium Phosphate (pH 7.4)": { concentration: 1, unit: "M" },
  "Potassium Phosphate (pH 7.4)": { concentration: 1, unit: "M" },
} as const;

export type BufferStockName = keyof typeof BUFFER_STOCK_SOLUTIONS;
export type BufferConcentrationUnit =
  | "mM"
  | "M"
  | "%"
  | "X"
  | "µM"
  | "mg/mL";
export type BufferVolumeUnit = "L" | "mL" | "µL";

export const BUFFER_CONCENTRATION_UNIT_OPTIONS: BufferConcentrationUnit[] = [
  "mM",
  "M",
  "%",
  "X",
  "µM",
  "mg/mL",
];

export const BUFFER_VOLUME_UNIT_OPTIONS: BufferVolumeUnit[] = ["L", "mL", "µL"];

export const BUFFER_PRESETS = {
  lysis: {
    label: "Lysis Buffer",
    name: "Lysis Buffer",
    volume: 2,
    unit: "L" as BufferVolumeUnit,
    components: [
      {
        stockName: "HEPES-NaOH (pH 7.4)" as BufferStockName,
        finalConcentration: 20,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "NaCl" as BufferStockName,
        finalConcentration: 500,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Imidazole" as BufferStockName,
        finalConcentration: 50,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Protease Inhibitor" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "X" as BufferConcentrationUnit,
      },
      {
        stockName: "Glycerol, 100%" as BufferStockName,
        finalConcentration: 10,
        finalUnit: "%" as BufferConcentrationUnit,
      },
      {
        stockName: "TCEP" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
    ],
  },
  wash: {
    label: "Wash Buffer",
    name: "High Salt Wash Buffer",
    volume: 500,
    unit: "mL" as BufferVolumeUnit,
    components: [
      {
        stockName: "HEPES-NaOH (pH 7.4)" as BufferStockName,
        finalConcentration: 20,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "NaCl" as BufferStockName,
        finalConcentration: 1000,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Imidazole" as BufferStockName,
        finalConcentration: 50,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Glycerol, 100%" as BufferStockName,
        finalConcentration: 10,
        finalUnit: "%" as BufferConcentrationUnit,
      },
      {
        stockName: "TCEP" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
    ],
  },
  elution: {
    label: "Elution Buffer",
    name: "Elution Buffer",
    volume: 500,
    unit: "mL" as BufferVolumeUnit,
    components: [
      {
        stockName: "HEPES-NaOH (pH 7.4)" as BufferStockName,
        finalConcentration: 20,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "NaCl" as BufferStockName,
        finalConcentration: 150,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Imidazole" as BufferStockName,
        finalConcentration: 500,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Glycerol, 100%" as BufferStockName,
        finalConcentration: 10,
        finalUnit: "%" as BufferConcentrationUnit,
      },
      {
        stockName: "TCEP" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
    ],
  },
  dialysis: {
    label: "Dialysis Buffer",
    name: "Dialysis Buffer",
    volume: 1,
    unit: "L" as BufferVolumeUnit,
    components: [
      {
        stockName: "HEPES-NaOH (pH 7.4)" as BufferStockName,
        finalConcentration: 20,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "NaCl" as BufferStockName,
        finalConcentration: 150,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Imidazole" as BufferStockName,
        finalConcentration: 50,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Glycerol, 100%" as BufferStockName,
        finalConcentration: 10,
        finalUnit: "%" as BufferConcentrationUnit,
      },
      {
        stockName: "TCEP" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
    ],
  },
  storage: {
    label: "Storage Buffer",
    name: "SEC Buffer",
    volume: 500,
    unit: "mL" as BufferVolumeUnit,
    components: [
      {
        stockName: "HEPES-NaOH (pH 7.5)" as BufferStockName,
        finalConcentration: 20,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "NaCl" as BufferStockName,
        finalConcentration: 150,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Glycerol, 100%" as BufferStockName,
        finalConcentration: 50,
        finalUnit: "%" as BufferConcentrationUnit,
      },
      {
        stockName: "TCEP" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
    ],
  },
  complexbuffer: {
    label: "Complex Buffer",
    name: "Complex Formation Buffer",
    volume: 500,
    unit: "mL" as BufferVolumeUnit,
    components: [
      {
        stockName: "HEPES-NaOH (pH 7.4)" as BufferStockName,
        finalConcentration: 20,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "NaCl" as BufferStockName,
        finalConcentration: 100,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "Glycerol, 100%" as BufferStockName,
        finalConcentration: 10,
        finalUnit: "%" as BufferConcentrationUnit,
      },
      {
        stockName: "MgCl2" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
      {
        stockName: "TCEP" as BufferStockName,
        finalConcentration: 1,
        finalUnit: "mM" as BufferConcentrationUnit,
      },
    ],
  },
} as const;

export type BufferPresetId = keyof typeof BUFFER_PRESETS;

export const BUFFER_PRESET_ORDER: BufferPresetId[] = [
  "lysis",
  "wash",
  "elution",
  "dialysis",
  "storage",
  "complexbuffer",
];
