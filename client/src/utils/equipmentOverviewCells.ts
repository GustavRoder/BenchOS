import type { EquipmentCalendarBooking } from "../api";

const DAY_MINUTES = 24 * 60;
const TIME_INPUT_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export type OverviewBookingSegment = {
  bookingId: string;
  bookedByFirstName: string;
  leftPercent: number;
  widthPercent: number;
  row: number;
  title: string;
  startMinutes: number;
  endMinutes: number;
  continuationKey: string;
  continuesFromPreviousDay: boolean;
  continuesToNextDay: boolean;
  showLabel: boolean;
  labelStartPercent: number;
};

type BuildOverviewCellDisplayInput = {
  bookings: EquipmentCalendarBooking[];
  weekDayKeys: string[];
};

const parseToMinutes = (time: string) => {
  if (!TIME_INPUT_PATTERN.test(time)) return null;
  const [hours, minutes] = time.split(":").map(Number);
  return hours * 60 + minutes;
};

export function getOverviewBookingSegmentMetrics(booking: Pick<EquipmentCalendarBooking, "start" | "end">) {
  const startMinutes = parseToMinutes(booking.start);
  const endMinutes = parseToMinutes(booking.end);
  if (startMinutes == null || endMinutes == null || startMinutes >= endMinutes) return null;

  return {
    startMinutes,
    endMinutes,
    leftPercent: (startMinutes / DAY_MINUTES) * 100,
    widthPercent: ((endMinutes - startMinutes) / DAY_MINUTES) * 100
  };
}

export function buildOverviewCellDisplayMap({
  bookings,
  weekDayKeys
}: BuildOverviewCellDisplayInput): Map<string, OverviewBookingSegment[]> {
  const displayByCell = new Map<string, OverviewBookingSegment[]>();
  const visibleDates = new Set(weekDayKeys);

  const sortedBookings = [...bookings].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    const aMetrics = getOverviewBookingSegmentMetrics(a);
    const bMetrics = getOverviewBookingSegmentMetrics(b);
    if (!aMetrics || !bMetrics) return a.id.localeCompare(b.id);
    if (aMetrics.startMinutes !== bMetrics.startMinutes) return aMetrics.startMinutes - bMetrics.startMinutes;
    if (aMetrics.endMinutes !== bMetrics.endMinutes) return aMetrics.endMinutes - bMetrics.endMinutes;
    return a.id.localeCompare(b.id);
  });

  sortedBookings.forEach((booking) => {
    if (!visibleDates.has(booking.date)) return;
    const metrics = getOverviewBookingSegmentMetrics(booking);
    if (!metrics) return;
    const firstName = (booking.bookedByName ?? "").trim().split(/\s+/)[0] || "Unknown";

    booking.equipmentIds.forEach((equipmentId) => {
      const cellKey = `${equipmentId}-${booking.date}`;
      const existingSegments = displayByCell.get(cellKey) ?? [];
      const rowEndMinutes: number[] = [];
      existingSegments.forEach((segment) => {
        rowEndMinutes[segment.row] = Math.max(
          rowEndMinutes[segment.row] ?? 0,
          ((segment.leftPercent + segment.widthPercent) / 100) * DAY_MINUTES
        );
      });

      let row = 0;
      while (row < rowEndMinutes.length) {
        const rowEndMinutesForRow = rowEndMinutes[row] ?? 0;
        if (rowEndMinutesForRow <= metrics.startMinutes) break;
        row += 1;
      }

      existingSegments.push({
        bookingId: booking.id,
        bookedByFirstName: firstName,
        leftPercent: metrics.leftPercent,
        widthPercent: metrics.widthPercent,
        row,
        title: booking.title,
        startMinutes: metrics.startMinutes,
        endMinutes: metrics.endMinutes,
        continuationKey:
          booking.seriesId?.trim() ||
          `${booking.bookedByName ?? ""}::${booking.title}::${[...booking.equipmentIds].sort().join("|")}`,
        continuesFromPreviousDay: false,
        continuesToNextDay: false,
        showLabel: true,
        labelStartPercent: 50
      });
      displayByCell.set(cellKey, existingSegments);
    });
  });

  for (let dayIndex = 0; dayIndex < weekDayKeys.length - 1; dayIndex += 1) {
    const dayKey = weekDayKeys[dayIndex];
    const nextDayKey = weekDayKeys[dayIndex + 1];

    displayByCell.forEach((segments, cellKey) => {
      if (!cellKey.endsWith(`-${dayKey}`)) return;
      const equipmentId = cellKey.slice(0, -(`-${dayKey}`.length));
      const nextSegments = displayByCell.get(`${equipmentId}-${nextDayKey}`) ?? [];

      segments.forEach((segment) => {
        if (segment.endMinutes < DAY_MINUTES - 1) return;
        const matchingNextSegment = nextSegments.find(
          (candidate) =>
            candidate.row === segment.row &&
            candidate.startMinutes === 0 &&
            candidate.continuationKey === segment.continuationKey
        );
        if (!matchingNextSegment) return;
        segment.continuesToNextDay = true;
        matchingNextSegment.continuesFromPreviousDay = true;
        matchingNextSegment.showLabel = false;
      });
    });
  }

  const processedRunStarts = new Set<string>();
  weekDayKeys.forEach((dayKey) => {
    displayByCell.forEach((segments, cellKey) => {
      if (!cellKey.endsWith(`-${dayKey}`)) return;
      segments.forEach((segment) => {
        if (!segment.showLabel) return;
        const runKey = `${cellKey}::${segment.bookingId}`;
        if (processedRunStarts.has(runKey)) return;

        const equipmentId = cellKey.slice(0, -(`-${dayKey}`.length));
        const runSegments = [segment];
        let totalWidthPercent = segment.widthPercent;
        let currentDayIndex = weekDayKeys.indexOf(dayKey);
        let currentSegment = segment;

        while (currentSegment.continuesToNextDay && currentDayIndex + 1 < weekDayKeys.length) {
          const nextDayKey = weekDayKeys[currentDayIndex + 1];
          const nextSegments = displayByCell.get(`${equipmentId}-${nextDayKey}`) ?? [];
          const nextSegment = nextSegments.find(
            (candidate) =>
              candidate.row === currentSegment.row &&
              candidate.continuationKey === currentSegment.continuationKey &&
              candidate.continuesFromPreviousDay
          );
          if (!nextSegment) break;
          runSegments.push(nextSegment);
          totalWidthPercent += nextSegment.widthPercent;
          currentSegment = nextSegment;
          currentDayIndex += 1;
        }

        const labelCenterPercent = totalWidthPercent / 2;
        runSegments[0].labelStartPercent = Math.max(0, Math.min(100, labelCenterPercent));
        processedRunStarts.add(runKey);
      });
    });
  });

  return displayByCell;
}
