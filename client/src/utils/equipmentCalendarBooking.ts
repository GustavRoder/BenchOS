import type { EquipmentCalendarBooking } from "../api";

export type BookingFeedbackRating = "bad" | "neutral" | "good";
export const BOOKING_FEEDBACK_PENDING_STORAGE_KEY = "labbook.equipmentCalendar.pendingFeedbackBookingId";
export const END_OF_DAY_DISPLAY_TIME = "23:59";

const FEEDBACK_MARKER = "Equipment feedback:";
const FEEDBACK_LABELS: Record<BookingFeedbackRating, string> = {
  bad: "Bad",
  neutral: "Neutral",
  good: "Good"
};
const FEEDBACK_EMOJIS: Record<BookingFeedbackRating, string> = {
  bad: ":(",
  neutral: ":|",
  good: ":)"
};

export type ParsedBookingNotes = {
  generalNote: string;
  feedbackNote: string;
};

function parseCalendarTimeToMinutes(time: string) {
  const match = /^([0-1]\d|2[0-3]):([0-5]\d)$/.exec(time.trim());
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function normalizeBookingForDisplay<T extends Pick<EquipmentCalendarBooking, "start" | "end">>(booking: T): T {
  let start = booking.start;
  let end = booking.end;

  if (start === "07:00") {
    start = "00:00";
  }
  if (end === "20:30" || end === "21:00") {
    end = END_OF_DAY_DISPLAY_TIME;
  }

  if (start === booking.start && end === booking.end) {
    return booking;
  }

  return {
    ...booking,
    start,
    end
  };
}

export function getBookingBarMetrics(
  booking: Pick<EquipmentCalendarBooking, "start" | "end">,
  config: {
    startHour: number;
    endHour: number;
    slotMinutes: number;
    slotHeight: number;
  }
) {
  const startMinutes = parseCalendarTimeToMinutes(booking.start);
  const endMinutes = parseCalendarTimeToMinutes(booking.end);
  if (startMinutes == null || endMinutes == null || startMinutes >= endMinutes) return null;

  const dayStartMinutes = config.startHour * 60;
  const dayEndMinutes = config.endHour * 60;
  const visibleStartMinutes = Math.max(startMinutes, dayStartMinutes);
  const visibleEndMinutes = Math.min(endMinutes, dayEndMinutes);
  if (visibleStartMinutes >= visibleEndMinutes) return null;

  const scale = config.slotHeight / config.slotMinutes;
  return {
    top: (visibleStartMinutes - dayStartMinutes) * scale,
    height: (visibleEndMinutes - visibleStartMinutes) * scale
  };
}

export function hasBookingFeedback(notes: string) {
  return notes.includes(FEEDBACK_MARKER);
}

export function parseBookingNotes(notes: string): ParsedBookingNotes {
  const rawNotes = notes.trim();
  if (!rawNotes) {
    return {
      generalNote: "",
      feedbackNote: ""
    };
  }
  const feedbackStartIndex = rawNotes.indexOf(FEEDBACK_MARKER);
  if (feedbackStartIndex < 0) {
    return {
      generalNote: rawNotes,
      feedbackNote: ""
    };
  }
  return {
    generalNote: rawNotes.slice(0, feedbackStartIndex).trim(),
    feedbackNote: rawNotes.slice(feedbackStartIndex).trim()
  };
}

export function buildBookingFeedbackNote(rating: BookingFeedbackRating, comment: string) {
  const label = FEEDBACK_LABELS[rating];
  const emoji = FEEDBACK_EMOJIS[rating];
  const trimmedComment = comment.trim();
  const lines = [`${FEEDBACK_MARKER} ${emoji} ${label}`];
  if (trimmedComment) {
    lines.push(`Comment: ${trimmedComment}`);
  }
  return lines.join("\n");
}

export function appendBookingFeedback(notes: string, rating: BookingFeedbackRating, comment: string) {
  const feedback = buildBookingFeedbackNote(rating, comment);
  const trimmedNotes = notes.trimEnd();
  return trimmedNotes ? `${trimmedNotes}\n\n${feedback}` : feedback;
}

export function findLatestCompletedBookingForUser(
  bookings: EquipmentCalendarBooking[],
  userId: number,
  now = Date.now()
) {
  return [...bookings]
    .filter((booking) => booking.bookedByUserId === userId)
    .map((booking) => ({
      booking,
      completedAt: new Date(`${booking.date}T${booking.end}:00`).getTime()
    }))
    .filter(({ completedAt }) => Number.isFinite(completedAt) && completedAt <= now)
    .sort((a, b) => {
      if (a.completedAt !== b.completedAt) return b.completedAt - a.completedAt;
      return b.booking.updatedAt.localeCompare(a.booking.updatedAt);
    })[0]?.booking ?? null;
}

export function findLatestCompletedBooking(bookings: EquipmentCalendarBooking[], now = Date.now()) {
  return [...bookings]
    .map((booking) => ({
      booking,
      completedAt: new Date(`${booking.date}T${booking.end}:00`).getTime()
    }))
    .filter(({ completedAt }) => Number.isFinite(completedAt) && completedAt <= now)
    .sort((a, b) => {
      if (a.completedAt !== b.completedAt) return b.completedAt - a.completedAt;
      return b.booking.updatedAt.localeCompare(a.booking.updatedAt);
    })[0]?.booking ?? null;
}

export function isBookingCompleted(booking: Pick<EquipmentCalendarBooking, "date" | "end">, now = Date.now()) {
  return new Date(`${booking.date}T${booking.end}:00`).getTime() <= now;
}

export function shouldPromptForBookingFeedback(
  bookings: EquipmentCalendarBooking[],
  userId: number,
  now = Date.now()
) {
  const latestCompletedBooking = findLatestCompletedBookingForUser(bookings, userId, now);
  return Boolean(latestCompletedBooking && !hasBookingFeedback(latestCompletedBooking.notes));
}

export function getPendingBookingFeedbackId() {
  return typeof window === "undefined" ? null : window.localStorage.getItem(BOOKING_FEEDBACK_PENDING_STORAGE_KEY);
}

export function setPendingBookingFeedbackId(bookingId: string | null) {
  if (typeof window === "undefined") return;
  if (bookingId) {
    window.localStorage.setItem(BOOKING_FEEDBACK_PENDING_STORAGE_KEY, bookingId);
  } else {
    window.localStorage.removeItem(BOOKING_FEEDBACK_PENDING_STORAGE_KEY);
  }
}
