export type DateFormatPreference = "us" | "eu" | "ymd" | "ydm";

export const DEFAULT_DATE_FORMAT: DateFormatPreference = "us";

export const DATE_FORMAT_OPTIONS: Array<{
  id: DateFormatPreference;
  label: string;
  sample: string;
}> = [
  { id: "us", label: "MMM D, YYYY", sample: "Apr 18, 2026" },
  { id: "eu", label: "D MMM YYYY", sample: "18 Apr 2026" },
  { id: "ymd", label: "YYYY-MM-DD", sample: "2026-04-18" },
  { id: "ydm", label: "YYYY-DD-MM", sample: "2026-18-04" }
];

const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_LONG = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December"
];
const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

function coerceDate(value: Date | string) {
  if (value instanceof Date) return value;
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T12:00:00` : value;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function parseStoredDateFormat(raw: string | null): DateFormatPreference {
  if (raw === "us" || raw === "eu" || raw === "ymd" || raw === "ydm") return raw;
  if (raw === "iso") return "ymd";
  return DEFAULT_DATE_FORMAT;
}

export function getDateFormatLabel(dateFormat: DateFormatPreference) {
  return DATE_FORMAT_OPTIONS.find((option) => option.id === dateFormat)?.label ?? "MMM D, YYYY";
}

function isValidDateParts(year: number, month: number, day: number) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const candidate = new Date(year, month - 1, day, 12, 0, 0, 0);
  return candidate.getFullYear() === year && candidate.getMonth() === month - 1 && candidate.getDate() === day;
}

export function normalizeInputDateString(value: string, dateFormat: DateFormatPreference) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const first = Number(match[2]);
  const second = Number(match[3]);

  if (dateFormat === "ydm") {
    if (!isValidDateParts(year, second, first)) return null;
    return `${String(year).padStart(4, "0")}-${String(second).padStart(2, "0")}-${String(first).padStart(2, "0")}`;
  }

  if (!isValidDateParts(year, first, second)) return null;
  return `${String(year).padStart(4, "0")}-${String(first).padStart(2, "0")}-${String(second).padStart(2, "0")}`;
}

export function formatDateValue(
  value: Date | string | null | undefined,
  dateFormat: DateFormatPreference,
  options?: Intl.DateTimeFormatOptions
) {
  if (!value) return "";
  const parsed = coerceDate(value);
  if (!parsed) {
    return typeof value === "string" ? value : "";
  }
  const year = parsed.getFullYear();
  const monthIndex = parsed.getMonth();
  const monthShort = MONTH_SHORT[monthIndex];
  const monthLong = MONTH_LONG[monthIndex];
  const monthNumeric = String(monthIndex + 1).padStart(2, "0");
  const dayNumeric = String(parsed.getDate()).padStart(2, "0");
  const dayNatural = parsed.getDate();
  const weekdayShort = WEEKDAY_SHORT[parsed.getDay()];

  const weekdayPrefix = options?.weekday === "short" ? `${weekdayShort}, ` : "";

  if (options?.month === "long" && options?.year === "numeric" && !options.day) {
    if (dateFormat === "ymd" || dateFormat === "ydm") return `${year}-${monthNumeric}`;
    return `${monthLong} ${year}`;
  }

  if (options?.weekday === "short" && options?.month === "short" && options?.day === "numeric") {
    if (dateFormat === "eu") return `${weekdayPrefix}${dayNatural} ${monthShort}`;
    if (dateFormat === "ymd") return `${weekdayPrefix}${year}-${monthNumeric}-${dayNumeric}`;
    if (dateFormat === "ydm") return `${weekdayPrefix}${year}-${dayNumeric}-${monthNumeric}`;
    return `${weekdayPrefix}${monthShort} ${dayNatural}`;
  }

  if (options?.month === "short" && options?.day === "numeric" && options?.year === "numeric") {
    if (dateFormat === "eu") return `${dayNatural} ${monthShort} ${year}`;
    if (dateFormat === "ymd") return `${year}-${monthNumeric}-${dayNumeric}`;
    if (dateFormat === "ydm") return `${year}-${dayNumeric}-${monthNumeric}`;
    return `${monthShort} ${dayNatural}, ${year}`;
  }

  return parsed.toLocaleDateString("en-US", options);
}
