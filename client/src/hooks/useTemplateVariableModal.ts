import { useCallback, useState } from "react";

import { renderTemplate } from "../api";
import {
  applyRenderedTemplateHtml,
  buildTemplateVariablePayload,
  createTemplateVariableItems,
  extractTemplateVariables,
  updateTemplateVariableItem,
  type TemplateApplyMode,
  type TemplateVariable
} from "../features/template/templateVariableUtils";
import type { Entry, RegistryItem, Template } from "../types";

type UseTemplateVariableModalOptions = {
  activeEntry: Entry | null;
  draftContentHtml: string;
  registry: RegistryItem[];
  onDraftContentHtmlChange: (contentHtml: string) => void;
  onStatusChange: (status: string) => void;
};

export type TemplateVariableModalController = {
  templateVarOpen: boolean;
  templateVarItems: TemplateVariable[];
  templateVarTemplate: Template | null;
  templateVarStatus: string | null;
  closeTemplateVariableModal: () => void;
  handleTemplateApply: (template: Template, mode: TemplateApplyMode) => void;
  handleTemplateVariableModeChange: (index: number, mode: "text" | "registry") => void;
  handleTemplateVariableTextChange: (index: number, value: string) => void;
  handleTemplateVariableRegistryChange: (index: number, registryId: string) => void;
  handleTemplateVariableFieldChange: (index: number, field: string) => void;
  handleTemplateVariableSubmit: () => Promise<void>;
};

export function useTemplateVariableModal(
  options: UseTemplateVariableModalOptions
): TemplateVariableModalController {
  const { activeEntry, draftContentHtml, registry, onDraftContentHtmlChange, onStatusChange } = options;

  const [templateVarOpen, setTemplateVarOpen] = useState(false);
  const [templateVarItems, setTemplateVarItems] = useState<TemplateVariable[]>([]);
  const [templateVarTemplate, setTemplateVarTemplate] = useState<Template | null>(null);
  const [templateVarMode, setTemplateVarMode] = useState<TemplateApplyMode>("replace");
  const [templateVarStatus, setTemplateVarStatus] = useState<string | null>(null);

  const closeTemplateVariableModal = useCallback(() => {
    setTemplateVarOpen(false);
    setTemplateVarTemplate(null);
    setTemplateVarItems([]);
    setTemplateVarStatus(null);
  }, []);

  const applyTemplateRender = useCallback(
    async (template: Template, mode: TemplateApplyMode, variables: Record<string, string | number | boolean | { registryId: number; field: string }>) => {
      const result = await renderTemplate(template.id, variables);
      const nextHtml = applyRenderedTemplateHtml(result.renderedHtml, result.widgets ?? [], draftContentHtml, mode);
      onDraftContentHtmlChange(nextHtml);
    },
    [draftContentHtml, onDraftContentHtmlChange]
  );

  const handleTemplateApply = useCallback(
    (template: Template, mode: TemplateApplyMode) => {
      if (activeEntry?.isLocked) {
        onStatusChange("Entry is locked.");
        return;
      }
      if (activeEntry?.canEdit === false) {
        onStatusChange("No permission to edit this entry.");
        return;
      }
      const variables = extractTemplateVariables(template.contentHtml);
      if (variables.length > 0) {
        setTemplateVarTemplate(template);
        setTemplateVarMode(mode);
        setTemplateVarItems(createTemplateVariableItems(variables));
        setTemplateVarStatus(null);
        setTemplateVarOpen(true);
        return;
      }
      setTemplateVarStatus(null);
      void applyTemplateRender(template, mode, {}).catch((error) => {
        const message = error instanceof Error ? error.message : "Unable to render template.";
        onStatusChange(message);
      });
    },
    [activeEntry?.canEdit, activeEntry?.isLocked, applyTemplateRender, onStatusChange]
  );

  const handleTemplateVariableModeChange = useCallback(
    (index: number, mode: "text" | "registry") => {
      setTemplateVarItems((prev) =>
        updateTemplateVariableItem(prev, index, (item) => {
          if (mode === "registry") {
            return {
              ...item,
              mode,
              registryId: item.registryId || (registry[0] ? String(registry[0].id) : ""),
              field: "name"
            };
          }
          return { ...item, mode };
        })
      );
    },
    [registry]
  );

  const handleTemplateVariableTextChange = useCallback((index: number, value: string) => {
    setTemplateVarItems((prev) => updateTemplateVariableItem(prev, index, (item) => ({ ...item, value })));
  }, []);

  const handleTemplateVariableRegistryChange = useCallback((index: number, registryId: string) => {
    setTemplateVarItems((prev) =>
      updateTemplateVariableItem(prev, index, (item) => ({ ...item, registryId, field: "name" }))
    );
  }, []);

  const handleTemplateVariableFieldChange = useCallback((index: number, field: string) => {
    setTemplateVarItems((prev) => updateTemplateVariableItem(prev, index, (item) => ({ ...item, field })));
  }, []);

  const handleTemplateVariableSubmit = useCallback(async () => {
    if (!templateVarTemplate) return;
    const payload = buildTemplateVariablePayload(templateVarItems);
    if (!payload.ok) {
      setTemplateVarStatus(payload.error);
      return;
    }
    setTemplateVarStatus(null);
    try {
      await applyTemplateRender(templateVarTemplate, templateVarMode, payload.variables);
      setTemplateVarOpen(false);
      setTemplateVarTemplate(null);
      setTemplateVarItems([]);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to render template.";
      setTemplateVarStatus(message);
    }
  }, [applyTemplateRender, templateVarItems, templateVarMode, templateVarTemplate]);

  return {
    templateVarOpen,
    templateVarItems,
    templateVarTemplate,
    templateVarStatus,
    closeTemplateVariableModal,
    handleTemplateApply,
    handleTemplateVariableModeChange,
    handleTemplateVariableTextChange,
    handleTemplateVariableRegistryChange,
    handleTemplateVariableFieldChange,
    handleTemplateVariableSubmit
  };
}
