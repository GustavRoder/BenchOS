export type BenchToolMode = "cli" | "api";
export type BenchToolId =
  | "bigbac-assembler"
  | "plasmid-creator"
  | "pcr-calculator"
  | "buffer-calculator"
  | "buffer-label-printer"
  | "protein-parameters"
  | "a280-calculator"
  | "grafix-simulator"
  | "akta-chromatogram"
  | "primer-designer"
  | "gel-annotator";

export type BenchToolCatalogEntry = {
  id: BenchToolId;
  title: string;
  emoji: string;
  category: string;
  summary: string;
  description: string;
  launchLabel: string;
  skillName: string;
  modes: BenchToolMode[];
  documentation: {
    headline: string;
    points: string[];
  };
};

export const TOOL_CATALOG: BenchToolCatalogEntry[] = [
  {
    id: "bigbac-assembler",
    title: "BigBac Assembler",
    emoji: "🧪",
    category: "Cloning",
    summary:
      "Assemble up to five inserts into the BenchOS demo multi-insert vectors with automatic HiFi reaction sizing.\nBenchOS resolves accession inputs, computes insert masses and volumes, and returns the final assembled sequence.",
    description:
      "Runs the BenchOS BigBac assembly workflow inside BenchOS using the live pBIG1 vector fragments bundled with the toolkit data so users can plan assemblies, verify input volumes, and export the final sequence without leaving Tools.",
    launchLabel: "Launch BigBac assembler",
    skillName: "benchos-bigbac-assembler",
    modes: ["cli", "api"],
    documentation: {
      headline: "BigBac insert assembly",
      points: [
        "Supports one to five insert inputs, each with either a pasted DNA sequence or an accession-like identifier BenchOS resolves before assembly.",
        "Computes vector and insert input volumes using the current BenchOS demo proportional-to-length HiFi assembly heuristic, then sizes the reaction to the matching 10 µL or 20 µL setup.",
        "Returns the final assembled DNA sequence plus a per-insert volume table, so browser and CLI runs match the same sequence and reaction logic.",
        "The sequence asset is bundled into BenchOS rather than fetched live at runtime, which keeps the assembly behavior stable and reproducible.",
      ],
    },
  },
  {
    id: "plasmid-creator",
    title: "Plasmid Creator",
    emoji: "🧬",
    category: "Cloning",
    summary:
      "Insert a DNA sequence or accession-resolved nucleotide sequence into a BenchOS demo plasmid backbone.\nPreview the final plasmid length and export a FASTA-ready sequence directly from BenchOS.",
    description:
      "Runs the BenchOS demo plasmid creator against the bundled backbone front/back fragments, so users can build final plasmid sequences from raw inserts or accessions without leaving the BenchOS Tools page.",
    launchLabel: "Launch plasmid creator",
    skillName: "benchos-plasmid-creator",
    modes: ["cli", "api"],
    documentation: {
      headline: "Backbone insertion and FASTA export",
      points: [
        "Supports both direct DNA sequence input and accession-backed fetch before insertion into the selected BenchOS demo backbone.",
        "Returns the front and back backbone fragment sizes together with the final plasmid length and complete assembled sequence.",
        "The BenchOS browser tool is optimized for quick inspection and FASTA export, while the shared CLI skill supports scripted runs and saved outputs.",
        "This tool uses the same bundled BenchOS demo backbone fragments as the BigBac assembler, so local BenchOS behavior stays deterministic.",
      ],
    },
  },
  {
    id: "primer-designer",
    title: "Primer Designer",
    emoji: "🧬",
    category: "Cloning",
    summary:
      "Design LIC and sequencing primers from an accession or raw CDS sequence.\nOptionally generate long-construct fragment primers for Gibson or CPEC-style assembly workflows.",
    description:
      "Runs the BenchOS primer-design wrapper around Primer3 so users can generate naming-ready primer sets from accessions or pasted sequences without leaving the Tools page.",
    launchLabel: "Launch primer designer",
    skillName: "benchos-primer-designer",
    modes: ["cli", "api"],
    documentation: {
      headline: "Primer design from accession or sequence",
      points: [
        "Supports NCBI accession fetch or direct raw DNA sequence input, with explicit gene naming for sequence-only runs.",
        "Returns LIC cloning primers, sequencing primers, restriction-site checks, and optional long-fragment primer suggestions for large inserts.",
        "The browser app is optimized for interactive design and export, while the BenchOS skill supports agent-driven execution and saved workspace outputs.",
        "SeqViz plasmid visualization is planned for a later plasmid-map-enabled iteration once GenBank or annotated plasmid input is added.",
      ],
    },
  },
  {
    id: "pcr-calculator",
    title: "PCR Calculator",
    emoji: "🔬",
    category: "Calculators",
    summary:
      "Calculate the BenchOS 50 µL PCR mix for plasmid DNA or cDNA templates.\nBenchOS returns single-reaction volumes, dilution guidance, and optional master-mix calculations.",
    description:
      "Runs the BenchOS PCR calculator inside BenchOS so users can keep the lab’s current PCR recipe, plasmid dilution heuristic, and master-mix behavior available from the Tools page and CLI.",
    launchLabel: "Launch PCR calculator",
    skillName: "benchos-pcr-calculator",
    modes: ["cli", "api"],
    documentation: {
      headline: "PCR recipe and master mix planning",
      points: [
        "Supports plasmid or cDNA template workflows and preserves the existing 50 µL reaction recipe used in the public toolkit.",
        "When plasmid stock is too concentrated, BenchOS returns the same dilution instruction that the current BenchOS calculator uses before setting a 0.5 µL template volume.",
        "Master-mix output includes the current +0.5 reaction overage and keeps the existing public calculator convention about which components stay in the mix.",
        "The browser app is optimized for quick setup, while the CLI skill supports terminal and agent-driven recipe generation.",
      ],
    },
  },
  {
    id: "buffer-calculator",
    title: "Buffer Calculator",
    emoji: "🧫",
    category: "Calculators",
    summary:
      "Build buffer recipes from the BenchOS stock solution set or start from common preset buffers.\nBenchOS calculates component volumes, water balance, and a copyable recipe block.",
    description:
      "Runs the BenchOS buffer calculator with the current stock solution table and preset recipes so users can plan lysis, wash, elution, dialysis, storage, and complex-formation buffers directly inside BenchOS.",
    launchLabel: "Launch buffer calculator",
    skillName: "benchos-buffer-calculator",
    modes: ["cli", "api"],
    documentation: {
      headline: "Preset and custom buffer recipes",
      points: [
        "Supports the BenchOS stock solution database together with editable target concentrations for molarity, percent, X, and mg/mL workflows.",
        "Includes the existing preset buffers and returns both a structured component table and a BenchOS-ready recipe text block.",
        "BenchOS rejects unsupported unit conversions or overfilled recipes explicitly, instead of silently generating invalid water balances.",
        "The browser tool is tuned for quick interactive editing, while the CLI skill supports reproducible terminal-side recipe generation.",
      ],
    },
  },
  {
    id: "buffer-label-printer",
    title: "Buffer Label Printer",
    emoji: "🏷️",
    category: "Lab Ops",
    summary:
      "Print buffer labels with BenchOS using the existing lab printer service.\nChoose a printer and template, start from standard buffer presets, and preview the label before sending it.",
    description:
      "Ports the lab’s existing buffer label printer into the BenchOS Tools page with a native BenchOS modal, while keeping actual print submission routed through the current printer service.",
    launchLabel: "Launch buffer label printer",
    skillName: "benchos-zebra-label",
    modes: ["api"],
    documentation: {
      headline: "BenchOS-native label entry with printer-service delivery",
      points: [
        "Includes the same printer selection, template selection, standard buffer presets, GHS code entry, and freeform text flow as the current standalone tool.",
        "Uses the existing lab printer service behind a BenchOS server proxy so print requests keep going through the current printer path instead of a second implementation.",
        "Provides a live BenchOS preview that updates with buffer name, composition, pH, date, initials, notes, and freeform rows before printing.",
      ],
    },
  },
  {
    id: "protein-parameters",
    title: "Protein Parameters",
    emoji: "🧬",
    category: "Calculators",
    summary:
      "Calculate molecular weight, pI, extinction coefficient, and Abs 0.1% from an amino-acid sequence.\nOptionally include the current BenchOS purification suggestions in the same run.",
    description:
      "Runs the existing BenchOS protparam CLI through the tools API so protein property calculations and purification guidance are available directly from the Tools page.",
    launchLabel: "Launch protein parameters",
    skillName: "benchos-protparam",
    modes: ["cli", "api"],
    documentation: {
      headline: "Sequence-based protein property analysis",
      points: [
        "Accepts amino-acid sequence input and sanitizes formatting before calculating molecular weight, pI, extinction coefficient, and Abs 0.1% values.",
        "Uses the same protparam CLI already bundled with BenchOS, so browser and CLI runs stay aligned.",
        "Can include the current simple purification recommendation block with affinity, ion-exchange, SEC, and MWCO suggestions.",
      ],
    },
  },
  {
    id: "a280-calculator",
    title: "A280 Calculator",
    emoji: "📏",
    category: "Calculators",
    summary:
      "Convert an A280 reading into concentration using ε280, molecular weight, dilution factor, and path length.\nBenchOS returns both µM and mg/mL from the same shared calculator used elsewhere in the app.",
    description:
      "Runs the BenchOS A280 concentration calculation through the tools API, reusing the shared concentration math already used in notebook widgets.",
    launchLabel: "Launch A280 calculator",
    skillName: "a280-calculator",
    modes: ["api"],
    documentation: {
      headline: "Concentration from absorbance",
      points: [
        "Calculates concentration from a single A280 reading with optional dilution factor and path-length correction.",
        "Returns both µM and mg/mL using the same shared computation path used by the existing A280 widget.",
        "Best paired with Protein Parameters when ε280 and molecular weight need to be derived from sequence first.",
      ],
    },
  },
  {
    id: "grafix-simulator",
    title: "GraFix Simulator",
    emoji: "🧪",
    category: "Plotting & Annotation",
    summary:
      "Simulate GraFix-style migration behavior across configurable gradients and rotor presets.\nCompare final travel distance across protein-complex sizes entered line by line in kDa.",
    description:
      "Runs the lab-provided GraFix simulator model with BenchOS rotor presets, variable gradients, and fast or slow setup suggestions for comparative browser-based runs.",
    launchLabel: "Launch simulator",
    skillName: "benchos-grafix-simulator",
    modes: ["cli", "api"],
    documentation: {
      headline: "Comparative gradient simulation",
      points: [
        "Inputs are protein or complex sizes in kDa, rotor selection, rotor speed, run time, and a configurable gradient range and length.",
        "Use the fast, standard, or slow suggestion buttons to prefill heuristic gradient and spin settings, then adjust manually if needed.",
        "The browser app gives an immediate visual preview, while the BenchOS skill supports agent-driven execution and saved workspace outputs.",
        "This follows the supplied lab script model and should be used as comparative guidance rather than a calibrated physical predictor.",
      ],
    },
  },
  {
    id: "akta-chromatogram",
    title: "AKTA Chromatogram",
    emoji: "📈",
    category: "Plotting & Annotation",
    summary:
      "Render AKTA or UNICORN chromatograms from `.res` or `.zip` runs.\nPreview plots and inspect output artifacts without leaving BenchOS.",
    description:
      "Runs the existing BenchOS PyCORN wrapper in the sandbox, so users can upload runs, preview plots, and inspect generated output files from the Tools page.",
    launchLabel: "Launch chromatogram tool",
    skillName: "benchos-akta-chromatogram",
    modes: ["cli", "api"],
    documentation: {
      headline: "Upload, render, inspect",
      points: [
        "Accepts `.res` and `.zip` chromatogram exports, and will automatically unpack a `.zip` to locate the embedded `.res` run when possible.",
        "The browser app is optimized for quick upload-and-preview work, while the BenchOS skill remains the path for attachment persistence and agent automation.",
        "Execution runs in the same BenchOS sandbox capability used by the shared chromatogram skill.",
      ],
    },
  },
  {
    id: "gel-annotator",
    title: "Gel Annotator",
    emoji: "🧫",
    category: "Plotting & Annotation",
    summary:
      "Import gel images, add floating notes and ladder labels, quantify bands with boxes or line profiles, and export annotated figures back into BenchOS.",
    description:
      "Runs a BenchOS-native gel review workspace modeled on Fiji/ImageJ gel-analysis patterns so users can inspect blot or gel images, measure band intensity, and attach exports into notebook entries without leaving Tools.",
    launchLabel: "Launch gel annotator",
    skillName: "benchos-gel-annotator",
    modes: ["api"],
    documentation: {
      headline: "Interactive gel review and export",
      points: [
        "Accepts common image formats including `.tiff`, `.jpeg`, `.png`, and TIFF-like `.gel` files decoded in the browser.",
        "Supports floating note annotations, lane labels, ladder presets, ROI boxes for mean and integrated intensity, and line-profile traces across a selected lane or band.",
        "Exports raw, adjusted, or annotated figures as PNG, JPEG, SVG, or PDF and can attach the selected export back into a BenchOS notebook entry.",
        "Measurements are calculated from raw pixels so presentation-only brightness and contrast adjustments do not change reported quantification values.",
      ],
    },
  },
];
