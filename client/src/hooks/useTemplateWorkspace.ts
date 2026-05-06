import { useCallback, useEffect, useMemo, useState } from "react";

import { createTemplate, fetchTemplates, updateTemplate } from "../api";
import {
  createNewTemplateDraft,
  createTemplateDraft,
  emptyTemplateDraft,
  getTemplateFolderLabel,
  type TemplateDraft
} from "../features/template/templateWorkspace";
import type { Template, User } from "../types";

type UseTemplateWorkspaceOptions = {
  user: User | null;
  onStatusChange: (status: string) => void;
};

export type TemplateWorkspaceController = {
  templates: Template[];
  activeTemplateId: number | null;
  activeTemplate: Template | null;
  templateDraft: TemplateDraft;
  creatingTemplate: boolean;
  templateEditingDisabled: boolean;
  canSaveTemplate: boolean;
  templateFolderLabel: string;
  setTemplateName: (value: string) => void;
  setTemplateProject: (value: string) => void;
  setTemplateContentHtml: (value: string) => void;
  handleSelectTemplate: (template: Template) => void;
  openNewTemplate: () => void;
  handleTemplateSave: () => Promise<void>;
  refreshTemplates: () => Promise<Template[]>;
};

export function useTemplateWorkspace(options: UseTemplateWorkspaceOptions): TemplateWorkspaceController {
  const { user, onStatusChange } = options;

  const [templates, setTemplates] = useState<Template[]>([]);
  const [activeTemplateId, setActiveTemplateId] = useState<number | null>(null);
  const [templateDraft, setTemplateDraft] = useState<TemplateDraft>(emptyTemplateDraft);
  const [creatingTemplate, setCreatingTemplate] = useState(false);

  const activeTemplate = useMemo(
    () => templates.find((template) => template.id === activeTemplateId) ?? null,
    [templates, activeTemplateId]
  );

  const refreshTemplates = useCallback(async () => {
    if (!user) {
      setTemplates([]);
      return [] as Template[];
    }
    const updated = await fetchTemplates();
    setTemplates(updated);
    return updated;
  }, [user]);

  useEffect(() => {
    if (!user) {
      setTemplates([]);
      setActiveTemplateId(null);
      setTemplateDraft(emptyTemplateDraft);
      setCreatingTemplate(false);
      return;
    }
    refreshTemplates().catch(() => {
      onStatusChange("Unable to load templates. Is the server running?");
    });
  }, [onStatusChange, refreshTemplates, user]);

  useEffect(() => {
    if (templates.length === 0) {
      if (!creatingTemplate) {
        setActiveTemplateId(null);
        setTemplateDraft(emptyTemplateDraft);
      }
      return;
    }
    if (creatingTemplate) return;
    if (activeTemplateId != null && templates.some((template) => template.id === activeTemplateId)) return;
    const first = templates[0];
    if (!first) return;
    setActiveTemplateId(first.id);
    setTemplateDraft(createTemplateDraft(first));
  }, [templates, activeTemplateId, creatingTemplate]);

  const handleSelectTemplate = useCallback((template: Template) => {
    setCreatingTemplate(false);
    setActiveTemplateId(template.id);
    setTemplateDraft(createTemplateDraft(template));
  }, []);

  const openNewTemplate = useCallback(() => {
    setCreatingTemplate(true);
    setActiveTemplateId(null);
    setTemplateDraft(createNewTemplateDraft());
  }, []);

  const setTemplateName = useCallback((value: string) => {
    setTemplateDraft((prev) => ({ ...prev, name: value }));
  }, []);

  const setTemplateProject = useCallback((value: string) => {
    setTemplateDraft((prev) => ({ ...prev, project: value }));
  }, []);

  const setTemplateContentHtml = useCallback((value: string) => {
    setTemplateDraft((prev) => ({ ...prev, contentHtml: value }));
  }, []);

  const handleTemplateSave = useCallback(async () => {
    if (!creatingTemplate && activeTemplate?.canEdit === false) {
      onStatusChange("No permission to edit this template.");
      return;
    }
    const name = templateDraft.name.trim();
    const content = templateDraft.contentHtml.trim();
    if (!name) {
      onStatusChange("Protocol title is required.");
      return;
    }
    if (!content) {
      onStatusChange("Template content is required.");
      return;
    }
    onStatusChange("Saving protocol...");
    const payload = {
      name,
      project: templateDraft.project.trim() || null,
      contentHtml: content
    };
    try {
      if (creatingTemplate || !activeTemplate) {
        const created = await createTemplate(payload);
        const updated = await refreshTemplates();
        const next = updated.find((template) => template.id === created.id) ?? null;
        if (next) {
          setActiveTemplateId(next.id);
          setTemplateDraft(createTemplateDraft(next));
        }
        setCreatingTemplate(false);
      } else {
        await updateTemplate(activeTemplate.id, payload);
        const updated = await refreshTemplates();
        const refreshed = updated.find((template) => template.id === activeTemplate.id) ?? null;
        if (refreshed) {
          setTemplateDraft(createTemplateDraft(refreshed));
        }
      }
      onStatusChange("Protocol saved.");
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to save template.";
      onStatusChange(message);
    }
  }, [activeTemplate, creatingTemplate, onStatusChange, refreshTemplates, templateDraft]);

  const templateEditingDisabled = Boolean(!creatingTemplate && activeTemplate?.canEdit === false);
  const canSaveTemplate = !templateEditingDisabled && Boolean(templateDraft.name.trim()) && Boolean(templateDraft.contentHtml.trim());
  const templateFolderLabel = getTemplateFolderLabel(templateDraft, activeTemplate);

  return {
    templates,
    activeTemplateId,
    activeTemplate,
    templateDraft,
    creatingTemplate,
    templateEditingDisabled,
    canSaveTemplate,
    templateFolderLabel,
    setTemplateName,
    setTemplateProject,
    setTemplateContentHtml,
    handleSelectTemplate,
    openNewTemplate,
    handleTemplateSave,
    refreshTemplates
  };
}
