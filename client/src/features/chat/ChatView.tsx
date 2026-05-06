import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type RefObject } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight, ChevronUp, FileText, Folder, Plus, RefreshCw, Square, Trash2, Upload, UploadCloud, X } from "lucide-react";

import ChatThinkingSpinner from "../../components/ChatThinkingSpinner";
import ChatMessageView from "../../components/ChatMessageView";
import { useLocalWorkspaceSidebar } from "../../hooks/useLocalWorkspaceSidebar";
import {
  CHAT_FILE_INPUT_ACCEPT,
  CHAT_PENDING_SPINNER_OPTIONS,
  CHAT_SANDBOX_UPLOAD_DIR_NAME,
  formatFileBytes,
  getChatAttachmentPlaceholderLabel,
  getParentSandboxPath
} from "./chatWorkspace";
import type { ChatWorkspaceController } from "../../hooks/useChatWorkspace";

type ChatViewProps = {
  chat: ChatWorkspaceController;
  activeEntryId: number | null;
  onOpenSkills: () => void;
};

type ConversationRenameMenuState = {
  conversationId: number;
  left: number;
  top: number;
};

const CHAT_CONVERSATION_MENU_WIDTH = 280;
const CHAT_CONVERSATION_MENU_ESTIMATED_HEIGHT = 236;
const CHAT_SPINNER_MENU_WIDTH = 360;
const CHAT_SPINNER_MENU_ESTIMATED_HEIGHT = 540;
const CHAT_MENU_VIEWPORT_PADDING = 10;
const CHAT_MENU_CURSOR_OFFSET = 6;

function formatConversationTimestamp(value: string) {
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "recently";
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function getClampedMenuPosition(x: number, y: number, width: number, estimatedHeight: number, containerRect?: DOMRect | null) {
  if (typeof window === "undefined") {
    return { left: x, top: y };
  }

  const viewportMinLeft = CHAT_MENU_VIEWPORT_PADDING;
  const viewportMaxLeft = Math.max(CHAT_MENU_VIEWPORT_PADDING, window.innerWidth - width - CHAT_MENU_VIEWPORT_PADDING);
  const viewportMinTop = CHAT_MENU_VIEWPORT_PADDING;
  const viewportMaxTop = Math.max(CHAT_MENU_VIEWPORT_PADDING, window.innerHeight - estimatedHeight - CHAT_MENU_VIEWPORT_PADDING);

  let minLeft = viewportMinLeft;
  let maxLeft = viewportMaxLeft;
  let minTop = viewportMinTop;
  let maxTop = viewportMaxTop;

  if (containerRect) {
    const containerMinLeft = containerRect.left + CHAT_MENU_VIEWPORT_PADDING;
    const containerMaxLeft = containerRect.right - width - CHAT_MENU_VIEWPORT_PADDING;
    if (containerMaxLeft >= containerMinLeft) {
      minLeft = Math.max(minLeft, containerMinLeft);
      maxLeft = Math.min(maxLeft, containerMaxLeft);
    }
    const containerMinTop = containerRect.top + CHAT_MENU_VIEWPORT_PADDING;
    const containerMaxTop = containerRect.bottom - estimatedHeight - CHAT_MENU_VIEWPORT_PADDING;
    if (containerMaxTop >= containerMinTop) {
      minTop = Math.max(minTop, containerMinTop);
      maxTop = Math.min(maxTop, containerMaxTop);
    }
  }

  const preferredLeft =
    containerRect && x + CHAT_MENU_CURSOR_OFFSET + width > containerRect.right - CHAT_MENU_VIEWPORT_PADDING
      ? x - width - CHAT_MENU_CURSOR_OFFSET
      : x + CHAT_MENU_CURSOR_OFFSET;

  return {
    left: Math.min(Math.max(preferredLeft, minLeft), maxLeft),
    top: Math.min(Math.max(y, minTop), maxTop)
  };
}

export default function ChatView({ chat, activeEntryId, onOpenSkills }: ChatViewProps) {
  const sidebarRef = useRef<HTMLElement | null>(null);
  const renameMenuRef = useRef<HTMLFormElement | null>(null);
  const spinnerMenuRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [renameMenu, setRenameMenu] = useState<ConversationRenameMenuState | null>(null);
  const [spinnerMenuPosition, setSpinnerMenuPosition] = useState<{ left: number; top: number } | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [renameSaving, setRenameSaving] = useState(false);
  const [deleteSaving, setDeleteSaving] = useState(false);
  const disableConversationActions = chat.chatBusy || chat.chatHistoryLoading || chat.chatHistoryClearing || renameSaving || deleteSaving;
  const disableChatInput = chat.chatHistoryLoading || chat.chatHistoryClearing || renameSaving || deleteSaving;
  const renameConversation = useMemo(
    () =>
      renameMenu ? chat.chatConversations.find((conversation) => conversation.id === renameMenu.conversationId) ?? null : null,
    [chat.chatConversations, renameMenu]
  );
  const normalizedRenameDraft = renameDraft.trim();
  const renameUnchanged = !renameConversation || normalizedRenameDraft === renameConversation.title;
  const renameDisabled = normalizedRenameDraft.length === 0 || renameUnchanged || renameSaving;
  const currentSpinnerOption = useMemo(
    () =>
      CHAT_PENDING_SPINNER_OPTIONS.find((option) => option.id === chat.chatPendingSpinnerName) ??
      CHAT_PENDING_SPINNER_OPTIONS.find((option) => option.id === "helix") ??
      CHAT_PENDING_SPINNER_OPTIONS[0],
    [chat.chatPendingSpinnerName]
  );
  const {
    sidebarCollapsed,
    layoutStyle,
    resizerTitle,
    handleResizePointerDown,
    toggleSidebarCollapsed
  } = useLocalWorkspaceSidebar({
    storageKey: "labbook.chatThreadSidebar",
    defaultWidth: 280,
    minWidth: 200,
    maxWidth: 420
  });

  useEffect(() => {
    if (!renameMenu && !spinnerMenuPosition) return;
    const closeMenu = (event?: Event) => {
      if (event?.target instanceof Node && renameMenuRef.current?.contains(event.target)) return;
      if (event?.target instanceof Node && spinnerMenuRef.current?.contains(event.target)) return;
      setRenameMenu(null);
      setSpinnerMenuPosition(null);
      setRenameSaving(false);
      setDeleteSaving(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closeMenu();
    };
    window.addEventListener("mousedown", closeMenu);
    window.addEventListener("resize", closeMenu);
    window.addEventListener("scroll", closeMenu, true);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("mousedown", closeMenu);
      window.removeEventListener("resize", closeMenu);
      window.removeEventListener("scroll", closeMenu, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [renameMenu, spinnerMenuPosition]);

  useEffect(() => {
    if (!renameMenu || renameConversation) return;
    setRenameMenu(null);
    setRenameSaving(false);
    setDeleteSaving(false);
  }, [renameConversation, renameMenu]);

  useEffect(() => {
    if (!renameMenu) return;
    renameInputRef.current?.focus();
    renameInputRef.current?.select();
  }, [renameMenu]);

  useEffect(() => {
    if (!sidebarCollapsed) return;
    setRenameMenu(null);
    setSpinnerMenuPosition(null);
    setRenameSaving(false);
    setDeleteSaving(false);
  }, [sidebarCollapsed]);

  const openRenameMenu = (event: MouseEvent<HTMLButtonElement>, conversationId: number, title: string) => {
    if (disableConversationActions) return;
    event.preventDefault();
    event.stopPropagation();
    const position = getClampedMenuPosition(
      event.clientX,
      event.clientY,
      CHAT_CONVERSATION_MENU_WIDTH,
      CHAT_CONVERSATION_MENU_ESTIMATED_HEIGHT,
      sidebarRef.current?.getBoundingClientRect() ?? null
    );
    setRenameDraft(title);
    setSpinnerMenuPosition(null);
    setRenameSaving(false);
    setDeleteSaving(false);
    setRenameMenu({
      conversationId,
      left: position.left,
      top: position.top
    });
  };

  const toggleSpinnerMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (spinnerMenuPosition) {
      setSpinnerMenuPosition(null);
      return;
    }
    const buttonRect = event.currentTarget.getBoundingClientRect();
    const position = getClampedMenuPosition(
      buttonRect.left,
      buttonRect.bottom + 6,
      CHAT_SPINNER_MENU_WIDTH,
      CHAT_SPINNER_MENU_ESTIMATED_HEIGHT,
      sidebarRef.current?.getBoundingClientRect() ?? null
    );
    setRenameMenu(null);
    setRenameSaving(false);
    setDeleteSaving(false);
    setSpinnerMenuPosition(position);
  };

  const handleRenameSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!renameConversation || renameDisabled) return;
    setRenameSaving(true);
    const renamed = await chat.handleRenameChatConversation(renameConversation.id, normalizedRenameDraft);
    setRenameSaving(false);
    if (renamed) {
      setRenameMenu(null);
    }
  };

  const handleDeleteConversation = async () => {
    if (!renameConversation || deleteSaving) return;
    const confirmed = window.confirm(`Delete "${renameConversation.title}" and all messages in this conversation?`);
    if (!confirmed) return;
    setDeleteSaving(true);
    const deleted = await chat.handleDeleteChatConversation(renameConversation.id);
    setDeleteSaving(false);
    if (deleted) {
      setRenameMenu(null);
    }
  };

  return (
    <section className="chat-view full content-page">
      <div
        className={`chat-workspace-shell local-workspace-layout${sidebarCollapsed ? " sidebar-collapsed" : ""}`}
        style={layoutStyle}
      >
        <aside ref={sidebarRef} className="sidebar chat-thread-sidebar local-workspace-sidebar">
          <div className="sidebar-header minimal">
            <div className="sidebar-heading">
              <h2>Chats</h2>
            </div>
          </div>
          <div className="sidebar-toolbar">
            <div className="sidebar-toolbar-actions sidebar-toolbar-actions-double">
              <button
                className="sidebar-toolbar-button chat-thread-new-button"
                type="button"
                onClick={() => {
                  setRenameMenu(null);
                  setSpinnerMenuPosition(null);
                  void chat.handleCreateChatConversation();
                }}
                aria-label="Create chat"
                disabled={disableConversationActions}
              >
                <Plus size={14} />
                <span className="sidebar-toolbar-label">New chat</span>
              </button>
              <button
                className={`sidebar-toolbar-button chat-spinner-toolbar-button${spinnerMenuPosition ? " active" : ""}`}
                type="button"
                onClick={toggleSpinnerMenu}
                aria-label="Choose chat thinking spinner"
                aria-expanded={spinnerMenuPosition ? "true" : "false"}
              >
                <div className="chat-spinner-toolbar-copy">
                  <ChatThinkingSpinner
                    spinnerName={currentSpinnerOption?.id}
                    decorative
                    className="chat-spinner-toolbar-preview"
                  />
                  <span className="sidebar-toolbar-label">{currentSpinnerOption?.label ?? "Spinner"}</span>
                </div>
                <ChevronDown size={12} />
              </button>
            </div>
          </div>
          <div className="sidebar-list tree chat-thread-list" aria-label="Chat conversations">
            <div className="sidebar-section">
              <div className="sidebar-section-header">
                <span>Conversations</span>
              </div>
              {chat.chatConversationsLoading && chat.chatConversations.length === 0 ? (
                <div className="empty">Loading chats...</div>
              ) : null}
              {!chat.chatConversationsLoading && chat.chatConversations.length === 0 ? (
                <div className="empty">No chats yet.</div>
              ) : null}
              {chat.chatConversations.map((conversation) => (
                <button
                  key={conversation.id}
                  className={`entry-row chat-thread-item${chat.activeChatConversationId === conversation.id ? " active" : ""}`}
                  type="button"
                  onClick={() => {
                    setRenameMenu(null);
                    setSpinnerMenuPosition(null);
                    chat.handleSelectChatConversation(conversation.id);
                  }}
                  onContextMenu={(event) => openRenameMenu(event, conversation.id, conversation.title)}
                  disabled={disableConversationActions}
                >
                  <div className="chat-thread-item-header">
                    <span className="entry-title">{conversation.title}</span>
                  </div>
                  <span className="chat-thread-item-meta">
                    <span>{conversation.messageCount} message{conversation.messageCount === 1 ? "" : "s"}</span>
                    <span>Updated {formatConversationTimestamp(conversation.updatedAt)}</span>
                  </span>
                </button>
              ))}
            </div>
          </div>
          {renameMenu && renameConversation ? (
            <form
              ref={renameMenuRef}
              className="context-menu chat-conversation-menu sidebar-menu-surface"
              style={{ left: renameMenu.left, top: renameMenu.top }}
              onClick={(event) => event.stopPropagation()}
              onSubmit={handleRenameSubmit}
            >
              <div className="context-menu-header sidebar-menu-header">
                <span>Rename conversation</span>
                <strong>{renameConversation.title}</strong>
              </div>
              <label className="chat-conversation-menu-label">
                <span>Title</span>
                <input
                  ref={renameInputRef}
                  type="text"
                  value={renameDraft}
                  onChange={(event) => setRenameDraft(event.target.value)}
                  maxLength={120}
                  disabled={renameSaving}
                />
              </label>
              <div className="chat-conversation-menu-actions">
                <button
                  className="ghost"
                  type="button"
                  onClick={() => {
                    setRenameMenu(null);
                    setRenameSaving(false);
                    setDeleteSaving(false);
                  }}
                  disabled={renameSaving || deleteSaving}
                >
                  Cancel
                </button>
                <button className="primary" type="submit" disabled={renameDisabled || deleteSaving}>
                  {renameSaving ? "Saving..." : "Save"}
                </button>
              </div>
              <div className="chat-conversation-menu-danger">
                <button
                  className="context-menu-item danger"
                  type="button"
                  onClick={() => void handleDeleteConversation()}
                  disabled={renameSaving || deleteSaving}
                >
                  <Trash2 size={14} />
                  <span>{deleteSaving ? "Deleting..." : "Delete conversation"}</span>
                </button>
              </div>
            </form>
          ) : null}
          {spinnerMenuPosition ? (
            <div
              ref={spinnerMenuRef}
              className="context-menu chat-spinner-menu sidebar-menu-surface"
              style={{ left: spinnerMenuPosition.left, top: spinnerMenuPosition.top }}
              onClick={(event) => event.stopPropagation()}
            >
              <div className="context-menu-header sidebar-menu-header">
                <span>Thinking spinner</span>
                <strong>{currentSpinnerOption?.label ?? "Spinner"}</strong>
              </div>
              <p className="chat-spinner-menu-caption">
                BenchOS will use this animation while the assistant is thinking. Animated previews below show all 18
                options from <code>unicode-animations</code>.
              </p>
              <div className="chat-spinner-menu-list" role="listbox" aria-label="Chat thinking spinner options">
                {CHAT_PENDING_SPINNER_OPTIONS.map((option) => {
                  const active = option.id === chat.chatPendingSpinnerName;
                  return (
                    <button
                      key={option.id}
                      type="button"
                      role="option"
                      aria-selected={active}
                      className={`chat-spinner-option${active ? " active" : ""}`}
                      onClick={() => {
                        chat.setChatPendingSpinnerName(option.id);
                        setSpinnerMenuPosition(null);
                      }}
                    >
                      <div className="chat-spinner-option-preview">
                        <ChatThinkingSpinner
                          spinnerName={option.id}
                          decorative
                          className="chat-spinner-option-spinner"
                        />
                      </div>
                      <div className="chat-spinner-option-copy">
                        <strong>{option.label}</strong>
                        <span>
                          <code>{option.id}</code> · {option.family} · {option.intervalMs} ms
                        </span>
                      </div>
                      <span className="chat-spinner-option-check" aria-hidden="true">
                        {active ? <Check size={14} /> : null}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}
        </aside>

        <button
          className="local-workspace-resizer"
          type="button"
          aria-label="Resize chat conversations sidebar"
          title={resizerTitle}
          onPointerDown={handleResizePointerDown}
          onDoubleClick={toggleSidebarCollapsed}
        />

        <div className={`chat-layout local-workspace-main${chat.chatSandboxCollapsed ? " sandbox-collapsed" : ""}`}>
          <div
            className={`chat-shell${chat.chatDropActive ? " is-drop-active" : ""}`}
            onDragOver={(event) => {
              event.preventDefault();
              chat.setChatDropActive(true);
            }}
            onDragLeave={(event) => {
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              chat.setChatDropActive(false);
            }}
            onDrop={(event) => {
              event.preventDefault();
              chat.setChatDropActive(false);
              void chat.handleChatDropFiles(event.dataTransfer.files);
            }}
          >
            <input
              ref={chat.chatAttachmentInputRef as RefObject<HTMLInputElement>}
              type="file"
              multiple
              accept={CHAT_FILE_INPUT_ACCEPT}
              onChange={chat.handleChatAttachmentInputChange}
              className="chat-hidden-file-input"
            />
            <div className="chat-active-thread-bar">
              <div>
                <strong>{chat.activeChatConversation?.title ?? "New chat"}</strong>
                <span>
                  {chat.activeChatConversation
                    ? `${chat.activeChatConversation.messageCount} messages`
                    : "Select or create a chat to begin"}
                </span>
              </div>
            </div>
            {chat.chatError ? <div className="status">{chat.chatError}</div> : null}
            {chat.chatAttachmentStatus ? <div className="status">{chat.chatAttachmentStatus}</div> : null}
            <p className="chat-upload-routing">
              Files are stored in sandbox <strong>{CHAT_SANDBOX_UPLOAD_DIR_NAME}</strong>.
              BenchOS automatically decides notebook/registry mirroring from your prompt and file type.
              {activeEntryId ? ` Notebook target: #${activeEntryId}.` : " Notebook target: none."}
              {chat.chatRegistrySelection
                ? ` Registry target: #${chat.chatRegistrySelection.id} (${chat.chatRegistrySelection.name}).`
                : " Registry target: none selected."}
            </p>
            <div className="chat-messages" ref={chat.chatMessagesContainerRef as RefObject<HTMLDivElement>}>
              {chat.chatHistoryLoading ? (
                <div className="chat-message assistant">
                  <div className="chat-bubble">Loading chat history...</div>
                </div>
              ) : null}
              {chat.chatMessages.map((message, index) => (
                <ChatMessageView
                  key={`${message.role}-${index}`}
                  message={message}
                  disabled={disableConversationActions}
                  onAction={chat.handleChatAction}
                  onOpenArtifact={chat.handleOpenChatArtifact}
                />
              ))}
            </div>
            {chat.chatAttachments.length > 0 ? (
              <div className="chat-attachment-preview-list" aria-label="Pending attachments">
                {chat.chatAttachments.map((attachment) => (
                  <div key={attachment.id} className="chat-attachment-preview-card">
                    <button
                      className="ghost icon chat-attachment-remove"
                      type="button"
                      title={`Remove ${attachment.name}`}
                      onClick={() => chat.handleRemoveChatAttachment(attachment.id)}
                    >
                      <X size={12} />
                    </button>
                    {attachment.previewType === "image" && attachment.previewUrl ? (
                      <img
                        className="chat-attachment-preview-image"
                        src={attachment.previewUrl}
                        alt={attachment.name}
                        loading="lazy"
                      />
                    ) : (
                      <div className="chat-attachment-preview-placeholder">
                        <UploadCloud size={16} />
                        <span>{getChatAttachmentPlaceholderLabel(attachment)}</span>
                      </div>
                    )}
                    <div className="chat-attachment-preview-meta">
                      <strong title={attachment.name}>{attachment.name}</strong>
                      <span>{formatFileBytes(attachment.sizeBytes)}</span>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
            <div className="chat-input">
              <button
                className="ghost icon"
                type="button"
                title="Attach files"
                onClick={() => chat.chatAttachmentInputRef.current?.click()}
                disabled={disableConversationActions}
              >
                <Upload size={14} />
              </button>
              <input
                type="text"
                placeholder="Message BenchOS... (attach DNA files like .dna, .gb/.gbk, .ab1, FASTA/FASTQ, .pdf, images, or text)"
                value={chat.chatInput}
                onChange={(event) => chat.setChatInput(event.target.value)}
                onKeyDown={(event) => {
                  if (chat.chatBusy && (event.key === "Backspace" || event.key === "Delete")) {
                    event.preventDefault();
                    chat.handleStopChat();
                    return;
                  }
                  if (event.key === "Enter") {
                    chat.handleChatSend();
                  }
                }}
                disabled={disableChatInput}
                readOnly={chat.chatBusy}
              />
              {chat.chatBusy ? (
                <button
                  className="danger icon chat-stop-button"
                  type="button"
                  onClick={chat.handleStopChat}
                  title="Stop response"
                  aria-label="Stop response"
                >
                  <Square size={13} fill="currentColor" />
                </button>
              ) : (
                <button
                  className="primary"
                  type="button"
                  onClick={chat.handleChatSend}
                  disabled={disableConversationActions}
                >
                  Send
                </button>
              )}
            </div>
          </div>

          <aside
            className={`chat-sandbox-panel${chat.chatFileDropActive ? " is-drop-active" : ""}${chat.chatSandboxCollapsed ? " is-collapsed" : ""}`}
            onDragOver={(event) => {
              if (chat.chatSandboxCollapsed) return;
              event.preventDefault();
              chat.setChatFileDropActive(true);
            }}
            onDragLeave={(event) => {
              if (chat.chatSandboxCollapsed) return;
              if (event.currentTarget.contains(event.relatedTarget as Node | null)) return;
              chat.setChatFileDropActive(false);
            }}
            onDrop={(event) => {
              if (chat.chatSandboxCollapsed) return;
              event.preventDefault();
              chat.setChatFileDropActive(false);
              void chat.handleChatBrowserDropFiles(event.dataTransfer.files);
            }}
          >
            <input
              ref={chat.chatSandboxUploadInputRef as RefObject<HTMLInputElement>}
              type="file"
              multiple
              accept={CHAT_FILE_INPUT_ACCEPT}
              onChange={chat.handleChatSandboxUploadInputChange}
              className="chat-hidden-file-input"
            />
            {!chat.chatSandboxCollapsed ? (
              <>
                <div className="chat-sandbox-header">
                  <strong>Workspace Sandbox</strong>
                  <div className="chat-sandbox-actions">
                    <button className="ghost" type="button" title="Open skills page" onClick={onOpenSkills}>
                      Skills
                    </button>
                    <button
                      className="ghost icon"
                      type="button"
                      title="Collapse sandbox"
                      onClick={() => chat.setChatSandboxCollapsed(true)}
                    >
                      <ChevronRight size={14} />
                    </button>
                    <button
                      className="ghost icon"
                      type="button"
                      title="Go to parent folder"
                      onClick={() => void chat.loadChatFileBrowser(getParentSandboxPath(chat.chatFileBrowserPath))}
                      disabled={chat.chatFileBrowserLoading || chat.chatFileBrowserPath === "."}
                    >
                      <ChevronUp size={14} />
                    </button>
                    <button
                      className="ghost icon"
                      type="button"
                      title="Refresh"
                      onClick={() => void chat.loadChatFileBrowser(chat.chatFileBrowserPath)}
                      disabled={chat.chatFileBrowserLoading}
                    >
                      <RefreshCw size={14} />
                    </button>
                    <button
                      className="ghost icon"
                      type="button"
                      title="Upload files"
                      onClick={() => chat.chatSandboxUploadInputRef.current?.click()}
                      disabled={chat.chatFileBrowserLoading || chat.chatFileUploadBusy}
                    >
                      <Upload size={14} />
                    </button>
                  </div>
                </div>
                <p className="chat-sandbox-path">{chat.chatFileBrowserPath}</p>
                <div className="chat-sandbox-create">
                  <input
                    type="text"
                    value={chat.chatNewFolderName}
                    onChange={(event) => chat.setChatNewFolderName(event.target.value)}
                    placeholder="New folder name"
                    disabled={chat.chatFileBrowserLoading}
                  />
                  <button className="ghost icon" type="button" onClick={() => void chat.handleChatCreateFolder()}>
                    <Plus size={14} />
                  </button>
                </div>
                {chat.chatFileBrowserError ? <div className="status">{chat.chatFileBrowserError}</div> : null}
                {chat.chatFileUploadStatus ? <div className="status">{chat.chatFileUploadStatus}</div> : null}
                <div className="chat-sandbox-list">
                  {chat.chatFileBrowserLoading ? <div className="muted">Loading files...</div> : null}
                  {!chat.chatFileBrowserLoading && chat.chatFileEntries.length === 0 ? (
                    <div className="muted">No files in this folder.</div>
                  ) : null}
                  {chat.chatFileEntries.map((entry) => (
                    <button
                      key={entry.path}
                      className={`chat-file-row${chat.chatSelectedSandboxFilePath === entry.path ? " active" : ""}`}
                      type="button"
                      onClick={() => void chat.handleChatFileEntryOpen(entry)}
                    >
                      <span className="chat-file-row-main">
                        {entry.type === "directory" ? <Folder size={14} /> : <FileText size={14} />}
                        <span>{entry.name}</span>
                      </span>
                      <span className="chat-file-row-meta">{entry.type === "file" ? formatFileBytes(entry.sizeBytes) : "dir"}</span>
                    </button>
                  ))}
                </div>
                <div className="chat-sandbox-preview">
                  <div className="chat-sandbox-preview-header">
                    <strong>{chat.chatSelectedSandboxFilePath ?? "File preview"}</strong>
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => void chat.handleChatDeleteSelectedFile()}
                      disabled={!chat.chatSelectedSandboxFilePath}
                    >
                      Delete
                    </button>
                  </div>
                  <textarea
                    readOnly
                    value={
                      chat.chatSelectedSandboxFileLoading
                        ? "Loading file..."
                        : chat.chatSelectedSandboxFileContent || "Select a file to preview text content."
                    }
                  />
                </div>
                <div className="chat-sandbox-footer">
                  <div className="chat-sandbox-footer-actions">
                    <button
                      className="ghost chat-context-toggle"
                      type="button"
                      onClick={() => chat.setChatContextDetailsOpen((prev) => !prev)}
                      aria-expanded={chat.chatContextDetailsOpen}
                    >
                      {chat.chatContextStats.remainingPercent}% context remaining
                    </button>
                    <button
                      className="ghost"
                      type="button"
                      onClick={() => void chat.handleClearChatHistory()}
                      disabled={disableConversationActions}
                    >
                      {chat.chatHistoryClearing ? "Clearing..." : "Clear history"}
                    </button>
                  </div>
                  {chat.chatContextDetailsOpen ? (
                    <div className="chat-context-popover chat-context-popover-sidebar">
                      <div className="chat-context-item">
                        <span>Backend</span>
                        <strong>{chat.chatContext.tracker?.backend ?? "pi-agent"}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Model</span>
                        <strong>{chat.chatContext.tracker?.model ?? "-"}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Session</span>
                        <strong>{chat.chatContext.tracker?.sessionId ?? "-"}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Messages sent</span>
                        <strong>{chat.chatContext.tracker?.messageCount ?? chat.chatMessages.length}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Context used (chars)</span>
                        <strong>{chat.chatContextStats.usedChars}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Context budget (chars)</span>
                        <strong>{chat.chatContextStats.budgetChars}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Context remaining (chars)</span>
                        <strong>{chat.chatContextStats.remainingChars}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>CLI Path</span>
                        <strong>{chat.chatContext.tracker?.cliPath ?? "-"}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Workspace path</span>
                        <strong>{chat.chatContext.workspacePath}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Selected file</span>
                        <strong>{chat.chatContext.selectedFilePath ?? "-"}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Last upload</span>
                        <strong>{chat.chatContext.lastUploadSummary ?? "-"}</strong>
                      </div>
                      <div className="chat-context-item">
                        <span>Diagnostics</span>
                        <strong>
                          {chat.chatContext.tracker?.diagnostics == null
                            ? "-"
                            : JSON.stringify(chat.chatContext.tracker.diagnostics).slice(0, 220)}
                        </strong>
                      </div>
                    </div>
                  ) : null}
                </div>
              </>
            ) : (
              <div className="chat-sandbox-collapsed-rail">
                <button
                  className="ghost icon chat-sandbox-expand-button"
                  type="button"
                  title="Show workspace sandbox"
                  onClick={() => chat.setChatSandboxCollapsed(false)}
                >
                  <ChevronLeft size={16} />
                </button>
              </div>
            )}
          </aside>
        </div>
      </div>
    </section>
  );
}
