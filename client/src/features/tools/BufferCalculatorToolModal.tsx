import { useState } from "react";
import { Copy, Download, LoaderCircle, Plus, Trash2, X } from "lucide-react";

import {
  runBufferCalculatorTool,
  type BufferCalculatorResult,
} from "../../api";
import type { BenchToolCatalogEntry } from "./toolCatalog";
import {
  BUFFER_CONCENTRATION_UNIT_OPTIONS,
  BUFFER_PRESETS,
  BUFFER_PRESET_ORDER,
  BUFFER_STOCK_SOLUTIONS,
  BUFFER_VOLUME_UNIT_OPTIONS,
  type BufferConcentrationUnit,
  type BufferPresetId,
  type BufferStockName,
  type BufferVolumeUnit,
} from "./labToolConfig";
import { copyTextToClipboard, downloadTextFile } from "./labToolUtils";

type BufferCalculatorToolModalProps = {
  tool: BenchToolCatalogEntry;
  onClose: () => void;
};

type BufferComponentRow = {
  stockName: BufferStockName | "";
  finalConcentration: string;
  finalUnit: BufferConcentrationUnit;
};

function createBufferComponentRow(): BufferComponentRow {
  return {
    stockName: "",
    finalConcentration: "",
    finalUnit: "mM",
  };
}

export default function BufferCalculatorToolModal(
  props: BufferCalculatorToolModalProps,
) {
  const { tool, onClose } = props;
  const [bufferName, setBufferName] = useState("");
  const [finalVolume, setFinalVolume] = useState("");
  const [volumeUnit, setVolumeUnit] = useState<BufferVolumeUnit>("mL");
  const [componentRows, setComponentRows] = useState<BufferComponentRow[]>([
    createBufferComponentRow(),
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [result, setResult] = useState<BufferCalculatorResult | null>(null);

  const loadPreset = (presetId: BufferPresetId) => {
    const preset = BUFFER_PRESETS[presetId];
    setBufferName(preset.name);
    setFinalVolume(String(preset.volume));
    setVolumeUnit(preset.unit);
    setComponentRows(
      preset.components.map((component) => ({
        stockName: component.stockName,
        finalConcentration: String(component.finalConcentration),
        finalUnit: component.finalUnit,
      })),
    );
    setError(null);
    setStatus(`Loaded ${preset.label}.`);
  };

  const handleRun = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const parsedFinalVolume = Number(finalVolume);
      if (!Number.isFinite(parsedFinalVolume) || parsedFinalVolume <= 0) {
        throw new Error("Final volume must be a positive number.");
      }

      const components = componentRows.map((row, index) => {
        if (!row.stockName) {
          throw new Error(`Select a stock solution for component ${index + 1}.`);
        }
        const parsedFinalConcentration = Number(row.finalConcentration);
        if (
          !Number.isFinite(parsedFinalConcentration) ||
          parsedFinalConcentration <= 0
        ) {
          throw new Error(
            `Component ${index + 1} needs a positive final concentration.`,
          );
        }
        return {
          stockName: row.stockName,
          finalConcentration: parsedFinalConcentration,
          finalUnit: row.finalUnit,
        };
      });

      const nextResult = await runBufferCalculatorTool({
        bufferName: bufferName.trim() || undefined,
        finalVolume: parsedFinalVolume,
        volumeUnit,
        components,
      });
      setResult(nextResult);
    } catch (runError) {
      setError(
        runError instanceof Error
          ? runError.message
          : "Unable to calculate buffer recipe.",
      );
    } finally {
      setBusy(false);
    }
  };

  const handleCopy = async () => {
    if (!result) return;
    try {
      await copyTextToClipboard(result.recipeText);
      setStatus("Buffer recipe copied.");
    } catch {
      setStatus("Unable to copy recipe.");
    }
  };

  const handleDownload = () => {
    if (!result) return;
    const slug = result.bufferName
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "");
    downloadTextFile(
      `${result.recipeText}\n`,
      `${slug || "buffer-recipe"}.txt`,
      "text/plain;charset=utf-8",
    );
    setStatus("Downloaded buffer recipe.");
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
                  <label>Buffer details</label>
                  <span className="tool-section-meta">
                    BenchOS uses the BenchOS stock database and validates the
                    final water balance before returning a recipe.
                  </span>
                </div>
              </div>
              <div className="tool-form-field">
                <label htmlFor="buffer-name">Buffer name</label>
                <input
                  id="buffer-name"
                  type="text"
                  placeholder="Lysis Buffer"
                  value={bufferName}
                  onChange={(event) => setBufferName(event.target.value)}
                />
              </div>
              <div className="tool-field-grid">
                <div className="tool-form-field">
                  <label htmlFor="buffer-final-volume">Final volume</label>
                  <input
                    id="buffer-final-volume"
                    type="number"
                    min="0.1"
                    step="0.1"
                    placeholder="500"
                    value={finalVolume}
                    onChange={(event) => setFinalVolume(event.target.value)}
                  />
                </div>
                <div className="tool-form-field">
                  <label htmlFor="buffer-volume-unit">Volume unit</label>
                  <select
                    id="buffer-volume-unit"
                    value={volumeUnit}
                    onChange={(event) =>
                      setVolumeUnit(event.target.value as BufferVolumeUnit)
                    }
                  >
                    {BUFFER_VOLUME_UNIT_OPTIONS.map((unit) => (
                      <option key={unit} value={unit}>
                        {unit}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div className="tool-section-card">
              <div className="tool-section-header">
                <label>Preset recipes</label>
              </div>
              <div className="tool-buffer-preset-grid">
                {BUFFER_PRESET_ORDER.map((presetId) => {
                  const preset = BUFFER_PRESETS[presetId];
                  return (
                    <button
                      key={presetId}
                      type="button"
                      className="tool-preset-button"
                      onClick={() => loadPreset(presetId)}
                    >
                      <span>{preset.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="tool-section-card">
              <div className="tool-section-header">
                <div className="tool-section-heading-copy">
                  <label>Components</label>
                  <span className="tool-section-meta">
                    Add the target concentration for each stock solution.
                  </span>
                </div>
                <span className="tool-section-meta">{componentRows.length}</span>
              </div>
              <div className="tool-buffer-component-list">
                {componentRows.map((row, index) => (
                  <div
                    key={`buffer-component-${index}`}
                    className="tool-buffer-component-row"
                  >
                    <select
                      aria-label={`Buffer component ${index + 1} stock`}
                      value={row.stockName}
                      onChange={(event) =>
                        setComponentRows((currentRows) =>
                          currentRows.map((currentRow, currentIndex) =>
                            currentIndex === index
                              ? {
                                  ...currentRow,
                                  stockName: event.target.value as BufferStockName,
                                }
                              : currentRow,
                          ),
                        )
                      }
                    >
                      <option value="">Select stock...</option>
                      {Object.entries(BUFFER_STOCK_SOLUTIONS).map(
                        ([stockName, stock]) => (
                          <option key={stockName} value={stockName}>
                            {stockName} ({stock.concentration} {stock.unit})
                          </option>
                        ),
                      )}
                    </select>
                    <input
                      aria-label={`Buffer component ${index + 1} final concentration`}
                      type="number"
                      min="0.001"
                      step="0.001"
                      placeholder="20"
                      value={row.finalConcentration}
                      onChange={(event) =>
                        setComponentRows((currentRows) =>
                          currentRows.map((currentRow, currentIndex) =>
                            currentIndex === index
                              ? {
                                  ...currentRow,
                                  finalConcentration: event.target.value,
                                }
                              : currentRow,
                          ),
                        )
                      }
                    />
                    <select
                      aria-label={`Buffer component ${index + 1} final unit`}
                      value={row.finalUnit}
                      onChange={(event) =>
                        setComponentRows((currentRows) =>
                          currentRows.map((currentRow, currentIndex) =>
                            currentIndex === index
                              ? {
                                  ...currentRow,
                                  finalUnit:
                                    event.target.value as BufferConcentrationUnit,
                                }
                              : currentRow,
                          ),
                        )
                      }
                    >
                      {BUFFER_CONCENTRATION_UNIT_OPTIONS.map((unit) => (
                        <option key={unit} value={unit}>
                          {unit}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="tool-inline-action"
                      disabled={componentRows.length === 1}
                      aria-label={`Remove component ${index + 1}`}
                      onClick={() =>
                        setComponentRows((currentRows) =>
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
                ))}
              </div>
              <button
                type="button"
                className="tool-secondary-action"
                onClick={() =>
                  setComponentRows((currentRows) => [
                    ...currentRows,
                    createBufferComponentRow(),
                  ])
                }
              >
                <Plus size={14} strokeWidth={1.8} />
                <span>Add component</span>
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
                    <span>Calculating</span>
                  </>
                ) : (
                  <span>Calculate buffer</span>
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
                    <strong>{result.bufferName}</strong>
                    <span>buffer</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>
                      {result.finalVolume.value} {result.finalVolume.unit}
                    </strong>
                    <span>final volume</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.components.length}</strong>
                    <span>components</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.waterVolumeDisplay ?? "0 mL"}</strong>
                    <span>H2O to add</span>
                  </div>
                  <div className="tool-result-stat-card">
                    <strong>{result.finalVolume.volumeMl} mL</strong>
                    <span>normalized volume</span>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Component volumes</label>
                  </div>
                  <div className="tool-data-table-wrap">
                    <table className="tool-data-table">
                      <thead>
                        <tr>
                          <th>Component</th>
                          <th>Target</th>
                          <th>Stock</th>
                          <th>Volume</th>
                        </tr>
                      </thead>
                      <tbody>
                        {result.components.map((component) => (
                          <tr key={`${component.stockName}-${component.finalUnit}`}>
                            <td>{component.stockName}</td>
                            <td>
                              {component.finalConcentration} {component.finalUnit}
                            </td>
                            <td>
                              {component.stockConcentration} {component.stockUnit}
                            </td>
                            <td>{component.volumeDisplay}</td>
                          </tr>
                        ))}
                        {result.waterVolumeDisplay ? (
                          <tr>
                            <td>H2O</td>
                            <td>balance</td>
                            <td>-</td>
                            <td>{result.waterVolumeDisplay}</td>
                          </tr>
                        ) : null}
                      </tbody>
                    </table>
                  </div>
                </div>

                <div className="tool-section-card tool-sequence-card">
                  <div className="tool-section-header">
                    <div className="tool-section-heading-copy">
                      <label>Recipe</label>
                      <span className="tool-section-meta">
                        BenchOS-ready text output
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
                        <span>Download TXT</span>
                      </button>
                    </div>
                  </div>
                  <pre className="tool-sequence-output">{result.recipeText}</pre>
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
                <h4>Assemble a buffer recipe</h4>
                <p>
                  Choose a preset or add custom stock components, then BenchOS
                  will calculate the required stock volumes plus the water
                  balance and a copyable recipe block.
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
