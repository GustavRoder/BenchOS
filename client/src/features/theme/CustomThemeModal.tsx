import type { Dispatch, SetStateAction } from "react";

import { CUSTOM_FIELDS, DEFAULT_CUSTOM_THEME } from "./themePreferences";

type CustomThemeModalProps = {
  open: boolean;
  customDraft: Record<string, string>;
  setCustomDraft: Dispatch<SetStateAction<Record<string, string>>>;
  onClose: () => void;
  onApply: () => void;
  onReset: () => void;
};

export default function CustomThemeModal({
  open,
  customDraft,
  setCustomDraft,
  onClose,
  onApply,
  onReset
}: CustomThemeModalProps) {
  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal custom-theme-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Custom theme colors</h3>
            <p>Set each UI color token, then apply.</p>
          </div>
          <button className="ghost" type="button" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="custom-grid">
          {CUSTOM_FIELDS.map((field) => (
            <label key={field.id} title={field.label}>
              {field.label}
              <input
                id={field.id}
                type="color"
                aria-label={field.label}
                title={field.label}
                value={customDraft[field.key] ?? DEFAULT_CUSTOM_THEME[field.key] ?? "#ffffff"}
                onChange={(event) =>
                  setCustomDraft((prev) => ({
                    ...prev,
                    [field.key]: event.target.value
                  }))
                }
              />
            </label>
          ))}
        </div>
        <div className="custom-actions">
          <button className="primary" type="button" onClick={onApply}>
            Apply Custom Theme
          </button>
          <button type="button" onClick={onReset}>
            Reset
          </button>
        </div>
      </div>
    </div>
  );
}
