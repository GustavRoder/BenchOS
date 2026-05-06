import { useCallback, type Dispatch, type SetStateAction } from "react";

import {
  approveSignupRequest,
  changePassword,
  createApiKey,
  createRegistryFromWidget,
  createRegistryItem,
  createSignupRequest,
  deleteUser,
  deleteRegistryItem,
  denySignupRequest,
  exportRegistryCsv,
  fetchEntry,
  fetchEntryAttachments,
  fetchRegistryAttachments,
  fetchRegistryItem,
  forgotPassword,
  getApiBaseUrl,
  login,
  sendChat,
  sendPasswordResetTestEmail,
  setAuthToken,
  updateUserRoles,
  updateRegistryItem,
  deleteRegistryAttachment,
  replaceRegistryAttachment,
  uploadRegistryAttachment
} from "../api";
import {
  buildEntryHandoffMarkdown,
  buildEntryHandoffPrompt,
  buildWeeklySummaryMarkdown,
  downloadBlob,
  htmlToPlainText,
  type EntryHandoffBundle
} from "../features/app-shell/appActionUtils";
import type { DashboardView } from "../components/DashboardNav";
import type { NotebookWorkspaceController } from "./useNotebookWorkspace";
import type { TemplateWorkspaceController } from "./useTemplateWorkspace";
import type { Attachment, Entry, RegistryItem, User, UserRoleTag, Widget } from "../types";

type UseAppActionsOptions = {
  view: DashboardView;
  setView: (view: DashboardView) => void;
  setMobileNavOpen: Dispatch<SetStateAction<boolean>>;
  setRegistryCreateOpen: Dispatch<SetStateAction<boolean>>;
  setRegistryImportModalOpen: Dispatch<SetStateAction<boolean>>;
  setUser: Dispatch<SetStateAction<User | null>>;
  setAuthStatus: Dispatch<SetStateAction<string | null>>;
  setSignupRequestCreateStatus: Dispatch<SetStateAction<string | null>>;
  setSignupRequestsStatus: Dispatch<SetStateAction<string | null>>;
  setApiKeyStatus: Dispatch<SetStateAction<string | null>>;
  setPasswordResetTestStatus: Dispatch<SetStateAction<string | null>>;
  setLatestApiKey: Dispatch<SetStateAction<string | null>>;
  refreshRegistry: () => Promise<void>;
  refreshUniverseRegistry: () => Promise<RegistryItem[]>;
  refreshLinkableRegistry: () => Promise<RegistryItem[]>;
  refreshSignupRequestsForAdmin: () => Promise<void>;
  refreshUsers: () => Promise<void>;
  entries: Entry[];
  registry: RegistryItem[];
  setRegistry: Dispatch<SetStateAction<RegistryItem[]>>;
  activeEntry: Entry | null;
  notebook: Pick<
    NotebookWorkspaceController,
    "openNotebookEntryById" | "handleCreateNewEntry" | "refreshNotebookUsersAndFolders"
  >;
  templateWorkspace: Pick<TemplateWorkspaceController, "openNewTemplate">;
  onCreateSequenceDraft: () => void;
  onStatusChange: (status: string | null) => void;
};

export function useAppActions({
  view,
  setView,
  setMobileNavOpen,
  setRegistryCreateOpen,
  setRegistryImportModalOpen,
  setUser,
  setAuthStatus,
  setSignupRequestCreateStatus,
  setSignupRequestsStatus,
  setApiKeyStatus,
  setPasswordResetTestStatus,
  setLatestApiKey,
  refreshRegistry,
  refreshUniverseRegistry,
  refreshLinkableRegistry,
  refreshSignupRequestsForAdmin,
  refreshUsers,
  entries,
  registry,
  setRegistry,
  activeEntry,
  notebook,
  templateWorkspace,
  onCreateSequenceDraft,
  onStatusChange
}: UseAppActionsOptions) {
  const handleOpenNotebookEntryFromRegistry = useCallback(
    async (entryId: number) => {
      if (!Number.isFinite(entryId)) return;
      setView("notebook");
      setMobileNavOpen(false);
      await notebook.openNotebookEntryById(entryId);
    },
    [notebook, setMobileNavOpen, setView]
  );

  const handleNew = useCallback(() => {
    if (view === "registry") {
      setRegistryCreateOpen(true);
      return;
    }
    if (view === "sequence") {
      onCreateSequenceDraft();
      return;
    }
    if (view === "templates") {
      templateWorkspace.openNewTemplate();
      return;
    }
    notebook.handleCreateNewEntry();
  }, [notebook, onCreateSequenceDraft, setRegistryCreateOpen, templateWorkspace, view]);

  const handleRegistryAttachment = useCallback(
    async (itemId: number, file: File, attachmentId?: number | null) => {
      const existingFiles = await fetchRegistryAttachments(itemId);
      const existingSequenceAttachments = existingFiles.filter((attachment) => {
        const fileName = attachment.fileName.trim().toLowerCase();
        return (
          fileName.endsWith(".dna") ||
          fileName.endsWith(".gb") ||
          fileName.endsWith(".gbk") ||
          fileName.endsWith(".genbank") ||
          fileName.endsWith(".ape")
        );
      });

      const targetAttachmentId = attachmentId ?? existingSequenceAttachments[0]?.id ?? null;
      const upload = targetAttachmentId
        ? await replaceRegistryAttachment(itemId, targetAttachmentId, file).catch(async (error) => {
            if (!(error instanceof Error) || !/404|Attachment not found/i.test(error.message)) {
              throw error;
            }
            return uploadRegistryAttachment(itemId, file);
          })
        : await uploadRegistryAttachment(itemId, file);

      const targetId = upload.id;
      const attachmentsToDelete = existingSequenceAttachments.filter((attachment) =>
        attachment.id !== targetId && (targetAttachmentId == null || attachment.id !== targetAttachmentId || targetAttachmentId !== targetId)
      );
      if (targetAttachmentId != null && targetAttachmentId !== targetId) {
        attachmentsToDelete.push({ id: targetAttachmentId } as typeof existingSequenceAttachments[number]);
      }
      await Promise.all(
        Array.from(new Map(attachmentsToDelete.map((attachment) => [attachment.id, attachment])).values()).map((attachment) =>
          deleteRegistryAttachment(itemId, attachment.id).catch(() => null)
        )
      );

      const [files, refreshedItem] = await Promise.all([fetchRegistryAttachments(itemId), fetchRegistryItem(itemId)]);
      setRegistry((prev) => prev.map((item) => (item.id === itemId ? refreshedItem : item)));
      return { attachments: files, registryItem: refreshedItem, upload };
    },
    [setRegistry]
  );

  const handleLogin = useCallback(
    async (email: string, password: string) => {
      setAuthStatus(null);
      try {
        const result = await login(email, password);
        setAuthToken(result.token);
        setUser(result.user);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Login failed.";
        if (/Failed to fetch|NetworkError|Load failed|Request failed: 5\d\d/i.test(message)) {
          setAuthStatus(`Cannot reach API (${getApiBaseUrl()}). Check that the server is running.`);
          return;
        }
        if (message.includes("Invalid credentials")) {
          setAuthStatus("Invalid email or password.");
          return;
        }
        setAuthStatus(`Login failed: ${message}`);
      }
    },
    [setAuthStatus, setUser]
  );

  const handleForgotPassword = useCallback(
    async (email: string) => {
      setAuthStatus(null);
      const normalizedEmail = email.trim();
      if (!normalizedEmail) {
        setAuthStatus("Enter your email address, then click Forgot password.");
        return;
      }
      try {
        const result = await forgotPassword(normalizedEmail);
        setAuthStatus(result.message ?? "If an account exists for that email, a temporary password has been sent.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Password reset request failed.";
        if (/Failed to fetch|NetworkError|Load failed|Request failed: 5\d\d/i.test(message)) {
          setAuthStatus(`Cannot reach API (${getApiBaseUrl()}). Check that the server is running.`);
          return;
        }
        setAuthStatus(message);
      }
    },
    [setAuthStatus]
  );

  const handleLogout = useCallback(() => {
    setAuthToken(null);
    setUser(null);
  }, [setUser]);

  const handleRequestSignupFromLogin = useCallback(
    async (payload: { email: string; name: string; initials: string; roles?: UserRoleTag[] }) => {
      setAuthStatus(null);
      try {
        const result = await createSignupRequest(payload);
        setAuthStatus(result.message ?? "Signup request submitted. An administrator will review it.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Signup request failed.";
        if (/Failed to fetch|NetworkError|Load failed|Request failed: 5\d\d/i.test(message)) {
          setAuthStatus(`Cannot reach API (${getApiBaseUrl()}). Check that the server is running.`);
          return;
        }
        setAuthStatus(message);
      }
    },
    [setAuthStatus]
  );

  const handleCreateSignupRequest = useCallback(
    async (payload: { email: string; name: string; initials: string; roles?: UserRoleTag[] }) => {
      setSignupRequestCreateStatus(null);
      try {
        const result = await createSignupRequest(payload);
        await refreshSignupRequestsForAdmin();
        setSignupRequestCreateStatus(result.message ?? "Signup request submitted.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to submit signup request.";
        setSignupRequestCreateStatus(message);
      }
    },
    [refreshSignupRequestsForAdmin, setSignupRequestCreateStatus]
  );

  const handleApproveSignupRequest = useCallback(
    async (requestId: number) => {
      setSignupRequestsStatus(null);
      try {
        const result = await approveSignupRequest(requestId);
        await Promise.all([refreshSignupRequestsForAdmin(), notebook.refreshNotebookUsersAndFolders(), refreshUsers()]);
        setSignupRequestsStatus(result.warning ?? "Signup request approved. Credentials email sent.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to approve signup request.";
        setSignupRequestsStatus(message);
      }
    },
    [notebook, refreshSignupRequestsForAdmin, refreshUsers, setSignupRequestsStatus]
  );

  const handleDenySignupRequest = useCallback(
    async (requestId: number, payload: { decisionNote?: string }) => {
      setSignupRequestsStatus(null);
      try {
        const result = await denySignupRequest(requestId, payload);
        await refreshSignupRequestsForAdmin();
        setSignupRequestsStatus(result.warning ?? "Signup request denied and user notified.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to deny signup request.";
        setSignupRequestsStatus(message);
      }
    },
    [refreshSignupRequestsForAdmin, setSignupRequestsStatus]
  );

  const handleCreateApiKey = useCallback(
    async (payload: { name: string; userEmail: string; scopes: string[] }) => {
      setApiKeyStatus(null);
      setLatestApiKey(null);
      try {
        const result = await createApiKey(payload);
        setLatestApiKey(result.token);
        setApiKeyStatus("API key created. Copy it now; it won't be shown again.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "API key creation failed.";
        setApiKeyStatus(message);
      }
    },
    [setApiKeyStatus, setLatestApiKey]
  );

  const handleSendPasswordResetTestEmail = useCallback(
    async (payload: { email?: string }) => {
      setPasswordResetTestStatus(null);
      try {
        const result = await sendPasswordResetTestEmail(payload);
        setPasswordResetTestStatus(result.message ?? "Test email sent.");
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to send password reset test email.";
        setPasswordResetTestStatus(message);
      }
    },
    [setPasswordResetTestStatus]
  );

  const handleChangePassword = useCallback(async (payload: { currentPassword: string; newPassword: string }) => {
    await changePassword(payload);
  }, []);

  const handleUpdateUserRoles = useCallback(
    async (userId: number, roles: UserRoleTag[]) => {
      const result = await updateUserRoles(userId, { roles });
      await Promise.all([refreshUsers(), notebook.refreshNotebookUsersAndFolders()]);
      return result.user;
    },
    [notebook, refreshUsers]
  );

  const handleDeleteUser = useCallback(
    async (userId: number) => {
      await deleteUser(userId);
      await Promise.all([refreshUsers(), refreshSignupRequestsForAdmin(), notebook.refreshNotebookUsersAndFolders()]);
    },
    [notebook, refreshSignupRequestsForAdmin, refreshUsers]
  );

  const refreshRegistryState = useCallback(async () => {
    await Promise.all([refreshRegistry(), refreshUniverseRegistry(), refreshLinkableRegistry()]);
  }, [refreshLinkableRegistry, refreshRegistry, refreshUniverseRegistry]);

  const handleRegistryCreate = useCallback(
    async (item: Omit<RegistryItem, "id" | "createdAt">) => {
      const result = await createRegistryItem(item);
      await refreshRegistryState();
      return result;
    },
    [refreshRegistryState]
  );

  const handleRegistryUpdate = useCallback(
    async (id: number, item: Omit<RegistryItem, "id" | "createdAt">) => {
      const result = await updateRegistryItem(id, item);
      await refreshRegistryState();
      return result;
    },
    [refreshRegistryState]
  );

  const handleRegistryImported = useCallback(
    async (result: {
      createdCount: number;
      failedCount: number;
      items: Array<{ id: number; name: string; kind: string }>;
    }) => {
      await refreshRegistryState();
      setRegistryImportModalOpen(false);
      if (result.createdCount > 0 && result.failedCount > 0) {
        onStatusChange(`Imported ${result.createdCount} registry rows. ${result.failedCount} failed.`);
        return;
      }
      if (result.createdCount > 0) {
        onStatusChange(`Imported ${result.createdCount} registry row${result.createdCount === 1 ? "" : "s"}.`);
        return;
      }
      onStatusChange("No registry rows were imported.");
    },
    [onStatusChange, refreshRegistryState, setRegistryImportModalOpen]
  );

  const handleUniverseMetadataSave = useCallback(
    async (registryId: number, metadata: Record<string, unknown>) => {
      const target = registry.find((item) => item.id === registryId) ?? (await fetchRegistryItem(registryId));
      await handleRegistryUpdate(registryId, {
        name: target.name,
        kind: target.kind,
        description: target.description ?? null,
        isPublic: target.isPublic,
        metadata
      });
    },
    [handleRegistryUpdate, registry]
  );

  const handleRegistryDelete = useCallback(
    async (id: number) => {
      const result = await deleteRegistryItem(id);
      await refreshRegistryState();
      return result;
    },
    [refreshRegistryState]
  );

  const handleRegistryFromWidget = useCallback(
    async (widget: Widget) => {
      if (!activeEntry) {
        throw new Error("No active entry selected.");
      }
      const result = await createRegistryFromWidget(activeEntry.id, widget.id);
      await refreshRegistryState();
      return { registryId: result.registryItem.id, widget: result.widget };
    },
    [activeEntry, refreshRegistryState]
  );

  const handleExportRegistryCsv = useCallback(async () => {
    try {
      const blob = await exportRegistryCsv();
      downloadBlob(blob, "labbook-registry.csv");
    } catch {
      onStatusChange("Export failed.");
    }
  }, [onStatusChange]);

  const handleGenerateWeeklySummary = useCallback(() => {
    const { content, filename } = buildWeeklySummaryMarkdown(entries, registry);
    downloadBlob(new Blob([content], { type: "text/markdown;charset=utf-8" }), filename);
    onStatusChange("Weekly summary exported.");
  }, [entries, onStatusChange, registry]);

  const handleGenerateEntryHandoff = useCallback(
    async (entryIds: number[]) => {
      const uniqueEntryIds = Array.from(new Set(entryIds.filter((id) => Number.isFinite(id) && id > 0)));
      if (uniqueEntryIds.length === 0) {
        onStatusChange("Select at least one entry to generate a handoff note.");
        return;
      }

      try {
        onStatusChange("Generating entry handoff...");
        const bundles = await Promise.all(
          uniqueEntryIds.map(async (entryId) => {
            const [entry, entryAttachments] = await Promise.all([
              fetchEntry(entryId),
              fetchEntryAttachments(entryId).catch(() => [] as Attachment[])
            ]);
            return {
              entry: {
                ...entry,
                contentHtml: htmlToPlainText(entry.contentHtml || "")
              },
              attachments: entryAttachments.map((file) => file.fileName)
            } satisfies EntryHandoffBundle;
          })
        );

        const prompt = buildEntryHandoffPrompt(
          bundles.map((bundle) => ({
            ...bundle,
            entry: {
              ...bundle.entry,
              contentHtml: bundle.entry.contentHtml || ""
            }
          }))
        );
        const response = await sendChat([{ role: "user", content: prompt }]);
        const { content, filename } = buildEntryHandoffMarkdown(bundles, response.message);
        downloadBlob(new Blob([content], { type: "text/markdown;charset=utf-8" }), filename);
        onStatusChange(`Handoff note exported for ${bundles.length} entr${bundles.length === 1 ? "y" : "ies"}.`);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Failed to generate handoff note.";
        onStatusChange(message);
      }
    },
    [onStatusChange]
  );

  return {
    handleOpenNotebookEntryFromRegistry,
    handleNew,
    handleRegistryAttachment,
    handleLogin,
    handleForgotPassword,
    handleLogout,
    handleRequestSignupFromLogin,
    handleCreateSignupRequest,
    handleApproveSignupRequest,
    handleDenySignupRequest,
    handleCreateApiKey,
    handleSendPasswordResetTestEmail,
    handleChangePassword,
    handleUpdateUserRoles,
    handleDeleteUser,
    handleRegistryCreate,
    handleRegistryUpdate,
    handleRegistryImported,
    handleUniverseMetadataSave,
    handleRegistryDelete,
    handleRegistryFromWidget,
    handleExportRegistryCsv,
    handleGenerateWeeklySummary,
    handleGenerateEntryHandoff
  };
}
