import { useEffect, useMemo, useState } from "react";
import { Info, LoaderCircle, Printer, X } from "lucide-react";

import {
  fetchBufferLabelPrinterConfig,
  printBufferLabel,
  type BufferLabelPrinterConfig,
} from "../../api";
import type { BenchToolCatalogEntry } from "./toolCatalog";

type BufferLabelPrinterToolModalProps = {
  tool: BenchToolCatalogEntry;
  currentUserInitials: string;
  onClose: () => void;
};

type FormState = {
  printer: string;
  template: string;
  copies: string;
  standardBuffer: string;
  ghs: string;
  name: string;
  composition: string;
  ph: string;
  date: string;
  initials: string;
  notes: string;
  freeform: string;
  freeformAutoScale: boolean;
};

function todayIso() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function isConcentration(value: string) {
  return /^\d+(?:\.\d+)?\s*(?:%|[a-zA-Z][a-zA-Z/%]*)(?:\s*\(.*?\))?$/.test(value.trim());
}

function reorderConcentrationSingle(value: string) {
  const cleaned = value.trim();
  if (!cleaned) return "";
  if (isConcentration(cleaned)) return cleaned;
  const match = cleaned.match(/^(.*?)(?:,)?\s*(\d+(?:\.\d+)?\s*(?:%|[a-zA-Z][a-zA-Z/%]*)(?:\s*\(.*?\))?)$/);
  if (!match) return cleaned;
  const chem = match[1].trim();
  const conc = match[2].trim();
  return chem && conc ? `${conc} ${chem}` : cleaned;
}

function reorderConcentrationComponents(value: string) {
  const cleaned = value.trim();
  if (!cleaned) return "";
  const parts = cleaned.split(",").map((part) => part.trim()).filter(Boolean);
  const output: string[] = [];
  for (const part of parts) {
    if (isConcentration(part) && output.length > 0) {
      const previous = output.pop();
      output.push(`${part} ${previous}`);
      continue;
    }
    output.push(reorderConcentrationSingle(part));
  }
  return output.join(", ");
}

function pickTemplateForPrinter(config: BufferLabelPrinterConfig | null, printerKey: string) {
  if (!config) return "";
  const printer = config.printersData[printerKey] ?? {};
  const widthIn = printer.label_width_in ?? 3;
  const heightIn = printer.label_height_in ?? 1.5;
  let bestKey = "";
  let bestScore = Number.POSITIVE_INFINITY;
  for (const [key, template] of Object.entries(config.templatesData)) {
    if (!template.width_in || !template.height_in) continue;
    const score = Math.abs(template.width_in - widthIn) + Math.abs(template.height_in - heightIn);
    if (score < bestScore) {
      bestScore = score;
      bestKey = key;
    }
  }
  if (bestKey) return bestKey;
  const compactThreshold = 2.25;
  const compactHeight = 1.1;
  const preferCompact = widthIn <= compactThreshold || heightIn <= compactHeight;
  const fallbackEngine = preferCompact ? "buffer_compact" : "buffer_standard";
  return (
    Object.entries(config.templatesData).find(([, template]) => (template.engine ?? "buffer_standard") === fallbackEngine)?.[0] ??
    Object.keys(config.templatesData)[0] ??
    ""
  );
}

export default function BufferLabelPrinterToolModal({
  tool,
  currentUserInitials,
  onClose,
}: BufferLabelPrinterToolModalProps) {
  const [config, setConfig] = useState<BufferLabelPrinterConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [form, setForm] = useState<FormState>({
    printer: "",
    template: "",
    copies: "1",
    standardBuffer: "",
    ghs: "",
    name: "",
    composition: "",
    ph: "",
    date: todayIso(),
    initials: (currentUserInitials || "").toUpperCase(),
    notes: "",
    freeform: "",
    freeformAutoScale: true,
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void fetchBufferLabelPrinterConfig()
      .then((nextConfig) => {
        if (cancelled) return;
        const printerKey = Object.keys(nextConfig.printersData)[0] ?? "";
        const templateKey = pickTemplateForPrinter(nextConfig, printerKey);
        setConfig(nextConfig);
        setForm((current) => ({
          ...current,
          printer: current.printer || printerKey,
          template: current.template || templateKey,
        }));
      })
      .catch((loadError) => {
        if (cancelled) return;
        setError(loadError instanceof Error ? loadError.message : "Unable to load label printer.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [currentUserInitials]);

  const ghsItems = useMemo(() => {
    const codes = form.ghs
      .split(",")
      .map((code) => code.trim())
      .filter(Boolean);
    return codes.map((code) => ({
      code,
      label: config?.ghsData[code] || "",
    }));
  }, [config?.ghsData, form.ghs]);

  const effectiveTemplate = config?.templatesData[form.template] ?? {};
  const effectivePrinter = config?.printersData[form.printer] ?? {};
  const widthIn = effectiveTemplate.width_in ?? effectivePrinter.label_width_in ?? 3;
  const heightIn = effectiveTemplate.height_in ?? effectivePrinter.label_height_in ?? 1.5;
  const previewStyle = {
    width: `${Math.max(widthIn * 120, 220)}px`,
    height: `${Math.max(heightIn * 120, 120)}px`,
  };
  const previewLines = reorderConcentrationComponents(form.composition)
    .split(",")
    .map((line) => line.trim())
    .filter(Boolean);
  const previewFreeformLines = form.freeform
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .slice(0, 8);
  const isFreeform = (effectiveTemplate.engine ?? "buffer_standard") === "freeform";
  const isCompact = (effectiveTemplate.engine ?? "buffer_standard") === "buffer_compact";

  const updateForm = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const applyStandardBuffer = (bufferKey: string) => {
    updateForm("standardBuffer", bufferKey);
    if (!bufferKey || !config?.bufferData[bufferKey]) return;
    const selected = config.bufferData[bufferKey];
    setForm((current) => ({
      ...current,
      standardBuffer: bufferKey,
      name: reorderConcentrationSingle(selected.name || ""),
      composition: reorderConcentrationComponents(selected.composition || ""),
      ph: selected.ph || "",
      notes: selected.notes || "",
      ghs: (selected.ghs || []).map((item) => item.code).join(","),
    }));
  };

  const handlePrinterChange = (printer: string) => {
    const autoTemplate = form.freeform.trim() ? form.template : pickTemplateForPrinter(config, printer);
    setForm((current) => ({
      ...current,
      printer,
      template: autoTemplate || current.template,
    }));
  };

  const handleFreeformChange = (freeform: string) => {
    const hasText = freeform.trim().length > 0;
    const freeformTemplate =
      Object.entries(config?.templatesData ?? {}).find(([, template]) => (template.engine ?? "buffer_standard") === "freeform")?.[0] ?? "";
    setForm((current) => ({
      ...current,
      freeform,
      template: hasText ? freeformTemplate || current.template : pickTemplateForPrinter(config, current.printer) || current.template,
    }));
  };

  const handleSubmit = async () => {
    setBusy(true);
    setError(null);
    setStatus(null);
    try {
      const copies = Number(form.copies);
      if (!Number.isFinite(copies) || copies < 1 || copies > 20) {
        throw new Error("Copies must be between 1 and 20.");
      }
      const payload = {
        printer: form.printer,
        template: form.template,
        copies,
        standardBuffer: form.standardBuffer || undefined,
        ghs: form.ghs.trim(),
        name: reorderConcentrationSingle(form.name),
        composition: reorderConcentrationComponents(form.composition),
        ph: form.ph.trim(),
        date: form.date,
        initials: form.initials.trim().toUpperCase(),
        notes: form.notes.trim(),
        freeform: form.freeform,
        freeformAutoScale: form.freeformAutoScale,
      };
      const result = await printBufferLabel(payload);
      if (!result.ok) {
        throw new Error(result.error || "Failed to print label.");
      }
      setStatus(result.message || "Printed.");
      setForm((current) => ({
        ...current,
        name: payload.name,
        composition: payload.composition,
        initials: payload.initials,
      }));
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : "Failed to print label.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true">
      <div className="modal tools-launch-modal buffer-label-printer-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div className="tools-modal-heading">
            <span className="tool-store-emoji" aria-hidden="true">
              {tool.emoji}
            </span>
            <div>
              <h3>{tool.title}</h3>
            </div>
          </div>
          <button type="button" className="ghost" aria-label="Close tool" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="tools-modal-layout tools-modal-layout-wide">
          <div className="tool-modal-form">
            {loading ? (
              <div className="tool-results-placeholder">
                <LoaderCircle size={16} className="spin" />
                <p>Loading printer presets...</p>
              </div>
            ) : (
              <>
                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Printer setup</label>
                  </div>
                  <div className="tool-field-grid tool-field-grid-3">
                    <div className="tool-form-field">
                      <label htmlFor="buffer-printer">Printer</label>
                      <select id="buffer-printer" value={form.printer} onChange={(event) => handlePrinterChange(event.target.value)}>
                        {Object.entries(config?.printersData ?? {}).map(([key, printer]) => (
                          <option key={key} value={key}>
                            {key} - {printer.model || printer.device || "Printer"}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="buffer-template">Template</label>
                      <select id="buffer-template" value={form.template} onChange={(event) => updateForm("template", event.target.value)}>
                        {Object.keys(config?.templatesData ?? {}).map((key) => (
                          <option key={key} value={key}>
                            {key}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="buffer-copies">Copies</label>
                      <input id="buffer-copies" type="number" min="1" max="20" value={form.copies} onChange={(event) => updateForm("copies", event.target.value)} />
                    </div>
                  </div>
                </div>

                <div className="tool-section-card">
                  <div className="tool-section-header">
                    <label>Buffer details</label>
                  </div>
                  <div className="tool-field-grid tool-field-grid-3">
                    <div className="tool-form-field">
                      <label htmlFor="buffer-standard">Standard buffer</label>
                      <select id="buffer-standard" value={form.standardBuffer} onChange={(event) => applyStandardBuffer(event.target.value)}>
                        <option value="">Custom / Manual</option>
                        {Object.keys(config?.bufferData ?? {}).map((key) => (
                          <option key={key} value={key}>
                            {key}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="buffer-ghs">GHS codes</label>
                      <input
                        id="buffer-ghs"
                        type="text"
                        placeholder="GHS05,GHS07"
                        value={form.ghs}
                        onChange={(event) => {
                          updateForm("standardBuffer", "");
                          updateForm("ghs", event.target.value);
                        }}
                      />
                    </div>
                    <div className="tool-form-field">
                      <label>GHS symbols</label>
                      <div className="buffer-label-printer-ghs-list">
                        {ghsItems.length ? (
                          ghsItems.map((item) => (
                            <span key={item.code} className="buffer-label-printer-ghs-chip">
                              {item.label ? `${item.code} ${item.label}` : item.code}
                            </span>
                          ))
                        ) : (
                          <span className="buffer-label-printer-ghs-empty">None</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="tool-field-grid tool-field-grid-3">
                    <div className="tool-form-field">
                      <label htmlFor="buffer-name">Buffer name</label>
                      <input id="buffer-name" type="text" value={form.name} onChange={(event) => updateForm("name", event.target.value)} />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="buffer-composition">Composition</label>
                      <input id="buffer-composition" type="text" value={form.composition} onChange={(event) => updateForm("composition", event.target.value)} />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="buffer-ph">pH</label>
                      <input id="buffer-ph" type="text" value={form.ph} onChange={(event) => updateForm("ph", event.target.value)} />
                    </div>
                  </div>

                  <div className="tool-field-grid tool-field-grid-3">
                    <div className="tool-form-field">
                      <label htmlFor="buffer-date">Date</label>
                      <input id="buffer-date" type="date" value={form.date} onChange={(event) => updateForm("date", event.target.value)} />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="buffer-initials">Initials</label>
                      <input
                        id="buffer-initials"
                        type="text"
                        maxLength={6}
                        value={form.initials}
                        onChange={(event) => updateForm("initials", event.target.value.replace(/[^A-Za-z]/g, "").toUpperCase())}
                      />
                    </div>
                    <div className="tool-form-field">
                      <label htmlFor="buffer-notes">Notes</label>
                      <input id="buffer-notes" type="text" value={form.notes} onChange={(event) => updateForm("notes", event.target.value)} />
                    </div>
                  </div>

                  <div className="tool-form-field">
                    <label htmlFor="buffer-freeform">Freeform text</label>
                    <textarea
                      id="buffer-freeform"
                      rows={5}
                      placeholder={"Line 1\nLine 2\nLine 3"}
                      value={form.freeform}
                      onChange={(event) => handleFreeformChange(event.target.value)}
                    />
                  </div>
                  <label className="tool-inline-toggle">
                    <input
                      type="checkbox"
                      checked={form.freeformAutoScale}
                      onChange={(event) => updateForm("freeformAutoScale", event.target.checked)}
                    />
                    <span>Auto-scale freeform text</span>
                  </label>
                </div>

                {error ? <div className="status">{error}</div> : null}
                {status ? <div className="tool-inline-notice"><Info size={14} /><span>{status}</span></div> : null}

                <div className="tool-modal-actions">
                  <button type="button" className="ghost" onClick={onClose}>
                    Close
                  </button>
                  <button type="button" className="primary" disabled={busy || loading || !form.printer || !form.template || !form.name.trim()} onClick={() => void handleSubmit()}>
                    {busy ? (
                      <>
                        <LoaderCircle size={14} className="spin" />
                        <span>Printing...</span>
                      </>
                    ) : (
                      <>
                        <Printer size={14} />
                        <span>Print label</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            )}
          </div>

          <div className="tool-modal-results buffer-label-printer-results">
            <div className="tool-section-card buffer-label-printer-preview-card">
              <div className="tool-section-header">
                <label>Live preview</label>
                <span className="tool-section-meta">
                  {widthIn.toFixed(1)}" × {heightIn.toFixed(1)}"
                </span>
              </div>
              <div className="buffer-label-printer-preview-frame">
                <div
                  className={`buffer-label-printer-preview${isFreeform ? " is-freeform" : ""}${isCompact ? " is-compact" : ""}`}
                  style={previewStyle}
                >
                  <div className="buffer-label-printer-preview-ghs">
                    {ghsItems.slice(0, 3).map((item) => (
                      <span key={`preview-${item.code}`} className="buffer-label-printer-preview-ghs-chip">
                        {item.code}
                      </span>
                    ))}
                  </div>
                  <div className="buffer-label-printer-preview-name">
                    {[reorderConcentrationSingle(form.name), form.ph.trim() ? `pH ${form.ph.trim()}` : ""].filter(Boolean).join(" ")}
                  </div>
                  {!isFreeform ? (
                    <div className="buffer-label-printer-preview-composition">
                      {previewLines.map((line) => (
                        <div key={line}>{line}</div>
                      ))}
                    </div>
                  ) : null}
                  <div className="buffer-label-printer-preview-freeform">
                    {previewFreeformLines.map((line, index) => (
                      <div key={`${line}-${index}`}>{line}</div>
                    ))}
                  </div>
                  <div className="buffer-label-printer-preview-footer">
                    <span>{[form.date, form.initials.trim().toUpperCase()].filter(Boolean).join(" ")}</span>
                    <span>{form.notes.trim()}</span>
                  </div>
                </div>
              </div>
              <p className="tool-field-help">
                BenchOS keeps the current lab printer service for final print submission, but this modal now handles entry and preview directly in Tools.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
