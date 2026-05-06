/**
 * Encoded Proteins Feature
 *
 * Extracts protein parameters (MW, ε280, pI) from GenBank attachments
 * and populates the encodedProteins array in plasmid metadata.
 *
 * Behavior:
 * - Scan the full plasmid sequence for ORFs (ATG -> nearest in-frame stop) across all 6 frames
 * - Map ORFs back to CDS annotations to decide target vs backbone (BACKBONE_GENES heuristic)
 * - Detect common terminal tags (His6+, GST, MBP, Strep, FLAG, etc.)
 * - Detect common protease cleavage sites (TEV, 3C, Thrombin, Factor Xa, Enterokinase)
 * - Calculate MW, ε280, pI for full protein and (if cleavage site found) the post-cleavage product
 */

import { z } from "zod";

// =============================================================================
// Amino Acid Data
// =============================================================================

// Molecular weights of amino acids (in Daltons) - residue weights
// Source: benchmate/scripts/protparam_cli.py AMINO_ACID_WEIGHTS
const AA_WEIGHTS: Record<string, number> = {
  A: 89.09, R: 174.2, N: 132.12, D: 133.1, C: 121.15,
  E: 147.13, Q: 146.15, G: 75.07, H: 155.16, I: 131.17,
  L: 131.17, K: 146.19, M: 149.21, F: 165.19, P: 115.13,
  S: 105.09, T: 119.12, W: 204.23, Y: 181.19, V: 117.15,
};

const WATER_MASS = 18.015;

// pKa values for isoelectric point calculation
// Format: [pKa, charge at low pH]
const PKA_VALUES: Record<string, [number, number]> = {
  N_TERM: [9.69, 1],
  C_TERM: [2.34, -1],
  K: [10.54, 1],
  R: [12.48, 1],
  H: [6.04, 1],
  D: [3.9, -1],
  E: [4.07, -1],
  C: [8.18, -1],
  Y: [10.46, -1],
};

// Codon table for DNA translation
const CODON_TABLE: Record<string, string> = {
  TTT: "F", TTC: "F", TTA: "L", TTG: "L",
  TCT: "S", TCC: "S", TCA: "S", TCG: "S",
  TAT: "Y", TAC: "Y", TAA: "*", TAG: "*",
  TGT: "C", TGC: "C", TGA: "*", TGG: "W",
  CTT: "L", CTC: "L", CTA: "L", CTG: "L",
  CCT: "P", CCC: "P", CCA: "P", CCG: "P",
  CAT: "H", CAC: "H", CAA: "Q", CAG: "Q",
  CGT: "R", CGC: "R", CGA: "R", CGG: "R",
  ATT: "I", ATC: "I", ATA: "I", ATG: "M",
  ACT: "T", ACC: "T", ACA: "T", ACG: "T",
  AAT: "N", AAC: "N", AAA: "K", AAG: "K",
  AGT: "S", AGC: "S", AGA: "R", AGG: "R",
  GTT: "V", GTC: "V", GTA: "V", GTG: "V",
  GCT: "A", GCC: "A", GCA: "A", GCG: "A",
  GAT: "D", GAC: "D", GAA: "E", GAG: "E",
  GGT: "G", GGC: "G", GGA: "G", GGG: "G",
};

// =============================================================================
// Backbone Gene Classification (heuristic)
// =============================================================================

const BACKBONE_GENES = new Set([
  // Antibiotic resistance
  "ampr", "amp", "bla", "beta-lactamase", "ampicillin",
  "kanr", "kan", "aph", "neor", "neo", "kanamycin", "neomycin",
  "cmr", "cm", "cat", "chloramphenicol",
  "genr", "gen", "gmr", "aac", "gentamicin", "gentamycin",
  "specr", "spec", "aada", "spectinomycin",
  "strr", "str", "streptomycin",
  "hygr", "hyg", "hph", "hygromycin",
  "zeor", "zeo", "ble", "sh ble", "zeocin",
  "tetr", "tet", "teta", "tetracycline",
  "purr", "pac", "puromycin",
  // Selection/counter-selection
  "laci", "laciq", "lac repressor",
  "lacz", "laczalpha", "lac alpha", "beta-galactosidase",
  "ccdb", "ccda",
  "sacb", "levansucrase",
  "rpsl", "streptomycin sensitivity",
  "phes", "phenylalanyl-trna",
  "thya",
  // Replication
  "rop", "rom", "rep", "repa", "repb", "trac", "trfa",
  // SV40 / viral elements
  "large t antigen", "sv40", "t antigen",
  // E. coli fragments commonly annotated
  "ypr2_ecolx", "mbec_ecolx",
]);

// Expression tag keywords in GenBank annotations (fallback only)
const EXPRESSION_TAG_KEYWORDS = [
  { pattern: /his[_-]?(\d+|tag)/i, name: "His" },
  { pattern: /\b6[x×]?his\b/i, name: "His6" },
  { pattern: /\b8[x×]?his\b/i, name: "His8" },
  { pattern: /\b10[x×]?his\b/i, name: "His10" },
  { pattern: /\bmbp\b/i, name: "MBP" },
  { pattern: /maltose[- ]binding/i, name: "MBP" },
  { pattern: /\bgst\b/i, name: "GST" },
  { pattern: /glutathione[- ]s[- ]transferase/i, name: "GST" },
  { pattern: /\bstrep\b/i, name: "Strep" },
  { pattern: /strep[- ]?tag/i, name: "Strep" },
  { pattern: /twin[- ]strep/i, name: "TwinStrep" },
  { pattern: /\bflag\b/i, name: "FLAG" },
  { pattern: /\bha[- ]?tag\b/i, name: "HA" },
  { pattern: /\bmyc\b/i, name: "Myc" },
  { pattern: /\bv5\b/i, name: "V5" },
  { pattern: /\bsumo\b/i, name: "SUMO" },
  { pattern: /\btrx\b|thioredoxin/i, name: "Trx" },
  { pattern: /\bnusa?\b/i, name: "NusA" },
  { pattern: /\bgb1\b/i, name: "GB1" },
  { pattern: /\bhalo\b/i, name: "Halo" },
  { pattern: /\bsnap\b/i, name: "SNAP" },
  { pattern: /\bclip\b/i, name: "CLIP" },
  { pattern: /\bavitag\b/i, name: "AviTag" },
  { pattern: /\bgfp\b|green fluorescent/i, name: "GFP" },
  { pattern: /\begfp\b/i, name: "EGFP" },
  { pattern: /\byfp\b|yellow fluorescent/i, name: "YFP" },
  { pattern: /\bmcherry\b/i, name: "mCherry" },
];

// =============================================================================
// Cleavage site + Tag detection (sequence-based)
// =============================================================================

type TagLocation = "N" | "C";

const TERMINAL_WINDOW_AA = 90;

// Cleavage site definitions (scan the translated protein sequence)
// cleavageOffset is the index into the matched site where the *product start*
// (i.e., first residue after cleavage) begins.
const CLEAVAGE_SITES: Array<{ name: string; pattern: RegExp; cleavageOffset: number }> = [
  { name: "TEV", pattern: /ENLYFQ[SG]/g, cleavageOffset: 6 },
  { name: "3C", pattern: /LEVLFQGP/g, cleavageOffset: 6 },
  { name: "Thrombin", pattern: /LVPRGS/g, cleavageOffset: 4 },
  { name: "Factor Xa", pattern: /IEGR/g, cleavageOffset: 4 },
  { name: "Enterokinase", pattern: /DDDDK/g, cleavageOffset: 5 },
];

type CleavageDetection = {
  name: string;
  matchStart: number; // 0-based AA index where recognition sequence begins
  productStart: number; // 0-based AA index where the C-terminal fragment starts
  matchSequence: string;
};

function detectCleavageSites(proteinSeq: string): CleavageDetection[] {
  const seq = proteinSeq.toUpperCase();
  const out: CleavageDetection[] = [];

  for (const site of CLEAVAGE_SITES) {
    // Ensure regex state doesn't leak across calls
    const re = new RegExp(site.pattern.source, "g");
    for (const match of seq.matchAll(re)) {
      const matchStart = match.index ?? -1;
      if (matchStart < 0) continue;
      const matchSequence = match[0] ?? "";
      const productStart = matchStart + site.cleavageOffset;
      if (productStart < 0 || productStart > seq.length) continue;
      out.push({ name: site.name, matchStart, productStart, matchSequence });
    }
  }

  // sort by position, then by (longer recognition sequence first) for determinism
  out.sort((a, b) => (a.productStart - b.productStart) || (b.matchSequence.length - a.matchSequence.length));
  return out;
}

function chooseCleavageSite(
  detections: CleavageDetection[],
  tagLocation: TagLocation | null
): CleavageDetection | null {
  if (detections.length === 0) return null;

  // If a C-terminal tag is detected, the relevant cleavage site is typically near the end
  if (tagLocation === "C") {
    return [...detections].sort((a, b) => b.productStart - a.productStart)[0] ?? null;
  }

  // Default: choose the earliest site in the sequence (typical for N-terminal tags)
  return detections[0] ?? null;
}

type TagDetection = { tag: string; location: TagLocation | null };

const FIXED_TAG_SEQUENCES: Array<{ tag: string; sequences: string[] }> = [
  { tag: "TwinStrep", sequences: ["WSHPQFEKGGGSGGGSWSHPQFEK"] },
  { tag: "Strep", sequences: ["WSHPQFEK"] },
  { tag: "FLAG", sequences: ["DYKDDDDK"] },
  { tag: "HA", sequences: ["YPYDVPDYA"] },
  { tag: "Myc", sequences: ["EQKLISEEDL"] },
  { tag: "V5", sequences: ["GKPIPNPLLGLDST"] },
  { tag: "AviTag", sequences: ["GLNDIFEAQKIEWHE"] },
];

const FUSION_TAG_PREFIXES: Array<{ tag: string; prefixes: string[] }> = [
  // GST (Schistosoma japonicum) common N-terminus
  { tag: "GST", prefixes: ["MSPILGYWKIKGLV", "SPILGYWKIKGLV"] },
  // MBP (E. coli MalE) common N-terminus
  { tag: "MBP", prefixes: ["MKIEEGKLVI", "KIEEGKLVI"] },
];

function detectTag(proteinSeq: string, annotationText?: string): TagDetection | null {
  const seq = proteinSeq.toUpperCase();
  const nWin = seq.slice(0, TERMINAL_WINDOW_AA);
  const cWin = seq.slice(Math.max(0, seq.length - TERMINAL_WINDOW_AA));

  // 1) Larger fusion tags by N-terminal prefix
  for (const def of FUSION_TAG_PREFIXES) {
    for (const p of def.prefixes) {
      const idx = nWin.indexOf(p);
      if (idx >= 0 && idx <= 5) {
        return { tag: def.tag, location: "N" };
      }
    }
  }

  // 2) Fixed short peptide tags at N/C terminus
  for (const def of FIXED_TAG_SEQUENCES) {
    for (const s of def.sequences) {
      const nIdx = nWin.indexOf(s);
      if (nIdx >= 0 && nIdx <= 50) {
        return { tag: def.tag, location: "N" };
      }
      const cIdx = cWin.lastIndexOf(s);
      if (cIdx >= 0 && cIdx >= cWin.length - 50 - s.length) {
        return { tag: def.tag, location: "C" };
      }
    }
  }

  // 3) His6+ (HHHHHH...) at N or C terminus
  // N-term: within first ~25 aa, C-term: within last ~25 aa
  const nHis = nWin.match(/H{6,}/);
  if (nHis?.index != null && nHis.index <= 25) {
    return { tag: `His${nHis[0].length}`, location: "N" };
  }
  const cHisMatches = [...cWin.matchAll(/H{6,}/g)];
  if (cHisMatches.length) {
    const last = cHisMatches[cHisMatches.length - 1];
    const idx = last.index ?? -1;
    const len = (last[0] ?? "").length;
    if (idx >= 0 && (idx + len) >= cWin.length - 25) {
      return { tag: `His${len}`, location: "C" };
    }
  }

  // 4) Fallback: annotation keyword (tag location unknown)
  if (annotationText) {
    for (const kw of EXPRESSION_TAG_KEYWORDS) {
      if (kw.pattern.test(annotationText)) {
        return { tag: kw.name, location: null };
      }
    }
  }

  return null;
}

// =============================================================================
// Zod Schemas
// =============================================================================

const domainAnnotationSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  start: z.number().int().positive(),
  end: z.number().int().positive(),
  color: z.string().optional(),
  description: z.string().optional(),
  status: z.string().optional(),
});

const trackItemSchema = z.object({
  id: z.string().optional(),
  position: z.number().nonnegative().optional(),
  start: z.number().int().positive().optional(),
  end: z.number().int().positive().optional(),
  label: z.string().optional(),
  color: z.string().optional(),
  description: z.string().optional(),
});

const trackSchema = z.object({
  id: z.string().optional(),
  label: z.string().optional(),
  color: z.string().optional(),
  items: z.array(trackItemSchema).optional(),
});

const constructSchema = z.object({
  id: z.string().optional(),
  label: z.string().optional(),
  range: z.string().optional(),
  system: z.string().optional(),
  status: z.string().optional(),
  color: z.string().optional(),
});

export const encodedProteinSchema = z.object({
  index: z.number().int().nonnegative(),
  name: z.string().min(1),
  gene: z.string().optional(),
  product: z.string().optional(),
  species: z.string().optional(),
  uniprotId: z.string().optional(),

  // Tag info (optional)
  tag: z.string().nullable(),
  tagLocation: z.enum(["N", "C"]).nullable(),

  // Cleavage info (optional)
  cleavageSite: z.string().nullable(),
  cleavagePosition: z.number().int().nonnegative().optional(), // 1-based AA index where the C-terminal fragment starts

  // Full protein (pre-cleavage)
  molecularWeightDa: z.number().positive(),
  molarExtinctionCoeff: z.number().nonnegative(),
  sequenceAA: z.string().min(1),
  sequenceLength: z.number().int().positive(),
  pI: z.number().optional(),

  // Cleaved product (post-cleavage) - only present if cleavage site detected
  cleavedSequence: z.string().optional(),
  cleavedMolecularWeightDa: z.number().positive().optional(),
  cleavedMolarExtinctionCoeff: z.number().nonnegative().optional(),
  cleavedSequenceLength: z.number().int().positive().optional(),
  cleavedPI: z.number().optional(),

  // Compatibility with simplified spec naming
  cleavedExtinctionCoefficient: z.number().nonnegative().optional(),
  cleavedPi: z.number().optional(),

  // Classification
  isTarget: z.boolean(),
  autoClassified: z.boolean(),
  classificationConfidence: z.number().min(0).max(1).optional(),
  genbankFeatureIndex: z.number().int().optional(),
  genbankLocation: z.string().optional(),
  domains: z.array(domainAnnotationSchema).optional(),
  tracks: z.array(trackSchema).optional(),
  constructs: z.array(constructSchema).optional(),
  keyResidues: z.array(trackItemSchema).optional(),
  mutations: z.array(trackItemSchema).optional(),
  crosslinks: z.array(trackItemSchema).optional(),
  interactions: z.array(trackItemSchema).optional(),
});

export type EncodedProtein = z.infer<typeof encodedProteinSchema>;

export const computeProteinsRequestSchema = z.object({
  attachmentId: z.number().int().positive().optional(),
  overwrite: z.boolean().optional().default(false),
  includeBackbone: z.boolean().optional().default(true),
});

export const updateProteinRequestSchema = z.object({
  isTarget: z.boolean().optional(),
  name: z.string().min(1).optional(),
  tag: z.string().nullable().optional(),
  tagLocation: z.enum(["N", "C"]).nullable().optional(),
  cleavageSite: z.string().nullable().optional(),
  uniprotId: z.string().nullable().optional(),
});

// =============================================================================
// Protein Parameter Calculations
// =============================================================================

function countAminoAcids(sequence: string): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const aa of Object.keys(AA_WEIGHTS)) counts[aa] = 0;
  for (const aa of sequence.toUpperCase()) {
    if (counts[aa] !== undefined) counts[aa]++;
  }
  return counts;
}

export function calculateMolecularWeight(sequence: string): number {
  if (!sequence) return 0;
  let mw = 0;
  for (const aa of sequence.toUpperCase()) {
    if (AA_WEIGHTS[aa]) mw += AA_WEIGHTS[aa];
  }
  mw -= (sequence.length - 1) * WATER_MASS;
  return Math.round(mw * 100) / 100;
}

export function calculateExtinctionCoefficient(sequence: string): number {
  // Pace method - reduced only (no Cys contribution)
  // ε280 = (nTrp × 5500) + (nTyr × 1490)
  const seq = sequence.toUpperCase();
  const nTrp = (seq.match(/W/g) || []).length;
  const nTyr = (seq.match(/Y/g) || []).length;
  return (nTrp * 5500) + (nTyr * 1490);
}

function calculateChargeAtPH(sequence: string, pH: number, counts: Record<string, number>): number {
  let charge = 0;

  // N-terminus
  const [nPka, nCharge] = PKA_VALUES.N_TERM;
  charge += nCharge > 0
    ? nCharge / (1 + Math.pow(10, pH - nPka))
    : nCharge / (1 + Math.pow(10, nPka - pH));

  // C-terminus
  const [cPka, cCharge] = PKA_VALUES.C_TERM;
  charge += cCharge > 0
    ? cCharge / (1 + Math.pow(10, pH - cPka))
    : cCharge / (1 + Math.pow(10, cPka - pH));

  // Charged amino acids
  for (const aa of ["K", "R", "H", "D", "E", "C", "Y"]) {
    const pkaEntry = PKA_VALUES[aa];
    if (!pkaEntry) continue;
    const [pka, baseCharge] = pkaEntry;
    const count = counts[aa] || 0;
    if (count <= 0) continue;

    charge += baseCharge > 0
      ? count * baseCharge / (1 + Math.pow(10, pH - pka))
      : count * baseCharge / (1 + Math.pow(10, pka - pH));
  }

  return charge;
}

export function calculatePI(sequence: string): number {
  if (!sequence) return 7.0;
  const counts = countAminoAcids(sequence);

  // Bisection method
  let phLow = 0.0;
  let phHigh = 14.0;
  const tolerance = 0.01;

  while ((phHigh - phLow) > tolerance) {
    const phMid = (phLow + phHigh) / 2;
    const charge = calculateChargeAtPH(sequence, phMid, counts);
    if (charge > 0) phLow = phMid;
    else phHigh = phMid;
  }

  return Math.round(((phLow + phHigh) / 2) * 10) / 10;
}

// =============================================================================
// DNA Translation
// =============================================================================

function reverseComplement(dna: string): string {
  const complement: Record<string, string> = {
    A: "T", T: "A", G: "C", C: "G",
    a: "t", t: "a", g: "c", c: "g",
  };
  return dna.split("").reverse().map((n) => complement[n] || n).join("");
}

export function translateDNA(dna: string): string {
  const seq = dna.toUpperCase().replace(/[^ATGC]/g, "");
  let protein = "";
  for (let i = 0; i < seq.length - 2; i += 3) {
    const codon = seq.substring(i, i + 3);
    const aa = CODON_TABLE[codon];
    if (aa === "*") break; // Stop codon
    if (aa) protein += aa;
  }
  return protein;
}

// =============================================================================
// ORF Scanning
// =============================================================================

export interface ORF {
  // 0-based coordinates on the *original plasmid sequence*.
  // `start` is inclusive; `end` is exclusive and includes the stop codon (i.e., points to the base after the stop codon).
  start: number;
  end: number;
  strand: "+" | "-";
  frame: 0 | 1 | 2;

  // ORF sequence in the coding direction (5'->3' on the coding strand).
  // For '-' strand ORFs, this is the reverse complement slice.
  dnaSequence: string;

  // Translated protein sequence (stop codon excluded)
  proteinSequence: string;

  // Amino acid length
  length: number;
}

const STOP_CODONS = new Set(["TAA", "TAG", "TGA"]);

// Scan all 6 reading frames for ATG -> nearest in-frame stop codon.
// Returns ORFs with aa length >= minLength.
export function findORFs(dnaSequence: string, minLength: number = 100): ORF[] {
  const seq = dnaSequence.toUpperCase().replace(/[^ATGC]/g, "N");
  const orfs: ORF[] = [];

  function scanStrand(scanSeq: string, strand: "+" | "-", mapCoords: (start: number, end: number) => { start: number; end: number }) {
    const L = scanSeq.length;

    for (let frame = 0 as 0 | 1 | 2; frame < 3; frame = (frame + 1) as 0 | 1 | 2) {
      const starts: number[] = [];

      for (let i = frame; i <= L - 3; i += 3) {
        const codon = scanSeq.slice(i, i + 3);
        if (codon === "ATG") starts.push(i);

        if (STOP_CODONS.has(codon)) {
          if (starts.length) {
            for (const s of starts) {
              const orfDna = scanSeq.slice(s, i + 3);
              const protein = translateDNA(orfDna);
              if (protein.length < minLength) continue;
              const mapped = mapCoords(s, i + 3);
              orfs.push({
                start: mapped.start,
                end: mapped.end,
                strand,
                frame,
                dnaSequence: orfDna,
                proteinSequence: protein,
                length: protein.length,
              });
            }
          }
          starts.length = 0;
        }
      }
    }
  }

  // Forward strand
  scanStrand(
    seq,
    "+",
    (start, end) => ({ start, end })
  );

  // Reverse strand (scan reverse complement but map coordinates back to original plasmid)
  const rev = reverseComplement(seq);
  const L = seq.length;
  scanStrand(
    rev,
    "-",
    (start, end) => ({
      start: L - end,
      end: L - start,
    })
  );

  // Deterministic ordering: longest first, then by coordinate
  orfs.sort((a, b) => (b.length - a.length) || (a.strand.localeCompare(b.strand)) || (a.start - b.start) || (a.end - b.end));
  return orfs;
}

// =============================================================================
// GenBank Parsing
// =============================================================================

export interface ParsedCDS {
  index: number;
  location: string;
  sequence: string;
  translation?: string;
  gene?: string;
  product?: string;
  label?: string; // pLannotate uses /label instead of /gene
  note?: string;
  proteinId?: string;
  dbXref?: string[];
}

export interface ParsedGenBank {
  features: ParsedCDS[];
  plasmidLength: number;
  plasmidName?: string;
  fullSequence: string;
}

export type SnapGeneFeature = {
  start?: number;
  end?: number;
  strand?: string;
  type?: string;
  name?: string;
  segments?: Array<{ "@range"?: string } | Record<string, unknown>>;
  qualifiers?: Record<string, any>;
};

export type SnapGeneData = {
  seq?: string;
  sequence?: string;
  name?: string;
  description?: string;
  features?: SnapGeneFeature[];
};

function extractDnaFromLocation(locationStr: string, fullSequence: string): string {
  // Handle simple locations like "100..500" or "complement(100..500)"
  // Also handles join(100..200,300..400)
  const isComplement = locationStr.includes("complement");

  // Extract all ranges
  const rangePattern = /(\d+)\.\.(\d+)/g;
  let match;
  const segments: string[] = [];

  while ((match = rangePattern.exec(locationStr)) !== null) {
    const start = parseInt(match[1], 10) - 1; // GenBank is 1-indexed
    const end = parseInt(match[2], 10);
    if (start >= 0 && end <= fullSequence.length) {
      segments.push(fullSequence.substring(start, end));
    }
  }

  let dnaSeq = segments.join("");
  if (isComplement) dnaSeq = reverseComplement(dnaSeq);
  return dnaSeq;
}

function parseQualifier(line: string): [string, string] | null {
  const match = line.match(/^\s*\/([^=]+)(?:=(.*))?$/);
  if (!match) return null;
  let value = match[2] || "";
  // Remove surrounding quotes
  if (value.startsWith('"') && value.endsWith('"')) {
    value = value.slice(1, -1);
  }
  return [match[1], value];
}

export function parseGenBank(content: string): ParsedGenBank {
  const lines = content.split(/\r?\n/);
  const features: ParsedCDS[] = [];
  let plasmidLength = 0;
  let plasmidName: string | undefined;
  let fullSequence = "";

  // Parse LOCUS line
  const locusMatch = content.match(/^LOCUS\s+(\S+)\s+(\d+)\s+bp/m);
  if (locusMatch) {
    plasmidName = locusMatch[1];
    plasmidLength = parseInt(locusMatch[2], 10);
  }

  // Extract sequence (ORIGIN section)
  const originMatch = content.match(/ORIGIN\s*\n([\s\S]*?)\/\//);
  if (originMatch) {
    fullSequence = originMatch[1].replace(/[\s0-9]/g, "").toUpperCase();
  }

  // Parse FEATURES section
  let inFeatures = false;
  let currentFeature: { type: string; location: string; qualifiers: Record<string, string> } | null = null;
  let currentQualifier: string | null = null;
  let currentValue = "";
  let cdsIndex = 0;

  for (const line of lines) {
    if (line.startsWith("FEATURES")) {
      inFeatures = true;
      continue;
    }

    if (line.startsWith("ORIGIN") || line.startsWith("//")) {
      inFeatures = false;
      // Save last feature
      if (currentFeature && currentFeature.type === "CDS") {
        if (currentQualifier) currentFeature.qualifiers[currentQualifier] = currentValue.trim();
        const dnaSeq = extractDnaFromLocation(currentFeature.location, fullSequence);
        features.push({
          index: cdsIndex++,
          location: currentFeature.location,
          sequence: dnaSeq,
          translation: currentFeature.qualifiers.translation,
          gene: currentFeature.qualifiers.gene,
          product: currentFeature.qualifiers.product,
          label: currentFeature.qualifiers.label,
          note: currentFeature.qualifiers.note,
          proteinId: currentFeature.qualifiers.protein_id,
          dbXref: currentFeature.qualifiers.db_xref ? [currentFeature.qualifiers.db_xref] : undefined,
        });
      }
      continue;
    }

    if (!inFeatures) continue;

    // Check for new feature
    const featureMatch = line.match(/^\s{5}(\S+)\s+(.+)$/);
    if (featureMatch) {
      // Save previous feature
      if (currentFeature && currentFeature.type === "CDS") {
        if (currentQualifier) currentFeature.qualifiers[currentQualifier] = currentValue.trim();
        const dnaSeq = extractDnaFromLocation(currentFeature.location, fullSequence);
        features.push({
          index: cdsIndex++,
          location: currentFeature.location,
          sequence: dnaSeq,
          translation: currentFeature.qualifiers.translation,
          gene: currentFeature.qualifiers.gene,
          product: currentFeature.qualifiers.product,
          label: currentFeature.qualifiers.label,
          note: currentFeature.qualifiers.note,
          proteinId: currentFeature.qualifiers.protein_id,
          dbXref: currentFeature.qualifiers.db_xref ? [currentFeature.qualifiers.db_xref] : undefined,
        });
      }

      currentFeature = {
        type: featureMatch[1],
        location: featureMatch[2],
        qualifiers: {},
      };
      currentQualifier = null;
      currentValue = "";
      continue;
    }

    // Check for qualifier
    if (currentFeature && line.match(/^\s{21}\//)) {
      // Save previous qualifier
      if (currentQualifier) currentFeature.qualifiers[currentQualifier] = currentValue.trim();
      const qual = parseQualifier(line.trim());
      if (qual) {
        currentQualifier = qual[0];
        currentValue = qual[1];
      }
      continue;
    }

    // Continuation of qualifier value
    if (currentFeature && currentQualifier && line.match(/^\s{21}/)) {
      let continuation = line.trim();
      // Remove quotes if present
      if (continuation.startsWith('"')) continuation = continuation.slice(1);
      if (continuation.endsWith('"')) continuation = continuation.slice(0, -1);
      currentValue += continuation;
    }
  }

  return { features, plasmidLength, plasmidName, fullSequence };
}

// =============================================================================
// Auto-Classification (target vs backbone)
// =============================================================================

interface ClassificationResult {
  isTarget: boolean;
  confidence: number;
  reason: string;
}

function classifyProtein(cds: ParsedCDS, proteinSeq: string, detectedTag: TagDetection | null): ClassificationResult {
  const name = (cds.gene || cds.product || cds.label || "").toLowerCase();
  const fullText = `${cds.gene || ""} ${cds.product || ""} ${cds.label || ""} ${cds.note || ""}`.toLowerCase();

  // Rule 1: Match to known backbone genes
  for (const backbone of BACKBONE_GENES) {
    if (name === backbone || name.includes(backbone) || fullText.includes(backbone)) {
      return {
        isTarget: false,
        confidence: 0.95,
        reason: `Matches known backbone gene: ${backbone}`,
      };
    }
  }

  // Rule 2: Contains resistance/antibiotic keywords
  if (/resistance|antibiotic|selectable marker/i.test(fullText)) {
    return {
      isTarget: false,
      confidence: 0.9,
      reason: "Contains resistance/antibiotic keywords",
    };
  }

  // Rule 3: Detected tag (sequence or annotation) => likely target
  if (detectedTag) {
    return {
      isTarget: true,
      confidence: 0.9,
      reason: `Detected tag: ${detectedTag.tag}`,
    };
  }

  // Rule 4: Small proteins (< 150 aa) are more likely backbone
  const seqLength = proteinSeq.length || 0;
  if (seqLength > 0 && seqLength < 150) {
    return {
      isTarget: false,
      confidence: 0.6,
      reason: "Small protein (< 150 aa), likely backbone",
    };
  }

  // Rule 5: Large proteins (> 500 aa) are more likely targets
  if (seqLength > 500) {
    return {
      isTarget: true,
      confidence: 0.7,
      reason: "Large protein (> 500 aa), likely target",
    };
  }

  // Default
  return {
    isTarget: true,
    confidence: 0.5,
    reason: "No clear indicators, defaulting to target",
  };
}

function extractUniProtId(dbXref?: string[]): string | undefined {
  if (!dbXref) return undefined;
  for (const ref of dbXref) {
    const match = ref.match(/UniProt(?:KB)?[:/]([A-Z0-9]+)/i);
    if (match) return match[1];
  }
  return undefined;
}

// =============================================================================
// Main Processing Function
// =============================================================================

type Strand = "+" | "-";

type Interval = { start: number; end: number }; // 0-based, [start, end)
type CdsInfo = {
  cds: ParsedCDS;
  strand: Strand;
  intervals: Interval[];
  isBackbone: boolean;
  bpLength: number;
};

function getStrandFromLocation(locationStr: string): Strand {
  return locationStr.includes("complement") ? "-" : "+";
}

function parseLocationIntervals(locationStr: string): Interval[] {
  const intervals: Interval[] = [];
  const rangePattern = /(\d+)\.\.(\d+)/g;
  let match: RegExpExecArray | null;
  while ((match = rangePattern.exec(locationStr)) !== null) {
    const start = parseInt(match[1], 10) - 1; // GenBank is 1-based inclusive
    const end = parseInt(match[2], 10); // end is inclusive in GenBank, exclusive for substring
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (start < 0 || end <= start) continue;
    intervals.push({ start, end });
  }
  return intervals;
}

function intervalsOverlap(a: Interval, b: Interval): boolean {
  return a.start < b.end && a.end > b.start;
}

function orfOverlapsIntervals(orf: ORF, intervals: Interval[]): boolean {
  const orfInterval: Interval = { start: orf.start, end: orf.end };
  for (const iv of intervals) {
    if (intervalsOverlap(orfInterval, iv)) return true;
  }
  return false;
}

function isBackboneCds(cds: ParsedCDS): boolean {
  const name = (cds.gene || cds.product || cds.label || "").toLowerCase();
  const fullText = `${cds.gene || ""} ${cds.product || ""} ${cds.label || ""} ${cds.note || ""}`.toLowerCase();

  for (const backbone of BACKBONE_GENES) {
    if (name === backbone || name.includes(backbone) || fullText.includes(backbone)) return true;
  }

  if (/resistance|antibiotic|selectable marker/i.test(fullText)) return true;

  return false;
}

function cdsBpLength(cds: ParsedCDS, intervals: Interval[]): number {
  if (cds.sequence && cds.sequence.length > 0) return cds.sequence.length;
  return intervals.reduce((acc, iv) => acc + Math.max(0, iv.end - iv.start), 0);
}

function normalizeProteinSequence(raw?: string | null): string {
  if (!raw) return "";
  return String(raw).replace(/\s+/g, "").toUpperCase().replace(/[^A-Z*]/g, "").replace(/\*/g, "");
}

function buildEncodedProteinFromSequence(params: {
  index: number;
  sequenceAA: string;
  name: string;
  annotationText: string;
  isTarget: boolean;
  confidence: number;
  cdsForName?: ParsedCDS;
  genbankLocation: string;
}): EncodedProtein | null {
  const sequence = normalizeProteinSequence(params.sequenceAA);
  if (!sequence) return null;

  const tagDetection = detectTag(sequence, params.annotationText);
  const mw = calculateMolecularWeight(sequence);
  const epsilon = calculateExtinctionCoefficient(sequence);
  const pI = calculatePI(sequence);

  const detections = detectCleavageSites(sequence);
  const selected = chooseCleavageSite(detections, tagDetection?.location ?? null);

  let cleavageSite: string | null = null;
  let cleavagePosition: number | undefined;
  let cleavedSequence: string | undefined;
  let cleavedMw: number | undefined;
  let cleavedEpsilon: number | undefined;
  let cleavedLength: number | undefined;
  let cleavedPI: number | undefined;

  if (selected) {
    cleavageSite = selected.name;
    cleavagePosition = selected.productStart + 1;

    const tagLoc = tagDetection?.location ?? null;
    const productSeq = tagLoc === "C"
      ? sequence.slice(0, selected.productStart)
      : sequence.slice(selected.productStart);

    if (productSeq.length > 0) {
      cleavedSequence = productSeq;
      cleavedMw = calculateMolecularWeight(productSeq);
      cleavedEpsilon = calculateExtinctionCoefficient(productSeq);
      cleavedLength = productSeq.length;
      cleavedPI = calculatePI(productSeq);
    }
  }

  return {
    index: params.index,
    name: params.name,
    gene: params.cdsForName?.gene,
    product: params.cdsForName?.product,
    species: undefined,
    uniprotId: extractUniProtId(params.cdsForName?.dbXref),

    tag: tagDetection?.tag ?? null,
    tagLocation: tagDetection?.location ?? null,

    cleavageSite,
    cleavagePosition,

    molecularWeightDa: mw,
    molarExtinctionCoeff: epsilon,
    sequenceAA: sequence,
    sequenceLength: sequence.length,
    pI,

    cleavedSequence,
    cleavedMolecularWeightDa: cleavedMw,
    cleavedMolarExtinctionCoeff: cleavedEpsilon,
    cleavedSequenceLength: cleavedLength,
    cleavedPI,

    cleavedExtinctionCoefficient: cleavedEpsilon,
    cleavedPi: cleavedPI,

    isTarget: params.isTarget,
    autoClassified: true,
    classificationConfidence: params.confidence,
    genbankFeatureIndex: params.cdsForName?.index,
    genbankLocation: params.genbankLocation,
  };
}

function buildProteinFromOrfGroup(orf: ORF, groupedCdsInfos: CdsInfo[]): EncodedProtein | null {
  const cdsForName = [...groupedCdsInfos]
    .sort((a, b) => {
      const aScore = (a.isBackbone ? 0 : 1) * 1_000_000 + a.bpLength;
      const bScore = (b.isBackbone ? 0 : 1) * 1_000_000 + b.bpLength;
      return bScore - aScore;
    })[0]?.cds;

  const annotationText = groupedCdsInfos
    .map((ci) => `${ci.cds.gene || ""} ${ci.cds.product || ""} ${ci.cds.label || ""} ${ci.cds.note || ""}`)
    .join(" ")
    .trim();

  const inferredName = cdsForName?.gene || cdsForName?.label || cdsForName?.product;
  const name = inferredName && inferredName.trim().length > 0
    ? inferredName.trim()
    : `ORF_${orf.strand}${orf.start + 1}..${orf.end}`;
  const genbankLocation = cdsForName?.location
    ? `${cdsForName.location} ; ORF ${orf.strand}(${orf.start + 1}..${orf.end}) frame=${orf.frame}`
    : `ORF ${orf.strand}(${orf.start + 1}..${orf.end}) frame=${orf.frame}`;

  let isTarget = groupedCdsInfos.some((ci) => !ci.isBackbone);
  let confidence = 0.95;
  if (groupedCdsInfos.length === 0) {
    const guess = classifyProtein(
      { index: -1, location: "", sequence: "", gene: undefined, product: undefined, label: undefined, note: undefined },
      orf.proteinSequence,
      detectTag(orf.proteinSequence, "")
    );
    isTarget = guess.isTarget;
    confidence = guess.confidence;
  }

  return buildEncodedProteinFromSequence({
    index: 0,
    sequenceAA: orf.proteinSequence,
    name,
    annotationText,
    isTarget,
    confidence,
    cdsForName,
    genbankLocation,
  });
}

function processParsedGenBank(
  parsed: ParsedGenBank,
  options: { includeBackbone?: boolean } = {}
): EncodedProtein[] {
  const { includeBackbone = true } = options;

  if (!parsed.fullSequence) return [];

  const orfs = findORFs(parsed.fullSequence, 100);

  const cdsInfos = parsed.features.map((cds) => {
    const strand = getStrandFromLocation(cds.location);
    const intervals = parseLocationIntervals(cds.location);
    const backbone = isBackboneCds(cds);
    const bpLength = cdsBpLength(cds, intervals);
    return { cds, strand, intervals, isBackbone: backbone, bpLength };
  });

  // For each annotated CDS feature, find the best matching ORF (longest ORF on same strand that overlaps).
  // Then merge CDS features that map to the same ORF.
  const orfGroups = new Map<string, { orf: ORF; cdsInfos: CdsInfo[] }>();

  if (orfs.length > 0) {
    for (const cdsInfo of cdsInfos) {
      if (!cdsInfo.intervals.length) continue;

      let best: ORF | null = null;
      for (const orf of orfs) {
        if (orf.strand !== cdsInfo.strand) continue;
        if (!orfOverlapsIntervals(orf, cdsInfo.intervals)) continue;
        best = orf;
        break; // `orfs` is sorted longest-first
      }

      if (!best) continue;
      const key = `${best.strand}:${best.start}-${best.end}:frame${best.frame}`;
      const existing = orfGroups.get(key);
      if (existing) existing.cdsInfos.push(cdsInfo);
      else orfGroups.set(key, { orf: best, cdsInfos: [cdsInfo] });
    }
  }

  const encodedProteins: EncodedProtein[] = [];

  for (const group of orfGroups.values()) {
    const built = buildProteinFromOrfGroup(group.orf, group.cdsInfos);
    if (!built) continue;
    if (!includeBackbone && !built.isTarget) continue;
    encodedProteins.push(built);
  }

  // Prefer automatic ORF detection whenever possible.
  if (encodedProteins.length === 0 && orfs.length > 0) {
    const ORF_FALLBACK_LIMIT = 24;
    for (const orf of orfs.slice(0, ORF_FALLBACK_LIMIT)) {
      const overlappingInfos = cdsInfos.filter(
        (info) => info.strand === orf.strand && info.intervals.length > 0 && orfOverlapsIntervals(orf, info.intervals)
      );
      const built = buildProteinFromOrfGroup(orf, overlappingInfos);
      if (!built) continue;
      if (!includeBackbone && !built.isTarget) continue;
      encodedProteins.push(built);
    }
  }

  // Fallback to pre-annotated coding regions only when ORF detection fails.
  if (encodedProteins.length === 0 && parsed.features.length > 0) {
    for (const cds of parsed.features) {
      const sequenceFromTranslation = normalizeProteinSequence(cds.translation);
      const sequenceFromDna = normalizeProteinSequence(translateDNA(cds.sequence || ""));
      const sequence = sequenceFromTranslation || sequenceFromDna;
      if (!sequence) continue;

      const annotationText = `${cds.gene || ""} ${cds.product || ""} ${cds.label || ""} ${cds.note || ""}`.trim();
      const tagDetection = detectTag(sequence, annotationText);
      const classification = classifyProtein(cds, sequence, tagDetection);
      if (!includeBackbone && !classification.isTarget) continue;

      const inferredName = cds.gene || cds.label || cds.product;
      const name = inferredName && inferredName.trim().length > 0
        ? inferredName.trim()
        : `Feature_${cds.index + 1}`;

      const built = buildEncodedProteinFromSequence({
        index: 0,
        sequenceAA: sequence,
        name,
        annotationText,
        isTarget: classification.isTarget,
        confidence: classification.confidence,
        cdsForName: cds,
        genbankLocation: cds.location || `Feature ${cds.index + 1}`,
      });
      if (built) encodedProteins.push(built);
    }
  }

  // Stable order: targets first, then longer proteins first
  encodedProteins.sort((a, b) => (Number(b.isTarget) - Number(a.isTarget))
    || (b.sequenceLength - a.sequenceLength)
    || a.name.localeCompare(b.name));

  return encodedProteins.map((p, idx) => ({ ...p, index: idx }));
}

export function processGenBank(
  content: string,
  options: { includeBackbone?: boolean } = {}
): EncodedProtein[] {
  const parsed = parseGenBank(content);
  return processParsedGenBank(parsed, options);
}

function buildLocationFromSnapgene(feature: SnapGeneFeature): string | null {
  const rawSegments = Array.isArray(feature.segments) ? feature.segments : [];
  const ranges: Array<{ start: number; end: number }> = [];

  for (const segment of rawSegments) {
    const rangeValue = (segment as any)["@range"];
    if (typeof rangeValue !== "string") continue;
    const match = rangeValue.match(/^(\d+)-(\d+)$/);
    if (!match) continue;
    const start = Number(match[1]);
    const end = Number(match[2]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    ranges.push({ start, end });
  }

  if (ranges.length === 0 && typeof feature.start === "number" && typeof feature.end === "number") {
    ranges.push({ start: feature.start, end: feature.end });
  }

  if (ranges.length === 0) return null;

  const rangeText = ranges.length > 1
    ? `join(${ranges.map((range) => `${range.start}..${range.end}`).join(",")})`
    : `${ranges[0].start}..${ranges[0].end}`;

  if (feature.strand === "-") return `complement(${rangeText})`;
  return rangeText;
}

function normalizeSnapgeneFeatures(data: SnapGeneData, fullSequence: string): ParsedCDS[] {
  const features = Array.isArray(data.features) ? data.features : [];
  const normalizeText = (value: unknown): string => {
    if (Array.isArray(value)) {
      return value.map((entry) => String(entry)).join("; ");
    }
    return typeof value === "string" ? value : "";
  };
  const isLikelyCodingFeature = (feature: SnapGeneFeature): boolean => {
    const featureType = String(feature.type ?? "").toLowerCase();
    const qualifiers = feature.qualifiers ?? {};
    if (featureType === "cds") return true;
    const translation = normalizeProteinSequence(normalizeText(qualifiers.translation));
    if (translation.length > 0) return true;
    if (featureType === "orf" || featureType === "gene") return true;
    const hintText = [
      normalizeText(feature.name),
      normalizeText(qualifiers.label),
      normalizeText(qualifiers.gene),
      normalizeText(qualifiers.product),
      normalizeText(qualifiers.note),
      normalizeText(qualifiers.function),
    ].join(" ").toLowerCase();
    return /\borf\b|coding sequence|protein/.test(hintText);
  };

  const cdsFeatures = features.filter((feature) => String(feature.type ?? "").toLowerCase() === "cds");
  const candidateFeatures = cdsFeatures.length > 0 ? cdsFeatures : features.filter(isLikelyCodingFeature);
  const parsed: ParsedCDS[] = [];
  let cdsIndex = 0;

  for (const feature of candidateFeatures) {
    const location = buildLocationFromSnapgene(feature);
    if (!location) continue;
    const qualifiers = feature.qualifiers ?? {};
    const note = normalizeText(qualifiers.note) || undefined;
    const translation = normalizeProteinSequence(normalizeText(qualifiers.translation));
    const dnaSequence = extractDnaFromLocation(location, fullSequence);
    const translatedFromDna = normalizeProteinSequence(translateDNA(dnaSequence));

    if (!translation && !translatedFromDna) continue;

    parsed.push({
      index: cdsIndex++,
      location,
      sequence: dnaSequence,
      translation: translation || undefined,
      gene: normalizeText(qualifiers.gene) || undefined,
      product: normalizeText(qualifiers.product) || undefined,
      label: normalizeText(qualifiers.label) || normalizeText(feature.name) || undefined,
      note,
    });
  }

  return parsed;
}

export function processSnapGeneData(
  data: SnapGeneData,
  options: { includeBackbone?: boolean } = {}
): EncodedProtein[] {
  const rawSequence = (data.seq ?? (data as any).sequence ?? "") as string;
  const fullSequence = rawSequence.replace(/\s+/g, "").toUpperCase();
  if (!fullSequence) return [];
  const features = normalizeSnapgeneFeatures(data, fullSequence);
  const parsed: ParsedGenBank = {
    features,
    plasmidLength: fullSequence.length,
    plasmidName: data.name,
    fullSequence,
  };
  return processParsedGenBank(parsed, options);
}
