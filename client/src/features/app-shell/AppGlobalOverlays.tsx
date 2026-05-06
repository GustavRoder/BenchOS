import { useEffect, useState } from "react";
import type { ComponentProps, FormEvent } from "react";
import { Frown, Meh, Smile } from "lucide-react";

import EntryImportModal from "../../components/EntryImportModal";
import FeedbackModal from "../../components/FeedbackModal";
import GlobalChatbox from "../../components/GlobalChatbox";
import RegistryImportModal from "../../components/RegistryImportModal";
import {
  appendBookingFeedback,
  hasBookingFeedback,
  type BookingFeedbackRating
} from "../../utils/equipmentCalendarBooking";
import { EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT } from "../../utils/equipmentCalendarEvents";
import {
  fetchEquipmentCalendarPendingFeedback,
  updateEquipmentCalendarBooking,
  type EquipmentCalendarBooking
} from "../../api";
import { formatFileBytes, getChatAttachmentPlaceholderLabel } from "../chat/chatWorkspace";
import ShareModal from "../share/ShareModal";
import TemplateVariableModal from "../template/TemplateVariableModal";
import CustomThemeModal from "../theme/CustomThemeModal";
import type { DashboardView } from "../../components/DashboardNav";
import type { ChatWorkspaceController } from "../../hooks/useChatWorkspace";
import type { ShareModalController } from "../../hooks/useShareModal";
import type { TemplateVariableModalController } from "../../hooks/useTemplateVariableModal";
import type { RegistryItem } from "../../types";

type AppGlobalOverlaysProps = {
  activeView: DashboardView;
  registry: RegistryItem[];
  chat: ChatWorkspaceController;
  feedbackModalOpen: boolean;
  feedbackSubmitting: boolean;
  feedbackStatus: string | null;
  feedbackDefaultCategory?: string | null;
  entryImportModalProps: ComponentProps<typeof EntryImportModal>;
  registryImportModalProps: ComponentProps<typeof RegistryImportModal>;
  share: ShareModalController;
  templateVariables: TemplateVariableModalController;
  customThemeModalProps: ComponentProps<typeof CustomThemeModal>;
  onCloseFeedbackModal: () => void;
  onSubmitFeedback: (payload: { subject: string; message: string; category?: string; anonymous: boolean }) => Promise<void>;
};

export default function AppGlobalOverlays({
  activeView,
  registry,
  chat,
  feedbackModalOpen,
  feedbackSubmitting,
  feedbackStatus,
  feedbackDefaultCategory,
  entryImportModalProps,
  registryImportModalProps,
  share,
  templateVariables,
  customThemeModalProps,
  onCloseFeedbackModal,
  onSubmitFeedback
}: AppGlobalOverlaysProps) {
  const [bookingFeedback, setBookingFeedback] = useState<EquipmentCalendarBooking | null>(null);
  const [bookingFeedbackRating, setBookingFeedbackRating] = useState<BookingFeedbackRating | null>(null);
  const [bookingFeedbackComment, setBookingFeedbackComment] = useState("");
  const [bookingFeedbackSubmitting, setBookingFeedbackSubmitting] = useState(false);
  const [bookingFeedbackStatus, setBookingFeedbackStatus] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadFeedback = async () => {
      try {
        const pending = await fetchEquipmentCalendarPendingFeedback();
        if (cancelled) return;
        if (pending.booking && !hasBookingFeedback(pending.booking.notes)) {
          setBookingFeedback(pending.booking);
          return;
        }
        setBookingFeedback(null);
      } catch {
        if (!cancelled) setBookingFeedback(null);
      }
    };
    void loadFeedback();

    const handleStoreChanged = () => {
      void loadFeedback();
    };

    window.addEventListener(EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT, handleStoreChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT, handleStoreChanged);
    };
  }, []);

  const saveBookingFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!bookingFeedback || !bookingFeedbackRating) {
      setBookingFeedbackStatus("Choose a mood before continuing.");
      return;
    }
    setBookingFeedbackSubmitting(true);
    try {
      await updateEquipmentCalendarBooking(bookingFeedback.id, {
        notes: appendBookingFeedback(bookingFeedback.notes, bookingFeedbackRating, bookingFeedbackComment)
      });
      setBookingFeedback(null);
      setBookingFeedbackRating(null);
      setBookingFeedbackComment("");
      setBookingFeedbackStatus("Feedback saved.");
      window.dispatchEvent(new Event(EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT));
    } catch (error) {
      setBookingFeedbackStatus(error instanceof Error ? error.message : "Failed to save booking feedback.");
    } finally {
      setBookingFeedbackSubmitting(false);
    }
  };

  return (
    <>
      {activeView !== "chat" ? (
        <GlobalChatbox
          mode={chat.globalChatboxMode}
          showClosedLauncher={false}
          unreadCount={chat.globalChatUnreadCount}
          messages={chat.chatMessages}
          inputValue={chat.chatInput}
          attachments={chat.chatAttachments.map((attachment) => ({
            id: attachment.id,
            name: attachment.name,
            previewType: attachment.previewType,
            previewUrl: attachment.previewUrl,
            placeholderLabel: getChatAttachmentPlaceholderLabel(attachment),
            sizeLabel: formatFileBytes(attachment.sizeBytes)
          }))}
          busy={chat.chatBusy}
          historyLoading={chat.chatHistoryLoading}
          historyClearing={chat.chatHistoryClearing}
          error={chat.chatError}
          attachmentStatus={chat.chatAttachmentStatus}
          attachmentInputRef={chat.chatAttachmentInputRef}
          messagesContainerRef={chat.globalChatMessagesContainerRef}
          onModeChange={chat.handleGlobalChatboxModeChange}
          onInputChange={chat.setChatInput}
          onSend={chat.handleChatSend}
          onStop={chat.handleStopChat}
          onAction={chat.handleChatAction}
          onOpenArtifact={chat.handleOpenChatArtifact}
          onRemoveAttachment={chat.handleRemoveChatAttachment}
          onAttachmentInputChange={chat.handleChatAttachmentInputChange}
        />
      ) : null}
      <EntryImportModal {...entryImportModalProps} />
      <RegistryImportModal {...registryImportModalProps} />
      <FeedbackModal
        open={feedbackModalOpen}
        submitting={feedbackSubmitting}
        status={feedbackStatus}
        defaultCategory={feedbackDefaultCategory}
        onClose={onCloseFeedbackModal}
        onSubmit={onSubmitFeedback}
      />
      <ShareModal share={share} />
      <TemplateVariableModal registry={registry} templateVariables={templateVariables} />
      <CustomThemeModal {...customThemeModalProps} />
    </>
  );
}
