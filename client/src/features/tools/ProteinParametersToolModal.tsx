import { useState } from "react";
import { LoaderCircle, X } from "lucide-react";

import {
  runProteinParametersTool,
  type ProteinParametersToolResult,
} from "../../api";
import type { BenchToolCatalogEntry } from "./toolCatalog";

type ProteinParametersToolModalProps = {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
};

function formatNumber(value: number, digits = 2) {
  return value.toLocaleString(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export default function ProteinParametersToolModal(
  props: ProteinParametersToolModalProps,
) {
  const { tool, onClose } = props;
  const [sequence, setSequence] = useState("");
  const [includePurification, setIncludePurification] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ProteinParametersToolResult | null>(null);

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    try {
      if (!sequence.trim()) {
        throw new Error("Paste an amino-acid sequence.");
      }
      const nextResult = await runProteinParametersTool({
        sequence,
        includePurification,
      });
      setResult(nextResult);
    } catch (runError) {
      setError(
        runError instanceof Error
          ? runError.message
          : "Unable to run protein parameters.",
      );
    } finally {
      setBusy(false);
    }
  };

  const molecularWeightKDa = result
    ? result.molecular_weight_da / 1000
    : null;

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

        <div className="tools-modal-layout tools-modal-layout-wide">
          <div className="tool-modal-form">
            <div className="tool-section-card">
              <div className="tool-section-header">
                <div className="tool-section-heading-copy">
                  <label>Amino-acid sequence</label>
                  <span className="tool-section-meta">
                    Runs the existing BenchOS protparam CLI and returns the same
                    sequence-derived parameters through the Tools page.
                  </span>
                </div>
              </div>
              <div className="tool-form-field">
                <label htmlFor="protein-parameters-sequence">Sequence</label>
                <textarea
                  id="protein-parameters-sequence"
                  className="tool-sequence-input"
                  placeholder="MHHHHHHENLYFQG..."
                  value={sequence}
                  onChange={(event) => setSequence(event.target.value)}
                />
              </div>
              <label className="tool-checkbox-row">
                <input
                  type="checkbox"
                  checked={includePurification}
                  onChange={(event) =>
                    setIncludePurification(event.target.checked)
                  }
                />
                <span>Include purification suggestions</span>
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
                    <span>Calculating</span>
                  </>
                ) : (
                  <span>Run protein parameters</span>
                )}
              </button>
            </div>
            {error ? <p className="status">{error}</p> : null}
          </div>

          <div className="tool-modal-results">
            {result ? (
              <>
                <div className="tool-result-stats">
                  <div className="tool-result-stat-card">
                    <strong>{result.sequence_length} aa</strong>
                    <span>length</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{formatNumber(molecularWeightKDa ?? 0, 2)} kDa</strong>
                    <span>molecular weight</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{formatNumber(result.isoelectric_point, 2)}</strong>
                    <span>pI</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.extinction_coefficient.toLocaleString()}</strong>
                    <span>ε280 oxidized</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{formatNumber(result.absorbance_0_1_percent, 4)}</strong>
                    <span>Abs 0.1%</span>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Parameter summary</label>
                  </div>
                  <div className="tool-summary-list">
                    <div className="tool-summary-row">
                      <span>Molecular weight</span>
                      <strong>{result.molecular_weight_da.toLocaleString()} Da</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>ε280, oxidized cysteines</span>
                      <strong>{result.extinction_coefficient.toLocaleString()} M^-1 cm^-1</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>ε280, reduced cysteines</span>
                      <strong>{result.extinction_coefficient_reduced.toLocaleString()} M^-1 cm^-1</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>Abs 0.1%, oxidized</span>
                      <strong>{formatNumber(result.absorbance_0_1_percent, 4)}</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>Abs 0.1%, reduced</span>
                      <strong>{formatNumber(result.absorbance_0_1_percent_reduced, 4)}</strong>
                    </div>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Detected tags</label>
                  </div>
                  {result.detected_tags.length > 0 ? (
                    <div className="tool-tag-list">
                      {result.detected_tags.map((tag) => (
                        <span key={tag} className="tool-tag-chip">
                          {tag}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <div className="tool-empty-state">
                      <p>No common tags were detected in the analyzed sequence.</p>
                    </div>
                  )}
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Purification</label>
                  </div>
                  {result.purification ? (
                    <>
                      <div className="tool-summary-list">
                        <div className="tool-summary-row">
                          <span>Affinity</span>
                          <strong>{result.purification.affinity_column ?? "None detected"}</strong>
                        </div>
                        <div className="tool-summary-row">
                          <span>Ion exchange</span>
                          <strong>{result.purification.ion_exchange}</strong>
                        </div>
                        <div className="tool-summary-row">
                          <span>SEC</span>
                          <strong>{result.purification.size_exclusion_column}</strong>
                        </div>
                        <div className="tool-summary-row">
                          <span>Concentrator MWCO</span>
                          <strong>{result.purification.concentrator_mwco}</strong>
                        </div>
                      </div>
                      {result.purification.notes.length > 0 ? (
                        <ul className="tool-note-list">
                          {result.purification.notes.map((note) => (
                            <li key={note}>{note}</li>
                          ))}
                        </ul>
                      ) : null}
                    </>
                  ) : (
                    <div className="tool-empty-state">
                      <p>Enable purification suggestions to include workflow guidance.</p>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="tool-results-placeholder">
                <h4>Sequence-derived parameters will appear here.</h4>
                <p>
                  Paste an amino-acid sequence to compute molecular weight, pI,
                  extinction coefficient, and optional purification suggestions.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
