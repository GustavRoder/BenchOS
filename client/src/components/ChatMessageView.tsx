import { useEffect, useState } from "react";
import { ExternalLink, FileText, Image as ImageIcon } from "lucide-react";
import ChatMarkdown from "./ChatMarkdown";
import ChatThinkingSpinner from "./ChatThinkingSpinner";
import { fetchAgentFileBlob, type ChatMessage, type ChatMessageActionUi, type ChatMessageArtifactUi } from "../api";

type ChatMessageViewProps = {
  message: ChatMessage;
  disabled?: boolean;
  onAction?: (action: ChatMessageActionUi) => void;
  onOpenArtifact?: (artifact: ChatMessageArtifactUi) => void;
};

type ChatArtifactCardProps = {
  artifact: ChatMessageArtifactUi;
  onOpenArtifact?: (artifact: ChatMessageArtifactUi) => void;
};

function ChatArtifactCard({ artifact, onOpenArtifact }: ChatArtifactCardProps) {
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState<string | null>(null);

  useEffect(() => {
    if (artifact.kind !== "image") {
      setPreviewUrl(null);
      setPreviewError(null);
      return;
    }

    let active = true;
    let objectUrl: string | null = null;
    setPreviewUrl(null);
    setPreviewError(null);

    fetchAgentFileBlob(artifact.path)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setPreviewUrl(objectUrl);
        setPreviewError(null);
      })
      .catch((error) => {
        if (!active) return;
        setPreviewUrl(null);
        setPreviewError(error instanceof Error ? error.message : "Preview unavailable.");
      });

    return () => {
      active = false;
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [artifact.kind, artifact.path]);

  return (
    <div className="chat-artifact-card">
      <div className="chat-artifact-preview">
        {artifact.kind === "image" && previewUrl ? (
          <img src={previewUrl} alt={artifact.label} loading="lazy" />
        ) : (
          <div className="chat-artifact-placeholder">
            {artifact.kind === "image" ? <ImageIcon size={16} /> : <FileText size={16} />}
            <span>{artifact.kind === "image" ? "Image preview" : "Workspace file"}</span>
          </div>
        )}
      </div>
      <div className="chat-artifact-meta">
        <strong title={artifact.path}>{artifact.label}</strong>
        <span>{artifact.path}</span>
        {previewError ? <em>{previewError}</em> : null}
      </div>
      <button className="ghost chat-artifact-open" type="button" onClick={() => onOpenArtifact?.(artifact)}>
        <ExternalLink size={14} />
        <span>{artifact.kind === "image" ? "Open file" : "Open in sandbox"}</span>
      </button>
    </div>
  );
}

export default function ChatMessageView({ message, disabled = false, onAction, onOpenArtifact }: ChatMessageViewProps) {
  const actions = message.ui?.actions ?? [];
  const artifacts = message.ui?.artifacts ?? [];
  const pending = message.role === "assistant" ? message.ui?.pending ?? null : null;
  const showPendingSpinner = Boolean(pending) && message.content.trim().length === 0;

  return (
    <div className={`chat-message ${message.role}`}>
      <div className="chat-message-stack">
        <div className={`chat-bubble${showPendingSpinner ? " chat-bubble-pending" : ""}`}>
          {showPendingSpinner ? (
            <ChatThinkingSpinner
              spinnerName={pending?.spinnerName}
              ariaLabel={pending?.ariaLabel}
            />
          ) : (
            <ChatMarkdown content={message.content} isUser={message.role === "user"} />
          )}
        </div>
        {artifacts.length > 0 ? (
          <div className="chat-artifact-list">
            {artifacts.map((artifact) => (
              <ChatArtifactCard key={artifact.id} artifact={artifact} onOpenArtifact={onOpenArtifact} />
            ))}
          </div>
        ) : null}
        {actions.length > 0 ? (
          <div className="chat-action-list" aria-label="Suggested replies">
            {actions.map((action) => (
              <button
                key={action.id}
                className={`chat-action-chip chat-action-chip-${action.variant ?? "secondary"}`}
                type="button"
                disabled={disabled}
                onClick={() => onAction?.(action)}
              >
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}
