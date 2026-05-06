import type { Entry, Template, User } from "../../types";

export type ShareTarget = {
  type: "entry" | "template";
  id: number;
  name: string;
  ownerUserId: number | null;
};

export function buildShareTargetForEntry(entry: Entry): ShareTarget {
  return {
    type: "entry",
    id: entry.id,
    name: entry.title?.trim() || `Entry #${entry.id}`,
    ownerUserId: entry.createdByUserId ?? null
  };
}

export function buildShareTargetForTemplate(template: Template): ShareTarget {
  return {
    type: "template",
    id: template.id,
    name: template.name?.trim() || `Template #${template.id}`,
    ownerUserId: template.createdByUserId ?? null
  };
}

export function getShareCandidateUsers(users: User[], ownerUserId: number | null): User[] {
  return users
    .filter((candidate) => candidate.id !== ownerUserId)
    .sort((left, right) => left.name.localeCompare(right.name));
}

export function getSharePickerLabel(
  shareAllUsers: boolean,
  shareCandidateCount: number,
  shareSelectedUserIds: number[]
): string {
  if (shareAllUsers) {
    return `All users (${shareCandidateCount})`;
  }
  if (shareSelectedUserIds.length > 0) {
    return `${shareSelectedUserIds.length} user${shareSelectedUserIds.length === 1 ? "" : "s"} selected`;
  }
  return "Select users";
}

export function resolveShareEmails(
  selectedUserIds: number[],
  usersById: Map<number, User>
): string[] {
  return Array.from(new Set(selectedUserIds))
    .map((userId) => usersById.get(userId)?.email?.trim())
    .filter((email): email is string => Boolean(email));
}
