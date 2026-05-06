import React, { useEffect, useMemo, useState } from "react";
import type { RegistryItem } from "../types";
import { getAllowedRegistryKinds, getWidgetOption } from "./widgetOptions";

type Props = {
  open: boolean;
  widgetType: string | null;
  registryItems: RegistryItem[];
  status?: string | null;
  onClose: () => void;
  onSelect: (item: RegistryItem) => void;
};

export default function WidgetRegistryModal({
  open,
  widgetType,
  registryItems,
  status,
  onClose,
  onSelect
}: Props) {
  const [query, setQuery] = useState("");

  useEffect(() => {
    if (open) setQuery("");
  }, [open]);

  const option = widgetType ? getWidgetOption(widgetType) : null;
  const allowedKinds = widgetType ? getAllowedRegistryKinds(widgetType) : "any";

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return registryItems.filter((item) => {
      if (allowedKinds !== "any" && !allowedKinds.includes(item.kind)) return false;
      if (!q) return true;
      return (
        item.name.toLowerCase().includes(q) ||
        item.kind.toLowerCase().includes(q) ||
        (item.description ?? "").toLowerCase().includes(q)
      );
    });
  }, [registryItems, query, allowedKinds]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="modal" onMouseDown={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>{option ? `Select registry for ${option.label}` : "Select registry item"}</h3>
            {option?.description ? <p className="muted">{option.description}</p> : null}
          </div>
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
        {status ? <p className="status">{status}</p> : null}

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
                  onSelect(item);
                }}
              >
                <span className="registry-suggestion-kind">{item.kind}</span>
                <span className="registry-suggestion-name">{item.name}</span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
