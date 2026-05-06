import { getDisplayTodayDate } from "./equipmentDisplay.js";
import { listEquipmentDisplayTargets, resolveEquipmentDisplayCanonicalRef } from "./equipmentDisplayTargets.js";

type EquipmentDisplayRefreshEquipmentItem = {
  id: string;
  name: string;
};

type EquipmentDisplayRefreshBooking = {
  date: string;
  start: string;
  end: string;
  equipmentIds: string[];
};

export type EquipmentDisplayRefreshStore = {
  equipment: EquipmentDisplayRefreshEquipmentItem[];
  bookings: EquipmentDisplayRefreshBooking[];
};

export type EquipmentDisplayRefreshPlan = {
  refreshAt: Date;
  equipmentRefs: string[];
};

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ONLY = /^([01]\d|2[0-3]):[0-5]\d$/;

function getEquipmentDisplayLocalParts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  });
  const parts = formatter.formatToParts(date);
  const record = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: record.year ?? "1970",
    month: record.month ?? "01",
    day: record.day ?? "01",
    hour: record.hour ?? "00",
    minute: record.minute ?? "00",
    second: record.second ?? "00"
  };
}

function addDaysToDateOnly(date: string, days: number) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function zonedDateTimeToInstant(date: string, time: string, timeZone: string) {
  const [year, month, day] = date.split("-").map(Number);
  const [hour, minute] = time.split(":").map(Number);
  let guess = new Date(Date.UTC(year, month - 1, day, hour, minute, 0));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const local = getEquipmentDisplayLocalParts(guess, timeZone);
    const targetMinutes = Date.UTC(year, month - 1, day, hour, minute, 0) / 60000;
    const localMinutes =
      Date.UTC(
        Number(local.year),
        Number(local.month) - 1,
        Number(local.day),
        Number(local.hour),
        Number(local.minute),
        Number(local.second)
      ) / 60000;
    const diffMinutes = targetMinutes - localMinutes;
    if (diffMinutes === 0) return guess;
    guess = new Date(guess.getTime() + diffMinutes * 60_000);
  }
  return guess;
}

function collectConfiguredEquipmentRefs(store: EquipmentDisplayRefreshStore) {
  const configuredTargets = new Set(listEquipmentDisplayTargets().map((target) => target.publicRef));
  const equipmentRefById = new Map<string, string>();

  for (const item of store.equipment) {
    const ref = resolveEquipmentDisplayCanonicalRef(item.name);
    if (!configuredTargets.has(ref)) continue;
    equipmentRefById.set(item.id, ref);
  }

  return equipmentRefById;
}

function considerRefreshCandidate(
  state: { timestamp: number | null; equipmentRefs: Set<string> },
  instant: Date,
  equipmentRefs: Iterable<string>,
  now: Date
) {
  const timestamp = instant.getTime();
  if (timestamp <= now.getTime() + 1000) return;
  if (state.timestamp == null || timestamp < state.timestamp) {
    state.timestamp = timestamp;
    state.equipmentRefs = new Set(equipmentRefs);
    return;
  }
  if (timestamp !== state.timestamp) return;
  for (const equipmentRef of equipmentRefs) {
    state.equipmentRefs.add(equipmentRef);
  }
}

export function findNextEquipmentDisplayRefreshPlan(
  store: EquipmentDisplayRefreshStore,
  timeZone: string,
  now = new Date()
): EquipmentDisplayRefreshPlan | null {
  const equipmentRefById = collectConfiguredEquipmentRefs(store);
  const state: { timestamp: number | null; equipmentRefs: Set<string> } = {
    timestamp: null,
    equipmentRefs: new Set()
  };

  for (const booking of store.bookings) {
    if (!DATE_ONLY.test(booking.date)) continue;
    const equipmentRefs = new Set(
      booking.equipmentIds.map((equipmentId) => equipmentRefById.get(equipmentId)).filter((value): value is string => Boolean(value))
    );
    if (equipmentRefs.size === 0) continue;
    for (const time of [booking.start, booking.end]) {
      if (!TIME_ONLY.test(time)) continue;
      considerRefreshCandidate(state, zonedDateTimeToInstant(booking.date, time, timeZone), equipmentRefs, now);
    }
  }

  const today = getDisplayTodayDate(timeZone, now);
  const nextMidnight = zonedDateTimeToInstant(addDaysToDateOnly(today, 1), "00:00", timeZone);
  considerRefreshCandidate(state, nextMidnight, new Set(equipmentRefById.values()), now);

  if (state.timestamp == null || state.equipmentRefs.size === 0) return null;
  return {
    refreshAt: new Date(state.timestamp),
    equipmentRefs: [...state.equipmentRefs].sort()
  };
}
