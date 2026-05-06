import {
  getRegistryFieldOptions,
  getSelectedRegistryItem
} from "./templateVariableUtils";
import type { TemplateVariableModalController } from "../../hooks/useTemplateVariableModal";
import type { RegistryItem } from "../../types";

type TemplateVariableModalProps = {
  registry: RegistryItem[];
  templateVariables: TemplateVariableModalController;
};

export default function TemplateVariableModal({
  registry,
  templateVariables
}: TemplateVariableModalProps) {
  if (!templateVariables.templateVarOpen || !templateVariables.templateVarTemplate) return null;

  return (
    <div className="modal-backdrop" onClick={templateVariables.closeTemplateVariableModal}>
      <div className="modal template-var-modal" onClick={(event) => event.stopPropagation()}>
        <div className="modal-header">
          <div>
            <h3>Fill template variables</h3>
            <p>{templateVariables.templateVarTemplate.name}</p>
          </div>
          <button className="ghost" type="button" onClick={templateVariables.closeTemplateVariableModal}>
            Close
          </button>
        </div>
        <div className="template-vars">
          {templateVariables.templateVarItems.map((item, index) => {
            const selectedRegistry = getSelectedRegistryItem(registry, item.registryId);
            const fields = getRegistryFieldOptions(selectedRegistry?.kind ?? null);
            return (
              <div key={item.name} className="template-var-row">
                <div className="template-var-label">{item.name}</div>
                <div className="template-var-controls">
                  <select
                    value={item.mode}
                    onChange={(event) =>
                      templateVariables.handleTemplateVariableModeChange(
                        index,
                        event.target.value as "text" | "registry"
                      )
                    }
                  >
                    <option value="text">Text</option>
                    <option value="registry">Registry</option>
                  </select>
                  {item.mode === "text" ? (
                    <input
                      value={item.value}
                      onChange={(event) => templateVariables.handleTemplateVariableTextChange(index, event.target.value)}
                      placeholder="Value"
                    />
                  ) : (
                    <>
                      <select
                        value={item.registryId}
                        onChange={(event) =>
                          templateVariables.handleTemplateVariableRegistryChange(index, event.target.value)
                        }
                      >
                        <option value="">Select registry item</option>
                        {registry.map((registryItem) => (
                          <option key={registryItem.id} value={registryItem.id}>
                            {registryItem.name}
                          </option>
                        ))}
                      </select>
                      <select
                        value={item.field}
                        onChange={(event) =>
                          templateVariables.handleTemplateVariableFieldChange(index, event.target.value)
                        }
                      >
                        {fields.map((field) => (
                          <option key={field.id} value={field.id}>
                            {field.label}
                          </option>
                        ))}
                      </select>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <button className="primary" type="button" onClick={() => void templateVariables.handleTemplateVariableSubmit()}>
          Apply template
        </button>
        {templateVariables.templateVarStatus ? <p className="status">{templateVariables.templateVarStatus}</p> : null}
      </div>
    </div>
  );
}
