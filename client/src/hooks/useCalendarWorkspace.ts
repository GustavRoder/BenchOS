import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { toApiUrl } from "../api";
import type { Entry, User } from "../types";
import { formatDateValue, normalizeInputDateString, type DateFormatPreference } from "../utils/dateFormatting";

export type CalendarTimelineItem = {
  date: string;
  startTime?: string;
  endTime?: string;
  text: string;
};

export type CalendarExperiment = {
  id: string;
  title: string;
  project?: string;
  seriesId?: string;
  seriesName?: string;
  startDate?: string;
  endDate?: string;
  startTime?: string;
  endTime?: string;
  location?: string;
  labbookEntryId?: number;
  labbookTitle?: string;
  labbookUpdatedAt?: string;
  notes?: string;
  timeline?: CalendarTimelineItem[];
  updatedAt?: string;
  createdByUserId?: number;
  createdByName?: string;
  assignedUserId?: number;
  assignedUserName?: string;
  presenterUserId?: number;
  presenterUserName?: string;
  isPrivate?: boolean;
  sharedWithAllLabMembers?: boolean;
  sharedWithUserIds?: number[];
  color?: string;
  recurrenceFrequency?: "none" | "daily" | "weekly" | "biweekly" | "monthly";
  recurrenceUntil?: string;
  reminderOffsetsDays?: number[];
};

type CalendarStore = {
  experiments: CalendarExperiment[];
};

export type CalendarViewMode = "day" | "three" | "week" | "month" | "year";

export type CalendarFormState = {
  id: string;
  title: string;
  project: string;
  seriesId: string;
  seriesName: string;
  startDate: string;
  endDate: string;
  startTime: string;
  endTime: string;
  location: string;
  labbookEntryId: string;
  labbookTitle: string;
  notes: string;
  assignedUserId: string;
  presenterUserId: string;
  isPrivate: boolean;
  sharedWithAllLabMembers: boolean;
  sharedWithUserIds: number[];
  color: string;
  recurrenceFrequency: "none" | "daily" | "weekly" | "biweekly" | "monthly";
  recurrenceUntil: string;
  reminderOffsetsDays: number[];
};

export type CalendarSeriesRow = {
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  location: string;
  assignedUserId: string;
  presenterUserId: string;
  notes: string;
  color: string;
};

type DateDragState = {
  anchorDate: string;
  currentDate: string;
  anchorMinutes: number | null;
  currentMinutes: number | null;
  openFormOnComplete: boolean;
  hasMoved: boolean;
};

const DATE_LINE =
  /(\d{4}-\d{2}-\d{2})(?:\s+(\d{2}:\d{2})(?:\s*[-–]\s*(\d{2}:\d{2}))?)?\s*[-–:]\s*(.+)/;

const INITIAL_FORM_STATE: CalendarFormState = {
  id: "",
  title: "",
  project: "",
  seriesId: "",
  seriesName: "",
  startDate: "",
  endDate: "",
  startTime: "",
  endTime: "",
  location: "",
  labbookEntryId: "",
  labbookTitle: "",
  notes: "",
  assignedUserId: "",
  presenterUserId: "",
  isPrivate: true,
  sharedWithAllLabMembers: false,
  sharedWithUserIds: [],
  color: "sky",
  recurrenceFrequency: "none",
  recurrenceUntil: "",
  reminderOffsetsDays: [7, 3, 1]
};

export const CALENDAR_EVENT_COLOR_OPTIONS = [
  { id: "sky", label: "Sky", fill: "#3b82f6", tint: "rgba(59, 130, 246, 0.18)", text: "#1d4ed8" },
  { id: "emerald", label: "Emerald", fill: "#10b981", tint: "rgba(16, 185, 129, 0.18)", text: "#047857" },
  { id: "amber", label: "Amber", fill: "#f59e0b", tint: "rgba(245, 158, 11, 0.18)", text: "#b45309" },
  { id: "rose", label: "Rose", fill: "#f43f5e", tint: "rgba(244, 63, 94, 0.18)", text: "#be123c" },
  { id: "violet", label: "Violet", fill: "#8b5cf6", tint: "rgba(139, 92, 246, 0.18)", text: "#6d28d9" },
  { id: "slate", label: "Slate", fill: "#64748b", tint: "rgba(100, 116, 139, 0.18)", text: "#334155" },
  { id: "teal", label: "Teal", fill: "#14b8a6", tint: "rgba(20, 184, 166, 0.18)", text: "#0f766e" },
  { id: "cyan", label: "Cyan", fill: "#06b6d4", tint: "rgba(6, 182, 212, 0.18)", text: "#0e7490" },
  { id: "lime", label: "Lime", fill: "#84cc16", tint: "rgba(132, 204, 22, 0.18)", text: "#4d7c0f" },
  { id: "orange", label: "Orange", fill: "#f97316", tint: "rgba(249, 115, 22, 0.18)", text: "#c2410c" },
  { id: "fuchsia", label: "Fuchsia", fill: "#d946ef", tint: "rgba(217, 70, 239, 0.18)", text: "#a21caf" }
] as const;

export function getCalendarEventColor(colorId?: string) {
  return CALENDAR_EVENT_COLOR_OPTIONS.find((option) => option.id === colorId) ?? CALENDAR_EVENT_COLOR_OPTIONS[0];
}

const buildAuthHeaders = () => {
  const token = localStorage.getItem("labbook_token");
  return {
    "Content-Type": "application/json",
    ...(token ? { Authorization: `Bearer ${token}` } : {})
  };
};

export const toISODate = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

export const parseTimeline = (text: string, dateFormat: DateFormatPreference): CalendarTimelineItem[] => {
  const lines = text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^[-•*]\s+/, ""));
  const timeline: CalendarTimelineItem[] = [];
  lines.forEach((line) => {
    const match = DATE_LINE.exec(line);
    if (!match) return;
    const [, date, startTime, endTime, label] = match;
    const normalizedDate = normalizeInputDateString(date, dateFormat);
    if (!normalizedDate) return;
    timeline.push({
      date: normalizedDate,
      startTime: startTime || "",
      endTime: endTime || "",
      text: label.trim()
    });
  });
  return timeline;
};

function addDays(dateStr: string, deltaDays: number) {
  const date = parseIsoDate(dateStr);
  if (!date) return dateStr;
  date.setDate(date.getDate() + deltaDays);
  return toISODate(date);
}

function daysBetweenInclusive(startDate: string, endDate: string) {
  const start = parseIsoDate(startDate);
  const end = parseIsoDate(endDate);
  if (!start || !end) return 1;
  const diff = Math.round((end.getTime() - start.getTime()) / 86400000);
  return Math.max(diff + 1, 1);
}

function addRecurrenceStep(dateStr: string, frequency: CalendarExperiment["recurrenceFrequency"]) {
  const date = parseIsoDate(dateStr);
  if (!date) return dateStr;
  if (frequency === "daily") date.setDate(date.getDate() + 1);
  else if (frequency === "weekly") date.setDate(date.getDate() + 7);
  else if (frequency === "biweekly") date.setDate(date.getDate() + 14);
  else if (frequency === "monthly") date.setMonth(date.getMonth() + 1);
  return toISODate(date);
}

export const experimentMatchesDate = (exp: CalendarExperiment, dateStr: string) => {
  const start = exp.startDate || "";
  const end = exp.endDate || exp.startDate || "";
  if (start && end) {
    return dateStr >= start && dateStr <= end;
  }
  return false;
};

export const experimentOccursOnDate = (exp: CalendarExperiment, dateStr: string) => {
  const frequency = exp.recurrenceFrequency ?? "none";
  if (frequency === "none") {
    return experimentMatchesDate(exp, dateStr);
  }
  const firstStart = exp.startDate || "";
  const firstEnd = exp.endDate || exp.startDate || "";
  const recurrenceUntil = exp.recurrenceUntil || firstStart;
  if (!firstStart || !firstEnd || dateStr < firstStart) return false;
  const spanLength = daysBetweenInclusive(firstStart, firstEnd);
  let occurrenceStart = firstStart;
  while (occurrenceStart <= recurrenceUntil && occurrenceStart <= dateStr) {
    const occurrenceEnd = addDays(occurrenceStart, spanLength - 1);
    if (dateStr >= occurrenceStart && dateStr <= occurrenceEnd) return true;
    const next = addRecurrenceStep(occurrenceStart, frequency);
    if (next === occurrenceStart) break;
    occurrenceStart = next;
  }
  return false;
};

export const tasksForDate = (experiments: CalendarExperiment[], dateStr: string) => {
  const tasks: Array<{
    text: string;
    experiment: string;
    experimentId: string;
    hasTask: boolean;
    color: string;
    isPrivate: boolean;
  }> = [];
  experiments.forEach((exp) => {
    const timelineItems = (exp.timeline || []).filter((item) => item.date === dateStr);
    if (timelineItems.length) {
      timelineItems.forEach((item) => {
        const time = item.startTime ? `${item.startTime}${item.endTime ? `-${item.endTime}` : ""} ` : "";
        tasks.push({
          text: `${time}${item.text}`.trim(),
          experiment: exp.title || "Untitled",
          experimentId: exp.id,
          hasTask: true,
          color: getCalendarEventColor(exp.color).id,
          isPrivate: exp.isPrivate !== false
        });
      });
    } else if (experimentOccursOnDate(exp, dateStr)) {
      tasks.push({
        text: exp.title || "Untitled",
        experiment: exp.title || "Untitled",
        experimentId: exp.id,
        hasTask: false,
        color: getCalendarEventColor(exp.color).id,
        isPrivate: exp.isPrivate !== false
      });
    }
  });
  return tasks;
};

export function formatDateLabel(dateStr: string | null | undefined, dateFormat: DateFormatPreference) {
  if (!dateStr) return "";
  return formatDateValue(dateStr, dateFormat, { month: "short", day: "numeric", year: "numeric" });
}

export function formatExperimentDateRange(exp: CalendarExperiment, dateFormat: DateFormatPreference) {
  const startLabel = formatDateLabel(exp.startDate, dateFormat);
  const endLabel = formatDateLabel(exp.endDate || exp.startDate, dateFormat);
  if (startLabel && endLabel && startLabel !== endLabel) {
    return `${startLabel} - ${endLabel}`;
  }
  return startLabel || endLabel || "No date";
}

export function formatExperimentTimeRange(exp: Pick<CalendarExperiment, "startTime" | "endTime">) {
  if (exp.startTime && exp.endTime) return `${exp.startTime} - ${exp.endTime}`;
  return exp.startTime || exp.endTime || "";
}

export function formatExperimentSchedule(exp: CalendarExperiment, dateFormat: DateFormatPreference) {
  const range = formatExperimentDateRange(exp, dateFormat);
  if (!exp.recurrenceFrequency || exp.recurrenceFrequency === "none" || !exp.recurrenceUntil) {
    return range;
  }
  const untilLabel = formatDateLabel(exp.recurrenceUntil, dateFormat);
  const frequencyLabel =
    exp.recurrenceFrequency === "daily"
      ? "daily"
      : exp.recurrenceFrequency === "weekly"
        ? "weekly"
        : exp.recurrenceFrequency === "biweekly"
          ? "every 2 weeks"
          : "monthly";
  return `${range} · Repeats ${frequencyLabel} until ${untilLabel}`;
}

function parseIsoDate(dateStr: string) {
  const date = new Date(`${dateStr}T12:00:00`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function buildMonthDays(base: Date) {
  const monthDate = new Date(base.getFullYear(), base.getMonth(), 1);
  const firstDay = new Date(monthDate);
  const weekday = (firstDay.getDay() + 6) % 7;
  firstDay.setDate(firstDay.getDate() - weekday);
  const days: Array<{ date: Date; inMonth: boolean }> = [];
  for (let i = 0; i < 42; i += 1) {
    const cellDate = new Date(firstDay);
    cellDate.setDate(firstDay.getDate() + i);
    days.push({ date: cellDate, inMonth: cellDate.getMonth() === base.getMonth() });
  }
  return days;
}

function normalizeDateRange(start: string, end: string) {
  if (!start && !end) return { startDate: "", endDate: "" };
  if (!start) return { startDate: end, endDate: end };
  if (!end) return { startDate: start, endDate: start };
  return start <= end
    ? { startDate: start, endDate: end }
    : { startDate: end, endDate: start };
}

function minutesToTime(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function normalizeDragSelection(drag: DateDragState) {
  const anchorKey = `${drag.anchorDate}T${String(drag.anchorMinutes ?? 0).padStart(4, "0")}`;
  const currentKey = `${drag.currentDate}T${String(drag.currentMinutes ?? 0).padStart(4, "0")}`;
  const anchorEndMinutes = drag.anchorMinutes == null ? null : drag.anchorMinutes + 30;
  const currentEndMinutes = drag.currentMinutes == null ? null : drag.currentMinutes + 30;
  if (anchorKey <= currentKey) {
    return {
      startDate: drag.anchorDate,
      endDate: drag.currentDate,
      startTime: drag.anchorMinutes == null ? "" : minutesToTime(drag.anchorMinutes),
      endTime: currentEndMinutes == null ? "" : minutesToTime(Math.min(currentEndMinutes, 24 * 60 - 1))
    };
  }
  return {
    startDate: drag.currentDate,
    endDate: drag.anchorDate,
    startTime: drag.currentMinutes == null ? "" : minutesToTime(drag.currentMinutes),
    endTime: anchorEndMinutes == null ? "" : minutesToTime(Math.min(anchorEndMinutes, 24 * 60 - 1))
  };
}

function matchesExperimentSearch(experiment: CalendarExperiment, normalizedSearch: string, dateFormat: DateFormatPreference) {
  if (!normalizedSearch) return true;
  const haystack = [
    experiment.title,
    experiment.project,
    experiment.notes,
    experiment.labbookTitle,
    formatExperimentDateRange(experiment, dateFormat),
    ...(experiment.timeline ?? []).map((item) => `${item.date} ${item.text}`)
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return haystack.includes(normalizedSearch);
}

function getFocusDateForExperiment(experiment: CalendarExperiment) {
  const today = toISODate(new Date());
  if (experiment.startDate && experiment.endDate && today >= experiment.startDate && today <= experiment.endDate) {
    return today;
  }
  return experiment.startDate || experiment.endDate || experiment.timeline?.[0]?.date || null;
}

function getExperimentDateBounds(experiment: CalendarExperiment) {
  const timelineDates = (experiment.timeline ?? []).map((item) => item.date).filter(Boolean).sort();
  const startDate = experiment.startDate || timelineDates[0] || "";
  const endDate = experiment.recurrenceUntil || experiment.endDate || experiment.startDate || timelineDates[timelineDates.length - 1] || "";
  return {
    startDate,
    endDate: endDate || startDate
  };
}

export default function useCalendarWorkspace({
  entries,
  user,
  users,
  dateFormat,
  enabled = true
}: {
  entries: Entry[];
  user: User | null;
  users: User[];
  dateFormat: DateFormatPreference;
  enabled?: boolean;
}) {
  const [experiments, setExperiments] = useState<CalendarExperiment[]>([]);
  const [searchValue, setSearchValue] = useState("");
  const [selectedDate, setSelectedDate] = useState<string | null>(null);
  const [selectedExperimentId, setSelectedExperimentId] = useState<string | null>(null);
  const [currentMonth, setCurrentMonth] = useState<Date>(new Date());
  const [calendarView, setCalendarView] = useState<CalendarViewMode>("month");
  const [calendarAnchor, setCalendarAnchor] = useState<Date>(new Date());
  const [timelineStart, setTimelineStart] = useState<Date | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [entryPickerOpen, setEntryPickerOpen] = useState(false);
  const [entryPickerSearch, setEntryPickerSearch] = useState("");
  const [formState, setFormState] = useState<CalendarFormState>(INITIAL_FORM_STATE);
  const [dateDrag, setDateDrag] = useState<DateDragState | null>(null);
  const syncInFlightRef = useRef(false);

  const normalizedSearch = searchValue.trim().toLowerCase();
  const filteredExperiments = useMemo(
    () => experiments.filter((experiment) => matchesExperimentSearch(experiment, normalizedSearch, dateFormat)),
    [dateFormat, experiments, normalizedSearch]
  );

  const filteredEntries = useMemo(() => {
    const normalizedEntrySearch = entryPickerSearch.trim().toLowerCase();
    const sorted = [...entries].sort((a, b) => {
      const aTime = new Date(a.updatedAt).getTime();
      const bTime = new Date(b.updatedAt).getTime();
      return bTime - aTime;
    });
    if (!normalizedEntrySearch) return sorted;
    return sorted.filter((entry) => {
      const haystack = [entry.title, entry.project].filter(Boolean).join(" ").toLowerCase();
      return haystack.includes(normalizedEntrySearch);
    });
  }, [entries, entryPickerSearch]);

  const linkedEntry = useMemo(
    () => entries.find((entry) => entry.id === Number(formState.labbookEntryId)) ?? null,
    [entries, formState.labbookEntryId]
  );
  const shareableUsers = useMemo(
    () => users.filter((candidate) => candidate.id !== user?.id),
    [user?.id, users]
  );
  const isSelectedExperimentOwnedByCurrentUser = useMemo(
    () => !selectedExperimentId || experiments.find((experiment) => experiment.id === selectedExperimentId)?.createdByUserId === user?.id,
    [experiments, selectedExperimentId, user?.id]
  );

  const calendarDays = useMemo(() => buildMonthDays(currentMonth), [currentMonth]);

  const calendarRangeDates = useMemo(() => {
    if (calendarView === "month" || calendarView === "year") return [];
    const anchor = new Date(calendarAnchor);
    if (calendarView === "day") {
      return [anchor];
    }
    if (calendarView === "three") {
      return Array.from({ length: 3 }, (_, index) => {
        const date = new Date(anchor);
        date.setDate(anchor.getDate() + index);
        return date;
      });
    }
    return Array.from({ length: 7 }, (_, index) => {
      const date = new Date(anchor);
      date.setDate(anchor.getDate() + index);
      return date;
    });
  }, [calendarAnchor, calendarView]);

  const monthLabel = useMemo(
    () => formatDateValue(currentMonth, dateFormat, { month: "long", year: "numeric" }),
    [currentMonth, dateFormat]
  );

  const calendarLabel = useMemo(() => {
    if (calendarView === "month") return monthLabel;
    if (calendarView === "year") return String(currentMonth.getFullYear());
    if (!calendarRangeDates.length) return monthLabel;
    const startLabel = formatDateLabel(toISODate(calendarRangeDates[0]), dateFormat);
    const endLabel = formatDateLabel(toISODate(calendarRangeDates[calendarRangeDates.length - 1]), dateFormat);
    if (startLabel === endLabel) return startLabel;
    return `${startLabel} - ${endLabel}`;
  }, [calendarRangeDates, calendarView, currentMonth, dateFormat, monthLabel]);

  const timelineDates = useMemo(() => {
    if (!selectedDate) return [];
    const base = timelineStart ?? parseIsoDate(selectedDate) ?? new Date();
    return Array.from({ length: 14 }, (_, index) => {
      const date = new Date(base);
      date.setDate(base.getDate() + index);
      return date;
    });
  }, [selectedDate, timelineStart]);

  const selectedDayExperiments = useMemo(
    () => (selectedDate ? filteredExperiments.filter((exp) => experimentOccursOnDate(exp, selectedDate)) : []),
    [filteredExperiments, selectedDate]
  );

  const upcomingExperiments = useMemo(() => {
    const today = toISODate(new Date());
    return filteredExperiments
      .filter((experiment) => {
        const { startDate } = getExperimentDateBounds(experiment);
        return !startDate || startDate > today;
      })
      .sort((left, right) => {
        const leftDate = left.startDate || left.endDate || left.timeline?.[0]?.date || "9999-12-31";
        const rightDate = right.startDate || right.endDate || right.timeline?.[0]?.date || "9999-12-31";
        if (leftDate !== rightDate) return leftDate.localeCompare(rightDate);
        return (left.title || "").localeCompare(right.title || "");
      });
  }, [filteredExperiments]);

  const currentExperiments = useMemo(() => {
    const today = toISODate(new Date());
    return filteredExperiments
      .filter((experiment) => {
        const { startDate, endDate } = getExperimentDateBounds(experiment);
        if (!startDate && !endDate) return false;
        const rangeEnd = endDate || startDate;
        return Boolean(startDate && rangeEnd && startDate <= today && rangeEnd >= today);
      })
      .sort((left, right) => {
        const leftDate = left.startDate || left.endDate || left.timeline?.[0]?.date || "9999-12-31";
        const rightDate = right.startDate || right.endDate || right.timeline?.[0]?.date || "9999-12-31";
        if (leftDate !== rightDate) return leftDate.localeCompare(rightDate);
        return (left.title || "").localeCompare(right.title || "");
      });
  }, [filteredExperiments]);

  const pastExperiments = useMemo(() => {
    const today = toISODate(new Date());
    return filteredExperiments
      .filter((experiment) => {
        const { endDate } = getExperimentDateBounds(experiment);
        return Boolean(endDate && endDate < today);
      })
      .sort((left, right) => {
        const leftDate = left.endDate || left.startDate || left.timeline?.[0]?.date || "0000-01-01";
        const rightDate = right.endDate || right.startDate || right.timeline?.[0]?.date || "0000-01-01";
        if (leftDate !== rightDate) return rightDate.localeCompare(leftDate);
        return (left.title || "").localeCompare(right.title || "");
      });
  }, [filteredExperiments]);

  const fetchExperiments = useCallback(async () => {
    if (!enabled) {
      setExperiments([]);
      return;
    }
    const response = await fetch(toApiUrl("/api/calendar/experiments"), {
      headers: buildAuthHeaders()
    });
    if (!response.ok) {
      throw new Error("Failed to load experiments.");
    }
    const data = (await response.json()) as CalendarStore;
    setExperiments(data.experiments || []);
  }, [enabled]);

  const syncPull = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!enabled) return;
      try {
        if (!silent) {
          setStatusMessage("Syncing from BenchOS...");
          setStatusError(false);
        }
        const response = await fetch(toApiUrl("/api/calendar/sync/pull"), {
          method: "POST",
          headers: buildAuthHeaders()
        });
        const data = await response.json();
        if (!response.ok) {
          setStatusMessage(data.error || "Sync failed.");
          setStatusError(true);
          return;
        }
        if (!silent) {
          setStatusMessage(`Imported ${data.imported}, updated ${data.updated} experiments.`);
        }
        await fetchExperiments();
      } catch (error) {
        setStatusMessage(error instanceof Error ? error.message : "Sync failed.");
        setStatusError(true);
      }
    },
    [enabled, fetchExperiments]
  );

  const syncPush = useCallback(
    async (options?: { silent?: boolean }) => {
      const silent = options?.silent ?? false;
      if (!enabled) return;
      try {
        if (!silent) {
          setStatusMessage("Syncing to BenchOS...");
          setStatusError(false);
        }
        const response = await fetch(toApiUrl("/api/calendar/sync/push"), {
          method: "POST",
          headers: buildAuthHeaders()
        });
        const data = await response.json();
        if (!response.ok) {
          setStatusMessage(data.error || "Sync failed.");
          setStatusError(true);
          return;
        }
        if (!silent) {
          setStatusMessage(`Updated ${data.pushed}, created ${data.created} entries.`);
        }
        await fetchExperiments();
      } catch (error) {
        setStatusMessage(error instanceof Error ? error.message : "Sync failed.");
        setStatusError(true);
      }
    },
    [enabled, fetchExperiments]
  );

  const autoSync = useCallback(async () => {
    if (!enabled) return;
    if (syncInFlightRef.current) return;
    syncInFlightRef.current = true;
    try {
      await syncPull({ silent: true });
      await syncPush({ silent: true });
    } finally {
      syncInFlightRef.current = false;
    }
  }, [enabled, syncPull, syncPush]);

  useEffect(() => {
    if (!enabled) return;
    fetchExperiments().catch((error) => {
      setStatusMessage(error instanceof Error ? error.message : "Failed to load experiments.");
      setStatusError(true);
    });
  }, [enabled, fetchExperiments]);

  useEffect(() => {
    if (!enabled) return undefined;
    autoSync().catch(() => undefined);
    const interval = window.setInterval(() => {
      autoSync().catch(() => undefined);
    }, 60 * 1000);
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        autoSync().catch(() => undefined);
      }
    };
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      window.clearInterval(interval);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [autoSync, enabled]);

  useEffect(() => {
    if (!selectedDate) return;
    const next = parseIsoDate(selectedDate);
    if (!next) return;
    setTimelineStart((current) => {
      if (current && toISODate(current) === selectedDate) return current;
      return next;
    });
  }, [selectedDate]);

  useEffect(() => {
    if (calendarView !== "day" && calendarView !== "three" && calendarView !== "week") return;
    if (!selectedDate) return;
    const next = parseIsoDate(selectedDate);
    if (!next) return;
    if (calendarView === "three") {
      next.setDate(next.getDate() - 1);
    } else if (calendarView === "week") {
      next.setDate(next.getDate() - 3);
    }
    setCalendarAnchor(next);
  }, [calendarView, selectedDate]);

  useEffect(() => {
    if (formOpen) return;
    setEntryPickerOpen(false);
    setEntryPickerSearch("");
    setDateDrag(null);
  }, [formOpen]);

  const focusDate = useCallback(
    (dateStr: string | null) => {
      if (!dateStr) return;
      const next = parseIsoDate(dateStr);
      if (!next) return;
      setCurrentMonth(new Date(next.getFullYear(), next.getMonth(), 1));
      if (calendarView === "year") {
        setCurrentMonth(new Date(next.getFullYear(), 0, 1));
      }
      if (calendarView === "day" || calendarView === "three" || calendarView === "week") {
        setCalendarAnchor(next);
      }
    },
    [calendarView]
  );

  const selectDate = useCallback(
    (dateStr: string | null, options?: { toggle?: boolean }) => {
      setSelectedExperimentId(null);
      setSelectedDate((current) => {
        if (options?.toggle && current === dateStr) return null;
        return dateStr;
      });
      focusDate(dateStr);
    },
    [focusDate]
  );

  const clearForm = useCallback(() => {
    setFormState({
      ...INITIAL_FORM_STATE,
      assignedUserId: String(user?.id ?? "")
    });
    setSelectedExperimentId(null);
    setEntryPickerOpen(false);
    setEntryPickerSearch("");
    setDateDrag(null);
  }, [user?.id]);

  useEffect(() => {
    if (!dateDrag) return;
    const handlePointerUp = () => {
      setDateDrag((current) => {
        if (!current) return current;
        const normalized =
          current.anchorMinutes != null && current.currentMinutes != null
            ? normalizeDragSelection(current)
            : {
                ...normalizeDateRange(current.anchorDate, current.currentDate),
                startTime: "",
                endTime: ""
              };
        if (current.openFormOnComplete && current.hasMoved) {
          clearForm();
          setFormState((previous) => ({
            ...previous,
            startDate: normalized.startDate,
            endDate: normalized.endDate,
            startTime: normalized.startTime,
            endTime: normalized.endTime
          }));
          setFormOpen(true);
          setSelectedDate(normalized.startDate);
          focusDate(normalized.startDate);
        }
        return null;
      });
    };
    window.addEventListener("pointerup", handlePointerUp);
    return () => window.removeEventListener("pointerup", handlePointerUp);
  }, [clearForm, dateDrag, focusDate]);

  const loadExperimentIntoForm = useCallback(
    (experiment: CalendarExperiment, options?: { openForm?: boolean }) => {
      setSelectedExperimentId(experiment.id);
      setFormState({
        id: experiment.id,
        title: experiment.title || "",
        project: experiment.project || "",
        seriesId: experiment.seriesId || "",
        seriesName: experiment.seriesName || "",
        startDate: experiment.startDate || "",
        endDate: experiment.endDate || "",
        startTime: experiment.startTime || "",
        endTime: experiment.endTime || "",
        location: experiment.location || "",
        labbookEntryId: experiment.labbookEntryId ? String(experiment.labbookEntryId) : "",
        labbookTitle: experiment.labbookTitle || "",
        notes: experiment.notes || "",
        assignedUserId: experiment.assignedUserId ? String(experiment.assignedUserId) : String(user?.id ?? ""),
        presenterUserId: experiment.presenterUserId ? String(experiment.presenterUserId) : "",
        isPrivate: experiment.isPrivate !== false,
        sharedWithAllLabMembers: Boolean(experiment.sharedWithAllLabMembers),
        sharedWithUserIds: [...(experiment.sharedWithUserIds ?? [])],
        color: getCalendarEventColor(experiment.color).id,
        recurrenceFrequency: experiment.recurrenceFrequency ?? "none",
        recurrenceUntil: experiment.recurrenceUntil || "",
        reminderOffsetsDays: [...(experiment.reminderOffsetsDays ?? [7, 3, 1])]
      });
      const focusDateStr = getFocusDateForExperiment(experiment);
      if (focusDateStr) {
        setSelectedDate(focusDateStr);
        focusDate(focusDateStr);
      }
      if (options?.openForm ?? true) {
        setFormOpen(true);
      }
    },
    [focusDate, user?.id]
  );

  const openCreateForm = useCallback(
    (options?: { seedDate?: string | null; startDate?: string | null; endDate?: string | null }) => {
      clearForm();
      const startDate = options?.startDate ?? options?.seedDate ?? selectedDate;
      const endDate = options?.endDate ?? startDate;
      if (startDate) {
        setFormState((current) => ({
          ...current,
          startDate,
          endDate: endDate ?? startDate
        }));
      }
      setFormOpen(true);
    },
    [clearForm, selectedDate]
  );

  const saveExperiment = useCallback(async () => {
    if (formState.id && !isSelectedExperimentOwnedByCurrentUser) {
      setStatusMessage("Only the event owner can edit this event.");
      setStatusError(true);
      return false;
    }
    const range = normalizeDateRange(formState.startDate, formState.endDate);
    const experiment = {
      id: formState.id || "",
      title: formState.title.trim(),
      project: formState.project.trim(),
      seriesId: formState.seriesId.trim() || undefined,
      seriesName: formState.seriesName.trim() || undefined,
      startDate: range.startDate,
      endDate: range.endDate,
      startTime: formState.startTime,
      endTime: formState.endTime,
      location: formState.location.trim(),
      labbookEntryId: formState.labbookEntryId ? Number(formState.labbookEntryId) : undefined,
      labbookTitle: formState.labbookTitle.trim() || undefined,
      notes: formState.notes.trim(),
      assignedUserId: formState.assignedUserId ? Number(formState.assignedUserId) : user?.id,
      presenterUserId: formState.presenterUserId ? Number(formState.presenterUserId) : undefined,
      timeline: [],
      isPrivate: formState.isPrivate,
      sharedWithAllLabMembers: formState.isPrivate ? false : formState.sharedWithAllLabMembers,
      sharedWithUserIds: formState.isPrivate || formState.sharedWithAllLabMembers ? [] : formState.sharedWithUserIds,
      color: getCalendarEventColor(formState.color).id,
      recurrenceFrequency: formState.recurrenceFrequency,
      recurrenceUntil: formState.recurrenceFrequency === "none" ? "" : formState.recurrenceUntil,
      reminderOffsetsDays: [...formState.reminderOffsetsDays].sort((left, right) => right - left)
    };
    if (experiment.recurrenceFrequency !== "none" && !experiment.recurrenceUntil) {
      setStatusMessage("Choose when the recurring event should stop.");
      setStatusError(true);
      return false;
    }
    if (experiment.recurrenceFrequency !== "none" && experiment.recurrenceUntil < experiment.startDate) {
      setStatusMessage("Recurring end date must be on or after the first occurrence.");
      setStatusError(true);
      return false;
    }
    if (!experiment.isPrivate && !experiment.sharedWithAllLabMembers && (experiment.sharedWithUserIds?.length ?? 0) === 0) {
      setStatusMessage("Choose at least one lab member or share with everyone.");
      setStatusError(true);
      return false;
    }
    const method = experiment.id ? "PUT" : "POST";
    const path = experiment.id ? `/api/calendar/experiments/${experiment.id}` : "/api/calendar/experiments";
    try {
      if (!enabled) return false;
      setStatusMessage(null);
      setStatusError(false);
      const response = await fetch(toApiUrl(path), {
        method,
        headers: buildAuthHeaders(),
        body: JSON.stringify({ experiment })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        setStatusMessage(data?.error || "Failed to save experiment.");
        setStatusError(true);
        return false;
      }
      setStatusMessage("Event saved. Syncing...");
      const savedExperiment = (data?.experiment as CalendarExperiment | undefined) ?? null;
      await fetchExperiments();
      await syncPush();
      if (savedExperiment) {
        loadExperimentIntoForm(savedExperiment, { openForm: false });
      }
      setFormOpen(false);
      return true;
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Failed to save experiment.");
      setStatusError(true);
      return false;
    }
  }, [enabled, fetchExperiments, formState, isSelectedExperimentOwnedByCurrentUser, loadExperimentIntoForm, syncPush, user?.id]);

  const deleteExperiment = useCallback(async () => {
    if (!formState.id) {
      setStatusMessage("Select an event to delete.");
      setStatusError(true);
      return false;
    }
    if (!isSelectedExperimentOwnedByCurrentUser) {
      setStatusMessage("Only the event owner can delete this event.");
      setStatusError(true);
      return false;
    }
    try {
      if (!enabled) return false;
      const response = await fetch(toApiUrl(`/api/calendar/experiments/${formState.id}`), {
        method: "DELETE",
        headers: buildAuthHeaders()
      });
      if (!response.ok) {
        setStatusMessage("Failed to delete event.");
        setStatusError(true);
        return false;
      }
      setStatusMessage("Event deleted. Syncing...");
      clearForm();
      setFormOpen(false);
      await fetchExperiments();
      await syncPush();
      return true;
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Failed to delete event.");
      setStatusError(true);
      return false;
    }
  }, [clearForm, enabled, fetchExperiments, formState.id, isSelectedExperimentOwnedByCurrentUser, syncPush]);

  const handleCalendarNav = useCallback(
    (direction: number) => {
      if (calendarView === "day") {
        const next = new Date(calendarAnchor);
        next.setDate(next.getDate() + direction);
        setCalendarAnchor(next);
        return;
      }
      if (calendarView === "three") {
        const next = new Date(calendarAnchor);
        next.setDate(next.getDate() + direction * 3);
        setCalendarAnchor(next);
        return;
      }
      if (calendarView === "week") {
        const next = new Date(calendarAnchor);
        next.setDate(next.getDate() + direction * 7);
        setCalendarAnchor(next);
        return;
      }
      if (calendarView === "year") {
        setCurrentMonth(new Date(currentMonth.getFullYear() + direction, 0, 1));
        return;
      }
      setCurrentMonth(new Date(currentMonth.getFullYear(), currentMonth.getMonth() + direction, 1));
    },
    [calendarAnchor, calendarView, currentMonth]
  );

  const handleTimelineShift = useCallback((delta: number) => {
    setTimelineStart((current) => {
      const base = current ? new Date(current) : selectedDate ? parseIsoDate(selectedDate) ?? new Date() : new Date();
      base.setDate(base.getDate() + delta);
      return base;
    });
  }, [selectedDate]);

  const handleGoToToday = useCallback(() => {
    const today = new Date();
    const todayIso = toISODate(today);
    setSelectedExperimentId(null);
    setSelectedDate(todayIso);
    setCurrentMonth(new Date(today.getFullYear(), today.getMonth(), 1));
    setCalendarAnchor(today);
    if (calendarView === "year") {
      setCurrentMonth(new Date(today.getFullYear(), 0, 1));
    }
  }, [calendarView]);

  const setDraftDateRange = useCallback((start: string, end: string) => {
    const normalized = normalizeDateRange(start, end);
    setFormState((current) => ({
      ...current,
      startDate: normalized.startDate,
      endDate: normalized.endDate
    }));
  }, []);

  const startDateDrag = useCallback(
    (dateStr: string, options?: { openFormOnComplete?: boolean; startMinutes?: number | null }) => {
      setDateDrag({
        anchorDate: dateStr,
        currentDate: dateStr,
        anchorMinutes: options?.startMinutes ?? null,
        currentMinutes: options?.startMinutes ?? null,
        openFormOnComplete: Boolean(options?.openFormOnComplete),
        hasMoved: false
      });
      if (formOpen) {
        setFormState((current) => ({
          ...current,
          startDate: dateStr,
          endDate: dateStr,
          startTime: options?.startMinutes == null ? current.startTime : minutesToTime(options.startMinutes),
          endTime: options?.startMinutes == null ? current.endTime : minutesToTime(Math.min((options.startMinutes ?? 0) + 30, 24 * 60 - 1))
        }));
      }
    },
    [formOpen, setDraftDateRange]
  );

  const updateDateDrag = useCallback(
    (dateStr: string, options?: { currentMinutes?: number | null }) => {
      setDateDrag((current) => {
        if (!current) return current;
        if (current.currentDate === dateStr && current.currentMinutes === (options?.currentMinutes ?? null)) return current;
        if (formOpen) {
          if (current.anchorMinutes != null && options?.currentMinutes != null) {
            const normalized = normalizeDragSelection({
              ...current,
              currentDate: dateStr,
              currentMinutes: options.currentMinutes
            });
            setFormState((prev) => ({
              ...prev,
              startDate: normalized.startDate,
              endDate: normalized.endDate,
              startTime: normalized.startTime,
              endTime: normalized.endTime
            }));
          } else {
            setDraftDateRange(current.anchorDate, dateStr);
          }
        }
        return {
          ...current,
          currentDate: dateStr,
          currentMinutes: options?.currentMinutes ?? null,
          hasMoved: true
        };
      });
    },
    [formOpen, setDraftDateRange]
  );

  const selectLabbookEntry = useCallback((entry: Entry) => {
    setFormState((current) => ({
      ...current,
      labbookEntryId: String(entry.id),
      labbookTitle: entry.title || ""
    }));
    setEntryPickerOpen(false);
  }, []);

  const clearLabbookEntry = useCallback(() => {
    setFormState((current) => ({
      ...current,
      labbookEntryId: "",
      labbookTitle: ""
    }));
  }, []);

  const createSeriesRow = useCallback(
    (experiment?: Partial<CalendarExperiment>): CalendarSeriesRow => ({
      id: experiment?.id || "",
      title: experiment?.title || "",
      date: experiment?.startDate || selectedDate || "",
      startTime: experiment?.startTime || "",
      endTime: experiment?.endTime || "",
      location: experiment?.location || "",
      assignedUserId: experiment?.assignedUserId ? String(experiment.assignedUserId) : String(user?.id ?? ""),
      presenterUserId: experiment?.presenterUserId ? String(experiment.presenterUserId) : "",
      notes: experiment?.notes || "",
      color: getCalendarEventColor(experiment?.color).id
    }),
    [selectedDate, user?.id]
  );

  const saveSeriesExperiments = useCallback(
    async (payload: { seriesId?: string; seriesName?: string; rows: CalendarSeriesRow[] }) => {
      if (!enabled) return { ok: false as const, error: "Calendar is disabled." };
      const experiments = payload.rows
        .map((row) => ({
          id: row.id || undefined,
          title: row.title.trim() || "Lab meeting",
          startDate: row.date,
          endDate: row.date,
          startTime: row.startTime,
          endTime: row.endTime,
          location: row.location.trim(),
          notes: row.notes,
          assignedUserId: row.assignedUserId ? Number(row.assignedUserId) : user?.id,
          presenterUserId: row.presenterUserId ? Number(row.presenterUserId) : undefined,
          color: getCalendarEventColor(row.color).id,
          isPrivate: false,
          sharedWithAllLabMembers: true,
          sharedWithUserIds: [],
          reminderOffsetsDays: [7, 3, 1]
        }))
        .filter((row) => row.startDate);
      const response = await fetch(toApiUrl("/api/calendar/series/bulk"), {
        method: "POST",
        headers: buildAuthHeaders(),
        body: JSON.stringify({
          seriesId: payload.seriesId || undefined,
          seriesName: payload.seriesName?.trim() || undefined,
          experiments
        })
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) {
        throw new Error(data?.error || "Failed to save series.");
      }
      await fetchExperiments();
      return {
        ok: true as const,
        seriesId: (data?.seriesId as string | undefined) ?? payload.seriesId ?? "",
        experiments: (data?.experiments as CalendarExperiment[] | undefined) ?? []
      };
    },
    [enabled, fetchExperiments, user?.id]
  );

  return {
    experiments,
    filteredExperiments,
    currentExperiments,
    upcomingExperiments,
    pastExperiments,
    dateFormat,
    searchValue,
    setSearchValue,
    selectedDate,
    selectDate,
    selectedExperimentId,
    currentMonth,
    calendarView,
    setCalendarView,
    calendarAnchor,
    calendarDays,
    calendarRangeDates,
    calendarLabel,
    timelineDates,
    timelineStart,
    handleTimelineShift,
    handleCalendarNav,
    handleGoToToday,
    selectedDayExperiments,
    statusMessage,
    statusError,
    formOpen,
    setFormOpen,
    openCreateForm,
    formState,
    setFormState,
    clearForm,
    loadExperimentIntoForm,
    saveExperiment,
    deleteExperiment,
    entryPickerOpen,
    setEntryPickerOpen,
    entryPickerSearch,
    setEntryPickerSearch,
    filteredEntries,
    linkedEntry,
    selectLabbookEntry,
    clearLabbookEntry,
    shareableUsers,
    allUsers: users,
    currentUserId: user?.id ?? null,
    isSelectedExperimentOwnedByCurrentUser,
    startDateDrag,
    updateDateDrag,
    dateDrag,
    fetchExperiments,
    createSeriesRow,
    saveSeriesExperiments
  };
}

export type CalendarWorkspaceController = ReturnType<typeof useCalendarWorkspace>;
