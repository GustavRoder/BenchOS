const monthLabels = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const autoFolderPattern = /^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+\d{4}$/i;
const titleDatePattern = /(\d{4})[-/.]?(\d{2})[-/.]?(\d{2})/;

function parseDateFromTitle(title: string) {
  const match = title.match(titleDatePattern);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) return null;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return date;
}

function formatMonthYear(date: Date) {
  const month = monthLabels[date.getMonth()] ?? "";
  if (!month) return "";
  return `${month} ${date.getFullYear()}`;
}

export function deriveFolderFromTitle(title: string) {
  const date = parseDateFromTitle(title);
  if (!date) return null;
  const folder = formatMonthYear(date);
  return folder || null;
}

export function isAutoFolder(value: string) {
  return autoFolderPattern.test(value.trim());
}

export function normalizeProjectForTitle(project: string | null | undefined, title: string) {
  const current = (project ?? "").trim();
  const autoFolder = deriveFolderFromTitle(title);
  if (!autoFolder) return current;
  if (!current || isAutoFolder(current)) return autoFolder;
  return current;
}
