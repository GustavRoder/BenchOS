import Editor from "../../components/Editor";
import type { TemplateWorkspaceController } from "../../hooks/useTemplateWorkspace";
import type { Entry, RegistryItem } from "../../types";

type TemplateWorkspaceViewProps = {
  templateWorkspace: TemplateWorkspaceController;
  registry: RegistryItem[];
  entries: Entry[];
  onCreateRegistry: (item: Omit<RegistryItem, "id" | "createdAt">) => Promise<{ id: number }>;
};

export default function TemplateWorkspaceView({
  templateWorkspace,
  registry,
  entries,
  onCreateRegistry
}: TemplateWorkspaceViewProps) {
  const { activeTemplate, creatingTemplate, templateDraft, templateEditingDisabled, templateFolderLabel } = templateWorkspace;

  return (
    <section className="workspace template-workspace content-page">
      <div className="workspace-shell-header">
        <div className="workspace-breadcrumb">
          <span>Templates</span>
          <span>/</span>
          <span>{templateFolderLabel}</span>
          <span>/</span>
          <strong>{templateDraft.name?.trim() || "Untitled protocol"}</strong>
        </div>
        {!creatingTemplate && activeTemplate?.updatedAt ? (
          <p className="workspace-shell-updated">Updated {new Date(activeTemplate.updatedAt).toLocaleString()}</p>
        ) : (
          <p className="workspace-shell-updated">Unsaved protocol draft</p>
        )}
      </div>
      <Editor
        title={templateDraft.name}
        onTitleChange={templateWorkspace.setTemplateName}
        contentHtml={templateDraft.contentHtml}
        onUpdate={templateWorkspace.setTemplateContentHtml}
        registryItems={registry}
        entries={entries}
        onCreateRegistry={onCreateRegistry}
        readOnly={templateEditingDisabled}
      />
      <section className="template-meta-panel">
        <div className="field">
          <label htmlFor="template-project">Folder</label>
          <input
            id="template-project"
            value={templateDraft.project}
            onChange={(event) => templateWorkspace.setTemplateProject(event.target.value)}
            placeholder="Protocol folder"
            disabled={templateEditingDisabled}
          />
        </div>
        <div className="template-meta-copy">
          <span>{templateEditingDisabled ? "Read-only shared protocol." : "Editable protocol."}</span>
          {!creatingTemplate && activeTemplate?.sharedPermission ? (
            <span>
              Shared ({activeTemplate.sharedPermission === "write" ? "edit access" : "read access"})
            </span>
          ) : null}
        </div>
      </section>
    </section>
  );
}
