import { useMemo, useState } from "react";
import { Copy, Download, LoaderCircle, X } from "lucide-react";

import {
  runPlasmidCreatorTool,
  type PlasmidCreatorResult,
} from "../../api";
import type { BenchToolCatalogEntry } from "./toolCatalog";
import { PLASMID_BACKBONE_OPTIONS } from "./labToolConfig";
import {
  buildFasta,
  copyTextToClipboard,
  downloadTextFile,
  formatSequenceBlock,
} from "./labToolUtils";

type PlasmidCreatorToolModalProps = {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
};

function buildPlasmidFastaHeader(result: PlasmidCreatorResult) {
  return `${result.inputs.backboneLabel}-${result.source.accession ?? "insert"}-plasmid`;
}

export default function PlasmidCreatorToolModal(
  props: PlasmidCreatorToolModalProps,
) {
  const { tool, onClose } = props;
  const [inputType, setInputType] = useState<"accession" | "sequence">(
    "sequence",
  );
  const [sourceText, setSourceText] = useState("");
  const [backboneId, setBackboneId] = useState<
    (typeof PLASMID_BACKBONE_OPTIONS)[number]["id"]
  >(PLASMID_BACKBONE_OPTIONS[0].id);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<PlasmidCreatorResult | null>(null);

  const sequencePreview = useMemo(
    () => (result ? formatSequenceBlock(result.plasmid.sequence, 84) : ""),
    [result],
  );

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      if (!sourceText.trim()) {
        throw new Error(
          inputType === "accession"
            ? "Provide an accession identifier."
            : "Provide a DNA sequence.",
        );
      }

      const nextResult = await runPlasmidCreatorTool({
        inputType,
        sourceText: sourceText.trim(),
        backboneId,
      });
      setResult(nextResult);
    } catch (runError) {
      setError(
        runError instanceof Error
          ? runError.message
          : "Unable to create plasmid.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await copyTextToClipboard(result.plasmid.sequence);
      setStatus("Plasmid sequence copied.");
    } catch {
      setStatus("Unable to copy plasmid sequence.");
    }
  };

  const handleDownload = () => {
    if (!result) return;
    downloadTextFile(
      buildFasta(buildPlasmidFastaHeader(result), result.plasmid.sequence, 84),
      `${buildPlasmidFastaHeader(result)}.fasta`,
      "text/plain;charset=utf-8",
    );
    setStatus("Downloaded plasmid FASTA.");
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
                <div className="tool-section-heading-copy">
                  <label>Insert source</label>
                  <span className="tool-section-meta">
                    Use a raw DNA sequence or let BenchOS fetch the nucleotide
                    FASTA for an accession before backbone insertion.
                  </span>
                </div>
              </div>
              <div className="tool-field-grid">
                <button
                  type="button"
                  className={`tool-preset-button${inputType === "sequence" ? " active" : ""}`}
                  onClick={() => setInputType("sequence")}
                >
                  Raw sequence
                </button>
                <button
                  type="button"
                  className={`tool-preset-button${inputType === "accession" ? " active" : ""}`}
                  onClick={() => setInputType("accession")}
                >
                  NCBI accession
                </button>
              </div>
              <div className="tool-form-field">
                <label htmlFor="plasmid-source-text">
                  {inputType === "accession"
                    ? "Accession identifier"
                    : "DNA sequence"}
                </label>
                {inputType === "accession" ? (
                  <input
                    id="plasmid-source-text"
                    type="text"
                    placeholder="NM_001256789"
                    value={sourceText}
                    onChange={(event) => setSourceText(event.target.value)}
                  />
                ) : (
                  <textarea
                    id="plasmid-source-text"
                    rows={8}
                    placeholder="ATGGCC..."
                    value={sourceText}
                    onChange={(event) => setSourceText(event.target.value)}
                  />
                )}
              </div>
            </div>

            <div className="tool-section-card">
              <div className="tool-section-header">
                <label>Backbone</label>
              </div>
              <div className="tool-form-field">
                <label htmlFor="plasmid-backbone">Plasmid backbone</label>
                <select
                  id="plasmid-backbone"
                  value={backboneId}
                  onChange={(event) =>
                    setBackboneId(
                      event.target.value as (typeof PLASMID_BACKBONE_OPTIONS)[number]["id"],
                    )
                  }
                >
                  {PLASMID_BACKBONE_OPTIONS.map((option) => (
                    <option key={option.id} value={option.id}>
                      {option.label}
                    </option>
                  ))}
                </select>
              </div>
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
                    <span>Building plasmid</span>
                  </>
                ) : (
                  <span>Create plasmid</span>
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
                    <strong>{result.inputs.backboneLabel}</strong>
                    <span>backbone</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.source.sequenceLengthBp.toLocaleString()}</strong>
                    <span>insert bp</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.plasmid.lengthBp.toLocaleString()}</strong>
                    <span>final plasmid bp</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.source.sourceLabel}</strong>
                    <span>source</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.source.kind === "accession" ? "NCBI" : "Raw"}</strong>
                    <span>input mode</span>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Source summary</label>
                  </div>
                  <div className="tool-summary-list">
                    <div className="tool-summary-row">
                      <span>Insert source</span>
                      <strong>{result.source.sourceLabel}</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>Front backbone fragment</span>
                      <strong>{result.backbone.frontLengthBp.toLocaleString()} bp</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>Back backbone fragment</span>
                      <strong>{result.backbone.backLengthBp.toLocaleString()} bp</strong>
                    </div>
                    {result.source.description ? (
                      <div className="tool-summary-row">
                        <span>Description</span>
                        <strong>{result.source.description}</strong>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className="tool-section-card tool-sequence-card">
                  <div className="tool-section-header">
                    <div className="tool-section-heading-copy">
                      <label>Plasmid sequence</label>
                      <span className="tool-section-meta">
                        {result.plasmid.lengthBp.toLocaleString()} bp
                      </span>
                    </div>
                    <div className="tool-result-action-row">
                      <button
                        type="button"
                        className="tool-secondary-action"
                        onClick={() => void handleCopy()}
                      >
                        <Copy size={14} strokeWidth={1.8} />
                        <span>Copy</span>
                      </button>
                      <button
                        type="button"
                        className="tool-secondary-action"
                        onClick={handleDownload}
                      >
                        <Download size={14} strokeWidth={1.8} />
                        <span>Download FASTA</span>
                      </button>
                    </div>
                  </div>
                  <pre className="tool-sequence-output">{sequencePreview}</pre>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Notes</label>
                  </div>
                  <ul className="tool-note-list">
                    {result.notes.map((note) => (
                      <li key={note}>{note}</li>
                    ))}
                  </ul>
                </div>
              </>
            ) : (
              <div className="tool-results-placeholder">
                <h4>Build a backbone-ready plasmid</h4>
                <p>
                  Choose a BenchOS demo backbone, enter an insert sequence or
                  accession, and BenchOS will assemble the final plasmid
                  sequence and return a FASTA-ready output.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
