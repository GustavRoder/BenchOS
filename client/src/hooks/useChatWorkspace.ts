import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type Dispatch,
  type RefObject,
  type SetStateAction
} from "react";

import {
  clearChatHistory,
  createChatConversation,
  createAgentDirectory,
  deleteChatConversation,
  deleteAgentPath,
  fetchChatConversations,
  fetchChatHistory,
  fetchEntry,
  fetchEntryAttachments,
  fetchRegistryItem,
  listAgentFiles,
  provisionAgent,
  readAgentFile,
  sendChatStream,
  updateChatConversation,
  type AgentSandboxFileEntry,
  type ChatConversationSummary,
  type ChatMessage,
  type ChatMessageActionUi,
  type ChatMessageArtifactUi
} from "../api";
import type { DashboardView } from "../components/DashboardNav";
import {
  appendAssistantStreamDelta,
  CHAT_FILE_INPUT_ACCEPT,
  CHAT_FILE_MAX_BYTES,
  CHAT_PENDING_ARIA_LABEL,
  CHAT_PENDING_SPINNER_NAME,
  CHAT_SANDBOX_UPLOAD_DIR_NAME,
  createPendingAssistantMessage,
  DEFAULT_CHAT_MESSAGES,
  decideChatAttachmentMirroring,
  finalizeAssistantStreamMessage,
  formatFileBytes,
  getChatAttachmentPreviewType,
  getParentSandboxPath,
  isBinaryDnaChatFileName,
  isPendingAssistantMessage,
  resolveChatPendingSpinnerName,
  isSupportedChatAttachmentFile,
  joinSandboxPath,
  parseChatUploadIntent,
  revokeChatAttachmentPreview,
  type ChatAttachment,
  type ChatContextState,
  type ChatRegistrySelection,
  type ChatUploadIntent
} from "../features/chat/chatWorkspace";
import type { Attachment, RegistryItem, User } from "../types";
import type { BrailleSpinnerName } from "unicode-animations";

type UseChatWorkspaceOptions = {
  user: User | null;
  activeView: DashboardView;
  activeEntryId: number | null;
  uploadAgentFile: (path: string, file: File) => Promise<unknown>;
  uploadEntryAttachment: (entryId: number, file: File) => Promise<unknown>;
  uploadRegistryAttachment: (registryId: number, file: File) => Promise<unknown>;
  onEntryAttachmentsSync: (attachments: Attachment[]) => void;
  onRegistryItemSync: (item: RegistryItem) => void;
};

export type GlobalChatboxMode = "closed" | "minimized" | "open";

export type ChatWorkspaceController = {
  chatInput: string;
  setChatInput: Dispatch<SetStateAction<string>>;
  chatMessages: ChatMessage[];
  chatConversations: ChatConversationSummary[];
  activeChatConversationId: number | null;
  activeChatConversation: ChatConversationSummary | null;
  chatConversationsLoading: boolean;
  chatMessagesContainerRef: RefObject<HTMLDivElement | null>;
  globalChatMessagesContainerRef: RefObject<HTMLDivElement | null>;
  chatBusy: boolean;
  chatHistoryLoading: boolean;
  chatHistoryClearing: boolean;
  chatError: string | null;
  chatDropActive: boolean;
  setChatDropActive: Dispatch<SetStateAction<boolean>>;
  chatAttachments: ChatAttachment[];
  chatAttachmentStatus: string | null;
  chatAttachmentInputRef: RefObject<HTMLInputElement | null>;
  chatFileBrowserPath: string;
  chatFileEntries: AgentSandboxFileEntry[];
  chatFileBrowserLoading: boolean;
  chatFileBrowserError: string | null;
  chatFileDropActive: boolean;
  setChatFileDropActive: Dispatch<SetStateAction<boolean>>;
  chatFileUploadBusy: boolean;
  chatFileUploadStatus: string | null;
  chatSandboxUploadInputRef: RefObject<HTMLInputElement | null>;
  chatSandboxCollapsed: boolean;
  setChatSandboxCollapsed: Dispatch<SetStateAction<boolean>>;
  chatSelectedSandboxFilePath: string | null;
  chatSelectedSandboxFileContent: string;
  chatSelectedSandboxFileLoading: boolean;
  chatNewFolderName: string;
  setChatNewFolderName: Dispatch<SetStateAction<string>>;
  chatRegistrySelection: ChatRegistrySelection | null;
  setChatRegistrySelection: Dispatch<SetStateAction<ChatRegistrySelection | null>>;
  chatContext: ChatContextState;
  chatContextDetailsOpen: boolean;
  setChatContextDetailsOpen: Dispatch<SetStateAction<boolean>>;
  chatContextStats: {
    budgetChars: number;
    usedChars: number;
    remainingChars: number;
    remainingPercent: number;
  };
  chatPendingSpinnerName: BrailleSpinnerName;
  setChatPendingSpinnerName: Dispatch<SetStateAction<BrailleSpinnerName>>;
  globalChatboxMode: GlobalChatboxMode;
  globalChatUnreadCount: number;
  handleGlobalChatboxModeChange: (mode: GlobalChatboxMode) => void;
  handleChatDropFiles: (files: FileList | File[]) => Promise<void>;
  handleRemoveChatAttachment: (attachmentId: string) => void;
  handleChatAttachmentInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  handleChatBrowserDropFiles: (files: FileList | File[]) => Promise<void>;
  handleChatSandboxUploadInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
  loadChatFileBrowser: (pathValue: string) => Promise<void>;
  handleChatFileEntryOpen: (entry: AgentSandboxFileEntry) => Promise<void>;
  handleChatCreateFolder: () => Promise<void>;
  handleChatDeleteSelectedFile: () => Promise<void>;
  handleSelectChatConversation: (conversationId: number) => void;
  handleCreateChatConversation: () => Promise<void>;
  handleStartNewChatTask: (message: string) => Promise<void>;
  handleRenameChatConversation: (conversationId: number, title: string) => Promise<boolean>;
  handleDeleteChatConversation: (conversationId: number) => Promise<boolean>;
  handleChatSend: () => void;
  handleStopChat: () => void;
  handleChatAction: (action: ChatMessageActionUi) => void;
  handleOpenChatArtifact: (artifact: ChatMessageArtifactUi) => Promise<void>;
  handleClearChatHistory: () => Promise<void>;
};

export function useChatWorkspace(options: UseChatWorkspaceOptions): ChatWorkspaceController {
  const {
    user,
    activeView,
    activeEntryId,
    uploadAgentFile,
    uploadEntryAttachment,
    uploadRegistryAttachment,
    onEntryAttachmentsSync,
    onRegistryItemSync
  } = options;

  const [chatInput, setChatInput] = useState("");
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(DEFAULT_CHAT_MESSAGES);
  const [chatConversations, setChatConversations] = useState<ChatConversationSummary[]>([]);
  const [activeChatConversationId, setActiveChatConversationId] = useState<number | null>(null);
  const [chatConversationsLoading, setChatConversationsLoading] = useState(false);
  const chatMessagesRef = useRef<ChatMessage[]>(chatMessages);
  const chatMessagesContainerRef = useRef<HTMLDivElement | null>(null);
  const globalChatMessagesContainerRef = useRef<HTMLDivElement | null>(null);
  const chatAbortControllerRef = useRef<AbortController | null>(null);
  const [chatBusy, setChatBusy] = useState(false);
  const [chatHistoryLoading, setChatHistoryLoading] = useState(false);
  const [chatHistoryClearing, setChatHistoryClearing] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [chatDropActive, setChatDropActive] = useState(false);
  const [chatAttachments, setChatAttachments] = useState<ChatAttachment[]>([]);
  const chatAttachmentsRef = useRef<ChatAttachment[]>(chatAttachments);
  const [chatAttachmentStatus, setChatAttachmentStatus] = useState<string | null>(null);
  const chatAttachmentInputRef = useRef<HTMLInputElement | null>(null);
  const [chatFileBrowserPath, setChatFileBrowserPath] = useState(".");
  const [chatFileEntries, setChatFileEntries] = useState<AgentSandboxFileEntry[]>([]);
  const [chatFileBrowserLoading, setChatFileBrowserLoading] = useState(false);
  const [chatFileBrowserError, setChatFileBrowserError] = useState<string | null>(null);
  const [chatFileDropActive, setChatFileDropActive] = useState(false);
  const [chatFileUploadBusy, setChatFileUploadBusy] = useState(false);
  const [chatFileUploadStatus, setChatFileUploadStatus] = useState<string | null>(null);
  const chatSandboxUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [chatSandboxCollapsed, setChatSandboxCollapsed] = useState(
    () => localStorage.getItem("labbook.chatSandboxCollapsed") === "true"
  );
  const [chatSelectedSandboxFilePath, setChatSelectedSandboxFilePath] = useState<string | null>(null);
  const [chatSelectedSandboxFileContent, setChatSelectedSandboxFileContent] = useState("");
  const [chatSelectedSandboxFileLoading, setChatSelectedSandboxFileLoading] = useState(false);
  const [chatNewFolderName, setChatNewFolderName] = useState("");
  const [chatRegistrySelection, setChatRegistrySelection] = useState<ChatRegistrySelection | null>(null);
  const [chatContext, setChatContext] = useState<ChatContextState>({
    tracker: null,
    workspacePath: ".",
    selectedFilePath: null,
    lastUploadSummary: null,
    pendingAttachmentNames: []
  });
  const [chatContextDetailsOpen, setChatContextDetailsOpen] = useState(false);
  const chatProvisionedForUserRef = useRef<number | null>(null);
  const chatPendingSpinnerStorageKey = useMemo(
    () => `labbook.chatPendingSpinner:${user?.id ?? "anon"}`,
    [user?.id]
  );
  const [chatPendingSpinnerName, setChatPendingSpinnerName] = useState<BrailleSpinnerName>(
    () =>
      typeof window !== "undefined"
        ? resolveChatPendingSpinnerName(localStorage.getItem(`labbook.chatPendingSpinner:${user?.id ?? "anon"}`))
        : CHAT_PENDING_SPINNER_NAME
  );
  const [globalChatboxMode, setGlobalChatboxMode] = useState<GlobalChatboxMode>(() => {
    const stored = localStorage.getItem("labbook.globalChatboxMode");
    return stored === "open" || stored === "minimized" ? stored : "closed";
  });
  const [globalChatUnreadCount, setGlobalChatUnreadCount] = useState(0);
  const lastSeenChatMessageCountRef = useRef(chatMessages.length);
  const skipInitialHistoryLoadConversationIdRef = useRef<number | null>(null);
  const chatConversationStorageKey = useMemo(
    () => `labbook.activeChatConversation:${user?.id ?? "anon"}`,
    [user?.id]
  );
  const activeChatConversation = useMemo(
    () => chatConversations.find((conversation) => conversation.id === activeChatConversationId) ?? null,
    [activeChatConversationId, chatConversations]
  );

  useEffect(() => {
    localStorage.setItem("labbook.chatSandboxCollapsed", String(chatSandboxCollapsed));
  }, [chatSandboxCollapsed]);

  useEffect(() => {
    localStorage.setItem("labbook.globalChatboxMode", globalChatboxMode);
  }, [globalChatboxMode]);

  useEffect(() => {
    setChatPendingSpinnerName(resolveChatPendingSpinnerName(localStorage.getItem(chatPendingSpinnerStorageKey)));
  }, [chatPendingSpinnerStorageKey]);

  useEffect(() => {
    localStorage.setItem(chatPendingSpinnerStorageKey, chatPendingSpinnerName);
  }, [chatPendingSpinnerName, chatPendingSpinnerStorageKey]);

  useEffect(() => {
    setChatMessages((prev) => {
      let changed = false;
      const next = prev.map((message) => {
        if (!isPendingAssistantMessage(message)) return message;
        if (message.ui?.pending?.spinnerName === chatPendingSpinnerName) return message;
        changed = true;
        return {
          ...message,
          ui: {
            ...(message.ui ?? {}),
            pending: {
              spinnerName: chatPendingSpinnerName,
              ariaLabel: message.ui?.pending?.ariaLabel ?? CHAT_PENDING_ARIA_LABEL
            }
          }
        };
      });
      return changed ? next : prev;
    });
  }, [chatPendingSpinnerName]);

  useEffect(() => {
    if (chatSandboxCollapsed) {
      setChatContextDetailsOpen(false);
    }
  }, [chatSandboxCollapsed]);

  useEffect(() => {
    chatMessagesRef.current = chatMessages;
  }, [chatMessages]);

  useEffect(() => {
    const previousCount = lastSeenChatMessageCountRef.current;
    if (chatMessages.length > previousCount) {
      const newMessages = chatMessages.slice(previousCount);
      const hasNewAssistantMessage = newMessages.some((message) => message.role === "assistant");
      if (hasNewAssistantMessage && activeView !== "chat" && globalChatboxMode !== "open" && !chatHistoryLoading) {
        setGlobalChatUnreadCount((count) => count + newMessages.filter((message) => message.role === "assistant").length);
      }
    }
    lastSeenChatMessageCountRef.current = chatMessages.length;
  }, [activeView, chatHistoryLoading, chatMessages, globalChatboxMode]);

  useEffect(() => {
    if (activeView === "chat" || globalChatboxMode === "open") {
      setGlobalChatUnreadCount(0);
    }
  }, [activeView, globalChatboxMode]);

  const loadChatConversations = useCallback(
    async (preferredConversationId?: number | null) => {
      if (!user) return [] as ChatConversationSummary[];
      setChatConversationsLoading(true);
      try {
        const result = await fetchChatConversations();
        const conversations = Array.isArray(result.conversations) ? result.conversations : [];
        setChatConversations(conversations);
        const storedConversationId = Number.parseInt(localStorage.getItem(chatConversationStorageKey) ?? "", 10);
        const preferredIds = [preferredConversationId, storedConversationId];
        const nextActiveConversationId =
          preferredIds.find(
            (candidate): candidate is number =>
              Number.isInteger(candidate) && conversations.some((conversation) => conversation.id === candidate)
          ) ?? conversations[0]?.id ?? null;
        setActiveChatConversationId(nextActiveConversationId);
        if (nextActiveConversationId) {
          localStorage.setItem(chatConversationStorageKey, String(nextActiveConversationId));
        } else {
          localStorage.removeItem(chatConversationStorageKey);
        }
        return conversations;
      } finally {
        setChatConversationsLoading(false);
      }
    },
    [chatConversationStorageKey, user]
  );

  useEffect(() => {
    chatAttachmentsRef.current = chatAttachments;
  }, [chatAttachments]);

  useEffect(
    () => () => {
      chatAttachmentsRef.current.forEach((attachment) => {
        revokeChatAttachmentPreview(attachment);
      });
    },
    []
  );

  useEffect(() => {
    if (activeView !== "chat") return;
    const container = chatMessagesContainerRef.current;
    if (!container) return;
    const frame = window.requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeView, chatMessages, chatBusy, chatHistoryLoading]);

  useEffect(() => {
    if (activeView === "chat" || globalChatboxMode !== "open") return;
    const container = globalChatMessagesContainerRef.current;
    if (!container) return;
    const frame = window.requestAnimationFrame(() => {
      container.scrollTop = container.scrollHeight;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeView, globalChatboxMode, chatMessages, chatBusy, chatHistoryLoading]);

  useEffect(() => {
    if (!user) {
      setChatMessages(DEFAULT_CHAT_MESSAGES);
      lastSeenChatMessageCountRef.current = DEFAULT_CHAT_MESSAGES.length;
      setChatConversations([]);
      setActiveChatConversationId(null);
      setChatConversationsLoading(false);
      setChatError(null);
      setChatBusy(false);
      setChatHistoryLoading(false);
      setChatHistoryClearing(false);
      setGlobalChatUnreadCount(0);
      setChatAttachments((prev) => {
        prev.forEach((attachment) => {
          revokeChatAttachmentPreview(attachment);
        });
        return [];
      });
      setChatAttachmentStatus(null);
      setChatFileEntries([]);
      setChatFileBrowserPath(".");
      setChatFileBrowserError(null);
      setChatSelectedSandboxFilePath(null);
      setChatSelectedSandboxFileContent("");
      setChatContext({
        tracker: null,
        workspacePath: ".",
        selectedFilePath: null,
        lastUploadSummary: null,
        pendingAttachmentNames: []
      });
      setChatContextDetailsOpen(false);
      localStorage.removeItem(chatConversationStorageKey);
      return;
    }
    let canceled = false;
    setChatMessages(DEFAULT_CHAT_MESSAGES);
    lastSeenChatMessageCountRef.current = DEFAULT_CHAT_MESSAGES.length;
    setChatError(null);
    setChatBusy(false);
    setChatHistoryLoading(false);
    setGlobalChatUnreadCount(0);
    loadChatConversations()
      .catch((error) => {
        if (canceled) return;
        const message = error instanceof Error ? error.message : "Unable to load chat conversations.";
        setChatError(message);
      });
    return () => {
      canceled = true;
    };
  }, [chatConversationStorageKey, loadChatConversations, user]);

  useEffect(() => {
    if (!user || !activeChatConversationId) return;
    if (skipInitialHistoryLoadConversationIdRef.current === activeChatConversationId) {
      return;
    }
    let canceled = false;
    setChatMessages(DEFAULT_CHAT_MESSAGES);
    lastSeenChatMessageCountRef.current = DEFAULT_CHAT_MESSAGES.length;
    setChatError(null);
    setChatHistoryLoading(true);
    setGlobalChatUnreadCount(0);
    setChatContext((prev) => ({
      ...prev,
      tracker: null,
      pendingAttachmentNames: []
    }));
    setChatAttachments((prev) => {
      prev.forEach((attachment) => {
        revokeChatAttachmentPreview(attachment);
      });
      return [];
    });
    setChatAttachmentStatus(null);
    fetchChatHistory(200, activeChatConversationId)
      .then((result) => {
        if (canceled) return;
        setChatMessages(result.messages.length > 0 ? result.messages : DEFAULT_CHAT_MESSAGES);
        lastSeenChatMessageCountRef.current = result.messages.length > 0 ? result.messages.length : DEFAULT_CHAT_MESSAGES.length;
        const resolvedConversationId = result.conversationId ?? activeChatConversationId;
        localStorage.setItem(chatConversationStorageKey, String(resolvedConversationId));
      })
      .catch((error) => {
        if (canceled) return;
        const message = error instanceof Error ? error.message : "Unable to load chat history.";
        setChatError(message);
      })
      .finally(() => {
        if (canceled) return;
        setChatHistoryLoading(false);
      });
    return () => {
      canceled = true;
    };
  }, [activeChatConversationId, chatConversationStorageKey, user]);

  useEffect(() => {
    if (activeView !== "chat") {
      setChatContextDetailsOpen(false);
    }
  }, [activeView]);

  useEffect(() => {
    setChatContext((prev) => ({
      ...prev,
      pendingAttachmentNames: chatAttachments.map((item) => item.name),
      selectedFilePath: chatSelectedSandboxFilePath
    }));
  }, [chatAttachments, chatSelectedSandboxFilePath]);

  const loadChatFileBrowser = useCallback(
    async (pathValue: string) => {
      if (!user) return;
      setChatFileBrowserLoading(true);
      setChatFileBrowserError(null);
      try {
        const listing = await listAgentFiles(pathValue);
        setChatFileBrowserPath(listing.path || ".");
        setChatFileEntries(listing.entries);
        setChatContext((prev) => ({ ...prev, workspacePath: listing.path || "." }));
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to load workspace files.";
        setChatFileBrowserError(message);
      } finally {
        setChatFileBrowserLoading(false);
      }
    },
    [user]
  );

  const openChatSandboxFile = useCallback(async (pathValue: string) => {
    setChatSelectedSandboxFileLoading(true);
    setChatFileBrowserError(null);
    try {
      const result = await readAgentFile(pathValue);
      setChatSelectedSandboxFilePath(result.path);
      setChatSelectedSandboxFileContent(result.content);
      setChatContext((prev) => ({ ...prev, selectedFilePath: result.path }));
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to open file.";
      setChatFileBrowserError(message);
    } finally {
      setChatSelectedSandboxFileLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!user || (activeView !== "chat" && globalChatboxMode !== "open")) return;
    let canceled = false;
    const bootstrapWorkspace = async () => {
      if (chatProvisionedForUserRef.current !== user.id) {
        try {
          await provisionAgent();
        } catch {
          // ignore provision errors here; file listing will surface actionable errors
        }
        chatProvisionedForUserRef.current = user.id;
      }
      if (canceled) return;
      if (activeView === "chat") {
        await loadChatFileBrowser(".");
      }
    };
    void bootstrapWorkspace();
    return () => {
      canceled = true;
    };
  }, [activeView, globalChatboxMode, loadChatFileBrowser, user]);

  const parseDroppedChatFiles = useCallback(async (files: FileList | File[]) => {
    const nextFiles = Array.from(files);
    const accepted: ChatAttachment[] = [];
    const rejected: string[] = [];
    for (const file of nextFiles) {
      if (file.size > CHAT_FILE_MAX_BYTES) {
        rejected.push(`${file.name} exceeds ${formatFileBytes(CHAT_FILE_MAX_BYTES)}`);
        continue;
      }
      if (!isSupportedChatAttachmentFile(file)) {
        rejected.push(`${file.name} is not a supported format for chat uploads`);
        continue;
      }
      const previewType = getChatAttachmentPreviewType(file);
      accepted.push({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
        name: file.name,
        sizeBytes: file.size,
        file,
        previewType,
        previewUrl: previewType === "image" ? URL.createObjectURL(file) : null
      });
    }
    return { accepted, rejected };
  }, []);

  const uploadFilesToChatWorkspace = useCallback(
    async (
      attachments: ChatAttachment[],
      uploadOptions?: {
        notebookEntryId?: number | null;
        registrySelection?: ChatRegistrySelection | null;
        intent?: ChatUploadIntent;
      }
    ) => {
      try {
        await createAgentDirectory(CHAT_SANDBOX_UPLOAD_DIR_NAME);
      } catch (error) {
        const message = error instanceof Error ? error.message : "";
        if (!/exist|already/i.test(message)) {
          throw error;
        }
      }
      const uploadedPaths: string[] = [];
      let notebookMirrorCount = 0;
      let registryMirrorCount = 0;
      const intent = uploadOptions?.intent ?? parseChatUploadIntent("");
      const notebookEntryId = uploadOptions?.notebookEntryId ?? null;
      const registrySelection = uploadOptions?.registrySelection ?? null;
      for (const attachment of attachments) {
        const sanitizedName = attachment.name.replace(/[^a-zA-Z0-9._-]/g, "_");
        const targetPath = joinSandboxPath(CHAT_SANDBOX_UPLOAD_DIR_NAME, sanitizedName);
        await uploadAgentFile(targetPath, attachment.file);
        uploadedPaths.push(targetPath);
        const mirrors = decideChatAttachmentMirroring(attachment.file, {
          intent,
          notebookEntryId,
          registrySelection
        });
        if (mirrors.mirrorNotebook && notebookEntryId) {
          await uploadEntryAttachment(notebookEntryId, attachment.file);
          notebookMirrorCount += 1;
        }
        if (mirrors.mirrorRegistry && registrySelection?.id) {
          await uploadRegistryAttachment(registrySelection.id, attachment.file);
          registryMirrorCount += 1;
        }
      }
      return { uploadedPaths, notebookMirrorCount, registryMirrorCount };
    },
    [uploadAgentFile, uploadEntryAttachment, uploadRegistryAttachment]
  );

  const runChat = useCallback(
    async (message: string, conversationIdOverride?: number | null) => {
      const trimmed = message.trim();
      if ((!trimmed && chatAttachments.length === 0) || chatBusy || chatHistoryLoading || chatHistoryClearing) return;
      const resolvedConversationId = conversationIdOverride ?? activeChatConversationId;
      if (!resolvedConversationId) {
        setChatError("Select or create a chat before sending a message.");
        return;
      }
      setChatError(null);
      setChatBusy(true);
      chatAbortControllerRef.current?.abort();
      const abortController = new AbortController();
      chatAbortControllerRef.current = abortController;
      const base = chatMessagesRef.current;
      const attachmentsToSend = [...chatAttachments];
      const attachmentNames = attachmentsToSend.map((item) => item.name);
      const uploadIntent = parseChatUploadIntent(trimmed);
      let notebookEntryId = uploadIntent.notebookIdHint ?? activeEntryId;
      let registrySelection = chatRegistrySelection;
      let uploadTargetWarning: string | null = null;

      if (uploadIntent.registryIdHint && uploadIntent.registryIdHint !== chatRegistrySelection?.id) {
        try {
          const hintedRegistry = await fetchRegistryItem(uploadIntent.registryIdHint);
          registrySelection = { id: hintedRegistry.id, name: hintedRegistry.name, kind: hintedRegistry.kind };
          setChatRegistrySelection(registrySelection);
        } catch {
          uploadTargetWarning = `Registry #${uploadIntent.registryIdHint} was requested but could not be resolved.`;
        }
      }

      if (uploadIntent.notebookIdHint && uploadIntent.notebookIdHint !== activeEntryId) {
        try {
          const hintedEntry = await fetchEntry(uploadIntent.notebookIdHint);
          notebookEntryId = hintedEntry.id;
        } catch {
          notebookEntryId = activeEntryId;
          uploadTargetWarning = [uploadTargetWarning, `Entry #${uploadIntent.notebookIdHint} was requested but could not be resolved.`]
            .filter(Boolean)
            .join(" ");
        }
      }

      let uploadedAttachmentPaths: string[] = [];
      let notebookMirrorCount = 0;
      let registryMirrorCount = 0;
      let uploadSummaryForMessage: string | null = null;
      if (attachmentsToSend.length > 0) {
        try {
          const uploadResult = await uploadFilesToChatWorkspace(attachmentsToSend, {
            notebookEntryId,
            registrySelection,
            intent: uploadIntent
          });
          uploadedAttachmentPaths = uploadResult.uploadedPaths;
          notebookMirrorCount = uploadResult.notebookMirrorCount;
          registryMirrorCount = uploadResult.registryMirrorCount;
          const statusParts = [
            `Uploaded ${uploadedAttachmentPaths.length} file${uploadedAttachmentPaths.length === 1 ? "" : "s"} to ${CHAT_SANDBOX_UPLOAD_DIR_NAME}`
          ];
          if (uploadTargetWarning) {
            statusParts.push(uploadTargetWarning);
          }
          if (notebookMirrorCount > 0 && notebookEntryId) {
            statusParts.push(`attached ${notebookMirrorCount} to notebook entry #${notebookEntryId}`);
            const latestAttachments = await fetchEntryAttachments(notebookEntryId);
            onEntryAttachmentsSync(latestAttachments);
          } else if ((uploadIntent.requestBoth || uploadIntent.requestNotebook || uploadIntent.notebookOnly) && !notebookEntryId) {
            statusParts.push("notebook mirror skipped (no notebook entry target)");
          }
          if (registryMirrorCount > 0 && registrySelection?.id) {
            statusParts.push(`attached ${registryMirrorCount} to registry #${registrySelection.id} (${registrySelection.name})`);
            try {
              const refreshedRegistryItem = await fetchRegistryItem(registrySelection.id);
              onRegistryItemSync(refreshedRegistryItem);
            } catch {
              // keep chat flow resilient if registry refresh is unavailable
            }
          } else if ((uploadIntent.requestBoth || uploadIntent.requestRegistry || uploadIntent.registryOnly) && !registrySelection?.id) {
            statusParts.push("registry mirror skipped (no registry target)");
          }
          uploadSummaryForMessage = statusParts.join("; ");
          setChatFileUploadStatus(uploadSummaryForMessage);
          await loadChatFileBrowser(chatFileBrowserPath);
        } catch (error) {
          const messageText = error instanceof Error ? error.message : "Failed to upload chat attachments.";
          setChatError(messageText);
          if (chatAbortControllerRef.current === abortController) {
            chatAbortControllerRef.current = null;
          }
          setChatBusy(false);
          return;
        }
      }

      const uploadedAttachmentDetails = uploadedAttachmentPaths.map((path, index) => ({
        path,
        name: attachmentNames[index] ?? path
      }));
      const binaryDnaAttachmentDetails = uploadedAttachmentDetails.filter(
        (item) => isBinaryDnaChatFileName(item.name) || isBinaryDnaChatFileName(item.path)
      );
      const readableAttachmentDetails = uploadedAttachmentDetails.filter(
        (item) => !binaryDnaAttachmentDetails.some((binaryItem) => binaryItem.path === item.path)
      );

      const promptParts = [trimmed];
      if (!trimmed && binaryDnaAttachmentDetails.length > 0 && readableAttachmentDetails.length === 0) {
        promptParts.push(
          "The user uploaded binary DNA/sequencing files. Confirm the upload and ask what analysis they want performed."
        );
      }
      if (readableAttachmentDetails.length > 0) {
        promptParts.push(
          "Context files uploaded to workspace. Read these before responding if relevant:",
          readableAttachmentDetails.map((item) => `- ${item.path}`).join("\n")
        );
      }
      if (binaryDnaAttachmentDetails.length > 0) {
        promptParts.push(
          "Binary DNA/sequencing files were uploaded to the workspace. Do not read these as raw text; acknowledge the upload and use appropriate metadata or conversion tools if available before analysis:",
          binaryDnaAttachmentDetails.map((item) => `- ${item.path}`).join("\n")
        );
      }
      const apiPrompt = promptParts.filter(Boolean).join("\n\n").trim();
      const userDisplay = [trimmed || "(File context only request)"];
      if (attachmentNames.length > 0) {
        userDisplay.push(`Attached files: ${attachmentNames.join(", ")}`);
      }
      if (uploadSummaryForMessage) {
        userDisplay.push(`Upload destinations: ${uploadSummaryForMessage}`);
      }
      const userMessage: ChatMessage = { role: "user", content: userDisplay.join("\n\n") };
      const nextMessages: ChatMessage[] = [...base, userMessage];
      const apiMessages: ChatMessage[] = [{ role: "user", content: apiPrompt }];
      setChatMessages(nextMessages);
      setChatInput("");
      setChatAttachments((prev) => {
        prev.forEach((attachment) => {
          revokeChatAttachmentPreview(attachment);
        });
        return [];
      });
      setChatAttachmentStatus(null);

      const placeholderMessage = createPendingAssistantMessage(chatPendingSpinnerName);
      setChatMessages((prev) => [...prev, placeholderMessage]);
      let streamed = false;
      try {
        const response = await sendChatStream(apiMessages, {
          conversationId: resolvedConversationId,
          signal: abortController.signal,
          onDelta: (delta) => {
            streamed = true;
            setChatMessages((prev) => {
              if (prev.length === 0) return [{ role: "assistant", content: delta }];
              const next = [...prev];
              const last = next[next.length - 1];
              if (last?.role !== "assistant") {
                next.push({ role: "assistant", content: delta });
                return next;
              }
              next[next.length - 1] = appendAssistantStreamDelta(last, delta);
              return next;
            });
          }
        });
        setChatMessages((prev) => {
          if (prev.length === 0) return [response.message];
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant") {
            next[next.length - 1] = finalizeAssistantStreamMessage(last, response.message);
            return next;
          }
          next.push(response.message);
          return next;
        });
        setChatContext((prev) => ({
          ...prev,
          tracker: response.contextTracker ?? prev.tracker,
          selectedFilePath: chatSelectedSandboxFilePath,
          workspacePath: chatFileBrowserPath,
          pendingAttachmentNames: [],
          lastUploadSummary:
            uploadedAttachmentPaths.length > 0
              ? `Uploaded ${uploadedAttachmentPaths.length} file${uploadedAttachmentPaths.length === 1 ? "" : "s"} to ${CHAT_SANDBOX_UPLOAD_DIR_NAME}${notebookMirrorCount > 0 ? `; notebook x${notebookMirrorCount}` : ""}${registryMirrorCount > 0 ? `; registry x${registryMirrorCount}` : ""}`
              : prev.lastUploadSummary
        }));
        try {
          await loadChatConversations(resolvedConversationId);
        } catch {
          // preserve current chat state even if sidebar refresh fails
        }
      } catch (error) {
        if (abortController.signal.aborted) {
          setChatMessages((prev) => {
            if (prev.length === 0) return [{ role: "assistant", content: "Stopped." }];
            const next = [...prev];
            const last = next[next.length - 1];
            if (last?.role === "assistant" && isPendingAssistantMessage(last)) {
              next[next.length - 1] = { role: "assistant", content: "Stopped." };
              return next;
            }
            if (last?.role === "assistant" && streamed && last.content.trim()) {
              next[next.length - 1] = { ...last, content: `${last.content.trimEnd()}\n\nStopped.` };
              return next;
            }
            next.push({ role: "assistant", content: "Stopped." });
            return next;
          });
          return;
        }
        const messageText = error instanceof Error ? error.message : "Chat request failed.";
        setChatError(messageText);
        const fallback: ChatMessage = { role: "assistant", content: `Sorry - ${messageText}` };
        setChatMessages((prev) => {
          if (prev.length === 0) return [fallback];
          const next = [...prev];
          const last = next[next.length - 1];
          if (last?.role === "assistant" && (isPendingAssistantMessage(last) || streamed)) {
            next[next.length - 1] = fallback;
            return next;
          }
          next.push(fallback);
          return next;
        });
      } finally {
        if (chatAbortControllerRef.current === abortController) {
          chatAbortControllerRef.current = null;
        }
        setChatBusy(false);
      }
    },
    [
      activeEntryId,
      activeChatConversationId,
      chatAttachments,
      chatBusy,
      chatFileBrowserPath,
      chatHistoryClearing,
      chatHistoryLoading,
      chatPendingSpinnerName,
      chatRegistrySelection,
      chatSelectedSandboxFilePath,
      loadChatConversations,
      loadChatFileBrowser,
      onEntryAttachmentsSync,
      onRegistryItemSync,
      uploadFilesToChatWorkspace
    ]
  );

  const handleChatDropFiles = useCallback(
    async (files: FileList | File[]) => {
      const { accepted, rejected } = await parseDroppedChatFiles(files);
      if (accepted.length > 0) {
        setChatAttachments((prev) => [...prev, ...accepted]);
      }
      if (rejected.length > 0) {
        setChatAttachmentStatus(rejected.join("; "));
      } else if (accepted.length > 0) {
        setChatAttachmentStatus(`Attached ${accepted.length} file${accepted.length === 1 ? "" : "s"} for next chat turn.`);
      }
    },
    [parseDroppedChatFiles]
  );

  const handleRemoveChatAttachment = useCallback((attachmentId: string) => {
    setChatAttachments((prev) => {
      const next: ChatAttachment[] = [];
      for (const attachment of prev) {
        if (attachment.id === attachmentId) {
          revokeChatAttachmentPreview(attachment);
          continue;
        }
        next.push(attachment);
      }
      return next;
    });
  }, []);

  const handleChatAttachmentInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (files && files.length > 0) {
        void handleChatDropFiles(files);
      }
      event.target.value = "";
    },
    [handleChatDropFiles]
  );

  const handleChatBrowserDropFiles = useCallback(
    async (files: FileList | File[]) => {
      const { accepted, rejected } = await parseDroppedChatFiles(files);
      if (accepted.length === 0) {
        setChatFileUploadStatus(rejected.join("; ") || "No supported files found.");
        return;
      }
      setChatFileUploadBusy(true);
      try {
        for (const file of accepted) {
          await uploadAgentFile(joinSandboxPath(chatFileBrowserPath, file.name), file.file);
        }
        setChatFileUploadStatus(`Uploaded ${accepted.length} file${accepted.length === 1 ? "" : "s"} to ${chatFileBrowserPath}`);
        await loadChatFileBrowser(chatFileBrowserPath);
      } catch (error) {
        const message = error instanceof Error ? error.message : "File upload failed.";
        setChatFileUploadStatus(message);
      } finally {
        setChatFileUploadBusy(false);
      }
      if (rejected.length > 0) {
        setChatFileUploadStatus((prev) => [prev, rejected.join("; ")].filter(Boolean).join(" | "));
      }
    },
    [chatFileBrowserPath, loadChatFileBrowser, parseDroppedChatFiles, uploadAgentFile]
  );

  const handleChatSandboxUploadInputChange = useCallback(
    (event: ChangeEvent<HTMLInputElement>) => {
      const files = event.target.files;
      if (files && files.length > 0) {
        void handleChatBrowserDropFiles(files);
      }
      event.target.value = "";
    },
    [handleChatBrowserDropFiles]
  );

  const handleChatFileEntryOpen = useCallback(
    async (entry: AgentSandboxFileEntry) => {
      if (entry.type === "directory") {
        await loadChatFileBrowser(entry.path);
        return;
      }
      await openChatSandboxFile(entry.path);
    },
    [loadChatFileBrowser, openChatSandboxFile]
  );

  const handleChatCreateFolder = useCallback(async () => {
    const trimmed = chatNewFolderName.trim();
    if (!trimmed) return;
    try {
      await createAgentDirectory(joinSandboxPath(chatFileBrowserPath, trimmed));
      setChatNewFolderName("");
      await loadChatFileBrowser(chatFileBrowserPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to create folder.";
      setChatFileBrowserError(message);
    }
  }, [chatFileBrowserPath, chatNewFolderName, loadChatFileBrowser]);

  const handleChatDeleteSelectedFile = useCallback(async () => {
    if (!chatSelectedSandboxFilePath) return;
    try {
      await deleteAgentPath(chatSelectedSandboxFilePath);
      setChatSelectedSandboxFilePath(null);
      setChatSelectedSandboxFileContent("");
      await loadChatFileBrowser(chatFileBrowserPath);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to delete selected file.";
      setChatFileBrowserError(message);
    }
  }, [chatFileBrowserPath, chatSelectedSandboxFilePath, loadChatFileBrowser]);

  const handleSelectChatConversation = useCallback(
    (conversationId: number) => {
      if (chatBusy || chatHistoryLoading || chatHistoryClearing || conversationId === activeChatConversationId) return;
      setActiveChatConversationId(conversationId);
      localStorage.setItem(chatConversationStorageKey, String(conversationId));
      setGlobalChatUnreadCount(0);
    },
    [
      activeChatConversationId,
      chatBusy,
      chatConversationStorageKey,
      chatHistoryClearing,
      chatHistoryLoading
    ]
  );

  const handleCreateChatConversation = useCallback(async () => {
    if (!user || chatBusy || chatHistoryLoading || chatHistoryClearing) return;
    setChatError(null);
    try {
      const result = await createChatConversation();
      const nextConversation = result.conversation;
      setChatConversations((prev) => [nextConversation, ...prev.filter((conversation) => conversation.id !== nextConversation.id)]);
      setActiveChatConversationId(nextConversation.id);
      localStorage.setItem(chatConversationStorageKey, String(nextConversation.id));
      setChatMessages(DEFAULT_CHAT_MESSAGES);
      lastSeenChatMessageCountRef.current = DEFAULT_CHAT_MESSAGES.length;
      setChatInput("");
      setChatContext((prev) => ({
        ...prev,
        tracker: null
      }));
      setGlobalChatUnreadCount(0);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to create chat.";
      setChatError(message);
    }
  }, [chatBusy, chatConversationStorageKey, chatHistoryClearing, chatHistoryLoading, user]);

  const handleStartNewChatTask = useCallback(async (message: string) => {
    const trimmed = message.trim();
    if (!trimmed || !user || chatBusy || chatHistoryLoading || chatHistoryClearing) return;
    setChatError(null);
    try {
      const result = await createChatConversation();
      const nextConversation = result.conversation;
      skipInitialHistoryLoadConversationIdRef.current = nextConversation.id;
      setChatConversations((prev) => [nextConversation, ...prev.filter((conversation) => conversation.id !== nextConversation.id)]);
      setActiveChatConversationId(nextConversation.id);
      localStorage.setItem(chatConversationStorageKey, String(nextConversation.id));
      setChatMessages(DEFAULT_CHAT_MESSAGES);
      lastSeenChatMessageCountRef.current = DEFAULT_CHAT_MESSAGES.length;
      setChatInput(trimmed);
      setChatContext((prev) => ({
        ...prev,
        tracker: null
      }));
      setGlobalChatUnreadCount(0);
      await runChat(trimmed, nextConversation.id);
    } catch (error) {
      const messageText = error instanceof Error ? error.message : "Unable to create chat.";
      setChatError(messageText);
    } finally {
      skipInitialHistoryLoadConversationIdRef.current = null;
    }
  }, [chatBusy, chatConversationStorageKey, chatHistoryClearing, chatHistoryLoading, runChat, user]);

  const handleRenameChatConversation = useCallback(
    async (conversationId: number, title: string) => {
      if (!user) return false;
      const normalizedTitle = title.trim();
      if (!normalizedTitle) return false;
      setChatError(null);
      try {
        const result = await updateChatConversation(conversationId, normalizedTitle);
        const nextConversation = result.conversation;
        setChatConversations((prev) => {
          let found = false;
          const next = prev.map((conversation) => {
            if (conversation.id !== nextConversation.id) return conversation;
            found = true;
            return nextConversation;
          });
          return found ? next : [nextConversation, ...next];
        });
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to rename chat.";
        setChatError(message);
        return false;
      }
    },
    [user]
  );

  const handleDeleteChatConversation = useCallback(
    async (conversationId: number) => {
      if (!user || chatBusy || chatHistoryLoading || chatHistoryClearing) return false;
      setChatError(null);
      setChatHistoryClearing(true);
      try {
        await deleteChatConversation(conversationId);
        const remainingConversations = chatConversations.filter((conversation) => conversation.id !== conversationId);
        const wasActiveConversation = activeChatConversationId === conversationId;
        const nextActiveConversationId = wasActiveConversation
          ? remainingConversations[0]?.id ?? null
          : activeChatConversationId;

        setChatConversations(remainingConversations);
        if (wasActiveConversation) {
          setActiveChatConversationId(nextActiveConversationId);
          setChatMessages(DEFAULT_CHAT_MESSAGES);
          lastSeenChatMessageCountRef.current = DEFAULT_CHAT_MESSAGES.length;
          setChatInput("");
          setChatContext((prev) => ({
            ...prev,
            tracker: null,
            pendingAttachmentNames: []
          }));
          setChatAttachments((prev) => {
            prev.forEach((attachment) => {
              revokeChatAttachmentPreview(attachment);
            });
            return [];
          });
        }
        if (nextActiveConversationId) {
          localStorage.setItem(chatConversationStorageKey, String(nextActiveConversationId));
        } else {
          localStorage.removeItem(chatConversationStorageKey);
        }
        await loadChatConversations(nextActiveConversationId);
        return true;
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to delete chat.";
        setChatError(message);
        return false;
      } finally {
        setChatHistoryClearing(false);
      }
    },
    [
      activeChatConversationId,
      chatBusy,
      chatConversationStorageKey,
      chatConversations,
      chatHistoryClearing,
      chatHistoryLoading,
      loadChatConversations,
      user
    ]
  );

  const handleChatSend = useCallback(() => {
    void runChat(chatInput);
  }, [chatInput, runChat]);

  const handleStopChat = useCallback(() => {
    chatAbortControllerRef.current?.abort();
  }, []);

  const handleGlobalChatboxModeChange = useCallback((mode: GlobalChatboxMode) => {
    setGlobalChatboxMode(mode);
    if (mode === "open") {
      setGlobalChatUnreadCount(0);
    }
  }, []);

  const handleChatAction = useCallback(
    (action: ChatMessageActionUi) => {
      void runChat(action.value);
    },
    [runChat]
  );

  const handleOpenChatArtifact = useCallback(
    async (artifact: ChatMessageArtifactUi) => {
      setChatSandboxCollapsed(false);
      try {
        await loadChatFileBrowser(getParentSandboxPath(artifact.path));
        if (artifact.kind !== "image") {
          await openChatSandboxFile(artifact.path);
        } else {
          setChatSelectedSandboxFilePath(artifact.path);
          setChatSelectedSandboxFileContent("Binary file selected. Use the inline preview in chat for the image.");
          setChatContext((prev) => ({ ...prev, selectedFilePath: artifact.path }));
        }
        setChatFileBrowserError(null);
      } catch (error) {
        const message = error instanceof Error ? error.message : "Unable to open sandbox file.";
        setChatFileBrowserError(message);
      }
    },
    [loadChatFileBrowser, openChatSandboxFile]
  );

  const handleClearChatHistory = useCallback(async () => {
    if (chatBusy || chatHistoryLoading || chatHistoryClearing || !activeChatConversationId) return;
    setChatError(null);
    setChatHistoryClearing(true);
    try {
      await clearChatHistory(activeChatConversationId);
      setChatMessages(DEFAULT_CHAT_MESSAGES);
      setChatContext((prev) => ({
        ...prev,
        tracker: null
      }));
      try {
        await loadChatConversations(activeChatConversationId);
      } catch {
        // keep the cleared state visible even if sidebar refresh fails
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to clear chat history.";
      setChatError(message);
    } finally {
      setChatHistoryClearing(false);
    }
  }, [activeChatConversationId, chatBusy, chatHistoryClearing, chatHistoryLoading, loadChatConversations]);

  const chatContextStats = useMemo(() => {
    const fallbackBudget = 120000;
    const budgetCharsRaw = chatContext.tracker?.contextBudgetChars;
    const budgetChars = typeof budgetCharsRaw === "number" && budgetCharsRaw > 0 ? budgetCharsRaw : fallbackBudget;
    const usedCharsRaw = chatContext.tracker?.contextUsedChars;
    const fallbackUsedChars = chatMessages.reduce((sum, message) => sum + message.content.length, 0);
    const usedChars = typeof usedCharsRaw === "number" && usedCharsRaw >= 0 ? usedCharsRaw : fallbackUsedChars;
    const remainingCharsRaw = chatContext.tracker?.contextRemainingChars;
    const remainingChars =
      typeof remainingCharsRaw === "number" && remainingCharsRaw >= 0
        ? remainingCharsRaw
        : Math.max(0, budgetChars - usedChars);
    const remainingPercentRaw = chatContext.tracker?.contextRemainingPercent;
    const remainingPercent =
      typeof remainingPercentRaw === "number" && Number.isFinite(remainingPercentRaw)
        ? Math.max(0, Math.min(100, Math.round(remainingPercentRaw)))
        : budgetChars > 0
          ? Math.max(0, Math.min(100, Math.round((remainingChars / budgetChars) * 100)))
          : 0;
    return { budgetChars, usedChars, remainingChars, remainingPercent };
  }, [chatContext.tracker, chatMessages]);

  return {
    chatInput,
    setChatInput,
    chatMessages,
    chatConversations,
    activeChatConversationId,
    activeChatConversation,
    chatConversationsLoading,
    chatMessagesContainerRef,
    globalChatMessagesContainerRef,
    chatBusy,
    chatHistoryLoading,
    chatHistoryClearing,
    chatError,
    chatDropActive,
    setChatDropActive,
    chatAttachments,
    chatAttachmentStatus,
    chatAttachmentInputRef,
    chatFileBrowserPath,
    chatFileEntries,
    chatFileBrowserLoading,
    chatFileBrowserError,
    chatFileDropActive,
    setChatFileDropActive,
    chatFileUploadBusy,
    chatFileUploadStatus,
    chatSandboxUploadInputRef,
    chatSandboxCollapsed,
    setChatSandboxCollapsed,
    chatSelectedSandboxFilePath,
    chatSelectedSandboxFileContent,
    chatSelectedSandboxFileLoading,
    chatNewFolderName,
    setChatNewFolderName,
    chatRegistrySelection,
    setChatRegistrySelection,
    chatContext,
    chatContextDetailsOpen,
    setChatContextDetailsOpen,
    chatContextStats,
    chatPendingSpinnerName,
    setChatPendingSpinnerName,
    globalChatboxMode,
    globalChatUnreadCount,
    handleGlobalChatboxModeChange,
    handleChatDropFiles,
    handleRemoveChatAttachment,
    handleChatAttachmentInputChange,
    handleChatBrowserDropFiles,
    handleChatSandboxUploadInputChange,
    loadChatFileBrowser,
    handleChatFileEntryOpen,
    handleChatCreateFolder,
    handleChatDeleteSelectedFile,
    handleSelectChatConversation,
    handleCreateChatConversation,
    handleStartNewChatTask,
    handleRenameChatConversation,
    handleDeleteChatConversation,
    handleChatSend,
    handleStopChat,
    handleChatAction,
    handleOpenChatArtifact,
    handleClearChatHistory
  };
}
