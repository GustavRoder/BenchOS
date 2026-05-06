import { useEffect, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { MessageCircle, Minimize2, Square, Upload, X } from "lucide-react";
import ChatMessageView from "./ChatMessageView";
import type { ChatMessage, ChatMessageActionUi, ChatMessageArtifactUi } from "../api";

type GlobalChatboxMode = "closed" | "minimized" | "open";

type GlobalChatboxAttachment = {
  id: string;
  name: string;
  previewType: "image" | "pdf" | "sequence" | "text" | "file";
  previewUrl: string | null;
  placeholderLabel: string;
  sizeLabel: string;
};

type GlobalChatboxProps = {
  mode: GlobalChatboxMode;
  showClosedLauncher?: boolean;
  unreadCount: number;
  messages: ChatMessage[];
  inputValue: string;
  attachments: GlobalChatboxAttachment[];
  busy: boolean;
  historyLoading: boolean;
  historyClearing: boolean;
  error: string | null;
  attachmentStatus: string | null;
  attachmentInputRef: RefObject<HTMLInputElement | null>;
  messagesContainerRef: RefObject<HTMLDivElement | null>;
  onModeChange: (mode: GlobalChatboxMode) => void;
  onInputChange: (value: string) => void;
  onSend: () => void;
  onStop: () => void;
  onAction: (action: ChatMessageActionUi) => void;
  onOpenArtifact: (artifact: ChatMessageArtifactUi) => void;
  onRemoveAttachment: (attachmentId: string) => void;
  onAttachmentInputChange: (event: ChangeEvent<HTMLInputElement>) => void;
};

function isComposerDisabled(busy: boolean, historyLoading: boolean, historyClearing: boolean) {
  return busy || historyLoading || historyClearing;
}

function clampChatboxPosition(x: number, y: number, width: number, height: number) {
  if (typeof window === "undefined") return { x, y };
  const margin = 12;
  const maxX = Math.max(margin, window.innerWidth - width - margin);
  const maxY = Math.max(margin, window.innerHeight - height - margin);
  return {
    x: Math.min(Math.max(margin, x), maxX),
    y: Math.min(Math.max(margin, y), maxY)
  };
}

function clampChatboxSize(
  width: number,
  height: number,
  minWidth: number,
  minHeight: number,
  maxWidth: number,
  maxHeight: number
) {
  return {
    width: Math.min(Math.max(minWidth, width), Math.max(minWidth, maxWidth)),
    height: Math.min(Math.max(minHeight, height), Math.max(minHeight, maxHeight))
  };
}

export default function GlobalChatbox({
  mode,
  showClosedLauncher = true,
  unreadCount,
  messages,
  inputValue,
  attachments,
  busy,
  historyLoading,
  historyClearing,
  error,
  attachmentStatus,
  attachmentInputRef,
  messagesContainerRef,
  onModeChange,
  onInputChange,
  onSend,
  onStop,
  onAction,
  onOpenArtifact,
  onRemoveAttachment,
  onAttachmentInputChange
}: GlobalChatboxProps) {
  const composerDisabled = isComposerDisabled(busy, historyLoading, historyClearing);
  const inputDisabled = historyLoading || historyClearing;
  const launcherBadge = unreadCount > 0 ? `${Math.min(unreadCount, 9)}${unreadCount > 9 ? "+" : ""}` : null;
  const chatboxRef = useRef<HTMLElement | null>(null);
  const dragStateRef = useRef<{ offsetX: number; offsetY: number; width: number; height: number } | null>(null);
  const resizeStateRef = useRef<{
    direction: "right" | "bottom" | "corner";
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);
  const dragPositionRef = useRef<{ x: number; y: number } | null>(null);
  const panelSizeRef = useRef<{ width: number; height: number } | null>(null);
  const minPanelSizeRef = useRef<{ width: number; height: number } | null>(null);
  const [dragPosition, setDragPosition] = useState<{ x: number; y: number } | null>(null);
  const [panelSize, setPanelSize] = useState<{ width: number; height: number } | null>(null);
  const [minPanelSize, setMinPanelSize] = useState<{ width: number; height: number } | null>(null);

  useEffect(() => {
    dragPositionRef.current = dragPosition;
  }, [dragPosition]);

  useEffect(() => {
    panelSizeRef.current = panelSize;
  }, [panelSize]);

  useEffect(() => {
    minPanelSizeRef.current = minPanelSize;
  }, [minPanelSize]);

  useEffect(() => {
    if (mode !== "closed") return;
    dragStateRef.current = null;
    resizeStateRef.current = null;
    dragPositionRef.current = null;
    panelSizeRef.current = null;
    minPanelSizeRef.current = null;
    setDragPosition(null);
    setPanelSize(null);
    setMinPanelSize(null);
  }, [mode]);

  useEffect(() => {
    if (mode !== "open") return;
    if (panelSize || minPanelSize) return;
    const frame = window.requestAnimationFrame(() => {
      const rect = chatboxRef.current?.getBoundingClientRect();
      if (!rect) return;
      setMinPanelSize({ width: rect.width, height: rect.height });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [minPanelSize, mode, panelSize]);

  useEffect(() => {
    const handlePointerMove = (event: PointerEvent) => {
      const resizeState = resizeStateRef.current;
      const currentMinPanelSize = minPanelSizeRef.current;
      const currentDragPosition = dragPositionRef.current;
      if (resizeState && currentMinPanelSize && typeof window !== "undefined") {
        const margin = 12;
        const maxWidth = currentDragPosition
          ? window.innerWidth - currentDragPosition.x - margin
          : window.innerWidth - margin * 2;
        const maxHeight = currentDragPosition
          ? window.innerHeight - currentDragPosition.y - margin
          : window.innerHeight - margin * 2;
        const widthDelta =
          resizeState.direction === "bottom" ? 0 : event.clientX - resizeState.startX;
        const heightDelta =
          resizeState.direction === "right" ? 0 : event.clientY - resizeState.startY;
        setPanelSize(
          clampChatboxSize(
            resizeState.startWidth + widthDelta,
            resizeState.startHeight + heightDelta,
            currentMinPanelSize.width,
            currentMinPanelSize.height,
            maxWidth,
            maxHeight
          )
        );
        return;
      }
      const dragState = dragStateRef.current;
      if (!dragState) return;
      const nextPosition = clampChatboxPosition(
        event.clientX - dragState.offsetX,
        event.clientY - dragState.offsetY,
        dragState.width,
        dragState.height
      );
      setDragPosition(nextPosition);
    };
    const handlePointerUp = () => {
      dragStateRef.current = null;
      resizeStateRef.current = null;
    };
    window.addEventListener("pointermove", handlePointerMove);
    window.addEventListener("pointerup", handlePointerUp);
    window.addEventListener("pointercancel", handlePointerUp);
    return () => {
      window.removeEventListener("pointermove", handlePointerMove);
      window.removeEventListener("pointerup", handlePointerUp);
      window.removeEventListener("pointercancel", handlePointerUp);
    };
  }, []);

  useEffect(() => {
    const handleResize = () => {
      const rect = chatboxRef.current?.getBoundingClientRect();
      if (!rect) return;
      if (window.innerWidth <= 640) {
        setDragPosition(null);
        setPanelSize(null);
        return;
      }
      const currentPanelSize = panelSizeRef.current;
      const currentMinPanelSize = minPanelSizeRef.current;
      const currentDragPosition = dragPositionRef.current;
      if (currentPanelSize && currentMinPanelSize) {
        const margin = 12;
        const maxWidth = currentDragPosition
          ? window.innerWidth - currentDragPosition.x - margin
          : window.innerWidth - margin * 2;
        const maxHeight = currentDragPosition
          ? window.innerHeight - currentDragPosition.y - margin
          : window.innerHeight - margin * 2;
        setPanelSize((current) =>
          current
            ? clampChatboxSize(
                current.width,
                current.height,
                currentMinPanelSize.width,
                currentMinPanelSize.height,
                maxWidth,
                maxHeight
              )
            : current
        );
      }
      if (!currentDragPosition) return;
      setDragPosition(clampChatboxPosition(currentDragPosition.x, currentDragPosition.y, rect.width, rect.height));
    };
    window.addEventListener("resize", handleResize);
    return () => window.removeEventListener("resize", handleResize);
  }, []);

  const handleDragStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || typeof window === "undefined" || window.innerWidth <= 640) return;
    if (!(event.target instanceof Element) || event.target.closest("button, input, textarea, a, label, select")) return;
    const rect = chatboxRef.current?.getBoundingClientRect();
    if (!rect) return;
    dragStateRef.current = {
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      width: rect.width,
      height: rect.height
    };
    setDragPosition({ x: rect.left, y: rect.top });
    event.preventDefault();
  };

  const handleResizeStart =
    (direction: "right" | "bottom" | "corner") => (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0 || typeof window === "undefined" || window.innerWidth <= 640) return;
      const rect = chatboxRef.current?.getBoundingClientRect();
      if (!rect) return;
      resizeStateRef.current = {
        direction,
        startX: event.clientX,
        startY: event.clientY,
        startWidth: rect.width,
        startHeight: rect.height
      };
      if (!minPanelSize) {
        setMinPanelSize({ width: rect.width, height: rect.height });
      }
      if (!panelSize) {
        setPanelSize({ width: rect.width, height: rect.height });
      }
      event.preventDefault();
      event.stopPropagation();
    };

  const sectionStyle = {
    ...(dragPosition ? { left: dragPosition.x, top: dragPosition.y, right: "auto", bottom: "auto" } : {}),
    ...(panelSize ? { width: panelSize.width, height: panelSize.height } : {})
  };

  return (
    <>
      {mode === "open" ? (
        <section
          ref={chatboxRef}
          className="pointer-events-auto fixed bottom-4 right-4 z-[160] flex h-[min(42rem,72vh)] w-[min(27rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-[24px] border border-[color:var(--border)] bg-[color:color-mix(in_srgb,var(--panel)_94%,white_6%)] shadow-[var(--shadow)] backdrop-blur max-[640px]:left-3 max-[640px]:right-3 max-[640px]:bottom-3 max-[640px]:h-[calc(100dvh-1.5rem)] max-[640px]:w-auto"
          style={sectionStyle}
        >
          <div
            className="flex cursor-grab items-center justify-between border-b border-[color:var(--border)] px-4 py-3 select-none active:cursor-grabbing max-[640px]:cursor-default"
            onPointerDown={handleDragStart}
          >
            <div className="min-w-0">
              <p className="m-0 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--muted)]">BenchOS</p>
              <h2 className="m-0 truncate text-[15px] font-semibold text-[color:var(--ink)]">Quick chat</h2>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="ghost inline-flex h-9 w-9 min-w-0 items-center justify-center rounded-full p-0"
                title="Minimize chat"
                onClick={() => onModeChange("minimized")}
              >
                <Minimize2 size={14} />
              </button>
              <button
                type="button"
                className="ghost inline-flex h-9 w-9 min-w-0 items-center justify-center rounded-full p-0"
                title="Close chat"
                onClick={() => onModeChange("closed")}
              >
                <X size={14} />
              </button>
            </div>
          </div>

          {error ? (
            <div className="mx-4 mt-3 rounded-2xl border border-[color:var(--border)] bg-[color:color-mix(in_srgb,var(--panel)_82%,#f5d7d9_18%)] px-3 py-2 text-[12px] text-[color:var(--ink)]">
              {error}
            </div>
          ) : null}
          {attachmentStatus ? (
            <div className="mx-4 mt-3 rounded-2xl border border-[color:var(--border)] bg-[color:color-mix(in_srgb,var(--panel)_84%,white_16%)] px-3 py-2 text-[12px] text-[color:var(--muted)]">
              {attachmentStatus}
            </div>
          ) : null}

            <div ref={messagesContainerRef as RefObject<HTMLDivElement>} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 py-4">
            {historyLoading ? (
              <div className="chat-message assistant">
                <div className="chat-message-stack">
                  <div className="chat-bubble">Loading chat history...</div>
                </div>
              </div>
            ) : null}
            {messages.map((message, index) => (
              <ChatMessageView
                key={`${message.role}-${index}`}
                message={message}
                disabled={composerDisabled}
                onAction={onAction}
                onOpenArtifact={onOpenArtifact}
              />
            ))}
          </div>

          {attachments.length > 0 ? (
            <div className="border-t border-[color:var(--border)] px-4 py-3">
              <div className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-2">
                {attachments.map((attachment) => (
                  <div
                    key={attachment.id}
                    className="relative overflow-hidden rounded-2xl border border-[color:var(--border)] bg-[color:color-mix(in_srgb,var(--panel)_92%,var(--accent)_8%)]"
                  >
                    <button
                      type="button"
                      className="ghost absolute right-2 top-2 z-10 inline-flex h-6 w-6 min-w-0 items-center justify-center rounded-full border-0 bg-[color:color-mix(in_srgb,var(--panel)_82%,black_18%)] p-0 text-white"
                      title={`Remove ${attachment.name}`}
                      onClick={() => onRemoveAttachment(attachment.id)}
                    >
                      <X size={12} />
                    </button>
                    {attachment.previewType === "image" && attachment.previewUrl ? (
                      <img className="block h-24 w-full object-cover" src={attachment.previewUrl} alt={attachment.name} loading="lazy" />
                    ) : (
                      <div className="flex h-24 items-center justify-center bg-[color:color-mix(in_srgb,var(--panel)_82%,var(--accent)_10%)] px-3 text-center text-[11px] font-semibold uppercase tracking-[0.04em] text-[color:var(--muted)]">
                        {attachment.placeholderLabel}
                      </div>
                    )}
                    <div className="grid gap-1 px-3 py-2">
                      <strong className="truncate text-[12px] text-[color:var(--ink)]" title={attachment.name}>
                        {attachment.name}
                      </strong>
                      <span className="text-[11px] text-[color:var(--muted)]">{attachment.sizeLabel}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          <div className="border-t border-[color:var(--border)] px-4 py-3">
            <input
              ref={attachmentInputRef as RefObject<HTMLInputElement>}
              type="file"
              multiple
              onChange={onAttachmentInputChange}
              className="hidden"
            />
            <div className="flex items-center gap-3 rounded-[20px] border border-[color:var(--border)] bg-[color:var(--panel)] px-3 py-2 shadow-[var(--shadow)] max-[640px]:flex-col max-[640px]:items-stretch">
              <button
                type="button"
                className="ghost inline-flex h-10 w-10 min-w-0 items-center justify-center rounded-full p-0"
                title="Attach files"
                onClick={() => attachmentInputRef.current?.click()}
                disabled={composerDisabled}
              >
                <Upload size={15} />
              </button>
              <input
                type="text"
                className="min-w-0 flex-1 border-0 bg-transparent px-1 text-[14px] text-[color:var(--ink)] shadow-none outline-none placeholder:text-[color:var(--muted)]"
                placeholder="Message BenchOS..."
                value={inputValue}
                onChange={(event) => onInputChange(event.target.value)}
                onKeyDown={(event: KeyboardEvent<HTMLInputElement>) => {
                  if (busy && (event.key === "Backspace" || event.key === "Delete")) {
                    event.preventDefault();
                    onStop();
                    return;
                  }
                  if (event.key === "Enter") {
                    onSend();
                  }
                }}
                disabled={inputDisabled}
                readOnly={busy}
              />
              {busy ? (
                <button
                  type="button"
                  className="ghost inline-flex h-10 w-10 min-w-0 items-center justify-center rounded-full p-0 text-[color:var(--danger-text)] max-[640px]:w-full"
                  title="Stop response"
                  aria-label="Stop response"
                  onClick={onStop}
                >
                  <Square size={13} fill="currentColor" />
                </button>
              ) : (
                <button
                  type="button"
                  className="primary h-10 rounded-full px-4 py-0 text-[13px] font-semibold max-[640px]:w-full"
                  onClick={onSend}
                  disabled={composerDisabled}
                >
                  Send
                </button>
              )}
            </div>
          </div>
          <div
            className="absolute inset-y-0 right-0 z-10 block w-3 cursor-ew-resize max-[640px]:hidden"
            onPointerDown={handleResizeStart("right")}
          />
          <div
            className="absolute inset-x-0 bottom-0 z-10 block h-3 cursor-ns-resize max-[640px]:hidden"
            onPointerDown={handleResizeStart("bottom")}
          />
          <div
            className="absolute bottom-0 right-0 z-20 block h-5 w-5 cursor-nwse-resize max-[640px]:hidden"
            onPointerDown={handleResizeStart("corner")}
          />
        </section>
      ) : null}

      {mode === "minimized" ? (
        <div className="pointer-events-auto fixed bottom-4 right-4 z-[160] flex items-center gap-2 rounded-full border border-[color:var(--border)] bg-[color:color-mix(in_srgb,var(--panel)_94%,white_6%)] px-3 py-2 shadow-[var(--shadow)] max-[640px]:left-3 max-[640px]:right-3 max-[640px]:bottom-3">
          <button
            type="button"
            className="ghost inline-flex items-center gap-2 rounded-full border-0 px-2 py-1 text-[13px] font-semibold text-[color:var(--ink)]"
            onClick={() => onModeChange("open")}
          >
            <MessageCircle size={14} />
            <span>BenchOS chat</span>
            {launcherBadge ? (
              <span className="inline-flex min-w-5 items-center justify-center rounded-full bg-[color:var(--accent)] px-1.5 py-0.5 text-[11px] font-semibold text-white">
                {launcherBadge}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            className="ghost inline-flex h-8 w-8 min-w-0 items-center justify-center rounded-full p-0"
            title="Close chat"
            onClick={() => onModeChange("closed")}
          >
            <X size={13} />
          </button>
        </div>
      ) : null}

      {mode === "closed" && showClosedLauncher ? (
        <button
          type="button"
          className="pointer-events-auto fixed bottom-4 right-4 z-[160] inline-flex h-14 w-14 items-center justify-center rounded-full border border-[color:color-mix(in_srgb,var(--accent)_45%,var(--border))] bg-[color:var(--accent)] text-white shadow-[var(--shadow)] transition-transform duration-150 hover:translate-y-[-1px] max-[640px]:bottom-3 max-[640px]:right-3"
          title="Open BenchOS chat"
          onClick={() => onModeChange("open")}
        >
          <MessageCircle size={20} />
          {launcherBadge ? (
            <span className="absolute -right-1 -top-1 inline-flex min-w-6 items-center justify-center rounded-full border border-white bg-[color:#8b1e2d] px-1.5 py-0.5 text-[11px] font-semibold text-white">
              {launcherBadge}
            </span>
          ) : null}
        </button>
      ) : null}
    </>
  );
}
