import Registry from "../../components/Registry";
import type { RegistryItem } from "../../types";

type RegistryViewProps = {
  userId: number | null;
  registry: RegistryItem[];
  lookupItems: RegistryItem[];
  registryTotal: number;
  registryKindCounts: Record<string, number>;
  registryPage: number;
  registryPageSize: number;
  registryQuery: string;
  registryKind: string;
  isAdmin: boolean;
  registryMineOnly: boolean;
  registryHasAttachmentsOnly: boolean;
  registryCreateOpen: boolean;
  onRegistryQueryChange: (value: string) => void;
  onRegistryKindChange: (value: string) => void;
  onRegistryMineOnlyChange: (value: boolean) => void;
  onRegistryAttachmentsOnlyChange: (value: boolean) => void;
  onRegistryPageChange: (page: number) => void;
  onRegistryCreate: (item: Omit<RegistryItem, "id" | "createdAt">) => Promise<{ metadata?: Record<string, unknown> | null }>;
  onRegistryUpdate: (id: number, item: Omit<RegistryItem, "id" | "createdAt">) => Promise<{ ok: boolean; metadata?: Record<string, unknown> | null }>;
  onRegistryDelete: (id: number) => Promise<{ ok: boolean }>;
  onRegistryAttachmentUpload: (id: number, file: File) => Promise<unknown>;
  onRegistrySelectionChange: (item: Pick<RegistryItem, "id" | "name" | "kind"> | null) => void;
  onOpenNotebookEntry: (entryId: number) => void | Promise<void>;
  onOpenSequenceWorkspace: (item: Pick<RegistryItem, "id" | "name" | "kind">) => void;
  onOpenRegistryCreate: () => void;
  onCloseRegistryCreate: () => void;
  onOpenChat: () => void;
};

export default function RegistryView(props: RegistryViewProps) {
  return (
    <section className="registry-view content-page">
      <Registry
        items={props.registry}
        lookupItems={props.lookupItems}
        userId={props.userId}
        total={props.registryTotal}
        kindCounts={props.registryKindCounts}
        page={props.registryPage}
        pageSize={props.registryPageSize}
        query={props.registryQuery}
        activeTab={props.registryKind}
        isAdmin={props.isAdmin}
        showMineOnly={props.registryMineOnly}
        showAttachmentsOnly={props.registryHasAttachmentsOnly}
        onQueryChange={props.onRegistryQueryChange}
        onTabChange={props.onRegistryKindChange}
        onShowMineOnlyChange={props.onRegistryMineOnlyChange}
        onShowAttachmentsOnlyChange={props.onRegistryAttachmentsOnlyChange}
        onPageChange={props.onRegistryPageChange}
        onCreate={props.onRegistryCreate}
        onUpdate={props.onRegistryUpdate}
        onDelete={props.onRegistryDelete}
        onUploadAttachment={props.onRegistryAttachmentUpload}
        onSelectionChange={props.onRegistrySelectionChange}
        onOpenNotebookEntry={props.onOpenNotebookEntry}
        onOpenSequenceWorkspace={props.onOpenSequenceWorkspace}
        createOpen={props.registryCreateOpen}
        onOpenCreate={props.onOpenRegistryCreate}
        onCloseCreate={props.onCloseRegistryCreate}
        onOpenChat={props.onOpenChat}
      />
    </section>
  );
}
