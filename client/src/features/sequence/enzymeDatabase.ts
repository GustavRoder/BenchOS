export type MethylSensitivity = "dam" | "dcm" | "cpg";

export interface RestrictionEnzyme {
  name: string;
  sequence: string;
  cutTop: number;
  cutBottom: number;
  overhang: "blunt" | "5prime" | "3prime";
  overhangLength: number;
  isCommon: boolean;
  supplier: string[];
  methylBlocked?: MethylSensitivity[];
  optTemp?: number;
  buffer?: string;
}

export const ENZYME_DATABASE: RestrictionEnzyme[] = [
  { name: "AluI", sequence: "AGCT", cutTop: 2, cutBottom: 2, overhang: "blunt", overhangLength: 0, isCommon: true, supplier: ["NEB", "Thermo"] },
  { name: "DpnI", sequence: "GATC", cutTop: 2, cutBottom: 2, overhang: "blunt", overhangLength: 0, isCommon: true, supplier: ["NEB"] },
  { name: "MboI", sequence: "GATC", cutTop: 0, cutBottom: 4, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"], methylBlocked: ["dam"] },
  { name: "MspI", sequence: "CCGG", cutTop: 1, cutBottom: 3, overhang: "5prime", overhangLength: 2, isCommon: true, supplier: ["NEB"] },
  { name: "EcoRI", sequence: "GAATTC", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "EcoRV", sequence: "GATATC", cutTop: 3, cutBottom: 3, overhang: "blunt", overhangLength: 0, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "BamHI", sequence: "GGATCC", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], methylBlocked: ["dam"], optTemp: 37, buffer: "rCutsmart" },
  { name: "HindIII", sequence: "AAGCTT", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "XbaI", sequence: "TCTAGA", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], methylBlocked: ["dam"], optTemp: 37, buffer: "rCutsmart" },
  { name: "SalI", sequence: "GTCGAC", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "PstI", sequence: "CTGCAG", cutTop: 5, cutBottom: 1, overhang: "3prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "NcoI", sequence: "CCATGG", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "NdeI", sequence: "CATATG", cutTop: 2, cutBottom: 4, overhang: "5prime", overhangLength: 2, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "XhoI", sequence: "CTCGAG", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "NheI", sequence: "GCTAGC", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"], optTemp: 37, buffer: "rCutsmart" },
  { name: "KpnI", sequence: "GGTACC", cutTop: 5, cutBottom: 1, overhang: "3prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "NEBuffer 1.1" },
  { name: "SacI", sequence: "GAGCTC", cutTop: 5, cutBottom: 1, overhang: "3prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"], optTemp: 37, buffer: "rCutsmart" },
  { name: "NotI", sequence: "GCGGCCGC", cutTop: 2, cutBottom: 6, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"] },
  { name: "BglII", sequence: "AGATCT", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB", "Thermo"] },
  { name: "SmaI", sequence: "CCCGGG", cutTop: 3, cutBottom: 3, overhang: "blunt", overhangLength: 0, isCommon: true, supplier: ["NEB", "Thermo"] },
  { name: "SpeI", sequence: "ACTAGT", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "MluI", sequence: "ACGCGT", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "AgeI", sequence: "ACCGGT", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "BsrGI", sequence: "TGTACA", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "MfeI", sequence: "CAATTG", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "BclI", sequence: "TGATCA", cutTop: 1, cutBottom: 5, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"], methylBlocked: ["dam"] },
  { name: "DraI", sequence: "TTTAAA", cutTop: 3, cutBottom: 3, overhang: "blunt", overhangLength: 0, isCommon: true, supplier: ["NEB"] },
  { name: "PvuII", sequence: "CAGCTG", cutTop: 3, cutBottom: 3, overhang: "blunt", overhangLength: 0, isCommon: true, supplier: ["NEB"] },
  { name: "BsaI", sequence: "GGTCTC", cutTop: 7, cutBottom: 11, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "BbsI", sequence: "GAAGAC", cutTop: 8, cutBottom: 12, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "BsmBI", sequence: "CGTCTC", cutTop: 7, cutBottom: 11, overhang: "5prime", overhangLength: 4, isCommon: true, supplier: ["NEB"] },
  { name: "SapI", sequence: "GCTCTTC", cutTop: 8, cutBottom: 11, overhang: "5prime", overhangLength: 3, isCommon: true, supplier: ["NEB"] },
];

const IUPAC: Record<string, string> = {
  A: "A", C: "C", G: "G", T: "T",
  R: "[AG]", Y: "[CT]", S: "[GC]", W: "[AT]",
  K: "[GT]", M: "[AC]", B: "[CGT]", D: "[AGT]",
  H: "[ACT]", V: "[ACG]", N: "[ACGT]",
};

export function enzymeToRegex(sequence: string): RegExp {
  return new RegExp(sequence.split("").map((base) => IUPAC[base] || base).join(""), "gi");
}

export function getCommonEnzymes() {
  return ENZYME_DATABASE.filter((enzyme) => enzyme.isCommon);
}

export function getTypeIISEnzymes() {
  return ENZYME_DATABASE.filter((enzyme) => ["BsaI", "BbsI", "BsmBI", "SapI"].includes(enzyme.name));
}

export const ENZYME_SETS: Record<string, string[]> = {
  Common: getCommonEnzymes().map((enzyme) => enzyme.name),
  "Type IIS": getTypeIISEnzymes().map((enzyme) => enzyme.name),
  "Blunt cutters": ENZYME_DATABASE.filter((enzyme) => enzyme.overhang === "blunt").map((enzyme) => enzyme.name),
};
