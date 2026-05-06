import type { StorageRack } from "../../types";

function getFirstWord(value: string | null | undefined) {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) return "";
  return trimmed.split(/\s+/)[0] ?? "";
}

export function getStorageOwnerDisplayName(ownerUserName?: string | null, ownerLabel?: string | null) {
  const firstName = getFirstWord(ownerUserName);
  if (firstName) return firstName;
  const trimmedLabel = ownerLabel?.trim() ?? "";
  return trimmedLabel || "Unowned";
}

export function getStorageRackDisplayName(rack: Pick<StorageRack, "ownerUserName" | "ownerLabel">) {
  return getStorageOwnerDisplayName(rack.ownerUserName, rack.ownerLabel);
}
