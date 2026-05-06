import { useState } from "react";
import { LoaderCircle, X } from "lucide-react";

import {
  runPcrCalculatorTool,
  type PcrCalculatorResult,
} from "../../api";
import type { BenchToolCatalogEntry } from "./toolCatalog";

type PcrCalculatorToolModalProps = {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
};

export default function PcrCalculatorToolModal(
  props: PcrCalculatorToolModalProps,
) {
  const { tool, onClose } = props;
  const [templateType, setTemplateType] = useState<"plasmid" | "cdna">(
    "plasmid",
  );
  const [plasmidConcentrationNgPerUl, setPlasmidConcentrationNgPerUl] =
    useState("");
  const [masterMixReactions, setMasterMixReactions] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PcrCalculatorResult | null>(null);

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    try {
      const parsedMasterMixReactions = masterMixReactions.trim()
        ? Number(masterMixReactions)
        : 0;
      if (
        !Number.isInteger(parsedMasterMixReactions) ||
        parsedMasterMixReactions < 0
      ) {
        throw new Error("Master mix reactions must be a whole number.");
      }

      const payload: Parameters<typeof runPcrCalculatorTool>[0] = {
        templateType,
        masterMixReactions: parsedMasterMixReactions,
      };
      if (templateType === "plasmid") {
        const parsedConcentration = Number(plasmidConcentrationNgPerUl);
        if (!Number.isFinite(parsedConcentration) || parsedConcentration <= 0) {
          throw new Error("Plasmid concentration must be a positive number.");
        }
        payload.plasmidConcentrationNgPerUl = parsedConcentration;
      }

      const nextResult = await runPcrCalculatorTool(payload);
      setResult(nextResult);
    } catch (runError) {
      setError(
        runError instanceof Error
          ? runError.message
          : "Unable to calculate PCR volumes.",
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
                  <label>Template type</label>
                  <span className="tool-section-meta">
                    BenchOS preserves the current BenchOS PCR calculator recipe
                    and master-mix convention for a 50 µL reaction.
                  </span>
                </div>
              </div>
              <div className="tool-field-grid">
                <button
                  type="button"
                  className={`tool-preset-button${templateType === "plasmid" ? " active" : ""}`}
                  onClick={() => setTemplateType("plasmid")}
                >
                  Plasmid DNA
                </button>
                <button
                  type="button"
                  className={`tool-preset-button${templateType === "cdna" ? " active" : ""}`}
                  onClick={() => setTemplateType("cdna")}
                >
                  cDNA
                </button>
              </div>

              {templateType === "plasmid" ? (
                <div className="tool-form-field">
                  <label htmlFor="pcr-plasmid-concentration">
                    Plasmid concentration (ng/µL)
                  </label>
                  <input
                    id="pcr-plasmid-concentration"
                    type="number"
                    min="0.1"
                    step="0.1"
                    placeholder="500"
                    value={plasmidConcentrationNgPerUl}
                    onChange={(event) =>
                      setPlasmidConcentrationNgPerUl(event.target.value)
                    }
                  />
                </div>
              ) : null}
            </div>

            <div className="tool-section-card">
              <div className="tool-section-header">
                <label>Master mix</label>
              </div>
              <div className="tool-form-field">
                <label htmlFor="pcr-master-mix-reactions">
                  Number of reactions
                </label>
                <input
                  id="pcr-master-mix-reactions"
                  type="number"
                  min="0"
                  step="1"
                  placeholder="0 = single reaction only"
                  value={masterMixReactions}
                  onChange={(event) => setMasterMixReactions(event.target.value)}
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
                  <span>Calculate PCR volumes</span>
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
                    <strong>{result.inputs.templateType === "plasmid" ? "Plasmid" : "cDNA"}</strong>
                    <span>template</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.singleReaction.components.templateUl} µL</strong>
                    <span>template volume</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.singleReaction.components.waterUl} µL</strong>
                    <span>water per reaction</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.singleReaction.totalVolumeUl} µL</strong>
                    <span>reaction size</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.masterMix?.reactionCount ?? 0}</strong>
                    <span>master-mix reactions</span>
                  </div>
                </div>

                {result.dilution ? (
                  <div className="tool-hint-banner">
                    Dilute the plasmid to {result.dilution.targetConcentrationNgPerUl} ng/µL by mixing{" "}
                    {result.dilution.plasmidVolumeUl} µL plasmid with{" "}
                    {result.dilution.waterVolumeUl} µL water in a fresh tube.
                  </div>
                ) : null}

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Single reaction</label>
                    <span className="tool-section-meta">50 µL total</span>
                  </div>
                  <div className="tool-data-table-wrap">
                    <table className="tool-data-table">
                      <thead>
                        <tr>
                          <th>Component</th>
                          <th>Volume</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td>10X PCR Buffer</td>
                          <td>{result.singleReaction.components.bufferUl} µL</td>
                        </tr>
                        <tr>
                          <td>10 mM dNTP Mix</td>
                          <td>{result.singleReaction.components.dntpMixUl} µL</td>
                        </tr>
                        <tr>
                          <td>Primer 1 (10 µM)</td>
                          <td>{result.singleReaction.components.primerOneUl} µL</td>
                        </tr>
                        <tr>
                          <td>Primer 2 (10 µM)</td>
                          <td>{result.singleReaction.components.primerTwoUl} µL</td>
                        </tr>
                        <tr>
                          <td>Template DNA</td>
                          <td>{result.singleReaction.components.templateUl} µL</td>
                        </tr>
                        <tr>
                          <td>DNA Polymerase</td>
                          <td>{result.singleReaction.components.polymeraseUl} µL</td>
                        </tr>
                        <tr>
                          <td>DMSO</td>
                          <td>{result.singleReaction.components.dmsoUl} µL</td>
                        </tr>
                        <tr>
                          <td>Water</td>
                          <td>{result.singleReaction.components.waterUl} µL</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>

                {result.masterMix ? (
                  <div className="tool-section-card">
                    <div className="tool-section-header">
                      <label>Master mix</label>
                      <span className="tool-section-meta">
                        {result.masterMix.reactionCount} reactions + 0.5 extra
                      </span>
                    </div>
                    <div className="tool-data-table-wrap">
                      <table className="tool-data-table">
                        <thead>
                          <tr>
                            <th>Component</th>
                            <th>Volume</th>
                          </tr>
                        </thead>
                        <tbody>
                          <tr>
                            <td>10X PCR Buffer</td>
                            <td>{result.masterMix.components.bufferUl} µL</td>
                          </tr>
                          <tr>
                            <td>10 mM dNTP Mix</td>
                            <td>{result.masterMix.components.dntpMixUl} µL</td>
                          </tr>
                          <tr>
                            <td>Template DNA</td>
                            <td>{result.masterMix.components.templateUl} µL</td>
                          </tr>
                          <tr>
                            <td>DNA Polymerase</td>
                            <td>{result.masterMix.components.polymeraseUl} µL</td>
                          </tr>
                          <tr>
                            <td>DMSO</td>
                            <td>{result.masterMix.components.dmsoUl} µL</td>
                          </tr>
                          <tr>
                            <td>Water</td>
                            <td>{result.masterMix.components.waterUl} µL</td>
                          </tr>
                        </tbody>
                      </table>
                    </div>
                    <div className="tool-summary-list">
                      <div className="tool-summary-row">
                        <span>Pipette into each tube</span>
                        <strong>{result.masterMix.volumePerReactionUl} µL</strong>
                      </div>
                      <div className="tool-summary-row">
                        <span>Add Primer 1 per tube</span>
                        <strong>{result.masterMix.primerOnePerReactionUl} µL</strong>
                      </div>
                      <div className="tool-summary-row">
                        <span>Add Primer 2 per tube</span>
                        <strong>{result.masterMix.primerTwoPerReactionUl} µL</strong>
                      </div>
                    </div>
                  </div>
                ) : null}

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
                <h4>Set up a 50 µL PCR</h4>
                <p>
                  Choose plasmid DNA or cDNA, optionally request a master mix,
                  and BenchOS will return the exact reaction volumes plus the
                  dilution instruction when plasmid stock is too concentrated.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
