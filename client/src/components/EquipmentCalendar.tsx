import { useCallback, useEffect, useMemo, useState } from "react";
import type { DragEvent, FormEvent } from "react";
import { createPortal } from "react-dom";
import { Frown, Meh, Smile } from "lucide-react";
import {
  createEquipmentCalendarBookings,
  createEquipmentCalendarItem,
  deleteEquipmentCalendarItem,
  deleteEquipmentCalendarBooking,
  fetchEquipmentCalendarAdminUndo,
  fetchEquipmentCalendarStore,
  fetchEquipmentCalendarPendingFeedback,
  fetchMe,
  type EquipmentCalendarBooking,
  type EquipmentCalendarAdminUndoAction,
  type EquipmentCalendarItem,
  undoEquipmentCalendarAdminAction,
  updateEquipmentCalendarItem,
  updateEquipmentCalendarBooking
} from "../api";
import {
  appendBookingFeedback,
  END_OF_DAY_DISPLAY_TIME,
  findLatestCompletedBookingForUser,
  getBookingBarMetrics,
  getPendingBookingFeedbackId,
  hasBookingFeedback,
  isBookingCompleted,
  normalizeBookingForDisplay,
  parseBookingNotes,
  setPendingBookingFeedbackId,
  type BookingFeedbackRating
} from "../utils/equipmentCalendarBooking";
import { buildOverviewCellDisplayMap } from "../utils/equipmentOverviewCells";
import {
  EQUIPMENT_CALENDAR_OPEN_ADMIN_EVENT,
  EQUIPMENT_CALENDAR_OPEN_BOOKING_EVENT,
  EQUIPMENT_CALENDAR_OPEN_NEW_EVENT,
  EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT,
  type EquipmentCalendarOpenBookingDetail
} from "../utils/equipmentCalendarEvents";

const START_HOUR = 0;
const END_HOUR = 24;
const SLOT_MINUTES = 30;
const SLOT_HEIGHT = 28;
const DAY_MINUTES = 24 * 60;
const TEN_MINUTES = 10;
const OVERVIEW_HEADER_HEIGHT = 40;
const OVERVIEW_GROUP_HEADER_HEIGHT = 30;
const OVERVIEW_ROW_MIN_HEIGHT = 40;
const OVERVIEW_SEGMENT_VERTICAL_PADDING = 4;
const OVERVIEW_SEGMENT_GAP = 2;
const OVERVIEW_SEGMENT_MAX_ROWS = 2;
const DATE_INPUT_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_INPUT_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

type WeekDay = {
  index: number;
  key: string;
  label: string;
  day: number;
};

type DragState = {
  startDayIndex: number;
  endDayIndex: number;
  startSlotIndex: number;
  endSlotIndex: number;
};

type OverviewDragState = {
  equipmentId: string;
  startDayIndex: number;
  endDayIndex: number;
};

type BookingBlock = {
  date: string;
  start: string;
  end: string;
};

type BookingDraft = {
  title: string;
  blocks: BookingBlock[];
  equipmentIds: string[];
  notes: string;
};

type EquipmentFormState = {
  name: string;
  location: string;
  manufacturer: string;
  isAvailable: boolean;
  unavailableReason: string;
};

type CurrentUser = {
  id: number;
  role: "admin" | "user";
  name: string;
};

type DeleteBookingDialogState = {
  bookingId: string;
  bookingTitle: string;
  bookingDate: string;
  seriesCount: number;
  scope: "single" | "series";
};

type BookingFeedbackPromptState = {
  booking: EquipmentCalendarBooking;
};

type AdminEquipmentDragState = {
  equipmentId: string;
  fromLocation: string;
};

const SORT_ORDER_STEP = 1024;

const createSlots = () => {
  const totalSlots = ((END_HOUR - START_HOUR) * 60) / SLOT_MINUTES;
  return Array.from({ length: totalSlots }, (_, index) => {
    const totalMinutes = START_HOUR * 60 + index * SLOT_MINUTES;
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;
    return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
  });
};

const TIME_SLOTS = createSlots();

const toDateInput = (date: Date) => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const fromDateInput = (value: string) => {
  const parsed = new Date(`${value}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return new Date();
  return parsed;
};

const parseToMinutes = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

const minutesToTime = (minutes: number) => {
  const hours = Math.floor(minutes / 60);
  const mins = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
};

const minutesToBookingTime = (minutes: number) => {
  if (minutes >= DAY_MINUTES) return END_OF_DAY_DISPLAY_TIME;
  return minutesToTime(minutes);
};

const PRESET_TIME_OPTIONS = Array.from({ length: DAY_MINUTES / TEN_MINUTES }, (_, index) =>
  minutesToTime(index * TEN_MINUTES)
);

const roundUpToStep = (minutes: number, step: number) => Math.ceil(minutes / step) * step;

const parseTimeInputToMinutes = (value: string) => {
  if (!TIME_INPUT_PATTERN.test(value)) return null;
  return parseToMinutes(value);
};

const startOfWeek = (date: Date) => {
  const next = new Date(date);
  const day = next.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  next.setDate(next.getDate() + diff);
  next.setHours(12, 0, 0, 0);
  return next;
};

const startOfMonth = (date: Date) => {
  const next = new Date(date);
  next.setDate(1);
  next.setHours(12, 0, 0, 0);
  return next;
};

const addDays = (date: Date, count: number) => {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
};

const addMonths = (date: Date, count: number) => {
  const next = new Date(date);
  next.setMonth(next.getMonth() + count);
  return next;
};

const dateRangeLabel = (start: Date, end: Date) => {
  const sameMonth = start.getMonth() === end.getMonth();
  const year = start.getFullYear();
  if (sameMonth) {
    return `${start.toLocaleDateString(undefined, { month: "short" })} ${start.getDate()}-${end.getDate()}, ${year}`;
  }
  return `${start.toLocaleDateString(undefined, { month: "short", day: "numeric" })} - ${end.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric"
  })}, ${year}`;
};

const formatRange = (start: string, end: string) => `${start}-${end}`;

const bookingSeriesFallbackKey = (booking: EquipmentCalendarBooking) => {
  const equipmentSignature = [...booking.equipmentIds].sort().join("|");
  const createdBy = booking.createdByUserId ? String(booking.createdByUserId) : "";
  return `${createdBy}::${booking.createdAt}::${booking.title}::${booking.start}::${booking.end}::${equipmentSignature}::${booking.notes}`;
};

const createDefaultBookingBlock = () => {
  const next = new Date();
  let startMinutes = Math.max(START_HOUR * 60, roundUpToStep(next.getHours() * 60 + next.getMinutes(), SLOT_MINUTES));
  if (startMinutes >= END_HOUR * 60) {
    next.setDate(next.getDate() + 1);
    startMinutes = START_HOUR * 60;
  }
  return {
    date: toDateInput(next),
    start: minutesToTime(startMinutes),
    end: minutesToBookingTime(Math.min(startMinutes + 60, END_HOUR * 60))
  } satisfies BookingBlock;
};

const EMPTY_EQUIPMENT_FORM: EquipmentFormState = {
  name: "",
  location: "",
  manufacturer: "",
  isAvailable: true,
  unavailableReason: ""
};

const isEquipmentAvailable = (item: EquipmentCalendarItem) => item.isAvailable !== false;

function EquipmentCalendar() {
  const [viewMode, setViewMode] = useState<"week" | "month">("week");
  const [viewAnchorDate, setViewAnchorDate] = useState<Date>(startOfWeek(new Date()));
  const [equipment, setEquipment] = useState<EquipmentCalendarItem[]>([]);
  const [bookings, setBookings] = useState<EquipmentCalendarBooking[]>([]);
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [selectedEquipmentId, setSelectedEquipmentId] = useState<string | null>(null);
  const [selectedDayKey, setSelectedDayKey] = useState<string | null>(null);
  const [collapsedLocations, setCollapsedLocations] = useState<Record<string, boolean>>({});
  const [dragState, setDragState] = useState<DragState | null>(null);
  const [overviewDragState, setOverviewDragState] = useState<OverviewDragState | null>(null);
  const [draggingBookingId, setDraggingBookingId] = useState<string | null>(null);
  const [equipmentForm, setEquipmentForm] = useState<EquipmentFormState>(EMPTY_EQUIPMENT_FORM);
  const [editingEquipmentId, setEditingEquipmentId] = useState<string | null>(null);
  const [isSavingEquipment, setIsSavingEquipment] = useState(false);
  const [isDeletingEquipment, setIsDeletingEquipment] = useState<string | null>(null);
  const [adminMessage, setAdminMessage] = useState<string | null>(null);
  const [adminMessageError, setAdminMessageError] = useState(false);
  const [adminUndoAction, setAdminUndoAction] = useState<EquipmentCalendarAdminUndoAction | null>(null);
  const [adminEquipmentDragState, setAdminEquipmentDragState] = useState<AdminEquipmentDragState | null>(null);
  const [adminDropTargetLocation, setAdminDropTargetLocation] = useState<string | null>(null);
  const [bookingDraft, setBookingDraft] = useState<BookingDraft | null>(null);
  const [formError, setFormError] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [statusError, setStatusError] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [isAdminModalOpen, setIsAdminModalOpen] = useState(false);
  const [deleteBookingDialog, setDeleteBookingDialog] = useState<DeleteBookingDialogState | null>(null);
  const [isDeletingBooking, setIsDeletingBooking] = useState(false);
  const [bookingFeedbackPrompt, setBookingFeedbackPrompt] = useState<BookingFeedbackPromptState | null>(null);
  const [bookingFeedbackRating, setBookingFeedbackRating] = useState<BookingFeedbackRating | null>(null);
  const [bookingFeedbackComment, setBookingFeedbackComment] = useState("");
  const [isSavingBookingFeedback, setIsSavingBookingFeedback] = useState(false);
  const [bookingFeedbackError, setBookingFeedbackError] = useState("");

  const loadStore = useCallback(async () => {
    setIsLoading(true);
    try {
      const [store, undoState] = await Promise.all([
        fetchEquipmentCalendarStore(),
        fetchEquipmentCalendarAdminUndo().catch(() => ({ action: null }))
      ]);
      setEquipment(store.equipment ?? []);
      setBookings(store.bookings ?? []);
      setAdminUndoAction(undoState.action ?? null);
      setSelectedEquipmentId((previous) => {
        if (previous && (store.equipment ?? []).some((item) => item.id === previous)) return previous;
        return null;
      });
      setStatusError(false);
      window.dispatchEvent(new Event(EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT));
      const pending = await fetchEquipmentCalendarPendingFeedback();
      if (pending.booking && !hasBookingFeedback(pending.booking.notes)) {
        setBookingFeedbackPrompt({ booking: pending.booking });
      } else {
        setBookingFeedbackPrompt(null);
      }
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Failed to load equipment calendar.");
      setStatusError(true);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  useEffect(() => {
    fetchMe()
      .then(({ user }) => {
        setCurrentUser({ id: user.id, role: user.role, name: user.name });
      })
      .catch(() => {
        setCurrentUser(null);
      });
  }, []);

  const resetEquipmentForm = useCallback(() => {
    setEquipmentForm(EMPTY_EQUIPMENT_FORM);
    setEditingEquipmentId(null);
  }, []);

  const beginEditingEquipment = useCallback((item: EquipmentCalendarItem) => {
    setEquipmentForm({
      name: item.name,
      location: item.location,
      manufacturer: item.manufacturer,
      isAvailable: isEquipmentAvailable(item),
      unavailableReason: item.unavailableReason ?? ""
    });
    setEditingEquipmentId(item.id);
    setAdminMessage(null);
    setAdminMessageError(false);
  }, []);

  const closeAdminModal = useCallback(() => {
    setIsAdminModalOpen(false);
    resetEquipmentForm();
    setAdminMessage(null);
    setAdminMessageError(false);
  }, [resetEquipmentForm]);

  const weekDays = useMemo<WeekDay[]>(
    () => {
      const firstVisibleDate = viewMode === "month" ? startOfMonth(viewAnchorDate) : viewAnchorDate;
      const dayCount =
        viewMode === "month" ? new Date(firstVisibleDate.getFullYear(), firstVisibleDate.getMonth() + 1, 0).getDate() : 7;
      return Array.from({ length: dayCount }, (_, index) => addDays(firstVisibleDate, index)).map((date, index) => ({
        index,
        key: toDateInput(date),
        label: date.toLocaleDateString(undefined, { weekday: "short" }),
        day: date.getDate()
      }));
    },
    [viewMode, viewAnchorDate]
  );

  const visibleRangeLabel = useMemo(() => {
    if (weekDays.length === 0) return "";
    const first = fromDateInput(weekDays[0].key);
    if (viewMode === "month") {
      return first.toLocaleDateString(undefined, { month: "long", year: "numeric" });
    }
    const last = fromDateInput(weekDays[weekDays.length - 1].key);
    return dateRangeLabel(first, last);
  }, [viewMode, weekDays]);

  const weekDayIndexByKey = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    weekDays.forEach((day) => {
      map[day.key] = day.index;
    });
    return map;
  }, [weekDays]);

  const selectedEquipment = useMemo(
    () => equipment.find((item) => item.id === selectedEquipmentId) ?? null,
    [equipment, selectedEquipmentId]
  );

  const equipmentByLocation = useMemo(() => {
    const groups = new Map<string, EquipmentCalendarItem[]>();
    equipment.forEach((item) => {
      const location = item.location?.trim() || "Unassigned";
      const list = groups.get(location) ?? [];
      list.push(item);
      groups.set(location, list);
    });
    return Array.from(groups.entries())
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([location, items]) => ({
        location,
        items: [...items].sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
      }));
  }, [equipment]);

  const availableEquipment = useMemo(
    () => equipment.filter((item) => isEquipmentAvailable(item)),
    [equipment]
  );

  useEffect(() => {
    setCollapsedLocations((previous) => {
      const next: Record<string, boolean> = {};
      equipmentByLocation.forEach((group) => {
        next[group.location] = previous[group.location] ?? false;
      });
      return next;
    });
  }, [equipmentByLocation]);

  const now = new Date();
  const todayKey = toDateInput(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  const getSlotStartMinutes = (slotIndex: number) => START_HOUR * 60 + slotIndex * SLOT_MINUTES;
  const getSlotEndMinutes = (slotIndex: number) => Math.min(getSlotStartMinutes(slotIndex) + SLOT_MINUTES, DAY_MINUTES);

  const isDayInPast = useCallback((dateKey: string) => dateKey < todayKey, [todayKey]);

  const isSlotInPast = useCallback(
    (dateKey: string, slotIndex: number) => {
      if (dateKey < todayKey) return true;
      if (dateKey > todayKey) return false;
      return getSlotStartMinutes(slotIndex) < nowMinutes;
    },
    [todayKey, nowMinutes]
  );

  const detailDays = useMemo(() => {
    return weekDays;
  }, [weekDays]);

  const detailDayRangeLabel = useMemo(() => {
    if (detailDays.length === 0) return "";
    const first = detailDays[0];
    const last = detailDays[detailDays.length - 1];
    if (first.key === last.key) return `${first.label} ${first.day}`;
    return `${first.label} ${first.day} to ${last.label} ${last.day}`;
  }, [detailDays]);

  const getContinuousDragRange = useCallback(
    (state: DragState | null) => {
      if (!state) return null;
      const anchorStart = state.startDayIndex * DAY_MINUTES + getSlotStartMinutes(state.startSlotIndex);
      const anchorEnd = state.startDayIndex * DAY_MINUTES + getSlotEndMinutes(state.startSlotIndex);
      const currentStart = state.endDayIndex * DAY_MINUTES + getSlotStartMinutes(state.endSlotIndex);
      const currentEnd = state.endDayIndex * DAY_MINUTES + getSlotEndMinutes(state.endSlotIndex);
      if (anchorStart <= currentStart) {
        return { startAbs: anchorStart, endAbs: currentEnd };
      }
      return { startAbs: currentStart, endAbs: anchorEnd };
    },
    []
  );

  const visibleBookings = useMemo(() => {
    if (!selectedEquipmentId) return [];
    return bookings.filter((booking) => booking.equipmentIds.includes(selectedEquipmentId));
  }, [bookings, selectedEquipmentId]);

  const bookingsByDate = useMemo<Record<string, EquipmentCalendarBooking[]>>(() => {
    const grouped: Record<string, EquipmentCalendarBooking[]> = {};
    weekDays.forEach((day) => {
      grouped[day.key] = [];
    });
    visibleBookings.forEach((booking) => {
      if (grouped[booking.date]) grouped[booking.date].push(booking);
    });
    Object.keys(grouped).forEach((date) => {
      grouped[date].sort((a, b) => parseToMinutes(a.start) - parseToMinutes(b.start));
    });
    return grouped;
  }, [visibleBookings, weekDays]);

  const detailOccupancyMap = useMemo(() => {
    const occupied = new Set<string>();
    visibleBookings.forEach((booking) => {
      const displayBooking = normalizeBookingForDisplay(booking);
      if (!(booking.date in weekDayIndexByKey)) return;
      const bookingStartMinutes = parseTimeInputToMinutes(displayBooking.start);
      const bookingEndMinutes = parseTimeInputToMinutes(displayBooking.end);
      if (bookingStartMinutes == null || bookingEndMinutes == null || bookingStartMinutes >= bookingEndMinutes) return;
      TIME_SLOTS.forEach((_slot, index) => {
        const slotStart = getSlotStartMinutes(index);
        const slotEnd = getSlotEndMinutes(index);
        if (bookingStartMinutes < slotEnd && slotStart < bookingEndMinutes) {
          occupied.add(`${booking.date}-${index}`);
        }
      });
      if (bookingEndMinutes > END_HOUR * 60) {
        occupied.add(`${booking.date}-${TIME_SLOTS.length - 1}`);
      }
    });
    return occupied;
  }, [visibleBookings, weekDayIndexByKey]);

  const overviewCellDisplayMap = useMemo(
    () =>
      buildOverviewCellDisplayMap({
        weekDayKeys: weekDays.map((day) => day.key),
        bookings: bookings.map(normalizeBookingForDisplay)
      }),
    [bookings, weekDays]
  );

  const overviewOverlayRunsByEquipment = useMemo(() => {
    const runsByEquipment = new Map<
      string,
      Array<{
        key: string;
        bookedByFirstName: string;
        title: string;
        row: number;
        leftPercent: number;
        widthPercent: number;
      }>
    >();

    const dayCount = weekDays.length || 1;
    const processedSegments = new Set<string>();

    weekDays.forEach((day, dayIndex) => {
      equipment.forEach((item) => {
        const cellKey = `${item.id}-${day.key}`;
        const cellSegments = (overviewCellDisplayMap.get(cellKey) ?? []).filter((segment) => segment.row < OVERVIEW_SEGMENT_MAX_ROWS);

        cellSegments.forEach((segment) => {
          const processedKey = `${item.id}::${day.key}::${segment.bookingId}::${segment.row}`;
          if (processedSegments.has(processedKey) || segment.continuesFromPreviousDay) return;

          let totalWidthFraction = segment.widthPercent / 100;
          let currentDayIndex = dayIndex;
          let currentSegment = segment;

          while (currentSegment.continuesToNextDay && currentDayIndex + 1 < weekDays.length) {
            const nextDay = weekDays[currentDayIndex + 1];
            const nextSegments = overviewCellDisplayMap.get(`${item.id}-${nextDay.key}`) ?? [];
            const nextSegment = nextSegments.find(
              (candidate) =>
                candidate.row === currentSegment.row &&
                candidate.continuationKey === currentSegment.continuationKey &&
                candidate.continuesFromPreviousDay
            );
            if (!nextSegment) break;
            totalWidthFraction += nextSegment.widthPercent / 100;
            processedSegments.add(`${item.id}::${nextDay.key}::${nextSegment.bookingId}::${nextSegment.row}`);
            currentSegment = nextSegment;
            currentDayIndex += 1;
          }

          const existing = runsByEquipment.get(item.id) ?? [];
          existing.push({
            key: `${item.id}-${day.key}-${segment.bookingId}-${segment.row}`,
            bookedByFirstName: segment.bookedByFirstName,
            title: segment.title,
            row: segment.row,
            leftPercent: ((dayIndex + segment.leftPercent / 100) / dayCount) * 100,
            widthPercent: (totalWidthFraction / dayCount) * 100
          });
          runsByEquipment.set(item.id, existing);
          processedSegments.add(processedKey);
        });
      });
    });

    return runsByEquipment;
  }, [equipment, overviewCellDisplayMap, weekDays]);

  const highlightedCells = useMemo(() => {
    const range = getContinuousDragRange(dragState);
    if (!range) return new Set<string>();
    const highlighted = new Set<string>();
    detailDays.forEach((day) => {
      TIME_SLOTS.forEach((_slot, slotIndex) => {
        const cellStart = day.index * DAY_MINUTES + getSlotStartMinutes(slotIndex);
        const cellEnd = day.index * DAY_MINUTES + getSlotEndMinutes(slotIndex);
        if (range.startAbs < cellEnd && cellStart < range.endAbs) {
          highlighted.add(`${day.key}-${slotIndex}`);
        }
      });
    });
    return highlighted;
  }, [dragState, detailDays, getContinuousDragRange]);

  const overviewHighlightedDays = useMemo(() => {
    const highlighted = new Set<string>();
    if (bookingDraft && selectedEquipmentId) {
      bookingDraft.blocks.forEach((block) => {
        highlighted.add(`${selectedEquipmentId}-${block.date}`);
      });
    }
    if (!overviewDragState) return highlighted;
    const start = Math.min(overviewDragState.startDayIndex, overviewDragState.endDayIndex);
    const end = Math.max(overviewDragState.startDayIndex, overviewDragState.endDayIndex);
    weekDays.forEach((day) => {
      if (day.index >= start && day.index <= end) {
        highlighted.add(`${overviewDragState.equipmentId}-${day.key}`);
      }
    });
    return highlighted;
  }, [bookingDraft, overviewDragState, selectedEquipmentId, weekDays]);

  const buildBlocksFromDragState = useCallback(
    (state: DragState | null) => {
      const range = getContinuousDragRange(state);
      if (!range) return [] as BookingBlock[];
      const blocks: BookingBlock[] = [];
      detailDays.forEach((day) => {
        const dayStartAbs = day.index * DAY_MINUTES + START_HOUR * 60;
        const dayEndAbs = day.index * DAY_MINUTES + END_HOUR * 60;
        const blockStartAbs = Math.max(range.startAbs, dayStartAbs);
        const blockEndAbs = Math.min(range.endAbs, dayEndAbs);
        if (blockStartAbs < blockEndAbs) {
          const start = minutesToTime(blockStartAbs - day.index * DAY_MINUTES);
          const end = minutesToBookingTime(blockEndAbs - day.index * DAY_MINUTES);
          if (isSlotInPast(day.key, TIME_SLOTS.indexOf(start))) return;
          blocks.push({
            date: day.key,
            start,
            end
          });
        }
      });
      return blocks;
    },
    [detailDays, getContinuousDragRange, isSlotInPast]
  );

  const canManageBooking = useCallback(
    (booking: EquipmentCalendarBooking) => {
      if (!currentUser) return false;
      if (currentUser.role === "admin") return true;
      return booking.createdByUserId === currentUser.id;
    },
    [currentUser]
  );

  const isBookingOwnedByCurrentUser = useCallback(
    (booking: EquipmentCalendarBooking | null | undefined) => {
      if (!booking || !currentUser) return false;
      return booking.bookedByUserId === currentUser.id || booking.createdByUserId === currentUser.id;
    },
    [currentUser]
  );

  const latestCompletedBooking = useMemo(() => {
    return currentUser ? findLatestCompletedBookingForUser(bookings, currentUser.id) : null;
  }, [bookings, currentUser]);

  const promptForFeedbackIfNeeded = useCallback(
    (pendingDraft: BookingDraft) => {
      const pendingBookingId = getPendingBookingFeedbackId();
      const bookingToPrompt =
        bookings.find(
          (booking) => booking.id === pendingBookingId && isBookingOwnedByCurrentUser(booking)
        ) ??
        latestCompletedBooking;

      if (!bookingToPrompt || !isBookingCompleted(bookingToPrompt) || hasBookingFeedback(bookingToPrompt.notes)) {
        setBookingFeedbackPrompt(null);
        setBookingFeedbackRating(null);
        setBookingFeedbackComment("");
        setPendingBookingFeedbackId(null);
        setBookingDraft(pendingDraft);
        return;
      }

      setBookingFeedbackError("");
      setBookingFeedbackRating(null);
      setBookingFeedbackComment("");
      setPendingBookingFeedbackId(bookingToPrompt.id);
      setBookingFeedbackPrompt({
        booking: bookingToPrompt
      });
      setBookingDraft(null);
    },
    [bookings, isBookingOwnedByCurrentUser, latestCompletedBooking]
  );

  useEffect(() => {
    if (bookingFeedbackPrompt) return;
    const pendingBookingId = getPendingBookingFeedbackId();
    const pendingBooking =
      bookings.find(
        (booking) => booking.id === pendingBookingId && isBookingOwnedByCurrentUser(booking)
      ) ??
      latestCompletedBooking;

    if (!pendingBooking || !isBookingCompleted(pendingBooking) || hasBookingFeedback(pendingBooking.notes)) return;

    setPendingBookingFeedbackId(pendingBooking.id);
    setBookingFeedbackPrompt({
      booking: pendingBooking
    });
    setBookingDraft(null);
  }, [bookingFeedbackPrompt, bookings, isBookingOwnedByCurrentUser, latestCompletedBooking]);

  const clearBookingFeedbackPrompt = useCallback(() => {
    setBookingFeedbackPrompt(null);
    setBookingFeedbackRating(null);
    setBookingFeedbackComment("");
    setBookingFeedbackError("");
  }, []);

  const bookingFeedbackModal =
    bookingFeedbackPrompt && typeof document !== "undefined"
      ? createPortal(
          <div
            className="fixed inset-0 z-[10050] flex items-center justify-center bg-black/60 px-4 py-6 backdrop-blur-[1px]"
            onClick={clearBookingFeedbackPrompt}
          >
            <section
              className="w-full max-w-lg rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-2xl"
              role="dialog"
              aria-modal="true"
              aria-label="Booking feedback reminder"
              onClick={(event) => event.stopPropagation()}
            >
              <h3 className="text-sm font-semibold text-[var(--ink)]">
                Before your next booking, make some notes to help your lab mates!
              </h3>
              <p className="mt-1 text-xs text-[var(--muted)]">
                Booking notes: write short comments on the status of the equipment used.
              </p>

              <div className="mt-3 rounded-lg border border-[var(--border)] bg-[var(--accent-light)] p-3 text-xs text-[var(--ink)]">
                <p className="font-semibold">{bookingFeedbackPrompt.booking.title}</p>
                <p className="mt-1 text-[var(--muted)]">
                  {bookingFeedbackPrompt.booking.date} {bookingFeedbackPrompt.booking.start}-{bookingFeedbackPrompt.booking.end}
                </p>
                {bookingFeedbackPrompt.booking.equipmentIds.length > 0 ? (
                  <p className="mt-1 text-[var(--muted)]">
                    Equipment:{" "}
                    {bookingFeedbackPrompt.booking.equipmentIds
                      .map((id) => equipment.find((item) => item.id === id)?.name)
                      .filter((name): name is string => Boolean(name))
                      .join(", ")}
                  </p>
                ) : null}
              </div>

              <form className="mt-4 space-y-3" onSubmit={(event) => void saveBookingFeedback(event)}>
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Booking notes</p>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {[
                      { value: "bad", label: "Bad", icon: Frown },
                      { value: "neutral", label: "Neutral", icon: Meh },
                      { value: "good", label: "Good", icon: Smile }
                    ].map((option) => {
                      const Icon = option.icon;
                      const active = bookingFeedbackRating === option.value;
                      return (
                        <button
                          key={option.value}
                          type="button"
                          className={`flex items-center justify-center gap-2 rounded-lg border px-3 py-2 text-sm ${
                            active
                              ? "border-[var(--accent)] bg-[var(--accent-light)] text-[var(--accent)]"
                              : "border-[var(--border)] bg-[var(--panel)] text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                          }`}
                          onClick={() => setBookingFeedbackRating(option.value as BookingFeedbackRating)}
                        >
                          <Icon size={16} />
                          <span>{option.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <label className="block text-sm">
                  <span className="mb-1 block text-xs text-[var(--muted)]">Comments</span>
                  <textarea
                    rows={4}
                    value={bookingFeedbackComment}
                    onChange={(event) => setBookingFeedbackComment(event.target.value)}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]"
                    placeholder="Example: cleaned the tray, buffer is low, valve needs a check."
                  />
                </label>

                {bookingFeedbackError ? <p className="text-sm text-[var(--danger-text)]">{bookingFeedbackError}</p> : null}

                <div className="flex justify-end gap-2">
                  <button
                    type="button"
                    className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                    onClick={clearBookingFeedbackPrompt}
                    disabled={isSavingBookingFeedback}
                  >
                    Skip for now
                  </button>
                  <button
                    type="submit"
                    className="rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--primary-text)]"
                    disabled={isSavingBookingFeedback}
                  >
                    {isSavingBookingFeedback ? "Saving..." : "Save feedback"}
                  </button>
                </div>
              </form>
            </section>
          </div>,
          document.body
        )
      : null;

  const getBookingSeriesMembers = useCallback(
    (booking: EquipmentCalendarBooking) => {
      if (booking.seriesId) {
        return bookings.filter((candidate) => candidate.seriesId === booking.seriesId);
      }
      const fallbackKey = bookingSeriesFallbackKey(booking);
      return bookings.filter((candidate) => !candidate.seriesId && bookingSeriesFallbackKey(candidate) === fallbackKey);
    },
    [bookings]
  );

  const beginCellDrag = (dateKey: string, slotIndex: number) => {
    if (!selectedEquipmentId) return;
    const selectedItem = equipment.find((item) => item.id === selectedEquipmentId);
    if (selectedItem && !isEquipmentAvailable(selectedItem)) {
      setFormError(
        selectedItem.unavailableReason
          ? `${selectedItem.name} is unavailable: ${selectedItem.unavailableReason}`
          : `${selectedItem.name} is unavailable for booking.`
      );
      return;
    }
    if (isSlotInPast(dateKey, slotIndex)) {
      setFormError("Past time slots cannot be booked.");
      return;
    }
    const dayIndex = weekDayIndexByKey[dateKey];
    setFormError("");
    setDragState({
      startDayIndex: dayIndex,
      endDayIndex: dayIndex,
      startSlotIndex: slotIndex,
      endSlotIndex: slotIndex
    });
  };

  const moveCellDrag = (dateKey: string, slotIndex: number) => {
    if (isSlotInPast(dateKey, slotIndex)) return;
    const dayIndex = weekDayIndexByKey[dateKey];
    setDragState((previous) => {
      if (!previous) return previous;
      return { ...previous, endDayIndex: dayIndex, endSlotIndex: slotIndex };
    });
  };

  const finishCellDrag = () => {
    if (!dragState || !selectedEquipmentId) return;
    const blocks = buildBlocksFromDragState(dragState);
    if (blocks.length === 0) {
      setDragState(null);
      return;
    }
    promptForFeedbackIfNeeded({
      title: "",
      blocks,
      equipmentIds: [selectedEquipmentId],
      notes: ""
    });
    setDragState(null);
  };

  const beginOverviewDayDrag = (equipmentId: string, dateKey: string) => {
    const item = equipment.find((candidate) => candidate.id === equipmentId);
    if (item && !isEquipmentAvailable(item)) {
      setFormError(item.unavailableReason ? `${item.name} is unavailable: ${item.unavailableReason}` : `${item.name} is unavailable for booking.`);
      return;
    }
    if (isDayInPast(dateKey)) {
      setFormError("Past days are read-only for new bookings.");
      return;
    }
    const dayIndex = weekDayIndexByKey[dateKey];
    setFormError("");
    setOverviewDragState({
      equipmentId,
      startDayIndex: dayIndex,
      endDayIndex: dayIndex
    });
  };

  const moveOverviewDayDrag = (equipmentId: string, dateKey: string) => {
    if (isDayInPast(dateKey)) return;
    const dayIndex = weekDayIndexByKey[dateKey];
    setOverviewDragState((previous) => {
      if (!previous || previous.equipmentId !== equipmentId) return previous;
      return { ...previous, endDayIndex: dayIndex };
    });
  };

  const finishOverviewDayDrag = () => {
    if (!overviewDragState) return;
    const start = Math.min(overviewDragState.startDayIndex, overviewDragState.endDayIndex);
    const end = Math.max(overviewDragState.startDayIndex, overviewDragState.endDayIndex);
    const selectedDays = weekDays.filter((day) => day.index >= start && day.index <= end);
    const fullDayStartMinutes = START_HOUR * 60;
    const fullDayEndMinutes = END_HOUR * 60;
    const blocks = selectedDays
      .map((day) => {
        let blockStartMinutes = fullDayStartMinutes;
        if (day.key === todayKey) {
          blockStartMinutes = Math.max(fullDayStartMinutes, roundUpToStep(nowMinutes, TEN_MINUTES));
        }
        if (blockStartMinutes >= fullDayEndMinutes) return null;
        return {
          date: day.key,
          start: minutesToTime(blockStartMinutes),
          end: minutesToBookingTime(fullDayEndMinutes)
        } satisfies BookingBlock;
      })
      .filter((block): block is BookingBlock => Boolean(block));
    setSelectedEquipmentId(overviewDragState.equipmentId);
    if (blocks.length === 0) {
      setBookingDraft(null);
      setFormError("No future booking time remains in the selected day range.");
    } else {
      promptForFeedbackIfNeeded({
        title: "",
        blocks,
        equipmentIds: [overviewDragState.equipmentId],
        notes: ""
      });
      setFormError("");
    }
    setOverviewDragState(null);
  };

  const clearMoveState = () => setDraggingBookingId(null);

  const startBookingMove = (event: DragEvent<HTMLDivElement>, booking: EquipmentCalendarBooking) => {
    if (!canManageBooking(booking)) {
      event.preventDefault();
      setFormError("Only the booking owner or an admin can modify bookings.");
      return;
    }
    setDraggingBookingId(booking.id);
    event.dataTransfer.setData("text/plain", booking.id);
    event.dataTransfer.effectAllowed = "move";
  };

  const moveBookingToCell = async (event: DragEvent<HTMLButtonElement>, dateKey: string, slotIndex: number) => {
    event.preventDefault();
    if (isSlotInPast(dateKey, slotIndex)) {
      setFormError("Past time slots cannot be booked.");
      return;
    }
    const bookingId = event.dataTransfer.getData("text/plain") || draggingBookingId;
    if (!bookingId) return;

    const booking = bookings.find((item) => item.id === bookingId);
    if (!booking) return;
    if (!canManageBooking(booking)) {
      setFormError("Only the booking owner or an admin can modify bookings.");
      return;
    }

    const start = TIME_SLOTS[slotIndex];
    const durationMinutes = parseToMinutes(booking.end) - parseToMinutes(booking.start);
    const endMinutes = parseToMinutes(start) + durationMinutes;
    if (endMinutes >= DAY_MINUTES) {
      setFormError("Cannot move booking beyond end of day.");
      return;
    }

    try {
      await updateEquipmentCalendarBooking(bookingId, {
        date: dateKey,
        start,
        end: minutesToBookingTime(endMinutes)
      });
      await loadStore();
      setFormError("");
      setStatusMessage("Booking moved.");
      setStatusError(false);
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Failed to move booking.");
    }
  };

  const handleUndoLastAdminAction = async () => {
    setIsSavingEquipment(true);
    try {
      const result = await undoEquipmentCalendarAdminAction();
      await loadStore();
      setAdminMessage(
        result.undone === "delete_equipment" && result.restoredBookings
          ? `Last action undone. Restored equipment and ${result.restoredBookings} booking${result.restoredBookings === 1 ? "" : "s"}.`
          : "Last action undone."
      );
      setAdminMessageError(false);
      resetEquipmentForm();
    } catch (error) {
      setAdminMessage(error instanceof Error ? error.message : "Failed to undo last admin action.");
      setAdminMessageError(true);
    } finally {
      setIsSavingEquipment(false);
    }
  };

  const clearDraft = () => {
    setBookingDraft(null);
    setFormError("");
  };

  const saveBookingFeedback = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!bookingFeedbackPrompt) return;
    if (!bookingFeedbackRating) {
      setBookingFeedbackError("Choose a mood before continuing.");
      return;
    }

    setIsSavingBookingFeedback(true);
    try {
      const notes = appendBookingFeedback(bookingFeedbackPrompt.booking.notes, bookingFeedbackRating, bookingFeedbackComment);
      await updateEquipmentCalendarBooking(bookingFeedbackPrompt.booking.id, { notes });
      await loadStore();
      setBookingFeedbackPrompt(null);
      setBookingFeedbackRating(null);
      setBookingFeedbackComment("");
      setBookingFeedbackError("");
      setPendingBookingFeedbackId(null);
      setBookingDraft(null);
      setStatusMessage("Feedback saved. You can now make your next booking.");
      setStatusError(false);
    } catch (error) {
      setBookingFeedbackError(error instanceof Error ? error.message : "Failed to save booking feedback.");
    } finally {
      setIsSavingBookingFeedback(false);
    }
  };

  const saveEquipmentItem = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const name = equipmentForm.name.trim();
    const location = equipmentForm.location.trim();
    const manufacturer = equipmentForm.manufacturer.trim();
    const unavailableReason = equipmentForm.isAvailable ? "" : equipmentForm.unavailableReason.trim();
    if (!name || !location || !manufacturer) {
      setAdminMessage("Name, location, and manufacturer are required.");
      setAdminMessageError(true);
      return;
    }
    if (!equipmentForm.isAvailable && !unavailableReason) {
      setAdminMessage("Provide a reason when equipment is unavailable.");
      setAdminMessageError(true);
      return;
    }
    setIsSavingEquipment(true);
    try {
      if (editingEquipmentId) {
        await updateEquipmentCalendarItem(editingEquipmentId, {
          name,
          location,
          manufacturer,
          isAvailable: equipmentForm.isAvailable,
          unavailableReason
        });
      } else {
        await createEquipmentCalendarItem({
          name,
          location,
          manufacturer,
          isAvailable: equipmentForm.isAvailable,
          unavailableReason
        });
      }
      resetEquipmentForm();
      await loadStore();
      setAdminMessage(editingEquipmentId ? "Equipment updated." : "Equipment added.");
      setAdminMessageError(false);
    } catch (error) {
      setAdminMessage(error instanceof Error ? error.message : `Failed to ${editingEquipmentId ? "update" : "add"} equipment.`);
      setAdminMessageError(true);
    } finally {
      setIsSavingEquipment(false);
    }
  };

  const handleDeleteEquipment = async (item: EquipmentCalendarItem) => {
    const linkedBookings = bookings.filter((booking) => booking.equipmentIds.includes(item.id)).length;
    const message =
      linkedBookings > 0
        ? `Delete ${item.name}? This will also remove ${linkedBookings} booking${linkedBookings === 1 ? "" : "s"} tied to it.`
        : `Delete ${item.name}?`;
    if (!window.confirm(message)) return;

    setIsDeletingEquipment(item.id);
    try {
      const result = await deleteEquipmentCalendarItem(item.id);
      if (editingEquipmentId === item.id) {
        resetEquipmentForm();
      }
      await loadStore();
      setAdminMessage(
        result.deletedBookings > 0
          ? `Equipment removed. Deleted ${result.deletedBookings} linked booking${result.deletedBookings === 1 ? "" : "s"}.`
          : "Equipment removed."
      );
      setAdminMessageError(false);
    } catch (error) {
      setAdminMessage(error instanceof Error ? error.message : "Failed to delete equipment.");
      setAdminMessageError(true);
    } finally {
      setIsDeletingEquipment(null);
    }
  };

  const startAdminEquipmentDrag = (event: DragEvent<HTMLDivElement>, item: EquipmentCalendarItem) => {
    setAdminEquipmentDragState({
      equipmentId: item.id,
      fromLocation: item.location
    });
    setAdminDropTargetLocation(null);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("text/plain", item.id);
  };

  const clearAdminEquipmentDrag = () => {
    setAdminEquipmentDragState(null);
    setAdminDropTargetLocation(null);
  };

  const handleAdminLocationDrop = async (location: string) => {
    if (!adminEquipmentDragState) return;
    const item = equipment.find((candidate) => candidate.id === adminEquipmentDragState.equipmentId);
    if (!item) {
      clearAdminEquipmentDrag();
      return;
    }
    if (item.location === location) {
      clearAdminEquipmentDrag();
      return;
    }

    setIsSavingEquipment(true);
    try {
      await updateEquipmentCalendarItem(item.id, {
        name: item.name,
        location,
        manufacturer: item.manufacturer,
        sortOrder: Math.max(...equipment.map((candidate) => candidate.sortOrder), -SORT_ORDER_STEP) + SORT_ORDER_STEP,
        isAvailable: item.isAvailable,
        unavailableReason: item.unavailableReason
      });
      await loadStore();
      setAdminMessage(`${item.name} moved to ${location}.`);
      setAdminMessageError(false);
      if (editingEquipmentId === item.id) {
        setEquipmentForm((previous) => ({ ...previous, location }));
      }
    } catch (error) {
      setAdminMessage(error instanceof Error ? error.message : "Failed to move equipment.");
      setAdminMessageError(true);
    } finally {
      setIsSavingEquipment(false);
      clearAdminEquipmentDrag();
    }
  };

  const handleAdminEquipmentDropOnItem = async (targetItem: EquipmentCalendarItem) => {
    if (!adminEquipmentDragState) return;
    const draggedItem = equipment.find((candidate) => candidate.id === adminEquipmentDragState.equipmentId);
    if (!draggedItem || draggedItem.id === targetItem.id) {
      clearAdminEquipmentDrag();
      return;
    }

    const targetGroup = equipmentByLocation.find((group) => group.location === targetItem.location);
    const orderedItems = targetGroup?.items ?? [];
    const visibleItems = orderedItems.filter((item) => item.id !== draggedItem.id);
    const targetIndex = visibleItems.findIndex((item) => item.id === targetItem.id);
    const previousItem = targetIndex > 0 ? visibleItems[targetIndex - 1] : null;
    const nextItem = visibleItems[targetIndex] ?? null;
    let nextSortOrder = targetItem.sortOrder;
    if (previousItem && nextItem) {
      nextSortOrder = (previousItem.sortOrder + nextItem.sortOrder) / 2;
    } else if (!previousItem && nextItem) {
      nextSortOrder = nextItem.sortOrder - SORT_ORDER_STEP;
    } else if (previousItem) {
      nextSortOrder = previousItem.sortOrder + SORT_ORDER_STEP;
    }

    setIsSavingEquipment(true);
    try {
      await updateEquipmentCalendarItem(draggedItem.id, {
        name: draggedItem.name,
        location: targetItem.location,
        manufacturer: draggedItem.manufacturer,
        sortOrder: nextSortOrder,
        isAvailable: draggedItem.isAvailable,
        unavailableReason: draggedItem.unavailableReason
      });
      await loadStore();
      setAdminMessage(`${draggedItem.name} moved under ${targetItem.name}.`);
      setAdminMessageError(false);
      if (editingEquipmentId === draggedItem.id) {
        setEquipmentForm((previous) => ({ ...previous, location: targetItem.location }));
      }
    } catch (error) {
      setAdminMessage(error instanceof Error ? error.message : "Failed to reorder equipment.");
      setAdminMessageError(true);
    } finally {
      setIsSavingEquipment(false);
      clearAdminEquipmentDrag();
    }
  };

  const handleToggleEquipmentAvailability = async (item: EquipmentCalendarItem) => {
    const nextUnavailable = isEquipmentAvailable(item);
    const unavailableReason = nextUnavailable
      ? window.prompt(
          `Why is ${item.name} unavailable?`,
          item.unavailableReason || ""
        )?.trim() ?? ""
      : "";

    if (nextUnavailable && !unavailableReason) {
      setAdminMessage("An unavailable equipment item needs a reason.");
      setAdminMessageError(true);
      return;
    }

    if (!nextUnavailable) {
      const confirmed = window.confirm(`Mark ${item.name} as available again?`);
      if (!confirmed) return;
    }

    setIsSavingEquipment(true);
    try {
      await updateEquipmentCalendarItem(item.id, {
        name: item.name,
        location: item.location,
        manufacturer: item.manufacturer,
        isAvailable: !nextUnavailable,
        unavailableReason
      });
      if (editingEquipmentId === item.id) {
        setEquipmentForm((previous) => ({
          ...previous,
          isAvailable: !nextUnavailable,
          unavailableReason
        }));
      }
      await loadStore();
      setAdminMessage(!nextUnavailable ? "Equipment marked available." : "Equipment marked unavailable.");
      setAdminMessageError(false);
    } catch (error) {
      setAdminMessage(error instanceof Error ? error.message : "Failed to update equipment availability.");
      setAdminMessageError(true);
    } finally {
      setIsSavingEquipment(false);
    }
  };

  const toggleEquipment = (equipmentId: string) => {
    setBookingDraft((previous) => {
      if (!previous) return previous;
      const item = equipment.find((candidate) => candidate.id === equipmentId);
      if (item && !isEquipmentAvailable(item) && !previous.equipmentIds.includes(equipmentId)) {
        setFormError(
          item.unavailableReason
            ? `${item.name} is unavailable: ${item.unavailableReason}`
            : `${item.name} is unavailable for booking.`
        );
        return previous;
      }
      const exists = previous.equipmentIds.includes(equipmentId);
      return {
        ...previous,
        equipmentIds: exists
          ? previous.equipmentIds.filter((id) => id !== equipmentId)
          : [...previous.equipmentIds, equipmentId]
      };
    });
  };

  const saveBooking = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!bookingDraft) return;

    const title = bookingDraft.title.trim();
    if (bookingDraft.equipmentIds.length === 0) {
      setFormError("Choose at least one equipment item.");
      return;
    }
    const unavailableItems = bookingDraft.equipmentIds
      .map((equipmentId) => equipment.find((item) => item.id === equipmentId) ?? null)
      .filter((item): item is EquipmentCalendarItem => Boolean(item && !isEquipmentAvailable(item)));
    if (unavailableItems.length > 0) {
      const firstItem = unavailableItems[0];
      setFormError(
        firstItem.unavailableReason
          ? `${firstItem.name} is unavailable: ${firstItem.unavailableReason}`
          : `${firstItem.name} is unavailable for booking.`
      );
      return;
    }
    if (bookingDraft.blocks.length === 0) {
      setFormError("Selection is empty. Drag across valid time slots.");
      return;
    }

    const normalizedBlocks = bookingDraft.blocks.map((block) => ({
      date: block.date.trim(),
      start: block.start.trim(),
      end: block.end.trim()
    }));

    for (const [index, block] of normalizedBlocks.entries()) {
      if (!DATE_INPUT_PATTERN.test(block.date)) {
        setFormError(`Block ${index + 1}: date must use YYYY-MM-DD.`);
        return;
      }
      const startMinutes = parseTimeInputToMinutes(block.start);
      const endMinutes = parseTimeInputToMinutes(block.end);
      if (startMinutes == null || endMinutes == null) {
        setFormError(`Block ${index + 1}: start/end must use HH:MM.`);
        return;
      }
      if (startMinutes >= endMinutes) {
        setFormError(`Block ${index + 1}: end time must be later than start time.`);
        return;
      }
      const startsAt = new Date(`${block.date}T${block.start}:00`);
      if (Number.isNaN(startsAt.getTime())) {
        setFormError(`Block ${index + 1}: date/time is invalid.`);
        return;
      }
      if (startsAt.getTime() < Date.now()) {
        setFormError(`Block ${index + 1}: bookings cannot start in the past.`);
        return;
      }
    }

    try {
      const result = await createEquipmentCalendarBookings(
        normalizedBlocks.map((block) => ({
          title,
          date: block.date,
          start: block.start,
          end: block.end,
          equipmentIds: bookingDraft.equipmentIds,
          notes: bookingDraft.notes.trim()
        }))
      );
      await loadStore();
      const lastCreatedBooking = result.bookings[result.bookings.length - 1] ?? null;
      if (lastCreatedBooking) {
        setPendingBookingFeedbackId(lastCreatedBooking.id);
      }
      clearDraft();
      setStatusMessage("Booking saved.");
      setStatusError(false);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to save booking.";
      if (message.toLowerCase().includes("feedback")) {
        try {
          const pending = await fetchEquipmentCalendarPendingFeedback();
          if (pending.booking && !hasBookingFeedback(pending.booking.notes)) {
            setBookingFeedbackPrompt({
              booking: pending.booking
            });
            setBookingDraft(null);
          }
        } catch {
          // fall through to the form error below
        }
      }
      setFormError(error instanceof Error ? error.message : "Failed to save booking.");
    }
  };

  const openDeleteBookingDialog = (booking: EquipmentCalendarBooking) => {
    if (!canManageBooking(booking)) {
      setStatusMessage("Only the booking owner or an admin can modify bookings.");
      setStatusError(true);
      return;
    }
    const seriesMembers = getBookingSeriesMembers(booking);
    setDeleteBookingDialog({
      bookingId: booking.id,
      bookingTitle: booking.title,
      bookingDate: booking.date,
      seriesCount: seriesMembers.length,
      scope: seriesMembers.length > 1 ? "series" : "single"
    });
  };

  const confirmDeleteBooking = async () => {
    if (!deleteBookingDialog) return;
    const { bookingId, scope, seriesCount } = deleteBookingDialog;
    setIsDeletingBooking(true);
    try {
      const result = await deleteEquipmentCalendarBooking(bookingId, scope);
      await loadStore();
      const removedCount = result.deletedCount ?? (scope === "series" ? seriesCount : 1);
      setStatusMessage(scope === "series" ? `Booking removed (${removedCount} days).` : "Booking removed.");
      setStatusError(false);
      setDeleteBookingDialog(null);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Failed to delete booking.");
      setStatusError(true);
    } finally {
      setIsDeletingBooking(false);
    }
  };

  const weekList = useMemo(() => {
    const detailDaySet = new Set(detailDays.map((day) => day.key));
    return detailDays
      .flatMap((day) => (bookingsByDate[day.key] ?? []).map((booking) => ({ ...booking, weekday: day.label })))
      .filter((booking) => detailDaySet.has(booking.date))
      .sort((a, b) => {
        if (a.date !== b.date) return a.date.localeCompare(b.date);
        return parseToMinutes(a.start) - parseToMinutes(b.start);
      });
  }, [bookingsByDate, detailDays]);

  const previewRangeText = useMemo(() => {
    if (!bookingDraft || bookingDraft.blocks.length === 0) return "";
    const parsed = bookingDraft.blocks
      .map((block) => {
        const startMs = new Date(`${block.date}T${block.start}:00`).getTime();
        const endMs = new Date(`${block.date}T${block.end}:00`).getTime();
        if (Number.isNaN(startMs) || Number.isNaN(endMs)) return null;
        return { block, startMs, endMs };
      })
      .filter((item): item is { block: BookingBlock; startMs: number; endMs: number } => Boolean(item));
    if (parsed.length === 0) {
      const first = bookingDraft.blocks[0];
      const last = bookingDraft.blocks[bookingDraft.blocks.length - 1];
      return `${first.date} ${first.start} -> ${last.date} ${last.end}`;
    }
    const earliest = parsed.reduce((current, item) => (item.startMs < current.startMs ? item : current), parsed[0]);
    const latest = parsed.reduce((current, item) => (item.endMs > current.endMs ? item : current), parsed[0]);
    return `${earliest.block.date} ${earliest.block.start} -> ${latest.block.date} ${latest.block.end}`;
  }, [bookingDraft]);

  const daySpanText = useMemo(() => {
    if (!bookingDraft || bookingDraft.blocks.length === 0) return "";
    return String(new Set(bookingDraft.blocks.map((block) => block.date)).size);
  }, [bookingDraft]);

  const timeBlockCountText = useMemo(() => {
    if (!bookingDraft || bookingDraft.blocks.length === 0) return "";
    return String(bookingDraft.blocks.length);
  }, [bookingDraft]);

  const getEquipmentNames = (equipmentIds: string[]) =>
    equipmentIds
      .map((id) => equipment.find((item) => item.id === id)?.name)
      .filter((name): name is string => Boolean(name));

  const updateDraftBlock = (index: number, next: Partial<BookingBlock>) => {
    setBookingDraft((previous) => {
      if (!previous) return previous;
      const blocks = previous.blocks.map((block, blockIndex) => (blockIndex === index ? { ...block, ...next } : block));
      return { ...previous, blocks };
    });
    setFormError("");
  };

  const canManageEquipment = currentUser?.role === "admin";
  const overviewGridTemplate = "minmax(148px, 30%) minmax(0, 1fr)";
  const overviewDayGridTemplate = `repeat(${weekDays.length}, minmax(0, 1fr))`;
  const detailGridTemplate = `64px repeat(${detailDays.length}, minmax(0, 1fr))`;
  const toggleLocationCollapse = (location: string) => {
    setCollapsedLocations((previous) => ({ ...previous, [location]: !previous[location] }));
  };
  const handleGoToToday = () => {
    const today = new Date();
    const todayIso = toDateInput(today);
    setSelectedDayKey(todayIso);
    if (viewMode === "week") {
      const centeredStart = new Date(today);
      centeredStart.setDate(centeredStart.getDate() - 3);
      centeredStart.setHours(12, 0, 0, 0);
      setViewAnchorDate(centeredStart);
      return;
    }
    setViewAnchorDate(startOfMonth(today));
  };

  useEffect(() => {
    const handleOpenNewBooking = () => {
      if (bookingFeedbackPrompt) {
        setFormError("Please leave booking feedback before making a new booking.");
        return;
      }
      const selectedEquipment = selectedEquipmentId ? equipment.find((item) => item.id === selectedEquipmentId) ?? null : null;
      const fallbackEquipmentId =
        (selectedEquipment && isEquipmentAvailable(selectedEquipment) ? selectedEquipment.id : null) ??
        availableEquipment[0]?.id ??
        null;
      if (!fallbackEquipmentId) {
        setStatusMessage(equipment.length > 0 ? "All equipment is currently unavailable for booking." : "Add equipment before creating a booking.");
        setStatusError(true);
        return;
      }
      const defaultBlock = createDefaultBookingBlock();
      const focusDate = fromDateInput(defaultBlock.date);
      setSelectedEquipmentId(fallbackEquipmentId);
      setSelectedDayKey(defaultBlock.date);
      setViewMode("week");
      setViewAnchorDate(startOfWeek(focusDate));
      promptForFeedbackIfNeeded({
        title: "",
        blocks: [defaultBlock],
        equipmentIds: [fallbackEquipmentId],
        notes: ""
      });
      setFormError("");
      setStatusMessage(null);
      setStatusError(false);
    };

    const handleOpenAdmin = () => {
      if (!canManageEquipment) return;
      setIsAdminModalOpen(true);
    };

    const handleOpenBooking = (event: Event) => {
      const detail = (event as CustomEvent<EquipmentCalendarOpenBookingDetail>).detail;
      if (!detail?.equipmentId || !detail.date) return;
      setSelectedEquipmentId(detail.equipmentId);
      setSelectedDayKey(detail.date);
      setViewMode("week");
      setViewAnchorDate(startOfWeek(fromDateInput(detail.date)));
      setBookingDraft(null);
      setFormError("");
    };

    window.addEventListener(EQUIPMENT_CALENDAR_OPEN_NEW_EVENT, handleOpenNewBooking);
    window.addEventListener(EQUIPMENT_CALENDAR_OPEN_ADMIN_EVENT, handleOpenAdmin);
    window.addEventListener(EQUIPMENT_CALENDAR_OPEN_BOOKING_EVENT, handleOpenBooking as EventListener);
    return () => {
      window.removeEventListener(EQUIPMENT_CALENDAR_OPEN_NEW_EVENT, handleOpenNewBooking);
      window.removeEventListener(EQUIPMENT_CALENDAR_OPEN_ADMIN_EVENT, handleOpenAdmin);
      window.removeEventListener(EQUIPMENT_CALENDAR_OPEN_BOOKING_EVENT, handleOpenBooking as EventListener);
    };
  }, [availableEquipment, bookingFeedbackPrompt, canManageEquipment, equipment, promptForFeedbackIfNeeded, selectedEquipmentId]);

  const renderViewControls = () => (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs text-[var(--ink)]">
      <div className="inline-flex overflow-hidden rounded-md border border-[var(--border)]">
        <button
          type="button"
          className={`px-2 py-1 ${viewMode === "week" ? "bg-[var(--ui-subtle)] font-semibold text-[var(--ink)]" : "bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--ui-hover)]"}`}
          onClick={() => {
            setViewMode("week");
            setViewAnchorDate(startOfWeek(new Date()));
          }}
        >
          Week
        </button>
        <button
          type="button"
          className={`border-l border-[var(--border)] px-2 py-1 ${viewMode === "month" ? "bg-[var(--ui-subtle)] font-semibold text-[var(--ink)]" : "bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--ui-hover)]"}`}
          onClick={() => {
            setViewMode("month");
            setViewAnchorDate((previous) => startOfMonth(previous));
          }}
        >
          Month
        </button>
      </div>
      {viewMode === "week" ? (
        <>
          <button
            type="button"
            className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 hover:bg-[var(--ui-hover)]"
            onClick={() => setViewAnchorDate((previous) => addDays(previous, -1))}
          >
            -1 Day
          </button>
          <button
            type="button"
            className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 hover:bg-[var(--ui-hover)]"
            onClick={() => setViewAnchorDate((previous) => addDays(previous, 1))}
          >
            +1 Day
          </button>
        </>
      ) : null}
      <button
        type="button"
        className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 hover:bg-[var(--ui-hover)]"
        onClick={() =>
          setViewAnchorDate((previous) => (viewMode === "week" ? addDays(previous, -7) : startOfMonth(addMonths(previous, -1))))
        }
      >
        {viewMode === "week" ? "Previous Week" : "Previous Month"}
      </button>
      <button
        type="button"
        className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 hover:bg-[var(--ui-hover)]"
        onClick={() => setViewAnchorDate(viewMode === "week" ? startOfWeek(new Date()) : startOfMonth(new Date()))}
      >
        {viewMode === "week" ? "This Week" : "This Month"}
      </button>
      <button
        type="button"
        className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 hover:bg-[var(--ui-hover)]"
        onClick={handleGoToToday}
      >
        Today
      </button>
      <button
        type="button"
        className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 hover:bg-[var(--ui-hover)]"
        onClick={() =>
          setViewAnchorDate((previous) => (viewMode === "week" ? addDays(previous, 7) : startOfMonth(addMonths(previous, 1))))
        }
      >
        {viewMode === "week" ? "Next Week" : "Next Month"}
      </button>
      <input
        type="date"
        className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1"
        value={toDateInput(viewAnchorDate)}
        onChange={(event) =>
          setViewAnchorDate(viewMode === "week" ? fromDateInput(event.target.value) : startOfMonth(fromDateInput(event.target.value)))
        }
      />
      <span className="text-[var(--muted)]">{visibleRangeLabel}</span>
    </div>
  );

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-4">
      {statusMessage ? (
        <p className="sr-only" role={statusError ? "alert" : "status"} aria-live={statusError ? "assertive" : "polite"}>
          {statusMessage}
        </p>
      ) : null}
      {isLoading ? <p className="text-sm text-[var(--muted)]">Loading equipment calendar...</p> : null}

      {!selectedEquipmentId ? (
        <div className="grid gap-4">
          <section
            className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-sm"
            onPointerUp={finishOverviewDayDrag}
            onPointerLeave={() => {
              if (overviewDragState) finishOverviewDayDrag();
            }}
          >
            <div className="mb-3 flex justify-end">
              {renderViewControls()}
            </div>

            <div className="overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)]">
              <div className="min-w-0">
                <div className="sticky top-0 z-20 grid border-b border-[var(--border)] bg-[var(--ui-subtle)]" style={{ gridTemplateColumns: overviewGridTemplate }}>
                  <div
                    className="px-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]"
                    style={{ height: OVERVIEW_HEADER_HEIGHT, display: "flex", alignItems: "center" }}
                  >
                    Equipment
                  </div>
                  <div className="grid" style={{ gridTemplateColumns: overviewDayGridTemplate }}>
                    {weekDays.map((day) => {
                      const isPastDay = isDayInPast(day.key);
                      const isSelectedDay = day.key === selectedDayKey;
                      return (
                        <div
                          key={`overview-day-${day.key}`}
                          className={`border-l border-[var(--border)] px-1 py-2 text-center text-xs font-semibold uppercase tracking-wide ${
                            isSelectedDay
                              ? "bg-[var(--accent-light)] text-[var(--accent)]"
                              : isPastDay
                                ? "bg-[var(--bg-mid)] text-[var(--ui-muted-soft)]"
                                : "text-[var(--muted)]"
                          }`}
                          style={{ height: OVERVIEW_HEADER_HEIGHT, display: "flex", alignItems: "center", justifyContent: "center" }}
                        >
                          {viewMode === "week" ? (
                            <>
                              <span className="hidden sm:inline">{day.label} {day.day}</span>
                              <span className="sm:hidden">
                                {day.label.slice(0, 1)}
                                {day.day}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className="hidden sm:inline">{day.day}</span>
                              <span className="sm:hidden text-[10px]">{day.day}</span>
                            </>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {equipmentByLocation.length === 0 ? (
                  <div className="px-4 py-6 text-sm text-[var(--muted)]">Add equipment in the admin panel to start booking.</div>
                ) : (
                  equipmentByLocation.map((group) => (
                    <div key={group.location}>
                      <div className="grid border-b border-[var(--border)] bg-[var(--bg-mid)]" style={{ gridTemplateColumns: overviewGridTemplate }}>
                        <button
                          type="button"
                          className="flex items-center justify-between gap-2 px-3 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)] hover:bg-[var(--ui-hover)]"
                          style={{ height: OVERVIEW_GROUP_HEADER_HEIGHT }}
                          onClick={() => toggleLocationCollapse(group.location)}
                          aria-expanded={!(collapsedLocations[group.location] ?? false)}
                        >
                          <span>{(collapsedLocations[group.location] ?? false) ? "▸" : "▾"} {group.location}</span>
                          <span>{group.items.length}</span>
                        </button>
                        <div className="border-l border-[var(--border)]" />
                      </div>
                      {collapsedLocations[group.location] ? null : group.items.map((item) => {
                        const available = isEquipmentAvailable(item);
                        return (
                        <div key={item.id} className="grid border-b border-[var(--border)] last:border-b-0" style={{ gridTemplateColumns: overviewGridTemplate }}>
                          <button
                            type="button"
                            className={`flex items-center px-3 py-1 text-left ${available ? "hover:bg-[var(--accent-light)]" : "bg-[var(--bg-mid)]"}`}
                            style={{ minHeight: OVERVIEW_ROW_MIN_HEIGHT }}
                            onClick={() => {
                              setSelectedEquipmentId(item.id);
                              setBookingDraft(null);
                            }}
                          >
                            <div>
                              <p className={`truncate text-xs font-medium leading-tight sm:text-sm ${available ? "text-[var(--ink)]" : "text-[var(--ui-muted-soft)]"}`}>
                                {item.name}
                              </p>
                              {!available ? (
                                <p className="mt-1 text-[10px] text-[var(--danger-text)]">
                                  Unavailable{item.unavailableReason ? `: ${item.unavailableReason}` : ""}
                                </p>
                              ) : null}
                            </div>
                          </button>
                          <div className="relative">
                            <div className="grid" style={{ gridTemplateColumns: overviewDayGridTemplate }}>
                              {weekDays.map((day) => {
                                const cellKey = `${item.id}-${day.key}`;
                                const isHighlighted = overviewHighlightedDays.has(cellKey);
                                const cellSegments = overviewCellDisplayMap.get(cellKey) ?? [];
                                const isPastDay = isDayInPast(day.key);
                                const hiddenSegmentCount =
                                  cellSegments.length - cellSegments.filter((segment) => segment.row < OVERVIEW_SEGMENT_MAX_ROWS).length;
                                const visibleRowCount = Math.max(
                                  1,
                                  (overviewOverlayRunsByEquipment.get(item.id) ?? []).reduce(
                                    (max, run) => Math.max(max, run.row + 1),
                                    0
                                  )
                                );
                                const availableSegmentHeight = OVERVIEW_ROW_MIN_HEIGHT - OVERVIEW_SEGMENT_VERTICAL_PADDING * 2;
                                const laneHeight =
                                  (availableSegmentHeight - OVERVIEW_SEGMENT_GAP * (visibleRowCount - 1)) / visibleRowCount;
                                return (
                                  <button
                                    key={cellKey}
                                    type="button"
                                    disabled={isPastDay || !available}
                                    title={!available ? (item.unavailableReason || `${item.name} is unavailable`) : undefined}
                                    className={`relative block h-full border-b-0 border-l border-r-0 border-t-0 px-0.5 text-[10px] shadow-none transition-none hover:translate-y-0 hover:shadow-none disabled:opacity-100 ${
                                      !available
                                        ? "cursor-not-allowed bg-[var(--bg-mid)] text-[var(--ui-muted-soft)]"
                                        : isPastDay
                                        ? "cursor-not-allowed bg-[var(--bg-mid)] text-[var(--ui-muted-soft)]"
                                        : isHighlighted
                                          ? "bg-[var(--accent-light)]"
                                          : "bg-[var(--panel)] hover:bg-[var(--ui-hover)]"
                                    } border-[var(--border)]`}
                                    style={{
                                      minHeight: OVERVIEW_ROW_MIN_HEIGHT,
                                      borderRadius: 0,
                                      boxShadow: "none",
                                      transform: "none",
                                      zIndex: 0
                                    }}
                                    onPointerDown={() => beginOverviewDayDrag(item.id, day.key)}
                                    onPointerEnter={() => moveOverviewDayDrag(item.id, day.key)}
                                    aria-label={`${item.name} ${day.key}`}
                                  >
                                    {hiddenSegmentCount > 0 ? (
                                      <span
                                        className="pointer-events-none absolute right-1 rounded-sm bg-[var(--panel)] px-1 text-[8px] font-semibold text-[var(--muted)]"
                                        style={{
                                          top:
                                            OVERVIEW_SEGMENT_VERTICAL_PADDING +
                                            (OVERVIEW_SEGMENT_MAX_ROWS - 1) * (laneHeight + OVERVIEW_SEGMENT_GAP),
                                          zIndex: 3
                                        }}
                                        title={`${hiddenSegmentCount} more booking${hiddenSegmentCount === 1 ? "" : "s"}`}
                                      >
                                        +{hiddenSegmentCount}
                                      </span>
                                    ) : null}
                                  </button>
                                );
                              })}
                            </div>
                            <div className="pointer-events-none absolute inset-0">
                              {(overviewOverlayRunsByEquipment.get(item.id) ?? []).map((run) => {
                                const visibleRowCount = Math.max(
                                  1,
                                  (overviewOverlayRunsByEquipment.get(item.id) ?? []).reduce(
                                    (max, candidate) => Math.max(max, candidate.row + 1),
                                    0
                                  )
                                );
                                const availableSegmentHeight = OVERVIEW_ROW_MIN_HEIGHT - OVERVIEW_SEGMENT_VERTICAL_PADDING * 2;
                                const laneHeight =
                                  (availableSegmentHeight - OVERVIEW_SEGMENT_GAP * (visibleRowCount - 1)) / visibleRowCount;
                                return (
                                  <div
                                    key={run.key}
                                    className="absolute flex items-center justify-center overflow-hidden rounded-sm px-1 text-[9px] font-medium leading-none text-[var(--primary-text)]"
                                    style={{
                                      left: `calc(${run.leftPercent}% - 1px)`,
                                      width: `calc(${run.widthPercent}% + 2px)`,
                                      top: OVERVIEW_SEGMENT_VERTICAL_PADDING + run.row * (laneHeight + OVERVIEW_SEGMENT_GAP),
                                      height: laneHeight,
                                      background: available ? "var(--accent)" : "var(--ui-muted-soft)",
                                      zIndex: 2
                                    }}
                                    title={`${run.bookedByFirstName} • ${run.title}`}
                                  >
                                    <span className="hidden truncate md:inline">{run.bookedByFirstName}</span>
                                    <span className="md:hidden">{run.bookedByFirstName.slice(0, 1)}</span>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        </div>
                      )})}
                    </div>
                  ))
                )}
              </div>
            </div>
          </section>
        </div>
      ) : (
        <main className="grid gap-4 xl:grid-cols-[minmax(0,2.2fr)_minmax(340px,1fr)]">
          <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-sm">
            <div className="border-b border-[var(--border)] px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[var(--ink)]">
                    Schedule: {selectedEquipment?.name} {selectedEquipment ? `(${selectedEquipment.location})` : ""}
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    {detailDayRangeLabel ? `Visible days: ${detailDayRangeLabel}.` : "Visible days."}{" "}
                    {selectedEquipment && !isEquipmentAvailable(selectedEquipment)
                      ? "This equipment is unavailable for new bookings."
                      : "Drag across future slots to create bookings."}
                  </p>
                  {selectedEquipment && !isEquipmentAvailable(selectedEquipment) ? (
                    <p className="mt-2 rounded-md border border-[var(--danger-text)] bg-[var(--danger-bg)] px-2 py-1 text-xs text-[var(--danger-text)]">
                      Unavailable{selectedEquipment.unavailableReason ? `: ${selectedEquipment.unavailableReason}` : ""}
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center justify-end gap-2">
                  {renderViewControls()}
                  <button
                    type="button"
                    className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs hover:bg-[var(--ui-hover)]"
                    onClick={() => {
                      setSelectedEquipmentId(null);
                      setBookingDraft(null);
                    }}
                  >
                    Back to overview
                  </button>
                  <select
                    className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs"
                    value={selectedEquipmentId}
                    onChange={(event) => {
                      setSelectedEquipmentId(event.target.value);
                      setBookingDraft(null);
                    }}
                  >
                    {equipmentByLocation.map((group) => (
                      <optgroup key={`select-${group.location}`} label={group.location}>
                        {group.items.map((item) => (
                          <option key={item.id} value={item.id}>
                            {item.name}{isEquipmentAvailable(item) ? "" : " (Unavailable)"}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </div>
              </div>
            </div>

            <div
              className="overflow-auto px-3 py-3"
              onPointerUp={finishCellDrag}
              onPointerLeave={() => {
                if (dragState) finishCellDrag();
              }}
            >
              <div className="w-full min-w-0">
                <div
                  className="grid border-b border-[var(--border)] bg-[var(--ui-subtle)]"
                  style={{ gridTemplateColumns: detailGridTemplate }}
                >
                  <div className="px-2 py-2 text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">Time</div>
                  {detailDays.map((day) => {
                    const isToday = day.key === toDateInput(new Date());
                    const isPastDay = isDayInPast(day.key);
                    const isDraftSelectedDay = bookingDraft?.blocks.some((block) => block.date === day.key) ?? false;
                    const isSelectedDay = day.key === selectedDayKey;
                    return (
                      <div
                        key={day.key}
                        className={`px-2 py-2 text-center ${
                          isPastDay
                            ? "bg-[var(--bg-mid)]"
                            : isDraftSelectedDay || isSelectedDay
                              ? "bg-[var(--accent-light)]"
                              : ""
                        }`}
                      >
                        <p className={`text-xs uppercase tracking-wide ${isPastDay ? "text-[var(--ui-muted-soft)]" : "text-[var(--muted)]"}`}>{day.label}</p>
                        <p
                          className={`text-sm font-semibold sm:text-lg ${
                            isPastDay ? "text-[var(--ui-muted-soft)]" : isToday || isSelectedDay ? "text-[var(--accent)]" : "text-[var(--ink)]"
                          }`}
                        >
                          {day.day}
                        </p>
                      </div>
                    );
                  })}
                </div>

                <div
                  className="grid"
                  style={{ gridTemplateColumns: detailGridTemplate }}
                >
                  <div>
                    {TIME_SLOTS.map((slot) => (
                      <div
                        key={slot}
                        className="flex items-start justify-end border-b border-[var(--border)] pr-2 pt-1 text-[11px] text-[var(--ui-muted-soft)]"
                        style={{ height: SLOT_HEIGHT }}
                      >
                        {slot}
                      </div>
                    ))}
                  </div>

                  {detailDays.map((day) => {
                    const dayBookings = bookingsByDate[day.key] ?? [];
                    const isPastDay = isDayInPast(day.key);
                    const isSelectedDay = bookingDraft?.blocks.some((block) => block.date === day.key) ?? false;
                    return (
                      <div
                        key={day.key}
                        className={`relative border-l border-[var(--border)] ${
                          isPastDay ? "bg-[var(--bg-mid)]" : isSelectedDay ? "bg-[var(--accent-light)]" : ""
                        }`}
                      >
                        {dayBookings.map((booking) => {
                          const displayBooking = normalizeBookingForDisplay(booking);
                          const bookingMetrics = getBookingBarMetrics(displayBooking, {
                            startHour: START_HOUR,
                            endHour: END_HOUR,
                            slotMinutes: SLOT_MINUTES,
                            slotHeight: SLOT_HEIGHT
                          });
                          if (!bookingMetrics) return null;
                          const bookingEquipment = getEquipmentNames(booking.equipmentIds);
                          const canManage = canManageBooking(booking);
                          return (
                            <div
                              key={booking.id}
                              draggable={canManage}
                              onDragStart={(event) => startBookingMove(event, booking)}
                              onDragEnd={clearMoveState}
                              className={`absolute left-1 right-1 z-10 overflow-hidden rounded-lg border px-2 py-1 shadow ${
                                canManage ? "cursor-move" : "cursor-not-allowed"
                              }`}
                              style={{
                                top: bookingMetrics.top + 1,
                                height: Math.max(bookingMetrics.height - 2, 18),
                                background: "var(--accent)",
                                borderColor: "var(--primary-text)",
                                color: "var(--primary-text)",
                                opacity: draggingBookingId === booking.id ? 0.6 : 1
                              }}
                            >
                              <div className="flex h-full min-h-0 flex-col gap-0.5">
                                <div className="flex items-start justify-between gap-2">
                                  <p className="truncate text-xs font-semibold" style={{ color: "var(--primary-text)" }}>
                                    {booking.title}
                                  </p>
                                  {canManage ? (
                                    <button
                                      type="button"
                                      onPointerDown={(event) => event.stopPropagation()}
                                      onDragStart={(event) => event.preventDefault()}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        openDeleteBookingDialog(booking);
                                      }}
                                      className="rounded border px-1.5 py-0.5 text-[10px]"
                                      style={{ borderColor: "var(--primary-text)", color: "var(--primary-text)" }}
                                    >
                                      x
                                    </button>
                                  ) : null}
                                </div>
                                <div className="flex flex-1 items-center justify-center">
                                  <p className="px-1 text-center text-[10px] font-medium opacity-90" style={{ color: "var(--primary-text)" }}>
                                    {booking.bookedByName || "Unknown user"}
                                  </p>
                                </div>
                                <p className="text-[10px] opacity-90" style={{ color: "var(--primary-text)" }}>
                                  {formatRange(displayBooking.start, displayBooking.end)}
                                </p>
                                {bookingEquipment.length > 0 ? (
                                  <p className="truncate text-[10px] opacity-80" style={{ color: "var(--primary-text)" }}>
                                    Eq: {bookingEquipment.join(", ")}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}

                        {TIME_SLOTS.map((slot, index) => {
                          const key = `${day.key}-${index}`;
                          const isHighlighted = highlightedCells.has(key);
                          const isOccupied = detailOccupancyMap.has(key);
                          const isPastSlot = isSlotInPast(day.key, index);
                          const isEquipmentUnavailable = selectedEquipment ? !isEquipmentAvailable(selectedEquipment) : false;
                          return (
                            <button
                              key={`${day.key}-${slot}`}
                              type="button"
                              disabled={isPastSlot || isEquipmentUnavailable}
                              title={
                                isEquipmentUnavailable
                                  ? selectedEquipment?.unavailableReason || `${selectedEquipment?.name ?? "Equipment"} is unavailable`
                                  : undefined
                              }
                              className={`block w-full border-b text-left transition ${
                                isEquipmentUnavailable
                                  ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg-mid)]"
                                  : isPastSlot
                                  ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg-mid)]"
                                  : isHighlighted
                                    ? "border-[var(--accent)] bg-[var(--accent-light)]"
                                    : isOccupied
                                      ? "border-[var(--accent)] bg-[var(--accent)]"
                                      : isSelectedDay
                                        ? "border-[var(--accent)] bg-[var(--accent-light)] hover:bg-[var(--accent-light)]"
                                      : "border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--ui-hover)]"
                              }`}
                              style={{ height: SLOT_HEIGHT }}
                              onPointerDown={() => beginCellDrag(day.key, index)}
                              onPointerEnter={() => moveCellDrag(day.key, index)}
                              onDragOver={(event) => {
                                if (!draggingBookingId || isPastSlot) return;
                                event.preventDefault();
                              }}
                              onDrop={(event) => {
                                void moveBookingToCell(event, day.key, index);
                                clearMoveState();
                              }}
                              aria-label={`${day.key} ${slot}`}
                            />
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <aside className="space-y-4">
            <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-sm">
              <h3 className="text-sm font-semibold text-[var(--ink)]">New Booking</h3>
              {!bookingDraft ? (
                <p className="mt-2 text-xs text-[var(--muted)]">Drag across future day cells or time slots to create a booking draft.</p>
              ) : (
                <form onSubmit={(event) => void saveBooking(event)} className="mt-3 space-y-3">
                  <label className="block text-sm">
                    <span className="mb-1 block text-xs text-[var(--muted)]">Title (optional)</span>
                    <input
                      value={bookingDraft.title}
                      onChange={(event) => setBookingDraft((previous) => (previous ? { ...previous, title: event.target.value } : previous))}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                      placeholder="e.g. Protein assay"
                    />
                  </label>

                  <div className="grid gap-2 sm:grid-cols-2">
                    <div>
                      <p className="mb-1 text-xs text-[var(--muted)]">Days selected</p>
                      <p className="rounded-lg border border-[var(--border)] bg-[var(--accent-light)] px-3 py-2 text-sm text-[var(--accent)]">
                        {daySpanText}
                      </p>
                    </div>
                    <div>
                      <p className="mb-1 text-xs text-[var(--muted)]">Booking blocks</p>
                      <p className="rounded-lg border border-[var(--border)] bg-[var(--accent-light)] px-3 py-2 text-sm text-[var(--accent)]">
                        {timeBlockCountText}
                      </p>
                    </div>
                  </div>

                  <div>
                    <p className="mb-1 text-xs text-[var(--muted)]">Range</p>
                    <div className="rounded-lg border border-[var(--border)] bg-[var(--accent-light)] p-2">
                      <p className="px-1 text-sm text-[var(--accent)]">{previewRangeText}</p>
                      <div className="mt-2 max-h-72 space-y-2 overflow-auto pr-1">
                        {bookingDraft.blocks.map((block, index) => {
                          const startPresetValue = PRESET_TIME_OPTIONS.includes(block.start) ? block.start : "";
                          const endPresetValue = PRESET_TIME_OPTIONS.includes(block.end) ? block.end : "";
                          return (
                            <div key={`block-${index}`} className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2">
                              <p className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Block {index + 1}</p>
                              <div className="grid gap-2 sm:grid-cols-2">
                                <label className="block text-xs text-[var(--muted)]">
                                  <span className="mb-1 block">Date</span>
                                  <input
                                    type="date"
                                    value={block.date}
                                    onChange={(event) => updateDraftBlock(index, { date: event.target.value })}
                                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-sm text-[var(--ink)]"
                                  />
                                </label>
                              </div>
                              <div className="mt-2 grid gap-2 sm:grid-cols-2">
                                <label className="block text-xs text-[var(--muted)]">
                                  <span className="mb-1 block">Start</span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={block.start}
                                    onChange={(event) => updateDraftBlock(index, { start: event.target.value })}
                                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-sm text-[var(--ink)]"
                                    placeholder="HH:MM"
                                  />
                                  <select
                                    value={startPresetValue}
                                    onChange={(event) => {
                                      if (!event.target.value) return;
                                      updateDraftBlock(index, { start: event.target.value });
                                    }}
                                    className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)]"
                                  >
                                    <option value="">Pick preset (10 min)</option>
                                    {PRESET_TIME_OPTIONS.map((time) => (
                                      <option key={`start-${index}-${time}`} value={time}>
                                        {time}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                                <label className="block text-xs text-[var(--muted)]">
                                  <span className="mb-1 block">End</span>
                                  <input
                                    type="text"
                                    inputMode="numeric"
                                    value={block.end}
                                    onChange={(event) => updateDraftBlock(index, { end: event.target.value })}
                                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-sm text-[var(--ink)]"
                                    placeholder="HH:MM"
                                  />
                                  <select
                                    value={endPresetValue}
                                    onChange={(event) => {
                                      if (!event.target.value) return;
                                      updateDraftBlock(index, { end: event.target.value });
                                    }}
                                    className="mt-1 w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)]"
                                  >
                                    <option value="">Pick preset (10 min)</option>
                                    {PRESET_TIME_OPTIONS.map((time) => (
                                      <option key={`end-${index}-${time}`} value={time}>
                                        {time}
                                      </option>
                                    ))}
                                  </select>
                                </label>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  <fieldset>
                    <legend className="mb-1 text-xs text-[var(--muted)]">Equipment (multi-select)</legend>
                    <div className="flex flex-wrap gap-2">
                      {equipment.map((item) => {
                        const active = bookingDraft.equipmentIds.includes(item.id);
                        const available = isEquipmentAvailable(item);
                        return (
                          <button
                            key={item.id}
                            type="button"
                            disabled={!available && !active}
                            onClick={() => toggleEquipment(item.id)}
                            title={!available ? item.unavailableReason || `${item.name} is unavailable` : undefined}
                            className={`rounded-full border px-3 py-1 text-xs transition ${
                              active
                                ? "border-[var(--accent)] bg-[var(--accent-light)] text-[var(--accent)]"
                                : !available
                                  ? "cursor-not-allowed border-[var(--border)] bg-[var(--bg-mid)] text-[var(--ui-muted-soft)]"
                                : "border-[var(--border)] bg-[var(--panel)] text-[var(--ink)]"
                            }`}
                          >
                            {item.name}{available ? "" : " (Unavailable)"}
                          </button>
                        );
                      })}
                    </div>
                  </fieldset>

                  <label className="block text-sm">
                    <span className="mb-1 block text-xs text-[var(--muted)]">Notes</span>
                    <textarea
                      rows={2}
                      value={bookingDraft.notes}
                      onChange={(event) => setBookingDraft((previous) => (previous ? { ...previous, notes: event.target.value } : previous))}
                      className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                    />
                  </label>

                  {formError ? <p className="text-sm text-[var(--danger-text)]">{formError}</p> : null}

                  <div className="flex gap-2">
                    <button type="submit" className="rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--primary-text)]">
                      Save booking blocks
                    </button>
                    <button
                      type="button"
                      className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                  onClick={clearDraft}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}
            </section>

            <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-sm">
              <h3 className="text-sm font-semibold text-[var(--ink)]">Selected Days ({selectedEquipment?.name})</h3>
              <div className="mt-3 max-h-64 space-y-2 overflow-auto pr-1">
                {weekList.length === 0 ? <p className="text-sm text-[var(--muted)]">No bookings for these days.</p> : null}
                {weekList.map((booking) => {
                  const bookingEquipment = getEquipmentNames(booking.equipmentIds);
                  const canManage = canManageBooking(booking);
                  const { generalNote, feedbackNote } = parseBookingNotes(booking.notes);
                  return (
                    <div key={booking.id} className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--ink)]">
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold">{booking.title}</p>
                        {canManage ? (
                          <button
                            type="button"
                            className="rounded border border-[var(--border)] px-1.5 py-0.5 text-[10px] hover:bg-[var(--ui-hover)]"
                            onClick={() => openDeleteBookingDialog(booking)}
                          >
                            Delete
                          </button>
                        ) : null}
                      </div>
                      <p>
                        {booking.weekday} {booking.date} | {booking.start}-{booking.end}
                      </p>
                      <p>{booking.bookedByName || "Unknown user"}</p>
                      {generalNote ? (
                        <div className="mt-2 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px] text-[var(--ink)]">
                          <p className="font-semibold uppercase tracking-wide text-[var(--muted)]">Note</p>
                          <p className="mt-1 whitespace-pre-wrap">{generalNote}</p>
                        </div>
                      ) : null}
                      {feedbackNote ? (
                        <div className="mt-2 rounded-md border border-[var(--accent)] bg-[var(--accent-light)] px-2 py-1 text-[11px] text-[var(--ink)]">
                          <p className="font-semibold uppercase tracking-wide text-[var(--accent)]">Feedback note</p>
                          <p className="mt-1 whitespace-pre-wrap">{feedbackNote}</p>
                        </div>
                      ) : null}
                      {bookingEquipment.length > 0 ? <p>Equipment: {bookingEquipment.join(", ")}</p> : null}
                    </div>
                  );
                })}
              </div>
              {currentUser ? (
                <p className="mt-2 text-[11px] text-[var(--muted)]">
                  Signed in as {currentUser.name}. Only booking owners and admins can update or remove bookings.
                </p>
              ) : null}
            </section>
          </aside>
        </main>
      )}

      {bookingFeedbackModal}

      {canManageEquipment && isAdminModalOpen ? (
        <div className="modal-backdrop" onClick={closeAdminModal}>
          <div
            className="modal equipment-booking-admin-modal"
            role="dialog"
            aria-modal="true"
            aria-label="Equipment booking admin panel"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="modal-header">
              <div>
                <h3>Admin Panel</h3>
                <p className="subtitle">Add instruments and jump into a booking lane by location.</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!adminUndoAction || isSavingEquipment}
                  className="rounded border border-[var(--border)] px-3 py-1 text-sm hover:bg-[var(--ui-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                  onClick={() => void handleUndoLastAdminAction()}
                >
                  Undo Last Action
                </button>
                <button type="button" onClick={closeAdminModal}>
                  Close
                </button>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
              <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                <h3 className="text-sm font-semibold text-[var(--ink)]">Equipment Setup</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">
                  {editingEquipmentId ? "Edit the selected instrument details." : "Add instruments with room/location and manufacturer."}
                </p>
                <form onSubmit={(event) => void saveEquipmentItem(event)} className="mt-3 space-y-2">
                  <input
                    value={equipmentForm.name}
                    onChange={(event) => setEquipmentForm((previous) => ({ ...previous, name: event.target.value }))}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                    placeholder="Equipment name"
                  />
                  <input
                    value={equipmentForm.location}
                    onChange={(event) => setEquipmentForm((previous) => ({ ...previous, location: event.target.value }))}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                    placeholder="Room / location"
                  />
                  <input
                    value={equipmentForm.manufacturer}
                    onChange={(event) => setEquipmentForm((previous) => ({ ...previous, manufacturer: event.target.value }))}
                    className="w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm"
                    placeholder="Manufacturer"
                  />
                  {adminMessage ? (
                    <p className={`text-xs ${adminMessageError ? "text-[var(--danger-text)]" : "text-[var(--muted)]"}`}>{adminMessage}</p>
                  ) : null}
                  {adminUndoAction ? (
                    <p className="text-xs text-[var(--muted)]">
                      Undo ready for{" "}
                      {adminUndoAction.type === "create_equipment"
                        ? `adding ${adminUndoAction.equipment.name}`
                        : adminUndoAction.type === "update_equipment"
                          ? `editing ${adminUndoAction.after.name}`
                          : `deleting ${adminUndoAction.equipment.name}`}
                      .
                    </p>
                  ) : null}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={isSavingEquipment}
                      className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm hover:bg-[var(--ui-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                    >
                      {isSavingEquipment ? (editingEquipmentId ? "Saving..." : "Adding...") : editingEquipmentId ? "Save changes" : "Add equipment"}
                    </button>
                    {editingEquipmentId ? (
                      <button
                        type="button"
                        onClick={resetEquipmentForm}
                        className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm hover:bg-[var(--ui-hover)]"
                      >
                        Cancel edit
                      </button>
                    ) : null}
                  </div>
                </form>
              </section>

              <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4">
                <h3 className="text-sm font-semibold text-[var(--ink)]">Equipment by Location</h3>
                <p className="mt-1 text-xs text-[var(--muted)]">Drag an equipment card onto another location group to move it.</p>
                <div className="mt-3 max-h-[60vh] space-y-3 overflow-auto pr-1">
                  {equipmentByLocation.length === 0 ? <p className="text-sm text-[var(--muted)]">No equipment yet.</p> : null}
                  {equipmentByLocation.map((group) => (
                    <div
                      key={`setup-${group.location}`}
                      className={`rounded-lg p-1 ${
                        adminDropTargetLocation === group.location
                          ? "bg-[var(--accent-light)]"
                          : ""
                      }`}
                      onDragOver={(event) => {
                        if (!adminEquipmentDragState) return;
                        event.preventDefault();
                        setAdminDropTargetLocation(group.location);
                      }}
                      onDragLeave={() => {
                        if (adminDropTargetLocation === group.location) {
                          setAdminDropTargetLocation(null);
                        }
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        void handleAdminLocationDrop(group.location);
                      }}
                    >
                      <p className="text-xs font-semibold uppercase tracking-wide text-[var(--muted)]">
                        {group.location}
                        {adminDropTargetLocation === group.location ? " · Drop here" : ""}
                      </p>
                      <div className="mt-1 space-y-1">
                        {group.items.map((item) => (
                          <div
                            key={`setup-item-${item.id}`}
                            draggable
                            onDragStart={(event) => startAdminEquipmentDrag(event, item)}
                            onDragEnd={clearAdminEquipmentDrag}
                            onDragOver={(event) => {
                              if (!adminEquipmentDragState || adminEquipmentDragState.equipmentId === item.id) return;
                              event.preventDefault();
                              event.stopPropagation();
                            }}
                            onDrop={(event) => {
                              if (!adminEquipmentDragState || adminEquipmentDragState.equipmentId === item.id) return;
                              event.preventDefault();
                              event.stopPropagation();
                              void handleAdminEquipmentDropOnItem(item);
                            }}
                            className={`rounded-lg border px-2 py-2 text-xs ${
                              editingEquipmentId === item.id
                                ? "border-[var(--accent)] bg-[var(--accent-light)]"
                                : adminEquipmentDragState?.equipmentId === item.id
                                  ? "border-[var(--accent)] bg-[var(--ui-hover)] opacity-60"
                                : "border-[var(--border)] bg-[var(--panel)]"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-3">
                              <button
                                type="button"
                                className="min-w-0 flex-1 text-left text-[var(--ink)]"
                                onClick={() => {
                                  setSelectedEquipmentId(item.id);
                                  setSelectedDayKey(null);
                                  setBookingDraft(null);
                                  setIsAdminModalOpen(false);
                                }}
                              >
                                <div className="flex items-center gap-3 overflow-hidden whitespace-nowrap">
                                  <p className="truncate font-semibold">{item.name}</p>
                                  <p className="truncate text-[11px] text-[var(--muted)]">
                                    {item.location} · {item.manufacturer}
                                  </p>
                                  {!isEquipmentAvailable(item) ? (
                                    <p className="truncate text-[11px] text-[var(--danger-text)]">
                                      Unavailable{item.unavailableReason ? `: ${item.unavailableReason}` : ""}
                                    </p>
                                  ) : null}
                                </div>
                              </button>
                              <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                className="rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--ui-hover)]"
                                onClick={() => beginEditingEquipment(item)}
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={isSavingEquipment}
                                className="rounded border border-[var(--border)] px-2 py-1 text-[11px] hover:bg-[var(--ui-hover)] disabled:cursor-not-allowed disabled:opacity-60"
                                onClick={() => void handleToggleEquipmentAvailability(item)}
                              >
                                {isEquipmentAvailable(item) ? "Mark unavailable" : "Mark available"}
                              </button>
                              <button
                                type="button"
                                disabled={isDeletingEquipment === item.id}
                                className="rounded border border-[var(--danger-text)] px-2 py-1 text-[11px] text-[var(--danger-text)] hover:bg-[var(--danger-bg)] disabled:cursor-not-allowed disabled:opacity-60"
                                onClick={() => void handleDeleteEquipment(item)}
                              >
                                {isDeletingEquipment === item.id ? "Deleting..." : "Delete"}
                              </button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        </div>
      ) : null}

      {deleteBookingDialog ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
          <section className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-xl">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Delete booking</h3>
            <p className="mt-1 text-xs text-[var(--muted)]">
              {deleteBookingDialog.bookingTitle} on {deleteBookingDialog.bookingDate}
            </p>

            <div className="mt-3 space-y-2">
              <label className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs">
                <input
                  type="radio"
                  name="booking-delete-scope"
                  checked={deleteBookingDialog.scope === "series"}
                  disabled={deleteBookingDialog.seriesCount <= 1}
                  onChange={() =>
                    setDeleteBookingDialog((previous) => (previous ? { ...previous, scope: "series" } : previous))
                  }
                />
                <span className={deleteBookingDialog.seriesCount <= 1 ? "text-[var(--ui-muted-soft)]" : "text-[var(--ink)]"}>
                  Delete entire booking ({deleteBookingDialog.seriesCount} day{deleteBookingDialog.seriesCount === 1 ? "" : "s"})
                </span>
              </label>

              <label className="flex items-start gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--ink)]">
                <input
                  type="radio"
                  name="booking-delete-scope"
                  checked={deleteBookingDialog.scope === "single"}
                  onChange={() =>
                    setDeleteBookingDialog((previous) => (previous ? { ...previous, scope: "single" } : previous))
                  }
                />
                <span>Delete selected day ({deleteBookingDialog.bookingDate})</span>
              </label>
            </div>

            {deleteBookingDialog.seriesCount <= 1 ? (
              <p className="mt-2 text-[11px] text-[var(--muted)]">This booking only has one day, so both options are equivalent.</p>
            ) : null}

            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-xs hover:bg-[var(--ui-hover)]"
                onClick={() => setDeleteBookingDialog(null)}
                disabled={isDeletingBooking}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-lg bg-[var(--danger-text)] px-3 py-2 text-xs font-semibold text-[var(--primary-text)]"
                onClick={() => {
                  void confirmDeleteBooking();
                }}
                disabled={isDeletingBooking}
              >
                {isDeletingBooking ? "Deleting..." : "Delete"}
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}

export default EquipmentCalendar;
