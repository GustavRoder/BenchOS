import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  Check,
  Clock3,
  Download,
  Info,
  LoaderCircle,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Terminal,
  Trash2,
  Upload,
  X,
} from "lucide-react";

import {
  appendEntry,
  inspectChromatogramTool,
  runChromatogramTool,
  runGraFixSimulation,
  runPrimerDesignerTool,
  trackToolUsage,
  uploadEntryAttachment,
  type ChromatogramToolInspectionResult,
  type ChromatogramToolResult,
  type GraFixSimulationResult,
  type PrimerDesignerPrimerRow,
  type PrimerDesignerToolResult,
} from "../../api";
import WorkspaceSidebarChatAction from "../../components/WorkspaceSidebarChatAction";
import { useLocalWorkspaceSidebar } from "../../hooks/useLocalWorkspaceSidebar";
import { useSidebarWidthCompact } from "../../hooks/useSidebarWidthCompact";
import {
  TOOL_CATALOG,
  type BenchToolCatalogEntry,
  type BenchToolId,
  type BenchToolMode,
} from "./toolCatalog";
import {
  GRAFIX_ROTOR_PRESETS,
  buildGraFixSuggestion,
  getGraFixRotorPreset,
  parseGraFixMolecularWeightsKDa,
  type GraFixRunStyle,
  type GraFixRotorId,
} from "./toolsUtils";
import type { Entry, NotebookFolder } from "../../types";
import BigBacAssemblerToolModal from "./BigBacAssemblerToolModal";
import BufferCalculatorToolModal from "./BufferCalculatorToolModal";
import BufferLabelPrinterToolModal from "./BufferLabelPrinterToolModal";
import A280CalculatorToolModal from "./A280CalculatorToolModal";
import GelAnnotatorModal from "./GelAnnotatorModal";
import PcrCalculatorToolModal from "./PcrCalculatorToolModal";
import PlasmidCreatorToolModal from "./PlasmidCreatorToolModal";
import ProteinParametersToolModal from "./ProteinParametersToolModal";

type ToolsPageProps = {
  onOpenChat: () => void;
  onOpenToolSuggestionFeedback: () => void;
  currentUserInitials: string;
  activeNotebookEntryTitle?: string | null;
  notebookEntries: Entry[];
  notebookFolders: NotebookFolder[];
};

const TOOL_CATEGORY_ORDER: string[] = [
  "Calculators",
  "Cloning",
  "Plotting & Annotation",
  "Lab Ops",
];

function modeLabel(mode: BenchToolMode) {
  return mode === "cli" ? "CLI" : "Interactive";
}

function ModeChip({ mode }: { mode: BenchToolMode }) {
  const Icon = mode === "cli" ? Terminal : SlidersHorizontal;
  return (
    <span className={`tools-mode-chip ${mode}`}>
      <Icon size={12} strokeWidth={1.8} />
      <span>{modeLabel(mode)}</span>
    </span>
  );
}

function ToolCard(props: {
  tool: BenchToolCatalogEntry;
  selected: boolean;
  onSelect: () => void;
  onLaunch: () => void;
}) {
  const { tool, selected, onSelect, onLaunch } = props;
  return (
    <button
      type="button"
      className={`tool-store-card${selected ? " selected" : ""}`}
      onClick={() => {
        onSelect();
        onLaunch();
      }}
    >
      <div className="tool-store-title-row">
        <div className="tool-store-title-group">
          <span className="tool-store-emoji" aria-hidden="true">
            {tool.emoji}
          </span>
          <div>
            <h3>{tool.title}</h3>
          </div>
        </div>
      </div>

      <div className="tools-mode-row tool-store-mode-row">
        {tool.modes.map((mode) => (
          <ModeChip key={`${tool.id}-${mode}`} mode={mode} />
        ))}
      </div>

      <p className="tool-store-summary">{tool.summary}</p>
    </button>
  );
}

function ToolSuggestionCard({ onSuggest }: { onSuggest: () => void }) {
  return (
    <button type="button" className="tool-store-card tool-store-card-suggestion" onClick={onSuggest}>
      <div className="tool-suggestion-plus" aria-hidden="true">
        <Plus size={26} strokeWidth={1.8} />
      </div>
      <div className="tool-suggestion-copy">
        <h3>Suggest a tool</h3>
      </div>
    </button>
  );
}

function GraFixToolModal(props: {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
}) {
  const { tool, onClose } = props;
  const [molecularWeightRows, setMolecularWeightRows] = useState([
    "150",
    "300",
    "550",
  ]);
  const [rotorId, setRotorId] = useState<GraFixRotorId>("sw60-ti");
  const [rotorSpeed, setRotorSpeed] = useState("45000");
  const [runTimeHours, setRunTimeHours] = useState("16");
  const [gradientStartPercent, setGradientStartPercent] = useState("10");
  const [gradientEndPercent, setGradientEndPercent] = useState("30");
  const [gradientLengthCm, setGradientLengthCm] = useState("6");
  const [suggestionNote, setSuggestionNote] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GraFixSimulationResult | null>(null);
  const rotorPreset = getGraFixRotorPreset(rotorId);

  useEffect(() => {
    const rotorSpeedValue = Number(rotorSpeed);
    if (
      Number.isFinite(rotorSpeedValue) &&
      rotorSpeedValue > rotorPreset.maxRpm
    ) {
      setRotorSpeed(String(rotorPreset.maxRpm));
    }
  }, [rotorPreset.maxRpm, rotorSpeed]);

  const applySuggestion = (runStyle: GraFixRunStyle) => {
    try {
      const molecularWeightsKDa =
        parseGraFixMolecularWeightsKDa(molecularWeightRows);
      const suggestion = buildGraFixSuggestion({
        rotorId,
        molecularWeightsKDa,
        runStyle,
      });
      setRotorSpeed(String(suggestion.rotorSpeedRpm));
      setRunTimeHours(String(suggestion.runTimeHours));
      setGradientStartPercent(String(suggestion.gradientStartPercent));
      setGradientEndPercent(String(suggestion.gradientEndPercent));
      setGradientLengthCm(String(suggestion.gradientLengthCm));
      setSuggestionNote(suggestion.note);
      setError(null);
    } catch (suggestionError) {
      setError(
        suggestionError instanceof Error
          ? suggestionError.message
          : "Unable to build GraFix suggestion.",
      );
    }
  };

  const handleSubmit = async () => {
    setBusy(true);
    setError(null);
    try {
      const molecularWeightsKDa =
        parseGraFixMolecularWeightsKDa(molecularWeightRows);
      const rotorSpeedRpm = Number(rotorSpeed);
      const parsedRunTimeHours = Number(runTimeHours);
      const parsedGradientStartPercent = Number(gradientStartPercent);
      const parsedGradientEndPercent = Number(gradientEndPercent);
      const parsedGradientLengthCm = Number(gradientLengthCm);
      if (!Number.isFinite(rotorSpeedRpm) || rotorSpeedRpm <= 0) {
        throw new Error("Rotor speed must be a positive number.");
      }
      if (rotorSpeedRpm > rotorPreset.maxRpm) {
        throw new Error(
          `${rotorPreset.label} supports up to ${rotorPreset.maxRpm.toLocaleString()} RPM.`,
        );
      }
      if (!Number.isFinite(parsedRunTimeHours) || parsedRunTimeHours <= 0) {
        throw new Error("Run time must be a positive number.");
      }
      if (
        !Number.isFinite(parsedGradientStartPercent) ||
        parsedGradientStartPercent <= 0
      ) {
        throw new Error("Gradient start must be a positive percent.");
      }
      if (
        !Number.isFinite(parsedGradientEndPercent) ||
        parsedGradientEndPercent <= parsedGradientStartPercent
      ) {
        throw new Error("Gradient end must be greater than the start percent.");
      }
      if (
        !Number.isFinite(parsedGradientLengthCm) ||
        parsedGradientLengthCm <= 0
      ) {
        throw new Error("Gradient length must be a positive number.");
      }
      const nextResult = await runGraFixSimulation({
        molecularWeightsKDa,
        rotorId,
        rotorSpeedRpm,
        runTimeHours: parsedRunTimeHours,
        gradientStartPercent: parsedGradientStartPercent,
        gradientEndPercent: parsedGradientEndPercent,
        gradientLengthCm: parsedGradientLengthCm,
      });
      setResult(nextResult);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Unable to run GraFix simulator.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div
        className="modal tools-launch-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="tools-modal-heading">
            <span className="tool-store-emoji" aria-hidden="true">
              {tool.emoji}
            </span>
            <div>
              <h3>{tool.title}</h3>
            </div>
          </div>
          <button
            type="button"
            className="ghost"
            aria-label="Close tool"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="tools-modal-layout">
          <div className="tool-modal-form tool-modal-form-grafix">
            <div className="tool-section-card tool-section-scroll">
              <div className="tool-section-header">
                <label>Protein or complex sizes (kDa)</label>
              </div>
              <div className="tool-row-list">
                {molecularWeightRows.map((value, index) => (
                  <div key={`grafix-mw-${index}`} className="tool-inline-row">
                    <input
                      aria-label={`Protein or complex size ${index + 1} in kDa`}
                      type="number"
                      min="0.1"
                      step="0.1"
                      value={value}
                      onChange={(event) => {
                        setMolecularWeightRows((currentRows) =>
                          currentRows.map((currentValue, currentIndex) =>
                            currentIndex === index
                              ? event.target.value
                              : currentValue,
                          ),
                        );
                      }}
                    />
                    <span className="tool-inline-unit">kDa</span>
                    <button
                      type="button"
                      className="tool-inline-action"
                      onClick={() => {
                        setMolecularWeightRows((currentRows) =>
                          currentRows.length > 1
                            ? currentRows.filter(
                                (_, currentIndex) => currentIndex !== index,
                              )
                            : currentRows,
                        );
                      }}
                      disabled={molecularWeightRows.length === 1}
                      aria-label={`Remove size row ${index + 1}`}
                    >
                      <Trash2 size={14} strokeWidth={1.8} />
                    </button>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="tool-secondary-action"
                onClick={() =>
                  setMolecularWeightRows((currentRows) => [...currentRows, ""])
                }
              >
                <Plus size={14} strokeWidth={1.8} />
                <span>Add another species</span>
              </button>
            </div>

            <div className="tool-section-card tool-section-scroll">
              <div className="tool-section-header">
                <div className="tool-section-heading-copy">
                  <label>Rotor settings</label>
                  <span className="tool-section-meta">
                    Max speed {rotorPreset.maxRpm.toLocaleString()} RPM
                  </span>
                </div>
              </div>
              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="grafix-rotor">Rotor</label>
                  <select
                    id="grafix-rotor"
                    value={rotorId}
                    onChange={(event) => {
                      setRotorId(event.target.value as GraFixRotorId);
                      setSuggestionNote(null);
                    }}
                  >
                    {GRAFIX_ROTOR_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="tool-form-field">
                  <label htmlFor="grafix-rotor-speed">Rotor speed (RPM)</label>
                  <input
                    id="grafix-rotor-speed"
                    type="number"
                    min="1"
                    step="1"
                    value={rotorSpeed}
                    onChange={(event) => setRotorSpeed(event.target.value)}
                  />
                </div>
              </div>

              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="grafix-run-time">Run time (hours)</label>
                  <input
                    id="grafix-run-time"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={runTimeHours}
                    onChange={(event) => setRunTimeHours(event.target.value)}
                  />
                </div>
                <div className="tool-form-field">
                  <label htmlFor="grafix-gradient-length">
                    Gradient length (cm)
                  </label>
                  <input
                    id="grafix-gradient-length"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={gradientLengthCm}
                    onChange={(event) => setGradientLengthCm(event.target.value)}
                  />
                </div>
              </div>

              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="grafix-gradient-start">
                    Gradient start (%)
                  </label>
                  <input
                    id="grafix-gradient-start"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={gradientStartPercent}
                    onChange={(event) =>
                      setGradientStartPercent(event.target.value)
                    }
                  />
                </div>
                <div className="tool-form-field">
                  <label htmlFor="grafix-gradient-end">Gradient end (%)</label>
                  <input
                    id="grafix-gradient-end"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={gradientEndPercent}
                    onChange={(event) =>
                      setGradientEndPercent(event.target.value)
                    }
                  />
                </div>
              </div>
            </div>

            <div
              className="tool-preset-strip tool-preset-strip-segmented"
              role="group"
              aria-label="GraFix suggestions"
            >
              <button
                type="button"
                className="tool-preset-button"
                onClick={() => applySuggestion("fast")}
              >
                <Sparkles size={14} strokeWidth={1.8} />
                <span>Fast run</span>
                <small>2-4 hr</small>
              </button>
              <button
                type="button"
                className="tool-preset-button"
                onClick={() => applySuggestion("standard")}
              >
                <Clock3 size={14} strokeWidth={1.8} />
                <span>Standard</span>
                <small>6-8 hr</small>
              </button>
              <button
                type="button"
                className="tool-preset-button"
                onClick={() => applySuggestion("slow")}
              >
                <Clock3 size={14} strokeWidth={1.8} />
                <span>Slow run</span>
                <small>16 hr</small>
              </button>
            </div>

            {suggestionNote ? (
              <div className="tool-hint-banner">{suggestionNote}</div>
            ) : null}

            {error ? <div className="status">{error}</div> : null}

            <div className="tool-modal-actions tool-modal-actions-sticky">
              <button
                type="button"
                className="primary"
                disabled={busy}
                onClick={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  void handleSubmit();
                }}
              >
                {busy ? "Running..." : "Run simulation"}
              </button>
            </div>
          </div>

          <div className="tool-modal-results tool-modal-results-grafix">
            {result ? (
              <>
                <div className="tool-result-stats">
                  <div className="tool-result-stat-card">
                    <strong>{result.inputs.molecularWeightsKDa.length}</strong>
                    <span>complexes simulated</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.inputs.rotorLabel}</strong>
                    <span>rotor</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>
                      {result.inputs.rotorSpeedRpm.toLocaleString()}
                    </strong>
                    <span>RPM</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.inputs.runTimeHours}</strong>
                    <span>hours</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>
                      {result.inputs.gradientStartPercent}% to{" "}
                      {result.inputs.gradientEndPercent}%
                    </strong>
                    <span>
                      gradient over {result.inputs.gradientLengthCm} cm
                    </span>
                  </div>
                </div>

                {result.plotPreview ? (
                  <div className="tool-preview-frame tool-preview-frame-grafix">
                    <img
                      src={result.plotPreview.dataUrl}
                      alt="GraFix simulator output"
                    />
                  </div>
                ) : null}

                <div className="tool-result-stats tool-result-stats-grafix-bottom">
                  {result.finalDistancesCm.map((entry, index) => (
                    <div
                      key={`${entry.molecularWeightKDa}-${index}`}
                      className="tool-result-stat-card tool-result-stat-card-grafix-bottom"
                    >
                      <strong>
                        {entry.molecularWeightKDa.toLocaleString()} kDa
                      </strong>
                      <span>{entry.finalDistanceCm.toFixed(3)} cm final position</span>
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="tool-results-placeholder">
                <h4>Ready to simulate</h4>
                <p>
                  Run the tool to generate a preview plot and final-distance
                  table for the selected complexes, rotor, and gradient.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function PrimerResultsTable(props: {
  title: string;
  rows: PrimerDesignerPrimerRow[];
}) {
  const { title, rows } = props;
  if (!rows.length) return null;
  return (
    <div className="tool-section-card">
      <div className="tool-section-header">
        <label>{title}</label>
        <span className="tool-section-meta">{rows.length}</span>
      </div>
      <div className="primer-results-table-wrap">
        <table className="primer-results-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Sequence</th>
              <th>Dir</th>
              <th>Tm</th>
              <th>GC%</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.name}>
                <td>{row.name}</td>
                <td className="primer-sequence-cell">{row.sequence}</td>
                <td>{row.direction}</td>
                <td>{row.tm}</td>
                <td>{row.gcPercent}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function PrimerDesignerToolModal(props: {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
  currentUserInitials: string;
}) {
  const { tool, onClose, currentUserInitials } = props;
  const [inputType, setInputType] = useState<"accession" | "sequence">(
    "accession",
  );
  const [sourceText, setSourceText] = useState("");
  const [geneName, setGeneName] = useState("");
  const [indexNumber, setIndexNumber] = useState("101");
  const [initials, setInitials] = useState(
    (currentUserInitials || "XXX").toUpperCase(),
  );
  const [generateFragments, setGenerateFragments] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<PrimerDesignerToolResult | null>(null);

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const parsedIndexNumber = Number(indexNumber);
      if (!Number.isInteger(parsedIndexNumber) || parsedIndexNumber <= 0) {
        throw new Error("Index number must be a positive integer.");
      }
      if (!sourceText.trim()) {
        throw new Error(
          inputType === "accession"
            ? "Provide an accession identifier."
            : "Provide a DNA sequence.",
        );
      }
      if (inputType === "sequence" && !geneName.trim()) {
        throw new Error("Gene name is required for raw sequence input.");
      }
      if (!/^[A-Za-z]{2,4}$/.test(initials.trim())) {
        throw new Error("Initials must be 2-4 letters.");
      }
      const nextResult = await runPrimerDesignerTool({
        inputType,
        sourceText: sourceText.trim(),
        geneName: inputType === "sequence" ? geneName.trim() : undefined,
        indexNumber: parsedIndexNumber,
        initials: initials.trim().toUpperCase(),
        generateFragments,
      });
      setResult(nextResult);
    } catch (runError) {
      setError(
        runError instanceof Error
          ? runError.message
          : "Unable to run Primer Designer.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const file = new File(
      [result.tsvContent],
      `${result.source.geneName || "primer-design"}-primers.tsv`,
      { type: "text/tab-separated-values;charset=utf-8" },
    );
    triggerDownload(file);
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(result.tsvContent);
      setStatus("Primer table copied.");
    } catch {
      setStatus("Unable to copy primer table.");
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div
        className="modal tools-launch-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="tools-modal-heading">
            <span className="tool-store-emoji" aria-hidden="true">
              {tool.emoji}
            </span>
            <div>
              <h3>{tool.title}</h3>
            </div>
          </div>
          <button
            type="button"
            className="ghost"
            aria-label="Close tool"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="tools-modal-layout">
          <div className="tool-modal-form">
            <div className="tool-section-card">
              <div className="tool-section-header">
                <label>Input source</label>
              </div>
              <div className="tool-field-grid">
                <button
                  type="button"
                  className={`tool-preset-button${inputType === "accession" ? " active" : ""}`}
                  onClick={() => setInputType("accession")}
                >
                  NCBI accession
                </button>
                <button
                  type="button"
                  className={`tool-preset-button${inputType === "sequence" ? " active" : ""}`}
                  onClick={() => setInputType("sequence")}
                >
                  Raw sequence
                </button>
              </div>
              <div className="tool-form-field">
                <label htmlFor="primer-source-text">
                  {inputType === "accession"
                    ? "Accession identifier"
                    : "DNA sequence"}
                </label>
                {inputType === "accession" ? (
                  <input
                    id="primer-source-text"
                    type="text"
                    placeholder="NM_001256789"
                    value={sourceText}
                    onChange={(event) => setSourceText(event.target.value)}
                  />
                ) : (
                  <textarea
                    id="primer-source-text"
                    placeholder="ATGGCC..."
                    value={sourceText}
                    onChange={(event) => setSourceText(event.target.value)}
                    rows={7}
                  />
                )}
              </div>
              {inputType === "sequence" ? (
                <div className="tool-form-field">
                  <label htmlFor="primer-gene-name">Gene name</label>
                  <input
                    id="primer-gene-name"
                    type="text"
                    placeholder="TIM"
                    value={geneName}
                    onChange={(event) => setGeneName(event.target.value)}
                  />
                </div>
              ) : null}
            </div>

            <div className="tool-section-card">
              <div className="tool-section-header">
                <label>Primer naming</label>
              </div>
              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="primer-index-number">Index number</label>
                  <input
                    id="primer-index-number"
                    type="number"
                    min="1"
                    step="1"
                    value={indexNumber}
                    onChange={(event) => setIndexNumber(event.target.value)}
                  />
                </div>
                <div className="tool-form-field">
                  <label htmlFor="primer-initials">Initials</label>
                  <input
                    id="primer-initials"
                    type="text"
                    maxLength={4}
                    value={initials}
                    onChange={(event) =>
                      setInitials(
                        event.target.value.replace(/[^A-Za-z]/g, "").toUpperCase(),
                      )
                    }
                  />
                </div>
              </div>
              <label className="tool-inline-toggle">
                <input
                  type="checkbox"
                  checked={generateFragments}
                  onChange={(event) =>
                    setGenerateFragments(event.target.checked)
                  }
                />
                <span>
                  Generate Gibson or CPEC-style fragment primers for long
                  constructs
                </span>
              </label>
            </div>

            <div className="tool-inline-actions">
              <button
                type="button"
                className="tool-primary-action"
                onClick={() => void handleRun()}
                disabled={busy}
              >
                {busy ? (
                  <>
                    <LoaderCircle size={14} className="spin" />
                    <span>Designing primers</span>
                  </>
                ) : (
                  <span>Run primer design</span>
                )}
              </button>
            </div>
            {error ? <p className="status">{error}</p> : null}
            {status ? <p className="status">{status}</p> : null}
          </div>

          <div className="tool-modal-results">
            {result ? (
              <>
                <div className="tool-result-stats">
                  <div className="tool-result-stat-card">
                    <strong>{result.summary.totalPrimers}</strong>
                    <span>Primers</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.source.sequenceLengthBp}</strong>
                    <span>bp</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.source.geneName}</strong>
                    <span>Gene</span>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Summary</label>
                    <span className="tool-section-meta">
                      {result.source.kind === "accession"
                        ? result.source.accession
                        : "Raw sequence"}
                    </span>
                  </div>
                  <div className="tool-summary-list">
                    {result.restrictionSites.map((site) => (
                      <div key={site.enzyme} className="tool-summary-row">
                        <span>{site.enzyme}</span>
                        <strong>{site.present ? "Present" : "Clear"}</strong>
                      </div>
                    ))}
                  </div>
                  <div className="tool-inline-actions">
                    <button
                      type="button"
                      className="tool-secondary-action"
                      onClick={handleDownload}
                    >
                      <Download size={14} strokeWidth={1.8} />
                      <span>Download TSV</span>
                    </button>
                    <button
                      type="button"
                      className="tool-secondary-action"
                      onClick={() => void handleCopy()}
                    >
                      <span>Copy primer table</span>
                    </button>
                  </div>
                </div>

                {result.warnings?.length ? (
                  <div className="tool-section-card">
                    <div className="tool-section-header">
                      <label>Warnings</label>
                    </div>
                    <ul className="tool-note-list">
                      {result.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                <PrimerResultsTable title="LIC primers" rows={result.primerSets.lic} />
                <PrimerResultsTable
                  title="Sequencing primers"
                  rows={result.primerSets.sequencing}
                />
                <PrimerResultsTable
                  title="Gibson or CPEC fragment primers"
                  rows={result.primerSets.gibson}
                />
              </>
            ) : (
              <div className="tool-empty-state">
                <p>
                  Enter an accession or sequence, set the primer naming inputs,
                  then run the design to preview LIC and sequencing primers.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function formatChromTrackLabel(trackId: string) {
  return trackId
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function formatChromTrackMeta(track: {
  kind: string;
  unit?: string | null;
}) {
  const kindLabel =
    track.kind === "uv"
      ? "UV"
      : track.kind === "conductivity"
        ? "Conductivity"
        : track.kind === "gradient"
          ? "Gradient"
          : track.kind === "pressure"
            ? "Pressure"
            : track.kind === "flow"
              ? "Flow"
              : "Trace";
  return track.unit ? `${kindLabel} • ${track.unit}` : kindLabel;
}

function dataUrlToFile(dataUrl: string, fileName: string, mimeType: string) {
  const [header, body] = dataUrl.split(",", 2);
  if (!header || !body) {
    throw new Error("Preview data is unavailable.");
  }
  const matches = /data:([^;]+);base64/i.exec(header);
  const resolvedMimeType = matches?.[1] || mimeType;
  const binary = window.atob(body);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return new File([bytes], fileName, { type: resolvedMimeType });
}

function triggerDownload(file: File) {
  const objectUrl = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = objectUrl;
  anchor.download = file.name;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 0);
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function notebookFolderLabel(path: string | null | undefined) {
  const trimmed = (path ?? "").trim();
  if (!trimmed) return "Unfiled";
  return trimmed.split("/").filter(Boolean).pop() ?? trimmed;
}

function NotebookEntryPickerModal(props: {
  entries: Entry[];
  folders: NotebookFolder[];
  targetFileName: string;
  busy: boolean;
  onClose: () => void;
  onConfirm: (entry: Entry) => Promise<void>;
}) {
  const { entries, folders, targetFileName, busy, onClose, onConfirm } = props;
  const [query, setQuery] = useState("");
  const folderPaths = useMemo(() => {
    const set = new Set<string>();
    set.add("");
    for (const folder of folders) {
      if (folder.path?.trim()) set.add(folder.path.trim());
    }
    for (const entry of entries) {
      if (entry.project?.trim()) set.add(entry.project.trim());
    }
    return Array.from(set).sort((left, right) => {
      if (!left) return -1;
      if (!right) return 1;
      return left.localeCompare(right);
    });
  }, [entries, folders]);
  const [selectedFolder, setSelectedFolder] = useState<string>("");

  useEffect(() => {
    if (folderPaths.includes(selectedFolder)) return;
    setSelectedFolder(folderPaths[0] ?? "");
  }, [folderPaths, selectedFolder]);

  const filteredEntries = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return entries
      .filter((entry) => (entry.project?.trim() ?? "") === selectedFolder)
      .filter((entry) => (entry.canEdit ?? true) && !entry.isLocked)
      .filter((entry) => {
        if (!normalizedQuery) return true;
        return [entry.title, entry.project ?? "", ...(entry.tags ?? [])]
          .join(" ")
          .toLowerCase()
          .includes(normalizedQuery);
      })
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }, [entries, query, selectedFolder]);
  const [selectedEntryId, setSelectedEntryId] = useState<number | null>(null);

  useEffect(() => {
    if (filteredEntries.some((entry) => entry.id === selectedEntryId)) return;
    setSelectedEntryId(null);
  }, [filteredEntries, selectedEntryId]);

  const selectedEntry =
    filteredEntries.find((entry) => entry.id === selectedEntryId) ?? null;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div
        className="modal notebook-picker-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="tools-modal-heading">
            <span className="tool-store-emoji" aria-hidden="true">
              📓
            </span>
            <div>
              <h3>Import Into Notebook</h3>
              <p>Choose the notebook entry that should receive `{targetFileName}`.</p>
            </div>
          </div>
          <button
            type="button"
            className="ghost"
            aria-label="Close picker"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="notebook-picker-layout">
          <div className="notebook-picker-folders">
            <div className="tool-form-field">
              <label htmlFor="notebook-picker-search">Search entries</label>
              <input
                id="notebook-picker-search"
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Find a notebook entry"
              />
            </div>
            <div className="notebook-picker-folder-list">
              {folderPaths.map((folderPath) => (
                <button
                  key={folderPath || "__unfiled__"}
                  type="button"
                  className={`notebook-picker-folder${selectedFolder === folderPath ? " active" : ""}`}
                  onClick={() => setSelectedFolder(folderPath)}
                >
                  <span>{notebookFolderLabel(folderPath)}</span>
                  <small>{folderPath || "No folder path"}</small>
                </button>
              ))}
            </div>
          </div>

          <div className="notebook-picker-entries">
            <div className="notebook-picker-folder-header">
              <strong>{notebookFolderLabel(selectedFolder)}</strong>
              <span>{filteredEntries.length} entries</span>
            </div>
            <div className="notebook-picker-entry-list">
              {filteredEntries.length ? (
                filteredEntries.map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    className={`notebook-picker-entry${selectedEntryId === entry.id ? " active" : ""}`}
                    onClick={() => setSelectedEntryId(entry.id)}
                  >
                    <strong>{entry.title}</strong>
                    <span>{entry.updatedAt.slice(0, 10)}</span>
                  </button>
                ))
              ) : (
                <div className="tool-results-placeholder compact">
                  <h4>No writable entries</h4>
                  <p>Choose another folder or search term.</p>
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="tool-modal-actions">
          <button type="button" className="ghost" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="primary"
            disabled={busy || !selectedEntry}
            onClick={() => {
              if (!selectedEntry) return;
              void onConfirm(selectedEntry);
            }}
          >
            {busy ? "Importing..." : "Attach and insert PNG"}
          </button>
        </div>
      </div>
    </div>
  );
}

function ChromatogramToolModal(props: {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
  activeNotebookEntryTitle?: string | null;
  notebookEntries: Entry[];
  notebookFolders: NotebookFolder[];
}) {
  const {
    tool,
    onClose,
    activeNotebookEntryTitle,
    notebookEntries,
    notebookFolders,
  } = props;
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] =
    useState<ChromatogramToolInspectionResult | null>(null);
  const inspectRequestIdRef = useRef(0);
  const [inspectBusy, setInspectBusy] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [extract, setExtract] =
    useState<ChromatogramToolResult["options"]["extract"]>("csv");
  const [plotFormat, setPlotFormat] =
    useState<ChromatogramToolResult["options"]["plotFormat"]>("png");
  const [dpi, setDpi] = useState("180");
  const [xmin, setXmin] = useState("");
  const [xmax, setXmax] = useState("");
  const [inject, setInject] = useState("");
  const [reduce, setReduce] = useState("");
  const [autozero, setAutozero] = useState(true);
  const [palette, setPalette] =
    useState<ChromatogramToolResult["options"]["palette"]>("benchos");
  const [lineWidth, setLineWidth] = useState("1.5");
  const [fontScale, setFontScale] = useState("1");
  const [selectedTracks, setSelectedTracks] = useState<string[]>([]);
  const [par1, setPar1] = useState("None");
  const [par2, setPar2] = useState("");
  const [tracksOpen, setTracksOpen] = useState(true);
  const [showPoints, setShowPoints] = useState(false);
  const [noFractions, setNoFractions] = useState(false);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [formattingOpen, setFormattingOpen] = useState(false);
  const [entryPickerOpen, setEntryPickerOpen] = useState(false);
  const [importBusy, setImportBusy] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [actionStatus, setActionStatus] = useState<string | null>(null);
  const [result, setResult] = useState<ChromatogramToolResult | null>(null);
  const trackOptions = inspection?.availableTracks ?? result?.availableTracks ?? [];
  const selectedTrackSet = useMemo(() => new Set(selectedTracks), [selectedTracks]);

  const toggleTrack = (trackId: string) => {
    setSelectedTracks((current) =>
      current.includes(trackId)
        ? current.filter((candidate) => candidate !== trackId)
        : [...current, trackId],
    );
  };

  const handleFileSelection = async (nextFile: File | null) => {
    setFile(nextFile);
    setResult(null);
    setError(null);
    setInspectError(null);
    setActionStatus(null);
    setInspection(null);
    if (!nextFile) {
      setSelectedTracks([]);
      setPar1("None");
      setPar2("");
      setAutozero(true);
      return;
    }
    const requestId = inspectRequestIdRef.current + 1;
    inspectRequestIdRef.current = requestId;
    setInspectBusy(true);
    try {
      const nextInspection = await inspectChromatogramTool(nextFile);
      if (inspectRequestIdRef.current !== requestId) return;
      setInspection(nextInspection);
      setSelectedTracks(nextInspection.defaultPrimaryTrackIds);
      setPar1("None");
      setPar2("");
    } catch (inspectFailure) {
      if (inspectRequestIdRef.current !== requestId) return;
      setInspectError(
        inspectFailure instanceof Error
          ? inspectFailure.message
          : "Unable to inspect chromatogram file.",
      );
      setSelectedTracks([]);
      setPar1("None");
      setPar2("");
      setAutozero(true);
    } finally {
      if (inspectRequestIdRef.current === requestId) {
        setInspectBusy(false);
      }
    }
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!file) {
      setError("Upload a `.res` or `.zip` chromatogram file first.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const nextResult = await runChromatogramTool({
        file,
        extract,
        plotFormat,
        dpi: dpi.trim() ? Number(dpi) : undefined,
        xmin: xmin.trim() ? Number(xmin) : undefined,
        xmax: xmax.trim() ? Number(xmax) : undefined,
        inject: inject.trim() ? Number(inject) : undefined,
        reduce: reduce.trim() ? Number(reduce) : undefined,
        autozero,
        palette,
        lineWidth: lineWidth.trim() ? Number(lineWidth) : undefined,
        fontScale: fontScale.trim() ? Number(fontScale) : undefined,
        selectedTracks,
        par1,
        par2: par2.trim() || undefined,
        showPoints,
        noFractions,
      });
      setResult(nextResult);
      setActionStatus(null);
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Unable to run chromatogram tool.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDownloadPreview = () => {
    if (!result?.plotPreview) return;
    const previewFile = dataUrlToFile(
      result.plotPreview.dataUrl,
      result.plotPreview.fileName,
      result.plotPreview.mimeType,
    );
    triggerDownload(previewFile);
    setActionStatus(`Downloaded ${previewFile.name}.`);
  };

  const handleImportPreview = async () => {
    if (!result?.plotPreview) return;
    if (!notebookEntries.length) {
      setActionStatus("No notebook entries are available in this workspace.");
      return;
    }
    setEntryPickerOpen(true);
  };

  const handlePickerConfirm = async (entry: Entry) => {
    if (!result?.plotPreview) return;
    setImportBusy(true);
    try {
      const previewFile = dataUrlToFile(
        result.plotPreview.dataUrl,
        result.plotPreview.fileName,
        result.plotPreview.mimeType,
      );
      const uploadedAttachment = await uploadEntryAttachment(entry.id, previewFile);
      const imageUrl =
        uploadedAttachment.previewUrl ||
        uploadedAttachment.fileUrl ||
        `/api/entries/${entry.id}/attachments/${uploadedAttachment.id}/download`;
      const appendHtml = `<figure><img src="${escapeHtml(imageUrl)}" alt="${escapeHtml(
        previewFile.name,
      )}" style="max-width:100%;height:auto;" /></figure>`;
      await appendEntry(entry.id, { appendHtml });
      setEntryPickerOpen(false);
      setActionStatus(
        activeNotebookEntryTitle && entry.title === activeNotebookEntryTitle
          ? `Attached ${previewFile.name} and inserted it at the end of ${entry.title}.`
          : `Attached ${previewFile.name} and inserted it at the end of ${entry.title}.`,
      );
    } catch (importError) {
      setActionStatus(
        importError instanceof Error
          ? importError.message
          : "Unable to import preview into notebook.",
      );
    } finally {
      setImportBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div
        className="modal tools-launch-modal"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-header">
          <div className="tools-modal-heading">
            <span className="tool-store-emoji" aria-hidden="true">
              {tool.emoji}
            </span>
            <div>
              <h3>{tool.title}</h3>
            </div>
          </div>
          <button
            type="button"
            className="ghost"
            aria-label="Close tool"
            onClick={onClose}
          >
            <X size={16} />
          </button>
        </div>

        <div className="tools-modal-layout tools-modal-layout-wide tools-modal-layout-chrom">
          <form className="tool-modal-form tool-modal-form-chrom" onSubmit={handleSubmit} noValidate>
            <div className="tool-form-field">
              <label htmlFor="chrom-file">Chromatogram file</label>
              <label className="tool-file-drop">
                <input
                  id="chrom-file"
                  type="file"
                  accept=".res,.zip"
                  onChange={(event) =>
                    void handleFileSelection(event.target.files?.[0] ?? null)
                  }
                />
                <Upload size={14} />
                <span>{file ? file.name : "Choose a .res or .zip file"}</span>
              </label>
            </div>

            <div className="tool-chrom-card">
              <button
                type="button"
                className="tool-advanced-toggle"
                aria-expanded={tracksOpen}
                onClick={() => setTracksOpen((current) => !current)}
              >
                <span>Tracks to plot</span>
                <span>{tracksOpen ? "Hide" : "Show"}</span>
              </button>
              {tracksOpen ? (
                <div className="tool-advanced-body">
                  <div className="tool-chrom-card-header">
                    <div>
                      <p>Select the primary traces that should appear on the main axis.</p>
                    </div>
                    {inspectBusy ? (
                      <span className="tool-inline-status">
                        <LoaderCircle size={14} className="spin" />
                        Inspecting tracks...
                      </span>
                    ) : null}
                  </div>

                  {trackOptions.length ? (
                    <div className="tool-track-grid">
                      {trackOptions.map((track) => (
                        <label key={track.id} className="tool-track-chip">
                          <input
                            type="checkbox"
                            checked={selectedTrackSet.has(track.id)}
                            onChange={() => toggleTrack(track.id)}
                          />
                          <span className="tool-track-chip-copy">
                            <strong>{formatChromTrackLabel(track.id)}</strong>
                            <small>{formatChromTrackMeta(track)}</small>
                          </span>
                          {selectedTrackSet.has(track.id) ? <Check size={14} /> : null}
                        </label>
                      ))}
                    </div>
                  ) : (
                    <div className="tool-empty-panel">
                      <p>
                        {file
                          ? "BenchOS will list available tracks here after it inspects the uploaded chromatogram."
                          : "Upload a chromatogram to choose UV, conductivity, gradient, and other available traces."}
                      </p>
                    </div>
                  )}
                </div>
              ) : null}

              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="chrom-par1">Secondary axis</label>
                  <select
                    id="chrom-par1"
                    value={par1}
                    onChange={(event) => setPar1(event.target.value)}
                  >
                    <option value="None">None</option>
                    {par1 !== "None" &&
                    !trackOptions.some((track) => track.id === par1) ? (
                      <option value={par1}>{formatChromTrackLabel(par1)}</option>
                    ) : null}
                    {trackOptions.map((track) => (
                      <option key={`par1-${track.id}`} value={track.id}>
                        {formatChromTrackLabel(track.id)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="tool-form-field">
                  <label htmlFor="chrom-format">Plot format</label>
                  <select
                    id="chrom-format"
                    value={plotFormat}
                    onChange={(event) =>
                      setPlotFormat(event.target.value as typeof plotFormat)
                    }
                  >
                    <option value="png">PNG</option>
                    <option value="jpg">JPG</option>
                    <option value="svg">SVG</option>
                    <option value="pdf">PDF</option>
                    <option value="none">None</option>
                  </select>
                </div>
              </div>
            </div>

            <div className="tool-advanced-panel">
              <button
                type="button"
                className="tool-advanced-toggle"
                aria-expanded={advancedOpen}
                onClick={() => setAdvancedOpen((current) => !current)}
              >
                <span>Advanced settings</span>
                <span>{advancedOpen ? "Hide" : "Show"}</span>
              </button>

              {advancedOpen ? (
                <div className="tool-advanced-body">
                  <div className="tool-field-grid">
                    <div className="tool-form-field">
                      <label htmlFor="chrom-par2">Third axis</label>
                      <select
                        id="chrom-par2"
                        value={par2 || "None"}
                        onChange={(event) =>
                          setPar2(event.target.value === "None" ? "" : event.target.value)
                        }
                      >
                        <option value="None">None</option>
                        {par2 &&
                        !trackOptions.some((track) => track.id === par2) ? (
                          <option value={par2}>{formatChromTrackLabel(par2)}</option>
                        ) : null}
                        {trackOptions.map((track) => (
                          <option key={`par2-${track.id}`} value={track.id}>
                            {formatChromTrackLabel(track.id)}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="chrom-extract">Extract</label>
                      <select
                        id="chrom-extract"
                        value={extract}
                        onChange={(event) =>
                          setExtract(event.target.value as typeof extract)
                        }
                      >
                        <option value="csv">CSV</option>
                        <option value="xlsx">XLSX</option>
                        <option value="both">Both</option>
                        <option value="none">None</option>
                      </select>
                    </div>
                  </div>

                  <label className="tool-checkbox-row tool-checkbox-row-emphasis">
                    <input
                      type="checkbox"
                      checked={autozero}
                      onChange={(event) => setAutozero(event.target.checked)}
                    />
                    <span>Autozero tracks for aligned overlays</span>
                  </label>

                  <div className="tool-field-grid tool-field-grid-3">
                    <div className="tool-form-field">
                      <label htmlFor="chrom-dpi">DPI</label>
                      <input
                        id="chrom-dpi"
                        type="number"
                        min="72"
                        step="1"
                        value={dpi}
                        onChange={(event) => setDpi(event.target.value)}
                      />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="chrom-xmin">x min</label>
                      <input
                        id="chrom-xmin"
                        type="number"
                        step="0.1"
                        value={xmin}
                        onChange={(event) => setXmin(event.target.value)}
                      />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="chrom-xmax">x max</label>
                      <input
                        id="chrom-xmax"
                        type="number"
                        step="0.1"
                        value={xmax}
                        onChange={(event) => setXmax(event.target.value)}
                      />
                    </div>
                  </div>

                  <div className="tool-field-grid">
                    <div className="tool-form-field">
                      <label htmlFor="chrom-reduce">Reduce</label>
                      <input
                        id="chrom-reduce"
                        type="number"
                        min="1"
                        step="1"
                        value={reduce}
                        onChange={(event) => setReduce(event.target.value)}
                      />
                      <p className="tool-field-help">
                        Plot every nth sample to thin dense traces without changing the run itself.
                      </p>
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="chrom-inject">Injection index</label>
                      <input
                        id="chrom-inject"
                        type="number"
                        min="0"
                        step="1"
                        value={inject}
                        onChange={(event) => setInject(event.target.value)}
                      />
                      <p className="tool-field-help">
                        Sets which detected injection should be treated as zero retention for native `.res` parsing.
                      </p>
                    </div>
                  </div>

                  <div className="tool-checkbox-grid">
                    <label className="tool-checkbox-row">
                      <input
                        type="checkbox"
                        checked={showPoints}
                        onChange={(event) => setShowPoints(event.target.checked)}
                      />
                      <span>Show sample points on plotted traces</span>
                    </label>
                    <label className="tool-checkbox-row">
                      <input
                        type="checkbox"
                        checked={noFractions}
                        onChange={(event) => setNoFractions(event.target.checked)}
                      />
                      <span>Hide fraction markers</span>
                    </label>
                  </div>
                </div>
              ) : null}
            </div>

            <div className="tool-advanced-panel tool-format-panel">
              <button
                type="button"
                className="tool-advanced-toggle"
                aria-expanded={formattingOpen}
                onClick={() => setFormattingOpen((current) => !current)}
              >
                <span>Formatting</span>
                <span>{formattingOpen ? "Hide" : "Show"}</span>
              </button>
              {formattingOpen ? (
                <div className="tool-advanced-body">
                  <div className="tool-field-grid tool-field-grid-3">
                    <div className="tool-form-field">
                      <label htmlFor="chrom-palette">Colors</label>
                      <select
                        id="chrom-palette"
                        value={palette}
                        onChange={(event) =>
                          setPalette(
                            event.target.value as ChromatogramToolResult["options"]["palette"],
                          )
                        }
                      >
                        <option value="benchos">BenchOS</option>
                        <option value="soft">Soft</option>
                        <option value="mono">Mono</option>
                      </select>
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="chrom-linewidth">Track width</label>
                      <input
                        id="chrom-linewidth"
                        type="number"
                        min="0.6"
                        max="8"
                        step="0.1"
                        value={lineWidth}
                        onChange={(event) => setLineWidth(event.target.value)}
                      />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="chrom-fontscale">Font scale</label>
                      <select
                        id="chrom-fontscale"
                        value={fontScale}
                        onChange={(event) => setFontScale(event.target.value)}
                      >
                        <option value="0.9">Compact</option>
                        <option value="1">Standard</option>
                        <option value="1.15">Large</option>
                      </select>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>

            {inspection?.warnings?.length ? (
              <div className="tool-result-notes">
                {inspection.warnings.map((warning) => (
                  <p key={warning}>{warning}</p>
                ))}
              </div>
            ) : null}

            {inspectError ? <div className="status">{inspectError}</div> : null}
            {error ? <div className="status">{error}</div> : null}

            <div className="tool-modal-actions">
              <button type="button" className="ghost" onClick={onClose}>
                Close
              </button>
              <button
                type="submit"
                className="primary"
                disabled={busy || inspectBusy || (!selectedTracks.length && par1 === "None" && !par2)}
              >
                {busy ? "Rendering..." : "Render chromatogram"}
              </button>
            </div>
          </form>

          <div className="tool-modal-results">
            {result ? (
              <>
                {result.plotPreview ? (
                  <>
                    <div className="tool-preview-frame">
                      <img
                        src={result.plotPreview.dataUrl}
                        alt="Chromatogram preview"
                      />
                    </div>
                    <div className="tool-result-action-row">
                      <button type="button" className="tool-secondary-action" onClick={handleDownloadPreview}>
                        <Download size={14} />
                        <span>Download</span>
                      </button>
                      <button
                        type="button"
                        className="tool-secondary-action"
                        onClick={() => void handleImportPreview()}
                        title={
                          activeNotebookEntryTitle
                            ? `Choose a notebook entry. Current notebook: ${activeNotebookEntryTitle}`
                            : "Choose a notebook entry for this PNG."
                        }
                      >
                        <Plus size={14} />
                        <span>Import into notebook</span>
                      </button>
                    </div>
                  </>
                ) : (
                  <div className="tool-results-placeholder compact">
                    <h4>No inline preview</h4>
                    <p>
                      The selected output format did not produce an inline image
                      preview.
                    </p>
                  </div>
                )}

                {result.warnings?.length ? (
                  <div className="tool-result-notes">
                    {result.warnings.map((warning) => (
                      <p key={warning}>{warning}</p>
                    ))}
                  </div>
                ) : null}

                {actionStatus ? (
                  <div className="tool-inline-notice">
                    <Info size={14} />
                    <span>{actionStatus}</span>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="tool-results-placeholder">
                <h4>Upload a run to begin</h4>
                <p>
                  BenchOS will process the chromatogram in the sandbox and
                  return a preview plus the generated output manifest.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
      {entryPickerOpen && result?.plotPreview ? (
        <NotebookEntryPickerModal
          entries={notebookEntries}
          folders={notebookFolders}
          targetFileName={result.plotPreview.fileName}
          busy={importBusy}
          onClose={() => {
            if (importBusy) return;
            setEntryPickerOpen(false);
          }}
          onConfirm={handlePickerConfirm}
        />
      ) : null}
    </div>
  );
}

export default function ToolsPage({
  onOpenChat,
  onOpenToolSuggestionFeedback,
  currentUserInitials,
  activeNotebookEntryTitle,
  notebookEntries,
  notebookFolders,
}: ToolsPageProps) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const sidebarFilterMenuRef = useRef<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [selectedToolId, setSelectedToolId] = useState<BenchToolId>(
    TOOL_CATALOG[0].id,
  );
  const [activeModalToolId, setActiveModalToolId] =
    useState<BenchToolId | null>(null);
  const [selectedCategories, setSelectedCategories] = useState<
    Record<string, boolean>
  >({});
  const [categoryFilterMenuOpen, setCategoryFilterMenuOpen] = useState(false);
  const [collapsedCategories, setCollapsedCategories] = useState<
    Record<string, boolean>
  >({});
  const {
    sidebarCollapsed,
    layoutStyle,
    resizerTitle,
    handleResizePointerDown,
    toggleSidebarCollapsed,
  } = useLocalWorkspaceSidebar({
    storageKey: "labbook.toolsSidebar",
    defaultWidth: 310,
    minWidth: 220,
    maxWidth: 420,
  });
  const sidebarToolbarCompact = useSidebarWidthCompact(sidebarRef, 290);

  const normalizedQuery = query.trim().toLowerCase();
  const filteredTools = useMemo(() => {
    if (!normalizedQuery) return TOOL_CATALOG;
    return TOOL_CATALOG.filter((tool) =>
      [
        tool.title,
        tool.category,
        tool.summary,
        tool.description,
        ...tool.documentation.points,
      ]
        .join(" ")
        .toLowerCase()
        .includes(normalizedQuery),
    );
  }, [normalizedQuery]);

  useEffect(() => {
    setSelectedCategories((current) => {
      const next = { ...current };
      TOOL_CATEGORY_ORDER.forEach((category) => {
        if (!(category in next)) {
          next[category] = true;
        }
      });
      return next;
    });
  }, []);

  const visibleTools = useMemo(
    () =>
      filteredTools.filter((tool) => selectedCategories[tool.category] ?? true),
    [filteredTools, selectedCategories],
  );

  const sidebarTools = useMemo(
    () => [...visibleTools].sort((left, right) => left.title.localeCompare(right.title)),
    [visibleTools],
  );
  const activeCategoryFilterCount = useMemo(
    () =>
      TOOL_CATEGORY_ORDER.filter((category) => !(selectedCategories[category] ?? true))
        .length,
    [selectedCategories],
  );

  const groupedTools = useMemo(() => {
    const groups = new Map<string, BenchToolCatalogEntry[]>();
    visibleTools.forEach((tool) => {
      const current = groups.get(tool.category) ?? [];
      current.push(tool);
      groups.set(tool.category, current);
    });
    const categoryRank = new Map(
      TOOL_CATEGORY_ORDER.map((category, index) => [category, index]),
    );
    return Array.from(groups.entries())
      .map(([category, tools]) => ({ category, tools }))
      .sort(
        (left, right) =>
          (categoryRank.get(left.category) ?? Number.MAX_SAFE_INTEGER) -
            (categoryRank.get(right.category) ?? Number.MAX_SAFE_INTEGER) ||
          left.category.localeCompare(right.category),
      );
  }, [visibleTools]);

  const handleLaunchTool = (toolId: BenchToolId) => {
    setSelectedToolId(toolId);
    setActiveModalToolId(toolId);
    void trackToolUsage({ toolId }).catch(() => {
      // Ignore analytics delivery failures for tool launches.
    });
  };

  useEffect(() => {
    if (visibleTools.some((tool) => tool.id === selectedToolId)) return;
    setSelectedToolId(visibleTools[0]?.id ?? TOOL_CATALOG[0].id);
  }, [visibleTools, selectedToolId]);

  useEffect(() => {
    if (!categoryFilterMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (sidebarFilterMenuRef.current?.contains(target)) return;
      setCategoryFilterMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [categoryFilterMenuOpen]);

  useEffect(() => {
    setCollapsedCategories((current) => {
      const next = { ...current };
      groupedTools.forEach(({ category }) => {
        if (!(category in next)) {
          next[category] = false;
        }
      });
      return next;
    });
  }, [groupedTools]);

  const toggleCategoryCollapse = (category: string) => {
    setCollapsedCategories((current) => ({
      ...current,
      [category]: !current[category],
    }));
  };

  const toggleCategorySelection = (category: string) => {
    setSelectedCategories((current) => ({
      ...current,
      [category]: !(current[category] ?? true),
    }));
  };

  return (
    <section className="tools-page content-page">
      <div
        className={`tools-page-shell local-workspace-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
        style={layoutStyle}
      >
        <aside
          ref={sidebarRef}
          className="sidebar workspace-sidebar-shell tools-sidebar-panel local-workspace-sidebar"
        >
          <div className="sidebar-header minimal">
            <div className="sidebar-heading">
              <h2>Tools</h2>
            </div>
          </div>

          <div className="sidebar-toolbar">
            <label className="sidebar-search-input">
              <Search size={14} />
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search tools"
              />
            </label>
            <div
              ref={sidebarFilterMenuRef}
              className="settings-panel-menu-anchor"
            >
              <button
                className={`sidebar-toolbar-button${
                  categoryFilterMenuOpen ? " active" : ""
                }${activeCategoryFilterCount > 0 ? " has-badge" : ""}`}
                type="button"
                onClick={() =>
                  setCategoryFilterMenuOpen((current) => !current)
                }
              >
                <SlidersHorizontal size={14} />
                <span className="sidebar-toolbar-label">Groups</span>
                {activeCategoryFilterCount > 0 ? (
                  <span className="sidebar-toolbar-badge">
                    {activeCategoryFilterCount}
                  </span>
                ) : null}
              </button>
              {categoryFilterMenuOpen ? (
                <div className="context-menu sidebar-control-menu tools-sidebar-filter-menu">
                  <div className="context-menu-header sidebar-menu-header">
                    <span>Groups</span>
                    <strong>
                      {TOOL_CATEGORY_ORDER.filter(
                        (category) => selectedCategories[category] ?? true,
                      ).length}{" "}
                      / {TOOL_CATEGORY_ORDER.length}
                    </strong>
                  </div>
                  <div className="checkbox-group tools-sidebar-filter-group">
                    {TOOL_CATEGORY_ORDER.map((category) => (
                      <label
                        key={category}
                        className="checkbox-row tools-sidebar-filter-option"
                      >
                        <input
                          type="checkbox"
                          checked={selectedCategories[category] ?? true}
                          onChange={() => toggleCategorySelection(category)}
                        />
                        <span>{category}</span>
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>
          </div>

          <div className="workspace-sidebar-content">
            <div className="sidebar-list tree tools-sidebar-list">
              {sidebarTools.length === 0 ? (
                <div className="empty">No tools match this search.</div>
              ) : null}
              {sidebarTools.map((tool) => (
                <button
                  key={tool.id}
                  type="button"
                  className={`entry-row tools-sidebar-item${tool.id === selectedToolId ? " active" : ""}`}
                  onClick={() => setSelectedToolId(tool.id)}
                  onDoubleClick={() => handleLaunchTool(tool.id)}
                >
                  <span className="tools-sidebar-item-main">
                    <span className="tools-sidebar-emoji" aria-hidden="true">
                      {tool.emoji}
                    </span>
                    <span className="tools-sidebar-copy">
                      <span className="tools-sidebar-copy-topline">
                        <span className="entry-title">{tool.title}</span>
                        <span className="tools-sidebar-badges">
                          {tool.modes.map((mode) => (
                            <span
                              key={`${tool.id}-${mode}`}
                              className="tools-sidebar-badge"
                              aria-label={modeLabel(mode)}
                            >
                              {mode === "cli" ? (
                                <Terminal size={11} />
                              ) : (
                                <SlidersHorizontal size={11} />
                              )}
                            </span>
                          ))}
                        </span>
                      </span>
                      <span className="tools-sidebar-summary">
                        {tool.category}
                      </span>
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </div>

          <WorkspaceSidebarChatAction
            compact={sidebarToolbarCompact}
            onOpen={onOpenChat}
          />
        </aside>

        <button
          className="local-workspace-resizer"
          type="button"
          aria-label="Resize tools sidebar"
          title={resizerTitle}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={toggleSidebarCollapsed}
        />

        <div className="tools-main-panel local-workspace-main">
          <div className="tools-main-panel-body">
            <section className="tools-library-section">
              <div className="tools-group-stack">
                {groupedTools.map((group) => {
                  const collapsed = collapsedCategories[group.category] ?? false;
                  const CollapseIcon = collapsed ? ChevronRight : ChevronDown;
                  return (
                    <section
                      key={group.category}
                      className="tools-group-section"
                    >
                      <button
                        type="button"
                        className="tools-group-header"
                        onClick={() => toggleCategoryCollapse(group.category)}
                      >
                        <span className="tools-group-toggle-label">
                          <CollapseIcon size={16} />
                          <span>{group.category}</span>
                        </span>
                        <span className="tools-group-count">
                          {group.tools.length} tools
                        </span>
                      </button>
                      {collapsed ? null : (
                        <div className="tools-card-grid">
                          {group.tools.map((tool) => (
                            <ToolCard
                              key={tool.id}
                              tool={tool}
                              selected={tool.id === selectedToolId}
                              onSelect={() => setSelectedToolId(tool.id)}
                              onLaunch={() => handleLaunchTool(tool.id)}
                            />
                          ))}
                        </div>
                      )}
                    </section>
                  );
                })}
                <div className="tools-card-grid tools-card-grid-suggestion">
                  <ToolSuggestionCard
                    onSuggest={onOpenToolSuggestionFeedback}
                  />
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>

      {activeModalToolId === "grafix-simulator" ? (
        <GraFixToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
        />
      ) : null}
      {activeModalToolId === "bigbac-assembler" ? (
        <BigBacAssemblerToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
        />
      ) : null}
      {activeModalToolId === "plasmid-creator" ? (
        <PlasmidCreatorToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
        />
      ) : null}
      {activeModalToolId === "pcr-calculator" ? (
        <PcrCalculatorToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
        />
      ) : null}
      {activeModalToolId === "buffer-calculator" ? (
        <BufferCalculatorToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
        />
      ) : null}
      {activeModalToolId === "buffer-label-printer" ? (
        <BufferLabelPrinterToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
          currentUserInitials={currentUserInitials}
        />
      ) : null}
      {activeModalToolId === "protein-parameters" ? (
        <ProteinParametersToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
        />
      ) : null}
      {activeModalToolId === "a280-calculator" ? (
        <A280CalculatorToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
        />
      ) : null}
      {activeModalToolId === "akta-chromatogram" ? (
        <ChromatogramToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
          activeNotebookEntryTitle={activeNotebookEntryTitle}
          notebookEntries={notebookEntries}
          notebookFolders={notebookFolders}
        />
      ) : null}
      {activeModalToolId === "primer-designer" ? (
        <PrimerDesignerToolModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
          currentUserInitials={currentUserInitials}
        />
      ) : null}
      {activeModalToolId === "gel-annotator" ? (
        <GelAnnotatorModal
          tool={
            TOOL_CATALOG.find((tool) => tool.id === activeModalToolId) ??
            TOOL_CATALOG[0]
          }
          onClose={() => setActiveModalToolId(null)}
          activeNotebookEntryTitle={activeNotebookEntryTitle}
          notebookEntries={notebookEntries}
          notebookFolders={notebookFolders}
        />
      ) : null}
    </section>
  );
}
