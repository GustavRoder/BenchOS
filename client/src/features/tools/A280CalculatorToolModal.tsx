import { useState } from "react";
import { LoaderCircle, X } from "lucide-react";

import {
  runA280CalculatorTool,
  type A280CalculatorResult,
} from "../../api";
import type { BenchToolCatalogEntry } from "./toolCatalog";

type A280CalculatorToolModalProps = {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
};

function formatNumber(value: number | null, digits = 2) {
  if (value == null || !Number.isFinite(value)) return "—";
  return value.toLocaleString(undefined, {
    maximumFractionDigits: digits,
    minimumFractionDigits: digits,
  });
}

export default function A280CalculatorToolModal(
  props: A280CalculatorToolModalProps,
) {
  const { tool, onClose } = props;
  const [a280, setA280] = useState("");
  const [dilutionFactor, setDilutionFactor] = useState("1");
  const [pathLength, setPathLength] = useState("1");
  const [epsilon, setEpsilon] = useState("");
  const [molecularWeightDa, setMolecularWeightDa] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<A280CalculatorResult | null>(null);

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    try {
      const parsedA280 = Number(a280);
      const parsedDilutionFactor = Number(dilutionFactor);
      const parsedPathLength = Number(pathLength);
      const parsedEpsilon = Number(epsilon);
      const parsedMolecularWeightDa = Number(molecularWeightDa);

      if (!Number.isFinite(parsedA280) || parsedA280 < 0) {
        throw new Error("A280 must be zero or a positive number.");
      }
      if (!Number.isFinite(parsedDilutionFactor) || parsedDilutionFactor <= 0) {
        throw new Error("Dilution factor must be a positive number.");
      }
      if (!Number.isFinite(parsedPathLength) || parsedPathLength <= 0) {
        throw new Error("Path length must be a positive number.");
      }
      if (!Number.isFinite(parsedEpsilon) || parsedEpsilon <= 0) {
        throw new Error("ε280 must be a positive number.");
      }
      if (
        !Number.isFinite(parsedMolecularWeightDa) ||
        parsedMolecularWeightDa <= 0
      ) {
        throw new Error("Molecular weight must be a positive number.");
      }

      const nextResult = await runA280CalculatorTool({
        a280: parsedA280,
        dilutionFactor: parsedDilutionFactor,
        pathLength: parsedPathLength,
        epsilon: parsedEpsilon,
        molecularWeightDa: parsedMolecularWeightDa,
      });
      setResult(nextResult);
    } catch (runError) {
      setError(
        runError instanceof Error
          ? runError.message
          : "Unable to calculate A280 concentration.",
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
          <div className="tool-modal-form">
            <div className="tool-section-card">
              <div className="tool-section-header">
                <div className="tool-section-heading-copy">
                  <label>Inputs</label>
                  <span className="tool-section-meta">
                    BenchOS uses the same shared A280 concentration calculation
                    already used by the notebook widget.
                  </span>
                </div>
              </div>
              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="a280-reading">A280</label>
                  <input
                    id="a280-reading"
                    type="number"
                    min="0"
                    step="0.001"
                    placeholder="0.82"
                    value={a280}
                    onChange={(event) => setA280(event.target.value)}
                  />
                </div>
                <div className="tool-form-field">
                  <label htmlFor="a280-dilution-factor">Dilution factor</label>
                  <input
                    id="a280-dilution-factor"
                    type="number"
                    min="0.001"
                    step="0.1"
                    value={dilutionFactor}
                    onChange={(event) => setDilutionFactor(event.target.value)}
                  />
                </div>
                <div className="tool-form-field">
                  <label htmlFor="a280-path-length">Path length (cm)</label>
                  <input
                    id="a280-path-length"
                    type="number"
                    min="0.001"
                    step="0.01"
                    value={pathLength}
                    onChange={(event) => setPathLength(event.target.value)}
                  />
                </div>
                <div className="tool-form-field">
                  <label htmlFor="a280-epsilon">ε280 (M^-1 cm^-1)</label>
                  <input
                    id="a280-epsilon"
                    type="number"
                    min="1"
                    step="1"
                    placeholder="29890"
                    value={epsilon}
                    onChange={(event) => setEpsilon(event.target.value)}
                  />
                </div>
              </div>
              <div className="tool-form-field">
                <label htmlFor="a280-molecular-weight">
                  Molecular weight (Da)
                </label>
                <input
                  id="a280-molecular-weight"
                  type="number"
                  min="1"
                  step="0.01"
                  placeholder="45678"
                  value={molecularWeightDa}
                  onChange={(event) => setMolecularWeightDa(event.target.value)}
                />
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
                    <span>Calculating</span>
                  </>
                ) : (
                  <span>Calculate concentration</span>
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
                    <strong>{formatNumber(result.uM, 2)} µM</strong>
                    <span>concentration</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{formatNumber(result.mgMl, 2)} mg/mL</strong>
                    <span>concentration</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{formatNumber(result.input.a280, 3)}</strong>
                    <span>A280</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{formatNumber(result.input.dilutionFactor, 2)}x</strong>
                    <span>dilution</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{formatNumber(result.input.pathLength, 2)} cm</strong>
                    <span>path length</span>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Calculation summary</label>
                  </div>
                  <div className="tool-summary-list">
                    <div className="tool-summary-row">
                      <span>ε280</span>
                      <strong>{result.input.epsilon.toLocaleString()} M^-1 cm^-1</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>Molecular weight</span>
                      <strong>{result.input.molecularWeightDa.toLocaleString()} Da</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>Formula</span>
                      <strong>c = A / (ε x l) x dilution</strong>
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <div className="tool-results-placeholder compact">
                <h4>Concentration results will appear here.</h4>
                <p>
                  Enter an A280 reading together with ε280 and molecular weight
                  to calculate µM and mg/mL.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
