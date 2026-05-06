import { MessageCircle } from "lucide-react";

type WorkspaceSidebarChatActionProps = {
  compact?: boolean;
  onOpen: () => void;
};

export default function WorkspaceSidebarChatAction({
  compact = false,
  onOpen
}: WorkspaceSidebarChatActionProps) {
  return (
    <div className="workspace-sidebar-footer">
      <button
        className={`sidebar-toolbar-button workspace-sidebar-chat-button${compact ? " compact" : ""}`}
        type="button"
        onClick={onOpen}
        aria-label="Pop-up chat"
        title="Pop-up chat"
      >
        <MessageCircle size={14} strokeWidth={1.8} />
        <span className="sidebar-toolbar-label">Pop-up chat</span>
      </button>
    </div>
  );
}
