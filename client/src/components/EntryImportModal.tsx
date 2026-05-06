import { useEffect, useState } from "react";
import { createEntryImportJob, fetchEntryImportJob, type EntryImportUploadFile } from "../api";
import { EntryImportJobStatus } from "../types";

type EntryImportModalProps = {
  open: boolean;
  onClose: () => void;
  onGoToNotebook: (entryId?: number) => void;
};

function importStageLabel(stage: EntryImportJobStatus["files"][number]["stage"]) {
  if (stage === "queued") return "Queued";
  if (stage === "extracting") return "Extracting";
  if (stage === "creating_entry") return "Creating entry";
  if (stage === "attaching_assets") return "Attaching files";
  if (stage === "completed") return "Completed";
  return "Failed";
}

type ImportSelectionFile = EntryImportUploadFile & {
  displayPath: string;
};

function normalizeRelativeFolderPath(value: string) {
  const normalized = value
    .replace(/\\/g, "/")
    .split("/")
    .map((segment) => segment.trim())
    .filter(Boolean)
    .join("/");
  return normalized || null;
}

function isPdfFile(file: File) {
  return /\.pdf$/i.test(file.name) || file.type === "application/pdf";
}

function buildImportSelection(files: File[]) {
  return files.filter(isPdfFile).map((file) => {
    const webkitRelativePath = typeof file.webkitRelativePath === "string" ? file.webkitRelativePath.trim() : "";
    const normalizedRelativePath = normalizeRelativeFolderPath(webkitRelativePath);
    const relativeDir = normalizedRelativePath
      ? normalizeRelativeFolderPath(normalizedRelativePath.split("/").slice(0, -1).join("/"))
      : null;
    return {
      file,
      relativeDir,
      displayPath: normalizedRelativePath || file.name
    } satisfies ImportSelectionFile;
  });
}

export default function EntryImportModal({ open, onClose, onGoToNotebook }: EntryImportModalProps) {
  const [importFiles, setImportFiles] = useState<ImportSelectionFile[]>([]);
  const [importIncludeImages, setImportIncludeImages] = useState(true);
  const [importIncludeOriginalPdf, setImportIncludeOriginalPdf] = useState(true);
  const [importOcrFallback, setImportOcrFallback] = useState(true);
  const [importRunning, setImportRunning] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importJob, setImportJob] = useState<EntryImportJobStatus | null>(null);
  const [uploadPercent, setUploadPercent] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);

  const resetImportState = () => {
    setImportFiles([]);
    setImportIncludeImages(true);
    setImportIncludeOriginalPdf(true);
    setImportOcrFallback(true);
    setImportRunning(false);
    setImportError(null);
    setImportJob(null);
    setUploadPercent(null);
    setUploading(false);
  };

  useEffect(() => {
    if (!open) return;
    resetImportState();
  }, [open]);

  useEffect(() => {
    if (!open) return;
    if (!importJob) return;
    if (importJob.status === "completed" || importJob.status === "failed") {
      setImportRunning(false);
      return;
    }
    const timer = window.setInterval(() => {
      fetchEntryImportJob(importJob.id)
        .then((result) => {
          setImportJob(result.job);
          if (result.job.status === "completed" || result.job.status === "failed") {
            setImportRunning(false);
          }
        })
        .catch((error) => {
          const message = error instanceof Error ? error.message : "Unable to fetch import progress.";
          setImportError(message);
          setImportRunning(false);
        });
    }, 1200);
    return () => window.clearInterval(timer);
  }, [importJob, open]);

  const handleRequestClose = () => {
    if (importRunning) return;
    onClose();
    resetImportState();
  };

  const handleStartImport = async () => {
    if (importFiles.length === 0) {
      setImportError("Select one or more PDF files or a folder of PDFs to import.");
      return;
    }
    setImportError(null);
    setImportRunning(true);
    setUploading(true);
    setUploadPercent(0);
    try {
      const result = await createEntryImportJob(importFiles, {
        includeImages: importIncludeImages,
        includeOriginalPdfAttachment: importIncludeOriginalPdf,
        runOcrFallback: importOcrFallback,
        onUploadProgress: ({ percent }) => {
          setUploadPercent(percent ?? null);
        }
      });
      setUploadPercent(100);
      setUploading(false);
      setImportJob(result.job);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Import failed to start.";
      setImportError(message);
      setImportRunning(false);
      setUploading(false);
      setUploadPercent(null);
    }
  };

  const canGoToNotebook =
    !!importJob &&
    (importJob.status === "completed" || importJob.status === "failed") &&
    importJob.files.some((file) => file.entryId != null);
  const processingPercent =
    importJob && importJob.totalFiles > 0 ? Math.round((importJob.completedFiles / importJob.totalFiles) * 100) : 0;
  const processingLabel =
    importJob?.status === "completed"
      ? "Processing complete"
      : importJob?.status === "failed"
        ? "Processing stopped"
        : importJob
          ? "Processing files"
          : "Waiting to start";

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={handleRequestClose}>
      <div className="modal settings-import-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Import notebook entries</h3>
            <p>Upload PDF files. Each file becomes a new entry with extracted text and images.</p>
          </div>
          <button className="ghost" type="button" onClick={handleRequestClose} disabled={importRunning}>
            Close
          </button>
        </div>
        <div className="settings-import-body">
          <label className="settings-import-picker">
            <span>Select PDF files</span>
            <input
              type="file"
              multiple
              accept=".pdf,application/pdf"
              disabled={importRunning}
              onChange={(event) => {
                const next = event.target.files ? buildImportSelection(Array.from(event.target.files)) : [];
                setImportFiles(next);
                event.target.value = "";
              }}
            />
          </label>
          <label className="settings-import-picker">
            <span>Select a folder of PDFs</span>
            <input
              type="file"
              multiple
              accept=".pdf,application/pdf"
              disabled={importRunning}
              {...({ webkitdirectory: "", directory: "" } as any)}
              onChange={(event) => {
                const next = event.target.files ? buildImportSelection(Array.from(event.target.files)) : [];
                setImportFiles(next);
                event.target.value = "";
              }}
            />
          </label>
          {importFiles.length > 0 ? (
            <div className="settings-import-selected">
              {importFiles.map((item) => (
                <div key={`${item.displayPath}-${item.file.size}`} className="settings-import-selected-row">
                  <div className="settings-import-selected-copy">
                    <strong>{item.file.name}</strong>
                    {item.displayPath !== item.file.name ? <span>{item.displayPath}</span> : null}
                  </div>
                  <span>{Math.max(1, Math.round(item.file.size / 1024))} KB</span>
                </div>
              ))}
            </div>
          ) : null}
          <div className="settings-import-options">
            <label className="scope-item">
              <input
                type="checkbox"
                checked={importIncludeImages}
                disabled={importRunning}
                onChange={(event) => setImportIncludeImages(event.target.checked)}
              />
              Extract embedded images and place them inline
            </label>
            <label className="scope-item">
              <input
                type="checkbox"
                checked={importIncludeOriginalPdf}
                disabled={importRunning}
                onChange={(event) => setImportIncludeOriginalPdf(event.target.checked)}
              />
              Attach original PDF to imported entry
            </label>
            <label className="scope-item">
              <input
                type="checkbox"
                checked={importOcrFallback}
                disabled={importRunning}
                onChange={(event) => setImportOcrFallback(event.target.checked)}
              />
              OCR fallback for scanned pages
            </label>
          </div>
          <div className="settings-import-actions">
            <button className="primary" type="button" onClick={handleStartImport} disabled={importRunning}>
              {uploading ? "Uploading..." : importRunning ? "Importing..." : "Start import"}
            </button>
            {canGoToNotebook ? (
              <button
                className="ghost"
                type="button"
                onClick={() => {
                  const firstImportedEntryId =
                    importJob?.files.find((file) => file.entryId != null)?.entryId ?? undefined;
                  onGoToNotebook(firstImportedEntryId);
                  onClose();
                  resetImportState();
                }}
              >
                Go to Notebook
              </button>
            ) : null}
          </div>
          {importError ? <p className="status">{importError}</p> : null}
          {(uploading || uploadPercent != null) && !importJob ? (
            <div className="settings-import-progress">
              <div className="settings-import-summary">
                <strong>Uploading files</strong>
                <span>{uploadPercent != null ? `${uploadPercent}%` : "Starting..."}</span>
              </div>
              <div className="settings-import-progress-bar" aria-hidden="true">
                <div
                  className="settings-import-progress-fill stage-upload"
                  style={{ width: `${Math.max(2, uploadPercent ?? 4)}%` }}
                />
              </div>
              <div className="settings-import-job-message">
                Sending {importFiles.length} PDF{importFiles.length === 1 ? "" : "s"} to the server...
              </div>
            </div>
          ) : null}
          {importJob ? (
            <div className="settings-import-progress">
              <div className="settings-import-summary">
                <strong>
                  {importJob.completedFiles}/{importJob.totalFiles} completed
                </strong>
                <span>
                  {importJob.failedFiles > 0
                    ? `${importJob.failedFiles} failed`
                    : importRunning
                      ? "Running..."
                      : "No failures"}
                </span>
              </div>
              <div className="settings-import-progress-meta">
                <span>{processingLabel}</span>
                <span>{processingPercent}%</span>
              </div>
              <div className="settings-import-progress-bar" aria-hidden="true">
                <div
                  className={`settings-import-progress-fill${importJob.status === "failed" ? " stage-failed" : ""}`}
                  style={{ width: `${Math.max(importJob.totalFiles > 0 ? 4 : 0, processingPercent)}%` }}
                />
              </div>
              <div className="settings-import-job-message">{importJob.message || "Preparing import..."}</div>
              <div className="settings-import-files">
                {importJob.files.map((file) => (
                  <div key={`${file.fileName}-${file.startedAt ?? "queued"}`} className="settings-import-file-row">
                    <div>
                      <strong>{file.fileName}</strong>
                      <p>{file.message || importStageLabel(file.stage)}</p>
                    </div>
                    <span className={`settings-import-stage stage-${file.stage}`}>{importStageLabel(file.stage)}</span>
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
