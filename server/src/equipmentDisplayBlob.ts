import { put, type PutBlobResult } from "@vercel/blob";
import { resolveEquipmentDisplayBlobSlug } from "./equipmentDisplayTargets.js";

import {
  getDisplayTodayDate,
  renderEquipmentDisplayPng,
  resolveEquipmentDisplayItem,
  type EquipmentDisplayStore
} from "./equipmentDisplay.js";

export type EquipmentDisplayBlobPaths = {
  datedPathname: string;
  currentPathname: string;
};

export type PublishEquipmentDisplayToBlobOptions = {
  equipmentRef: string;
  date?: string | null;
  at?: string | null;
  timeZone?: string | null;
  prefix?: string | null;
  publishCurrentAlias?: boolean;
};

export type PublishEquipmentDisplayToBlobResult = {
  equipmentId: string;
  equipmentName: string;
  date: string;
  datedPathname: string;
  datedUrl: string;
  currentPathname: string;
  currentUrl: string | null;
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

function normalizeBlobPrefix(value: string | null | undefined) {
  const trimmed = (value ?? "").trim().replace(/^\/+|\/+$/g, "");
  return trimmed || "displays";
}

export function buildEquipmentDisplayBlobPaths(
  equipmentRef: string,
  date: string,
  prefix?: string | null
): EquipmentDisplayBlobPaths {
  if (!DATE_ONLY.test(date)) {
    throw new Error("Date must use YYYY-MM-DD format.");
  }
  const normalizedPrefix = normalizeBlobPrefix(prefix);
  const equipmentSlug = resolveEquipmentDisplayBlobSlug(equipmentRef) || "equipment";
  return {
    datedPathname: `${normalizedPrefix}/${equipmentSlug}/${date}.png`,
    currentPathname: `${normalizedPrefix}/${equipmentSlug}/current.png`
  };
}

function assertBlobConfigured() {
  if (process.env.BLOB_READ_WRITE_TOKEN?.trim()) return;
  throw new Error("Vercel Blob is not configured. Set BLOB_READ_WRITE_TOKEN.");
}

export function getEquipmentDisplayBlobErrorMessage(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}

export function isVercelBlobStoreSuspendedError(error: unknown) {
  return /vercel blob: this store has been suspended|store has been suspended/i.test(
    getEquipmentDisplayBlobErrorMessage(error)
  );
}

async function uploadPng(pathname: string, body: Buffer) {
  return put(pathname, body, {
    access: "public",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "image/png",
    cacheControlMaxAge: 60
  });
}

export async function publishEquipmentDisplayToBlob(
  store: EquipmentDisplayStore,
  options: PublishEquipmentDisplayToBlobOptions
): Promise<PublishEquipmentDisplayToBlobResult> {
  assertBlobConfigured();
  const timeZone = options.timeZone?.trim() || "America/New_York";
  const date = options.date?.trim() || getDisplayTodayDate(timeZone);
  const equipment = resolveEquipmentDisplayItem(store, options.equipmentRef);
  if (!equipment) {
    throw new Error("Equipment not found.");
  }

  const canonicalBlobRef = resolveEquipmentDisplayBlobSlug([options.equipmentRef, equipment.name, equipment.id]);
  const paths = buildEquipmentDisplayBlobPaths(canonicalBlobRef, date, options.prefix);
  const png = renderEquipmentDisplayPng(store, {
    equipmentRef: equipment.id,
    date,
    at: options.at,
    timeZone
  });

  const datedBlob = await uploadPng(paths.datedPathname, png);
  let currentBlob: PutBlobResult | null = null;
  if (options.publishCurrentAlias) {
    currentBlob = await uploadPng(paths.currentPathname, png);
  }

  return {
    equipmentId: equipment.id,
    equipmentName: equipment.name,
    date,
    datedPathname: paths.datedPathname,
    datedUrl: datedBlob.url,
    currentPathname: paths.currentPathname,
    currentUrl: currentBlob?.url ?? null
  };
}
