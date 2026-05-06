import React, { useEffect, useMemo, useState } from "react";
import type { RegistryItem } from "../types";
import { getWidgetOptionsForKind } from "./widgetOptions";

type Props = {
  open: boolean;
  onClose: () => void;
  registryItems: RegistryItem[];
  onInsertWidget: (type: string, registryId: number) => void;
};

export default function WidgetPickerModal({ open, onClose, registryItems, onInsertWidget }: Props) {
  const [step, setStep] = useState<"registry" | "widget">("registry");
  const [query, setQuery] = useState("");
  const [selectedRegistry, setSelectedRegistry] = useState<RegistryItem | null>(null);

  useEffect(() => {
    if (open) {
      setStep("registry");
      setQuery("");
      setSelectedRegistry(null);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return registryItems;
    return registryItems.filter((item) => {
      return (
        item.name.toLowerCase().includes(q) ||
        item.kind.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [registryItems, query]);

  if (!open) return null;

  return (
    <div
      className="modal-overlay"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal-content" onMouseDown={(event) => event.stopPropagation()}>
        {step === "registry" ? (
          <>
            <div className="modal-header">
              <h3>Select Registry Item</h3>
              <button type="button" className="ghost small" onClick={onClose}>
                Close
              </button>
            </div>

            <input
              type="search"
              placeholder="Search registry…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              autoFocus
            />

            <div className="registry-suggestion-list" style={{ maxHeight: 360 }}>
              {filtered.length === 0 ? (
                <div className="registry-suggestion-empty">No results</div>
              ) : (
                filtered.slice(0, 50).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="registry-suggestion-item"
                    onClick={() => {
                      setSelectedRegistry(item);
                      setStep("widget");
                    }}
                  >
                    <span className="registry-suggestion-kind">{item.kind}</span>
                    <span className="registry-suggestion-name">{item.name}</span>
                  </button>
                ))
              )}
            </div>
          </>
        ) : (
          <>
            <div className="modal-header">
              <h3>Select Widget</h3>
              <button type="button" className="ghost small" onClick={onClose}>
                Close
              </button>
            </div>

            <div className="modal-subtitle">
              For <strong>{selectedRegistry?.name}</strong>
            </div>

            <div className="widget-bubble-options" style={{ paddingTop: 4 }}>
              {getWidgetOptionsForKind(selectedRegistry?.kind ?? "").map((opt) => (
                <button
                  key={opt.type}
                  type="button"
                  className="widget-bubble-option"
                  onClick={() => {
                    if (!selectedRegistry) return;
                    onInsertWidget(opt.type, selectedRegistry.id);
                    onClose();
                  }}
                >
                  {opt.icon}
                  <span>{opt.label}</span>
                </button>
              ))}
            </div>

            <div className="modal-actions">
              <button type="button" className="ghost" onClick={() => setStep("registry")}>
                Back
              </button>
              <button type="button" className="primary" onClick={onClose}>
                Done
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
