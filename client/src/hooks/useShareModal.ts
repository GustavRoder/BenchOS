import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";

import {
  createEntryShare,
  createTemplateShare,
  deleteEntryShare,
  deleteTemplateShare,
  fetchEntryShares,
  fetchTemplateShares
} from "../api";
import {
  buildShareTargetForEntry,
  buildShareTargetForTemplate,
  getShareCandidateUsers,
  getSharePickerLabel,
  resolveShareEmails,
  type ShareTarget
} from "../features/share/shareModalUtils";
import type { Entry, Share, Template, User } from "../types";

type UseShareModalOptions = {
  user: User | null;
  notebookUsers: User[];
  refreshNotebookUsers: () => Promise<unknown>;
};

export type ShareModalController = {
  shareOpen: boolean;
  shareTarget: ShareTarget | null;
  shareItems: Share[];
  shareStatus: string | null;
  shareSelectedUserIds: number[];
  shareAllUsers: boolean;
  shareUserPickerOpen: boolean;
  sharePermission: "read" | "write";
  shareUserPickerRef: RefObject<HTMLDivElement>;
  shareCandidateUsers: User[];
  sharePickerLabel: string;
  sharedUserIds: Set<number>;
  closeShareModal: () => void;
  toggleShareUserPicker: () => void;
  handleSharePermissionChange: (value: "read" | "write") => void;
  handleShareAllUsersChange: (checked: boolean) => void;
  handleShareCandidateToggle: (userId: number, checked: boolean) => void;
  openShareForEntry: (entry: Entry) => Promise<void>;
  openShareForTemplate: (template: Template) => Promise<void>;
  handleShareSave: () => Promise<void>;
  handleShareRemove: (shareId: number) => Promise<void>;
};

export function useShareModal(options: UseShareModalOptions): ShareModalController {
  const { user, notebookUsers, refreshNotebookUsers } = options;

  const [shareOpen, setShareOpen] = useState(false);
  const [shareTarget, setShareTarget] = useState<ShareTarget | null>(null);
  const [shareSelectedUserIds, setShareSelectedUserIds] = useState<number[]>([]);
  const [shareAllUsers, setShareAllUsers] = useState(false);
  const [shareUserPickerOpen, setShareUserPickerOpen] = useState(false);
  const [sharePermission, setSharePermission] = useState<"read" | "write">("read");
  const [shareItems, setShareItems] = useState<Share[]>([]);
  const [shareStatus, setShareStatus] = useState<string | null>(null);
  const shareUserPickerRef = useRef<HTMLDivElement | null>(null);

  const sharedUserIds = useMemo(() => new Set(shareItems.map((item) => item.userId)), [shareItems]);
  const shareUserById = useMemo(() => {
    const map = new Map<number, User>();
    notebookUsers.forEach((item) => map.set(item.id, item));
    return map;
  }, [notebookUsers]);
  const shareCandidateUsers = useMemo(() => {
    const ownerUserId = shareTarget?.ownerUserId ?? user?.id ?? null;
    return getShareCandidateUsers(notebookUsers, ownerUserId);
  }, [notebookUsers, shareTarget?.ownerUserId, user?.id]);
  const sharePickerLabel = useMemo(
    () => getSharePickerLabel(shareAllUsers, shareCandidateUsers.length, shareSelectedUserIds),
    [shareAllUsers, shareCandidateUsers.length, shareSelectedUserIds]
  );

  useEffect(() => {
    if (!shareUserPickerOpen) return;
    const handleOutsideClick = (event: MouseEvent) => {
      const targetNode = event.target as Node | null;
      if (!targetNode) return;
      if (shareUserPickerRef.current?.contains(targetNode)) return;
      setShareUserPickerOpen(false);
    };
    document.addEventListener("mousedown", handleOutsideClick);
    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
    };
  }, [shareUserPickerOpen]);

  const resetShareForm = useCallback(() => {
    setShareSelectedUserIds([]);
    setShareAllUsers(false);
    setShareUserPickerOpen(false);
    setSharePermission("read");
    setShareStatus(null);
  }, []);

  const closeShareModal = useCallback(() => {
    setShareOpen(false);
    setShareTarget(null);
    setShareUserPickerOpen(false);
    setShareStatus(null);
  }, []);

  const loadShareState = useCallback(
    async (target: ShareTarget) => {
      setShareTarget(target);
      setShareOpen(true);
      resetShareForm();
      const [sharesResult] = await Promise.allSettled([
        target.type === "entry" ? fetchEntryShares(target.id) : fetchTemplateShares(target.id),
        refreshNotebookUsers()
      ]);
      if (sharesResult.status === "fulfilled") {
        setShareItems(sharesResult.value);
        return;
      }
      setShareItems([]);
      setShareStatus("Unable to load shares.");
    },
    [refreshNotebookUsers, resetShareForm]
  );

  const openShareForEntry = useCallback(
    async (entry: Entry) => {
      await loadShareState(buildShareTargetForEntry(entry));
    },
    [loadShareState]
  );

  const openShareForTemplate = useCallback(
    async (template: Template) => {
      await loadShareState(buildShareTargetForTemplate(template));
    },
    [loadShareState]
  );

  const toggleShareUserPicker = useCallback(() => {
    setShareUserPickerOpen((prev) => !prev);
  }, []);

  const handleSharePermissionChange = useCallback((value: "read" | "write") => {
    setSharePermission(value);
  }, []);

  const handleShareAllUsersChange = useCallback(
    (checked: boolean) => {
      setShareAllUsers(checked);
      if (checked) {
        setShareSelectedUserIds(shareCandidateUsers.map((candidate) => candidate.id));
        return;
      }
      setShareSelectedUserIds([]);
    },
    [shareCandidateUsers]
  );

  const handleShareCandidateToggle = useCallback((userId: number, checked: boolean) => {
    setShareSelectedUserIds((prev) => {
      if (checked) {
        if (prev.includes(userId)) return prev;
        return [...prev, userId];
      }
      return prev.filter((candidateId) => candidateId !== userId);
    });
  }, []);

  const handleShareSave = useCallback(async () => {
    if (!shareTarget) return;
    const selectedUserIds = shareAllUsers ? shareCandidateUsers.map((candidate) => candidate.id) : shareSelectedUserIds;
    const selectedEmails = resolveShareEmails(selectedUserIds, shareUserById);
    if (selectedUserIds.length === 0) {
      setShareStatus("Select users or enable share with all users.");
      return;
    }
    if (selectedEmails.length === 0) {
      setShareStatus("No valid user emails found for the selected users.");
      return;
    }
    setShareStatus(null);
    try {
      const results = await Promise.allSettled(
        selectedEmails.map((email) =>
          shareTarget.type === "entry"
            ? createEntryShare(shareTarget.id, { userEmail: email, permission: sharePermission })
            : createTemplateShare(shareTarget.id, { userEmail: email, permission: sharePermission })
        )
      );
      const succeeded = results.filter((result) => result.status === "fulfilled").length;
      const failed = results.length - succeeded;
      const items =
        shareTarget.type === "entry"
          ? await fetchEntryShares(shareTarget.id)
          : await fetchTemplateShares(shareTarget.id);
      setShareItems(items);
      setShareSelectedUserIds([]);
      setShareAllUsers(false);
      setShareUserPickerOpen(false);
      if (failed === 0) {
        setShareStatus(`Shared with ${succeeded} user${succeeded === 1 ? "" : "s"}.`);
        return;
      }
      setShareStatus(`Shared with ${succeeded}/${results.length} users. ${failed} failed.`);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to share.";
      setShareStatus(message);
    }
  }, [
    shareAllUsers,
    shareCandidateUsers,
    sharePermission,
    shareSelectedUserIds,
    shareTarget,
    shareUserById
  ]);

  const handleShareRemove = useCallback(async (shareId: number) => {
    if (!shareTarget) return;
    try {
      if (shareTarget.type === "entry") {
        await deleteEntryShare(shareTarget.id, shareId);
        setShareItems(await fetchEntryShares(shareTarget.id));
        return;
      }
      await deleteTemplateShare(shareTarget.id, shareId);
      setShareItems(await fetchTemplateShares(shareTarget.id));
    } catch {
      setShareStatus("Unable to remove share.");
    }
  }, [shareTarget]);

  return {
    shareOpen,
    shareTarget,
    shareItems,
    shareStatus,
    shareSelectedUserIds,
    shareAllUsers,
    shareUserPickerOpen,
    sharePermission,
    shareUserPickerRef,
    shareCandidateUsers,
    sharePickerLabel,
    sharedUserIds,
    closeShareModal,
    toggleShareUserPicker,
    handleSharePermissionChange,
    handleShareAllUsersChange,
    handleShareCandidateToggle,
    openShareForEntry,
    openShareForTemplate,
    handleShareSave,
    handleShareRemove
  };
}
