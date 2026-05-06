import type { Template } from "../../types";

export type TemplateDraft = {
  name: string;
  project: string;
  contentHtml: string;
};

export const emptyTemplateDraft: TemplateDraft = {
  name: "",
  project: "",
  contentHtml: "<h1></h1><p></p>"
};

export function createTemplateDraft(template: Template): TemplateDraft {
  return {
    name: template.name,
    project: template.project ?? "",
    contentHtml: template.contentHtml
  };
}

export function createNewTemplateDraft(): TemplateDraft {
  return {
    name: "New protocol",
    project: "",
    contentHtml: "<h1>New protocol</h1><p></p>"
  };
}

export function getTemplateFolderLabel(templateDraft: TemplateDraft, activeTemplate: Template | null): string {
  return templateDraft.project?.trim() || activeTemplate?.project?.trim() || "Unfiled";
}
