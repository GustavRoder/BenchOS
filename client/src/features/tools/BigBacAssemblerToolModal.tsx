import { useMemo, useState } from "react";
import { Copy, Download, LoaderCircle, Plus, Trash2, X } from "lucide-react";

import {
  runBigBacAssemblerTool,
  type BigBacAssemblerResult,
} from "../../api";
import type { BenchToolCatalogEntry } from "./toolCatalog";
import { BIGBAC_VECTOR_OPTIONS } from "./labToolConfig";
import {
  buildFasta,
  copyTextToClipboard,
  downloadTextFile,
  formatSequenceBlock,
} from "./labToolUtils";

type BigBacAssemblerToolModalProps = {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
};

type InsertRow = {
  sourceText: string;
  concentrationNgPerUl: string;
};

function createInsertRow(): InsertRow {
  return {
    sourceText: "",
    concentrationNgPerUl: "",
  };
}

function buildBigBacFastaHeader(result: BigBacAssemblerResult) {
  return `${result.inputs.vectorLabel}-assembled-${result.inputs.insertCount}-insert`;
}

export default function BigBacAssemblerToolModal(
  props: BigBacAssemblerToolModalProps,
) {
  const { tool, onClose } = props;
  const [vectorType, setVectorType] = useState<(typeof BIGBAC_VECTOR_OPTIONS)[number]["id"]>(
    BIGBAC_VECTOR_OPTIONS[0].id,
  );
  const [vectorConcentrationNgPerUl, setVectorConcentrationNgPerUl] =
    useState("");
  const [insertRows, setInsertRows] = useState<InsertRow[]>([createInsertRow()]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<BigBacAssemblerResult | null>(null);

  const sequencePreview = useMemo(
    () =>
      result ? formatSequenceBlock(result.assembly.sequence, 84) : "",
    [result],
  );

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const parsedVectorConcentration = Number(vectorConcentrationNgPerUl);
      if (
        !Number.isFinite(parsedVectorConcentration) ||
        parsedVectorConcentration <= 0
      ) {
        throw new Error("Vector concentration must be a positive number.");
      }

      const parsedInserts = insertRows.map((row, index) => {
        const concentrationNgPerUl = Number(row.concentrationNgPerUl);
        if (!row.sourceText.trim()) {
          throw new Error(`Insert ${index + 1} needs a sequence or accession.`);
        }
        if (!Number.isFinite(concentrationNgPerUl) || concentrationNgPerUl <= 0) {
          throw new Error(
            `Insert ${index + 1} concentration must be a positive number.`,
          );
        }
        return {
          sourceText: row.sourceText.trim(),
          concentrationNgPerUl,
        };
      });

      const nextResult = await runBigBacAssemblerTool({
        vectorType,
        vectorConcentrationNgPerUl: parsedVectorConcentration,
        inserts: parsedInserts,
      });
      setResult(nextResult);
    } catch (runError) {
      setError(
        runError instanceof Error
          ? runError.message
          : "Unable to run BigBac Assembler.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await copyTextToClipboard(result.assembly.sequence);
      setStatus("Assembled sequence copied.");
    } catch {
      setStatus("Unable to copy assembled sequence.");
    }
  };

  const handleDownload = () => {
    if (!result) return;
    downloadTextFile(
      buildFasta(buildBigBacFastaHeader(result), result.assembly.sequence, 84),
      `${buildBigBacFastaHeader(result)}.fasta`,
      "text/plain;charset=utf-8",
    );
    setStatus("Downloaded assembled sequence FASTA.");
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

        <div className="tools-modal-layout tools-modal-layout-wide">
          <div className="tool-modal-form">
            <div className="tool-section-card">
              <div className="tool-section-header">
                <div className="tool-section-heading-copy">
                  <label>Assembly setup</label>
                  <span className="tool-section-meta">
                    BenchOS uses the live BenchOS demo multi-insert vector set and current
                    proportional insert-mass heuristic.
                  </span>
                </div>
              </div>
              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="bigbac-vector">pBIG1 vector</label>
                  <select
                    id="bigbac-vector"
                    value={vectorType}
                    onChange={(event) =>
                      setVectorType(
                        event.target.value as (typeof BIGBAC_VECTOR_OPTIONS)[number]["id"],
                      )
                    }
                  >
                    {BIGBAC_VECTOR_OPTIONS.map((option) => (
                      <option key={option.id} value={option.id}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="tool-form-field">
                  <label htmlFor="bigbac-vector-concentration">
                    Vector concentration (ng/µL)
                  </label>
                  <input
                    id="bigbac-vector-concentration"
                    type="number"
                    min="0.1"
                    step="0.1"
                    value={vectorConcentrationNgPerUl}
                    onChange={(event) =>
                      setVectorConcentrationNgPerUl(event.target.value)
                    }
                    placeholder="100"
                  />
                </div>
              </div>
            </div>

            <div className="tool-section-card">
              <div className="tool-section-header">
                <div className="tool-section-heading-copy">
                  <label>Insert inputs</label>
                  <span className="tool-section-meta">
                    Up to five inserts. BenchOS auto-detects accession-like
                    inputs and resolves them before assembly.
                  </span>
                </div>
                <span className="tool-section-meta">{insertRows.length}/5</span>
              </div>
              <div className="tool-bigbac-insert-list">
                {insertRows.map((row, index) => (
                  <div
                    key={`bigbac-insert-${index}`}
                    className="tool-bigbac-insert-card"
                  >
                    <div className="tool-bigbac-insert-header">
                      <strong>Insert {index + 1}</strong>
                      <button
                        type="button"
                        className="tool-inline-action"
                        disabled={insertRows.length === 1}
                        aria-label={`Remove insert ${index + 1}`}
                        onClick={() =>
                          setInsertRows((currentRows) =>
                            currentRows.length > 1
                              ? currentRows.filter(
                                  (_, currentIndex) => currentIndex !== index,
                                )
                              : currentRows,
                          )
                        }
                      >
                        <Trash2 size={14} strokeWidth={1.8} />
                      </button>
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor={`bigbac-sequence-${index}`}>
                        Gene sequence or NCBI accession
                      </label>
                      <textarea
                        id={`bigbac-sequence-${index}`}
                        rows={4}
                        placeholder="ATGGCC... or NM_001256789"
                        value={row.sourceText}
                        onChange={(event) =>
                          setInsertRows((currentRows) =>
                            currentRows.map((currentRow, currentIndex) =>
                              currentIndex === index
                                ? {
                                    ...currentRow,
                                    sourceText: event.target.value,
                                  }
                                : currentRow,
                            ),
                          )
                        }
                      />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor={`bigbac-concentration-${index}`}>
                        Concentration (ng/µL)
                      </label>
                      <input
                        id={`bigbac-concentration-${index}`}
                        type="number"
                        min="0.1"
                        step="0.1"
                        placeholder="50"
                        value={row.concentrationNgPerUl}
                        onChange={(event) =>
                          setInsertRows((currentRows) =>
                            currentRows.map((currentRow, currentIndex) =>
                              currentIndex === index
                                ? {
                                    ...currentRow,
                                    concentrationNgPerUl: event.target.value,
                                  }
                                : currentRow,
                            ),
                          )
                        }
                      />
                    </div>
                  </div>
                ))}
              </div>
              <button
                type="button"
                className="tool-secondary-action"
                disabled={insertRows.length >= 5}
                onClick={() =>
                  setInsertRows((currentRows) => [...currentRows, createInsertRow()])
                }
              >
                <Plus size={14} strokeWidth={1.8} />
                <span>Add insert</span>
              </button>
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
                    <span>Assembling</span>
                  </>
                ) : (
                  <span>Run BigBac assembly</span>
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
                    <strong>{result.inputs.vectorLabel}</strong>
                    <span>Vector</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.inputs.insertCount}</strong>
                    <span>inserts</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.assembly.lengthBp.toLocaleString()}</strong>
                    <span>assembled bp</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.reaction.reactionVolumeUl} µL</strong>
                    <span>final reaction</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.reaction.totalSampleVolumeUl} µL</strong>
                    <span>DNA input volume</span>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Reaction recipe</label>
                    <span className="tool-section-meta">
                      {result.vector.amountNg} ng vector target
                    </span>
                  </div>
                  <div className="tool-summary-list">
                    <div className="tool-summary-row">
                      <span>Vector</span>
                      <strong>{result.vector.volumeUl} µL</strong>
                    </div>
                    {result.inserts.map((insert) => (
                      <div key={insert.name} className="tool-summary-row">
                        <span>{insert.name}</span>
                        <strong>{insert.volumeUl} µL</strong>
                      </div>
                    ))}
                    <div className="tool-summary-row">
                      <span>H2O</span>
                      <strong>{result.reaction.waterVolumeUl} µL</strong>
                    </div>
                    <div className="tool-summary-row">
                      <span>NEB HiFi Assembly Buffer</span>
                      <strong>{result.reaction.bufferVolumeUl} µL</strong>
                    </div>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Insert volume breakdown</label>
                  </div>
                  <div className="tool-data-table-wrap">
                    <table className="tool-data-table">
                      <thead>
                        <tr>
                          <th>Insert</th>
                          <th>Source</th>
                          <th>Length</th>
                          <th>Mass</th>
                          <th>Volume</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.inserts.map((insert) => (
                          <tr key={insert.name}>
                            <td>{insert.name}</td>
                            <td>{insert.sourceLabel}</td>
                            <td>{insert.sequenceLengthBp.toLocaleString()} bp</td>
                            <td>{insert.massNg} ng</td>
                            <td>{insert.volumeUl} µL</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="tool-section-card tool-sequence-card">
                  <div className="tool-section-header">
                    <div className="tool-section-heading-copy">
                      <label>Assembled sequence</label>
                      <span className="tool-section-meta">
                        {result.assembly.lengthBp.toLocaleString()} bp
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
                <h4>Ready to assemble</h4>
                <p>
                  Enter the pBIG1 vector, insert concentrations, and either raw
                  sequences or accession codes to calculate the HiFi mix and
                  build the final assembled sequence.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
