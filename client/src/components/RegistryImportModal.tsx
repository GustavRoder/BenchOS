import { useEffect, useState } from "react";
import {
  commitRegistryImport,
  downloadRegistryImportTemplate,
  previewRegistryImport,
  type RegistryImportCommitResponse,
  type RegistryImportPreviewResponse
} from "../api";

type RegistryImportModalProps = {
  open: boolean;
  onClose: () => void;
  onImported: (result: RegistryImportCommitResponse) => void | Promise<void>;
};

function downloadBlob(blob: Blob, filename: string) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  window.setTimeout(() => window.URL.revokeObjectURL(url), 0);
}

const TEMPLATE_KINDS = [
  "Protein",
  "Primers",
  "Plasmid",
  "Expression",
  "Protein preparation",
  "Cryo-EM Grid",
  "Papers",
  "Cell line",
  "Instrument"
] as const;

const greekSymbolNameMap: Record<string, string> = {
  α: "alpha",
  β: "beta",
  γ: "gamma",
  δ: "delta",
  ε: "epsilon",
  ζ: "zeta",
  η: "eta",
  θ: "theta",
  ι: "iota",
  κ: "kappa",
  λ: "lambda",
  μ: "mu",
  ν: "nu",
  ξ: "xi",
  ο: "omicron",
  π: "pi",
  ρ: "rho",
  σ: "sigma",
  ς: "sigma",
  τ: "tau",
  υ: "upsilon",
  φ: "phi",
  χ: "chi",
  ψ: "psi",
  ω: "omega"
};

const greekNameCompactAliasMap: Record<string, string[]> = {
  alpha: ["a"],
  beta: ["b"],
  gamma: ["g"],
  delta: ["d"],
  epsilon: ["e", "eps"],
  zeta: ["z"],
  eta: ["h"],
  theta: ["th"],
  iota: ["i"],
  kappa: ["k"],
  lambda: ["l"],
  mu: ["m"],
  nu: ["n"],
  xi: ["x"],
  omicron: ["o"],
  pi: ["p"],
  rho: ["r"],
  sigma: ["s"],
  tau: ["t"],
  upsilon: ["u"],
  phi: ["ph"],
  chi: ["ch"],
  psi: ["ps"],
  omega: ["o"]
};

function normalizeLooseName(value: string) {
  return value
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/\b(final|map|snapgene|copy|rev|revision|version|plasmid)\b/g, " ")
    .replace(/[_-]+/g, " ")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function replaceGreekSymbolsWithNames(value: string) {
  return Array.from(value)
    .map((char) => greekSymbolNameMap[char] ?? char)
    .join("");
}

function expandLooseNameVariants(value: string) {
  const raw = replaceGreekSymbolsWithNames(value.toLowerCase());
  const base = normalizeLooseName(raw);
  if (!base) return [];

  const variants = new Set<string>([base]);
  const words = base.split(" ").filter(Boolean);
  if (words.length > 1) variants.add(words.join(""));

  for (let index = 0; index < words.length; index += 1) {
    const aliases = greekNameCompactAliasMap[words[index]];
    if (!aliases) continue;
    for (const alias of aliases) {
      const replaced = [...words];
      replaced[index] = alias;
      const spaced = replaced.join(" ").trim();
      if (spaced) variants.add(spaced);
      const compact = replaced.join("").trim();
      if (compact) variants.add(compact);
    }
  }

  return Array.from(variants);
}

function computeLevenshteinDistance(left: string, right: string) {
  const a = left.trim();
  const b = right.trim();
  if (!a) return b.length;
  if (!b) return a.length;
  const matrix = Array.from({ length: a.length + 1 }, () => Array<number>(b.length + 1).fill(0));
  for (let i = 0; i <= a.length; i += 1) matrix[i][0] = i;
  for (let j = 0; j <= b.length; j += 1) matrix[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      matrix[i][j] = Math.min(
        matrix[i - 1][j] + 1,
        matrix[i][j - 1] + 1,
        matrix[i - 1][j - 1] + cost
      );
    }
  }
  return matrix[a.length][b.length];
}

function computeNameSimilarity(left: string, right: string) {
  const normalizedLeft = normalizeLooseName(left);
  const normalizedRight = normalizeLooseName(right);
  if (!normalizedLeft || !normalizedRight) return 0;
  if (normalizedLeft === normalizedRight) return 1;
  const distance = computeLevenshteinDistance(normalizedLeft, normalizedRight);
  const longest = Math.max(normalizedLeft.length, normalizedRight.length);
  if (longest === 0) return 0;
  return Math.max(0, 1 - distance / longest);
}

function computeMapMatchScore(searchTerms: string[], fileName: string) {
  const fileTerms = expandLooseNameVariants(fileName);
  let bestScore = 0;
  for (const fileTerm of fileTerms) {
    for (const term of searchTerms) {
      if (fileTerm === term) return 1;
      if (term.length >= 4 && (fileTerm.includes(term) || term.includes(fileTerm))) {
        bestScore = Math.max(bestScore, 0.96);
        continue;
      }
      bestScore = Math.max(bestScore, computeNameSimilarity(term, fileTerm));
    }
  }
  return bestScore;
}

function suggestMapFileName(rowName: string, availableFileNames: string[]) {
  const searchTerms = expandLooseNameVariants(rowName);
  if (searchTerms.length === 0 || availableFileNames.length === 0) return null;
  const scored = availableFileNames
    .map((fileName) => ({
      fileName,
      score: computeMapMatchScore(searchTerms, fileName)
    }))
    .sort((left, right) => right.score - left.score);
  const top = scored[0] ?? null;
  if (!top || top.score < 0.9) return null;
  const second = scored[1] ?? null;
  if (second && Math.abs(top.score - second.score) < 0.05) return null;
  return top.fileName;
}

function buildEffectiveMapSelections(
  preview: RegistryImportPreviewResponse | null,
  currentSelections: Record<number, string>
) {
  if (!preview || !preview.supportsMapUploads) return { ...currentSelections };
  const nextSelections: Record<number, string> = { ...currentSelections };
  const usedFileNames = new Set(Object.values(nextSelections).filter(Boolean));

  for (const row of preview.rows) {
    if (row.errors.length > 0) continue;
    if (nextSelections[row.rowIndex]) continue;

    if (row.mapSuggestion?.selectedByDefault && row.mapSuggestion.fileName) {
      nextSelections[row.rowIndex] = row.mapSuggestion.fileName;
      usedFileNames.add(row.mapSuggestion.fileName);
      continue;
    }

    const availableFileNames = preview.availableMapFiles.filter((fileName) => !usedFileNames.has(fileName));
    const suggestion = suggestMapFileName(row.name, availableFileNames);
    if (!suggestion) continue;
    nextSelections[row.rowIndex] = suggestion;
    usedFileNames.add(suggestion);
  }

  return nextSelections;
}

function buildMapFileKey(file: File) {
  return `${file.name}::${file.size}::${file.lastModified}`;
}

export default function RegistryImportModal({ open, onClose, onImported }: RegistryImportModalProps) {
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [mapFiles, setMapFiles] = useState<File[]>([]);
  const [preview, setPreview] = useState<RegistryImportPreviewResponse | null>(null);
  const [mapSelections, setMapSelections] = useState<Record<number, string>>({});
  const [previewing, setPreviewing] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setStatus(null);
    setPreview(null);
    setMapSelections({});
    setCsvFile(null);
    setMapFiles([]);
  }, [open]);

  if (!open) return null;

  const handleClose = () => {
    if (previewing || importing) return;
    onClose();
  };

  const handleDownloadTemplate = async (kind: string) => {
    setError(null);
    try {
      const blob = await downloadRegistryImportTemplate(kind);
      const safeKind = kind.toLowerCase().replace(/[^a-z0-9]+/g, "-");
      downloadBlob(blob, `labbook-registry-template-${safeKind}.csv`);
    } catch (downloadError) {
      const message = downloadError instanceof Error ? downloadError.message : "Unable to download template.";
      setError(message);
    }
  };

  const appendMapFiles = (incomingFiles: File[]) => {
    setMapFiles((current) => {
      const next = [...current];
      const seen = new Set(next.map(buildMapFileKey));
      for (const file of incomingFiles) {
        const key = buildMapFileKey(file);
        if (seen.has(key)) continue;
        seen.add(key);
        next.push(file);
      }
      return next;
    });
    setPreview(null);
    setMapSelections({});
    setStatus(null);
  };

  const removeMapFile = (fileToRemove: File) => {
    setMapFiles((current) => {
      const removalKey = buildMapFileKey(fileToRemove);
      return current.filter((file) => buildMapFileKey(file) !== removalKey);
    });
    setMapSelections((current) =>
      Object.fromEntries(Object.entries(current).filter(([, fileName]) => fileName !== fileToRemove.name))
    );
    setPreview(null);
    setStatus(null);
  };

  const handlePreview = async () => {
    if (!csvFile) {
      setError("Upload a CSV file to preview.");
      return;
    }
    setPreviewing(true);
    setError(null);
    setStatus(null);
    try {
      const result = await previewRegistryImport(csvFile, mapFiles);
      setPreview(result);
      const nextSelections = buildEffectiveMapSelections(result, {});
      setMapSelections(nextSelections);
      setStatus(
        `Detected ${result.label}. ${result.summary.validRows}/${result.summary.totalRows} rows valid${result.summary.suggestedMapRows > 0 ? `, ${result.summary.suggestedMapRows} map suggestions` : ""}.`
      );
    } catch (previewError) {
      const message = previewError instanceof Error ? previewError.message : "Unable to preview import.";
      setError(message);
    } finally {
      setPreviewing(false);
    }
  };

  const handleCommit = async () => {
    if (!csvFile || !preview) return;
    setImporting(true);
    setError(null);
    try {
      const effectiveSelections = buildEffectiveMapSelections(preview, mapSelections);
      const result = await commitRegistryImport(csvFile, effectiveSelections, mapFiles);
      await Promise.resolve(onImported(result));
      setStatus(`Imported ${result.createdCount} rows${result.failedCount > 0 ? `, ${result.failedCount} failed` : ""}.`);
      setPreview(null);
      setMapSelections({});
      setCsvFile(null);
      setMapFiles([]);
    } catch (commitError) {
      const message = commitError instanceof Error ? commitError.message : "Unable to import registry CSV.";
      setError(message);
    } finally {
      setImporting(false);
    }
  };

  const validRows = preview?.summary.validRows ?? 0;
  const effectiveMapSelections = buildEffectiveMapSelections(preview, mapSelections);

  return (
    <div className="modal-backdrop" onClick={handleClose}>
      <div className="modal settings-import-modal registry-import-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Import registry</h3>
            <p>Download a template, fill one row per registry item, then preview before import.</p>
          </div>
          <button className="ghost" type="button" onClick={handleClose} disabled={previewing || importing}>
            Close
          </button>
        </div>
        <div className="settings-import-body registry-import-body">
          <div className="registry-import-section">
            <h4>Download templates</h4>
            <div className="registry-import-template-list">
              {TEMPLATE_KINDS.map((kind) => (
                <button
                  key={kind}
                  className="ghost registry-import-template-button"
                  type="button"
                  onClick={() => {
                    void handleDownloadTemplate(kind);
                  }}
                  disabled={previewing || importing}
                >
                  <span>{kind}</span>
                </button>
              ))}
            </div>
          </div>

          <div className="registry-import-section">
            <h4>Upload completed template</h4>
            <label className="settings-import-picker">
              <span>CSV file</span>
              <input
                type="file"
                accept=".csv,text/csv"
                disabled={previewing || importing}
                onChange={(event) => {
                  setCsvFile(event.target.files?.[0] ?? null);
                  setPreview(null);
                  setMapSelections({});
                  setStatus(null);
                }}
              />
            </label>
            <label className="settings-import-picker">
              <span>Plasmid maps (optional)</span>
              <input
                type="file"
                multiple
                accept=".dna,.gb,.gbk,.genbank,.ape"
                disabled={previewing || importing}
                onChange={(event) => {
                  const nextFiles = event.target.files ? Array.from(event.target.files) : [];
                  appendMapFiles(nextFiles);
                  event.target.value = "";
                }}
              />
            </label>
            {csvFile ? <div className="registry-import-file-chip">CSV: {csvFile.name}</div> : null}
            {mapFiles.length > 0 ? (
              <div className="settings-import-selected">
                {mapFiles.map((file) => (
                  <div key={`${file.name}-${file.size}`} className="settings-import-selected-row">
                    <span>{file.name}</span>
                    <div className="registry-import-selected-meta">
                      <span>{Math.max(1, Math.round(file.size / 1024))} KB</span>
                      <button
                        className="ghost registry-import-remove-button"
                        type="button"
                        onClick={() => removeMapFile(file)}
                        disabled={previewing || importing}
                        aria-label={`Remove ${file.name}`}
                      >
                        x
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="settings-import-actions">
              <button className="primary" type="button" onClick={handlePreview} disabled={previewing || importing || !csvFile}>
                {previewing ? "Previewing..." : "Preview import"}
              </button>
              <button
                className="ghost"
                type="button"
                onClick={handleCommit}
                disabled={importing || previewing || !preview || validRows === 0}
              >
                {importing ? "Importing..." : `Import ${validRows} valid row${validRows === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>

          {error ? <p className="status">{error}</p> : null}
          {status ? <p className="status">{status}</p> : null}

          {preview ? (
            <div className="registry-import-preview">
              <div className="settings-import-summary">
                <strong>
                  {preview.summary.validRows}/{preview.summary.totalRows} valid
                </strong>
                <span>{preview.summary.invalidRows > 0 ? `${preview.summary.invalidRows} invalid` : "No validation errors"}</span>
              </div>
              <div className="registry-import-preview-table">
                <div className="registry-import-preview-head">
                  <span>Row</span>
                  <span>Name</span>
                  <span>Validation</span>
                  {preview.supportsMapUploads ? <span>Map</span> : null}
                </div>
                {preview.rows.map((row) => (
                  <div key={`${row.rowIndex}-${row.name || "unnamed"}`} className="registry-import-preview-row">
                    <span>#{row.rowIndex}</span>
                    <span>{row.name || "Untitled"}</span>
                    <div className="registry-import-preview-messages">
                      {row.errors.length > 0 ? (
                        <span className="registry-import-error">{row.errors.join(" ")}</span>
                      ) : row.warnings.length > 0 ? (
                        <span className="registry-import-warning">{row.warnings.join(" ")}</span>
                      ) : (
                        <span className="registry-import-ok">Ready</span>
                      )}
                    </div>
                    {preview.supportsMapUploads ? (
                      <div className="registry-import-map-cell">
                        {preview.availableMapFiles.length > 0 ? (
                          <select
                            value={effectiveMapSelections[row.rowIndex] ?? ""}
                            onChange={(event) =>
                              setMapSelections((current) => ({
                                ...current,
                                [row.rowIndex]: event.target.value
                              }))
                            }
                            disabled={row.errors.length > 0}
                          >
                            <option value="">No map</option>
                            {preview.availableMapFiles.map((fileName) => (
                              <option key={`${row.rowIndex}-${fileName}`} value={fileName}>
                                {fileName}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="muted">No uploaded maps</span>
                        )}
                        {row.mapSuggestion ? (
                          <span className="registry-import-map-hint">
                            Suggested: {row.mapSuggestion.fileName} ({Math.round(row.mapSuggestion.score * 100)}%)
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
