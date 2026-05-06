import { deflateSync } from "node:zlib";
import { findEquipmentDisplayTarget } from "./equipmentDisplayTargets.js";

export type EquipmentDisplayItem = {
  id: string;
  name: string;
  location: string;
  manufacturer: string;
};

export type EquipmentDisplayBooking = {
  id: string;
  title: string;
  date: string;
  start: string;
  end: string;
  equipmentIds: string[];
  notes: string;
  bookedByName?: string;
};

export type EquipmentDisplayStore = {
  equipment: EquipmentDisplayItem[];
  bookings: EquipmentDisplayBooking[];
};

export type EquipmentDisplayStatusState = "active" | "upcoming" | "idle";

export type EquipmentDisplayStatus = {
  state: EquipmentDisplayStatusState;
  heading: string;
  primary: string;
  secondary: string;
};

export type EquipmentDisplayRow = {
  id: string;
  timeLabel: string;
  personLabel: string;
  detailLabel: string;
  active: boolean;
  upcoming: boolean;
};

export type EquipmentDisplayModel = {
  equipment: EquipmentDisplayItem;
  date: string;
  dateLabel: string;
  status: EquipmentDisplayStatus;
  rows: EquipmentDisplayRow[];
  footerLabel: string;
  generatedLabel: string;
  currentTimeLabel: string | null;
};

export type EquipmentDisplayRenderOptions = {
  equipmentRef: string;
  date?: string | null;
  at?: string | null;
  timeZone?: string | null;
  generatedAt?: Date;
};

const WIDTH = 800;
const HEIGHT = 480;
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const TIME_ONLY = /^([01]\d|2[0-3]):[0-5]\d$/;
const DEFAULT_TIME_ZONE = "America/New_York";

const FONT: Record<string, string[]> = {
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
  "!": ["00100", "00100", "00100", "00100", "00100", "00000", "00100"],
  "#": ["01010", "11111", "01010", "01010", "11111", "01010", "01010"],
  "&": ["01100", "10010", "10100", "01000", "10101", "10010", "01101"],
  "(": ["00010", "00100", "01000", "01000", "01000", "00100", "00010"],
  ")": ["01000", "00100", "00010", "00010", "00010", "00100", "01000"],
  "+": ["00000", "00100", "00100", "11111", "00100", "00100", "00000"],
  ",": ["00000", "00000", "00000", "00000", "00110", "00100", "01000"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "01100", "01100"],
  "/": ["00001", "00010", "00100", "01000", "10000", "00000", "00000"],
  ":": ["00000", "01100", "01100", "00000", "01100", "01100", "00000"],
  "?": ["01110", "10001", "00001", "00010", "00100", "00000", "00100"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00010", "00100", "01000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["00110", "01000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00010", "01100"],
  "A": ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  "B": ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  "C": ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  "D": ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  "E": ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  "F": ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  "G": ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  "H": ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  "I": ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  "J": ["00001", "00001", "00001", "00001", "10001", "10001", "01110"],
  "K": ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  "L": ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  "M": ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  "N": ["10001", "10001", "11001", "10101", "10011", "10001", "10001"],
  "O": ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  "P": ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  "Q": ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  "R": ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  "S": ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  "T": ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  "U": ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  "V": ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  "W": ["10001", "10001", "10001", "10101", "10101", "10101", "01010"],
  "X": ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  "Y": ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  "Z": ["11111", "00001", "00010", "00100", "01000", "10000", "11111"]
};

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let index = 0; index < 256; index += 1) {
    let crc = index;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc & 1) === 1 ? 0xedb88320 ^ (crc >>> 1) : crc >>> 1;
    }
    table[index] = crc >>> 0;
  }
  return table;
})();

class MonoBitmap {
  width: number;
  height: number;
  pixels: Uint8Array;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.pixels = new Uint8Array(width * height);
    this.pixels.fill(255);
  }

  fillRect(x: number, y: number, width: number, height: number, value: number) {
    const left = Math.max(0, Math.floor(x));
    const top = Math.max(0, Math.floor(y));
    const right = Math.min(this.width, Math.ceil(x + width));
    const bottom = Math.min(this.height, Math.ceil(y + height));
    for (let row = top; row < bottom; row += 1) {
      const offset = row * this.width;
      for (let column = left; column < right; column += 1) {
        this.pixels[offset + column] = value;
      }
    }
  }

  strokeRect(x: number, y: number, width: number, height: number, thickness: number, value: number) {
    this.fillRect(x, y, width, thickness, value);
    this.fillRect(x, y + height - thickness, width, thickness, value);
    this.fillRect(x, y, thickness, height, value);
    this.fillRect(x + width - thickness, y, thickness, height, value);
  }
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff;
  for (let index = 0; index < buffer.length; index += 1) {
    crc = CRC32_TABLE[(crc ^ buffer[index]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBuffer = Buffer.from(type, "ascii");
  const crcBuffer = Buffer.alloc(4);
  crcBuffer.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])), 0);
  return Buffer.concat([length, typeBuffer, data, crcBuffer]);
}

function encodePng(bitmap: MonoBitmap) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(bitmap.width, 0);
  header.writeUInt32BE(bitmap.height, 4);
  header[8] = 8;
  header[9] = 0;
  header[10] = 0;
  header[11] = 0;
  header[12] = 0;

  const raw = Buffer.alloc((bitmap.width + 1) * bitmap.height);
  for (let row = 0; row < bitmap.height; row += 1) {
    const pngOffset = row * (bitmap.width + 1);
    raw[pngOffset] = 0;
    raw.set(bitmap.pixels.subarray(row * bitmap.width, (row + 1) * bitmap.width), pngOffset + 1);
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
}

function normalizeDisplayText(value: string) {
  return value
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .toUpperCase()
    .replace(/\s+/g, " ")
    .trim();
}

function getGlyph(character: string) {
  return FONT[character] ?? FONT["?"];
}

function measureText(text: string, scale: number, tracking = 1) {
  const normalized = normalizeDisplayText(text);
  if (!normalized) return 0;
  return normalized.length * (5 * scale) + Math.max(0, normalized.length - 1) * tracking;
}

function drawChar(bitmap: MonoBitmap, x: number, y: number, character: string, scale: number, value: number) {
  const glyph = getGlyph(character);
  for (let row = 0; row < glyph.length; row += 1) {
    const bits = glyph[row];
    for (let column = 0; column < bits.length; column += 1) {
      if (bits[column] !== "1") continue;
      bitmap.fillRect(x + column * scale, y + row * scale, scale, scale, value);
    }
  }
}

function drawText(
  bitmap: MonoBitmap,
  x: number,
  y: number,
  text: string,
  options?: { scale?: number; tracking?: number; value?: number }
) {
  const scale = options?.scale ?? 2;
  const tracking = options?.tracking ?? 1;
  const value = options?.value ?? 0;
  const normalized = normalizeDisplayText(text);
  let cursorX = x;
  for (const character of normalized) {
    drawChar(bitmap, cursorX, y, character, scale, value);
    cursorX += 5 * scale + tracking;
  }
}

function truncateText(text: string, maxWidth: number, scale: number, tracking = 1) {
  const normalized = normalizeDisplayText(text);
  if (measureText(normalized, scale, tracking) <= maxWidth) return normalized;
  let output = normalized;
  while (output.length > 0 && measureText(`${output}...`, scale, tracking) > maxWidth) {
    output = output.slice(0, -1).trimEnd();
  }
  return output ? `${output}...` : "...";
}

function wrapText(text: string, maxWidth: number, scale: number, maxLines: number, tracking = 1) {
  const normalized = normalizeDisplayText(text);
  if (!normalized) return [""];
  const words = normalized.split(" ");
  const lines: string[] = [];
  let current = "";

  while (words.length > 0) {
    const word = words.shift()!;
    const candidate = current ? `${current} ${word}` : word;
    if (measureText(candidate, scale, tracking) <= maxWidth) {
      current = candidate;
      continue;
    }
    if (!current) {
      lines.push(truncateText(word, maxWidth, scale, tracking));
    } else {
      lines.push(current);
      current = word;
    }
    if (lines.length === maxLines) {
      return lines;
    }
  }

  if (current) {
    lines.push(current);
  }

  if (lines.length <= maxLines) return lines;
  const fitted = lines.slice(0, maxLines);
  fitted[maxLines - 1] = truncateText(fitted[maxLines - 1], maxWidth, scale, tracking);
  return fitted;
}

function timeToMinutes(value: string) {
  if (!TIME_ONLY.test(value)) {
    throw new Error(`Invalid time: ${value}`);
  }
  const [hours, minutes] = value.split(":").map(Number);
  return hours * 60 + minutes;
}

function getLocalDateParts(date: Date, timeZone: string) {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  });
  const parts = formatter.formatToParts(date);
  const record = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    year: record.year ?? "1970",
    month: record.month ?? "01",
    day: record.day ?? "01",
    hour: record.hour ?? "00",
    minute: record.minute ?? "00"
  };
}

export function getDisplayTodayDate(timeZone = DEFAULT_TIME_ZONE, now = new Date()) {
  const parts = getLocalDateParts(now, timeZone);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

function formatDisplayDateLabel(date: string, timeZone: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric"
  }).format(value);
}

function formatGeneratedLabel(generatedAt: Date, timeZone: string) {
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit"
  }).format(generatedAt);
}

function formatDisplayShortDateLabel(date: string, timeZone: string) {
  const [year, month, day] = date.split("-").map(Number);
  const value = new Date(Date.UTC(year, month - 1, day, 12, 0, 0));
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    month: "short",
    day: "numeric"
  }).format(value);
}

export function normalizeEquipmentDisplayRef(value: string) {
  return normalizeDisplayText(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function resolveEquipmentDisplayItem(store: EquipmentDisplayStore, equipmentRef: string) {
  const trimmed = equipmentRef.trim();
  if (!trimmed) return null;
  const target = findEquipmentDisplayTarget(trimmed);
  const refs = Array.from(new Set([trimmed, ...(target?.aliases ?? [])]));
  for (const ref of refs) {
    const lowered = ref.toLowerCase();
    const normalizedRef = normalizeEquipmentDisplayRef(ref);
    const match =
      store.equipment.find((item) => item.id === ref) ??
      store.equipment.find((item) => item.name.trim().toLowerCase() === lowered) ??
      store.equipment.find((item) => normalizeEquipmentDisplayRef(item.name) === normalizedRef) ??
      null;
    if (match) return match;
  }
  return null;
}

function buildStatus(
  bookings: EquipmentDisplayBooking[],
  active: EquipmentDisplayBooking | null,
  next: EquipmentDisplayBooking | null,
  currentTimeLabel: string | null,
  timeZone: string
): EquipmentDisplayStatus {
  if (active) {
    const primary = active.bookedByName?.trim() || active.title.trim() || "BOOKED";
    const detail = active.title.trim() && active.bookedByName?.trim() ? `RUN: ${active.title.trim()}` : "CURRENT BOOKING";
    return {
      state: "active",
      heading: "IN USE NOW",
      primary,
      secondary: `${detail}  UNTIL ${active.end}`
    };
  }
  if (next && currentTimeLabel) {
    const primary = next.bookedByName?.trim() || next.title.trim() || "NEXT BOOKING";
    const detail = next.title.trim() && next.bookedByName?.trim() ? `RUN: ${next.title.trim()}` : "NEXT BOOKING";
    return {
      state: "upcoming",
      heading: "AVAILABLE NOW",
      primary,
      secondary: `${detail}  STARTS ${formatDisplayShortDateLabel(next.date, timeZone)} ${next.start}`
    };
  }
  if (bookings.length > 0 && !currentTimeLabel) {
    const first = bookings[0];
    const primary = first.bookedByName?.trim() || `${bookings.length} BOOKINGS`;
    const detail = first.title.trim() && first.bookedByName?.trim() ? `RUN: ${first.title.trim()}` : "FIRST BOOKING";
    return {
      state: "upcoming",
      heading: bookings.length === 1 ? "NEXT BOOKING" : `${Math.min(bookings.length, 3)} UPCOMING BOOKINGS`,
      primary,
      secondary: `${detail}  ${formatDisplayShortDateLabel(first.date, timeZone)} ${first.start}`
    };
  }
  return {
    state: "idle",
    heading: currentTimeLabel ? "AVAILABLE NOW" : "NO UPCOMING BOOKINGS",
    primary: bookings.length > 0 ? "FREE AFTER LAST BOOKING" : "NO BOOKINGS",
    secondary: currentTimeLabel ? `AS OF ${currentTimeLabel}` : "NOTHING SCHEDULED"
  };
}

function compareBookingStarts(left: EquipmentDisplayBooking, right: EquipmentDisplayBooking) {
  const dateDiff = left.date.localeCompare(right.date);
  if (dateDiff !== 0) return dateDiff;
  const timeDiff = timeToMinutes(left.start) - timeToMinutes(right.start);
  if (timeDiff !== 0) return timeDiff;
  return timeToMinutes(left.end) - timeToMinutes(right.end);
}

function isBookingAfterCurrentMoment(booking: EquipmentDisplayBooking, date: string, currentMinutes: number) {
  if (booking.date > date) return true;
  if (booking.date < date) return false;
  return timeToMinutes(booking.start) > currentMinutes;
}

export function buildEquipmentDisplayModel(store: EquipmentDisplayStore, options: EquipmentDisplayRenderOptions) {
  const timeZone = options.timeZone?.trim() || DEFAULT_TIME_ZONE;
  const generatedAt = options.generatedAt ?? new Date();
  const equipment = resolveEquipmentDisplayItem(store, options.equipmentRef);
  if (!equipment) {
    throw new Error("Equipment not found.");
  }

  const date = options.date?.trim() || getDisplayTodayDate(timeZone, generatedAt);
  if (!DATE_ONLY.test(date)) {
    throw new Error("Date must use YYYY-MM-DD format.");
  }

  const currentTimeInput = options.at?.trim() || "";
  if (currentTimeInput && !TIME_ONLY.test(currentTimeInput)) {
    throw new Error("Time must use HH:MM format.");
  }

  const todayDate = getDisplayTodayDate(timeZone, generatedAt);
  const generatedAtParts = getLocalDateParts(generatedAt, timeZone);
  const currentTimeLabel = currentTimeInput
    ? currentTimeInput
    : date === todayDate
      ? `${generatedAtParts.hour}:${generatedAtParts.minute}`
      : null;
  const currentMinutes = currentTimeInput
    ? timeToMinutes(currentTimeInput)
    : date === todayDate && currentTimeLabel
      ? timeToMinutes(currentTimeLabel)
      : null;

  const bookings = store.bookings
    .filter((booking) => booking.date >= date && booking.equipmentIds.includes(equipment.id))
    .sort(compareBookingStarts);

  const active =
    currentMinutes == null
      ? null
      : bookings.find(
          (booking) =>
            booking.date === date &&
            currentMinutes >= timeToMinutes(booking.start) &&
            currentMinutes < timeToMinutes(booking.end)
        ) ?? null;
  const next =
    currentMinutes == null
      ? bookings[0] ?? null
      : bookings.find((booking) => isBookingAfterCurrentMoment(booking, date, currentMinutes)) ?? null;
  const visibleBookings =
    active == null
      ? (currentMinutes == null ? bookings : bookings.filter((booking) => isBookingAfterCurrentMoment(booking, date, currentMinutes))).slice(0, 3)
      : [
          active,
          ...bookings.filter((booking) => booking.id !== active.id && isBookingAfterCurrentMoment(booking, date, currentMinutes ?? 0)).slice(0, 2)
        ];

  return {
    equipment,
    date,
    dateLabel: formatDisplayDateLabel(date, timeZone),
    status: buildStatus(bookings, active, next, currentMinutes == null ? null : currentTimeLabel, timeZone),
    rows:
      visibleBookings.length > 0
        ? visibleBookings.map((booking) => ({
            id: booking.id,
            timeLabel: `${formatDisplayShortDateLabel(booking.date, timeZone)} ${booking.start}`,
            personLabel: booking.bookedByName?.trim() || "BOOKED",
            detailLabel: booking.title.trim() || "BOOKING",
            active: active?.id === booking.id,
            upcoming: active?.id !== booking.id && next?.id === booking.id
          }))
        : [
            {
              id: "empty",
              timeLabel: "--",
              personLabel: "NO BOOKINGS",
              detailLabel: "THE INSTRUMENT IS FREE",
              active: false,
              upcoming: false
            }
          ],
    footerLabel: "BENCHOS LAB",
    generatedLabel: formatGeneratedLabel(generatedAt, timeZone),
    currentTimeLabel: currentMinutes == null ? null : currentTimeLabel
  } satisfies EquipmentDisplayModel;
}

function renderPanelTitle(bitmap: MonoBitmap, model: EquipmentDisplayModel) {
  drawText(bitmap, 24, 18, model.equipment.name, { scale: 5 });
  drawText(bitmap, 548, 24, model.dateLabel, { scale: 2 });
}

function renderStatusCard(bitmap: MonoBitmap, model: EquipmentDisplayModel) {
  const top = 92;
  const left = 24;
  const width = 752;
  const height = 150;
  bitmap.strokeRect(left, top, width, height, 3, 0);

  if (model.status.state === "active") {
    bitmap.fillRect(left + 12, top + 12, width - 24, 34, 0);
    drawText(bitmap, left + 24, top + 20, model.status.heading, { scale: 2, value: 255 });
    const primaryLines = wrapText(model.status.primary, width - 40, 5, 2, 2);
    let y = top + 58;
    for (const line of primaryLines) {
      drawText(bitmap, left + 20, y, line, { scale: 5, tracking: 2 });
      y += 42;
    }
    drawText(bitmap, left + 20, top + 122, truncateText(model.status.secondary, width - 40, 2), { scale: 2 });
    return;
  }

  if (model.status.state === "upcoming") {
    drawText(bitmap, left + 20, top + 20, model.status.heading, { scale: 4 });
    drawText(bitmap, left + 20, top + 66, "NEXT UP:", { scale: 2 });
    const primaryLines = wrapText(model.status.primary, width - 40, 4, 2, 2);
    let y = top + 94;
    for (const line of primaryLines) {
      drawText(bitmap, left + 20, y, line, { scale: 4, tracking: 2 });
      y += 34;
    }
    drawText(bitmap, left + 20, top + 124, truncateText(model.status.secondary, width - 40, 2), { scale: 2 });
    return;
  }

  {
    drawText(bitmap, left + 20, top + 20, model.status.heading, { scale: 4 });
    const primaryLines = wrapText(model.status.primary, width - 40, 4, 2, 2);
    let y = top + 78;
    for (const line of primaryLines) {
      drawText(bitmap, left + 20, y, line, { scale: 4, tracking: 2 });
      y += 34;
    }
    drawText(bitmap, left + 20, top + 124, truncateText(model.status.secondary, width - 40, 2), { scale: 2 });
  }
}

function renderScheduleTable(bitmap: MonoBitmap, model: EquipmentDisplayModel) {
  const left = 24;
  const top = 262;
  const width = 752;
  const rowHeight = 28;
  bitmap.strokeRect(left, top, width, 166, 3, 0);
  drawText(bitmap, left + 16, top + 12, truncateText(`NEXT 3 BOOKINGS FOR ${model.equipment.name}`, width - 32, 2), { scale: 2 });
  bitmap.fillRect(left + 16, top + 40, width - 32, 2, 0);
  drawText(bitmap, left + 18, top + 50, "START", { scale: 2 });
  drawText(bitmap, left + 180, top + 50, "USER", { scale: 2 });
  drawText(bitmap, left + 448, top + 50, "RUN", { scale: 2 });

  let y = top + 78;
  for (const row of model.rows) {
    if (row.active) {
      bitmap.fillRect(left + 12, y - 6, width - 24, rowHeight, 0);
      drawText(bitmap, left + 18, y, row.timeLabel, { scale: 2, value: 255 });
      drawText(bitmap, left + 180, y, truncateText(row.personLabel, 246, 2), { scale: 2, value: 255 });
      drawText(bitmap, left + 448, y, truncateText(row.detailLabel, 290, 2), { scale: 2, value: 255 });
    } else {
      if (row.upcoming) {
        bitmap.strokeRect(left + 12, y - 6, width - 24, rowHeight, 2, 0);
      }
      drawText(bitmap, left + 18, y, row.timeLabel, { scale: 2 });
      drawText(bitmap, left + 180, y, truncateText(row.personLabel, 246, 2), { scale: 2 });
      drawText(bitmap, left + 448, y, truncateText(row.detailLabel, 290, 2), { scale: 2 });
    }
    y += rowHeight;
    if (y > top + 148) break;
  }
}

function renderFooter(bitmap: MonoBitmap, model: EquipmentDisplayModel) {
  drawText(bitmap, 24, 442, truncateText(model.footerLabel, 430, 2), { scale: 2 });
  drawText(bitmap, 476, 442, truncateText(`GENERATED ${model.generatedLabel}`, 300, 2), { scale: 2 });
}

export function renderEquipmentDisplayPng(store: EquipmentDisplayStore, options: EquipmentDisplayRenderOptions) {
  const model = buildEquipmentDisplayModel(store, options);
  const bitmap = new MonoBitmap(WIDTH, HEIGHT);
  bitmap.strokeRect(8, 8, WIDTH - 16, HEIGHT - 16, 3, 0);
  renderPanelTitle(bitmap, model);
  renderStatusCard(bitmap, model);
  renderScheduleTable(bitmap, model);
  renderFooter(bitmap, model);
  return encodePng(bitmap);
}
