import { useState, type CSSProperties, type FormEvent, type PointerEvent as ReactPointerEvent } from "react";
import { Search } from "lucide-react";

import type { CalendarSeriesRow, CalendarWorkspaceController } from "../hooks/useCalendarWorkspace";
import {
  CALENDAR_EVENT_COLOR_OPTIONS,
  experimentOccursOnDate,
  formatDateLabel,
  formatExperimentDateRange,
  formatExperimentSchedule,
  formatExperimentTimeRange,
  getCalendarEventColor,
  tasksForDate,
  toISODate
} from "../hooks/useCalendarWorkspace";
import { formatDateValue } from "../utils/dateFormatting";

type CalendarNativeProps = {
  calendar: CalendarWorkspaceController;
};

function isDateWithinRange(dateStr: string, startDate: string, endDate: string) {
  if (!startDate && !endDate) return false;
  const rangeStart = startDate || endDate;
  const rangeEnd = endDate || startDate;
  return Boolean(rangeStart && rangeEnd && dateStr >= rangeStart && dateStr <= rangeEnd);
}

function formatTimelineWindow(dates: Date[], dateFormat: CalendarWorkspaceController["dateFormat"]) {
  if (!dates.length) return "No range";
  const startLabel = formatDateValue(dates[0], dateFormat, { month: "short", day: "numeric" });
  const endLabel = formatDateValue(dates[dates.length - 1], dateFormat, { month: "short", day: "numeric" });
  return `${startLabel} - ${endLabel}`;
}

const DAY_VIEW_SLOT_MINUTES = 30;
const DAY_VIEW_TOTAL_MINUTES = 24 * 60;
const DAY_VIEW_SLOT_COUNT = DAY_VIEW_TOTAL_MINUTES / DAY_VIEW_SLOT_MINUTES;
const DAY_VIEW_SLOT_HEIGHT = 15;

function timeToMinutes(value?: string) {
  if (!value) return null;
  const [hours, minutes] = value.split(":").map(Number);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return null;
  return hours * 60 + minutes;
}

function minutesToTime(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function formatHourLabel(totalMinutes: number) {
  const hours = Math.floor(totalMinutes / 60);
  const suffix = hours >= 12 ? "PM" : "AM";
  const normalized = hours % 12 || 12;
  return `${normalized}${suffix}`;
}

function slotIntersectsDraft(
  dateStr: string,
  slotMinutes: number,
  formState: CalendarWorkspaceController["formState"]
) {
  if (!formState.startDate || !formState.endDate) return false;
  if (dateStr < formState.startDate || dateStr > formState.endDate) return false;
  const slotEnd = slotMinutes + DAY_VIEW_SLOT_MINUTES;
  const draftStartMinutes = formState.startTime ? timeToMinutes(formState.startTime) ?? 0 : 0;
  const rawDraftEndMinutes = formState.endTime ? timeToMinutes(formState.endTime) ?? DAY_VIEW_TOTAL_MINUTES : DAY_VIEW_TOTAL_MINUTES;
  const draftEndMinutes = Math.max(rawDraftEndMinutes, draftStartMinutes + DAY_VIEW_SLOT_MINUTES);
  const activeStart = dateStr === formState.startDate ? draftStartMinutes : 0;
  const activeEnd = dateStr === formState.endDate ? draftEndMinutes : DAY_VIEW_TOTAL_MINUTES;
  return slotMinutes < activeEnd && slotEnd > activeStart;
}

function getDraftSelectionStyle(
  dateStr: string,
  formState: CalendarWorkspaceController["formState"]
): { top: number; height: number; label: string } | null {
  if (!formState.startDate || !formState.endDate) return null;
  if (dateStr < formState.startDate || dateStr > formState.endDate) return null;
  const draftStartMinutes = formState.startTime ? timeToMinutes(formState.startTime) ?? 0 : 0;
  const rawDraftEndMinutes = formState.endTime ? timeToMinutes(formState.endTime) ?? DAY_VIEW_TOTAL_MINUTES : DAY_VIEW_TOTAL_MINUTES;
  const draftEndMinutes = Math.max(rawDraftEndMinutes, draftStartMinutes + DAY_VIEW_SLOT_MINUTES);
  const activeStart = dateStr === formState.startDate ? draftStartMinutes : 0;
  const activeEnd = dateStr === formState.endDate ? draftEndMinutes : DAY_VIEW_TOTAL_MINUTES;
  const startLabel = minutesToTime(activeStart);
  const endLabel = minutesToTime(Math.min(activeEnd, DAY_VIEW_TOTAL_MINUTES - 1));
  return {
    top: (activeStart / DAY_VIEW_SLOT_MINUTES) * DAY_VIEW_SLOT_HEIGHT,
    height: Math.max(((activeEnd - activeStart) / DAY_VIEW_SLOT_MINUTES) * DAY_VIEW_SLOT_HEIGHT, DAY_VIEW_SLOT_HEIGHT),
    label: `${startLabel} - ${endLabel}`
  };
}

export default function CalendarNative({ calendar }: CalendarNativeProps) {
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);
  const [seriesEditorOpen, setSeriesEditorOpen] = useState(false);
  const [seriesId, setSeriesId] = useState("");
  const [seriesName, setSeriesName] = useState("");
  const [seriesRows, setSeriesRows] = useState<CalendarSeriesRow[]>([]);
  const [seriesSaving, setSeriesSaving] = useState(false);
  const [seriesError, setSeriesError] = useState<string | null>(null);
  const todayIso = toISODate(new Date());
  const selectedDateLabel = calendar.selectedDate ? formatDateLabel(calendar.selectedDate, calendar.dateFormat) : "";
  const allUsers = calendar.allUsers;
  const canEditSelectedEvent = calendar.isSelectedExperimentOwnedByCurrentUser || !calendar.formState.id;
  const draftRangeLabel =
    calendar.formState.startDate || calendar.formState.endDate
      ? formatExperimentDateRange({
          id: calendar.formState.id || "draft",
          title: calendar.formState.title,
          startDate: calendar.formState.startDate,
          endDate: calendar.formState.endDate
        }, calendar.dateFormat)
      : "Drag on the calendar to set a date range.";
  const draftTimeLabel = formatExperimentTimeRange({
    startTime: calendar.formState.startTime,
    endTime: calendar.formState.endTime
  });
  const timelineExperiments = calendar.filteredExperiments.filter((experiment) => {
    const comparisonDate = experiment.endDate || experiment.startDate || experiment.timeline?.[0]?.date || "";
    if (!comparisonDate) return true;
    if (calendar.selectedDate && experimentOccursOnDate(experiment, calendar.selectedDate)) return true;
    return comparisonDate >= todayIso;
  });

  const handleDayPointerDown = (event: ReactPointerEvent<HTMLElement>, dateStr: string) => {
    if (event.button !== 0) return;
    event.preventDefault();
    calendar.startDateDrag(dateStr, { openFormOnComplete: !calendar.formOpen });
  };

  const openSeriesEditor = (sourceSeriesId?: string) => {
    const normalizedSeriesId = sourceSeriesId || calendar.formState.seriesId || "";
    const existingSeriesExperiments = normalizedSeriesId
      ? calendar.experiments
          .filter((experiment) => experiment.seriesId === normalizedSeriesId)
          .sort((left, right) => {
            const leftKey = `${left.startDate || ""}${left.startTime || ""}${left.title || ""}`;
            const rightKey = `${right.startDate || ""}${right.startTime || ""}${right.title || ""}`;
            return leftKey.localeCompare(rightKey);
          })
      : [];
    const rows =
      existingSeriesExperiments.length > 0
        ? existingSeriesExperiments.map((experiment) => calendar.createSeriesRow(experiment))
        : [
            calendar.createSeriesRow({
              title: calendar.formState.title || "Lab meeting",
              startDate: calendar.formState.startDate || calendar.selectedDate || "",
              startTime: calendar.formState.startTime,
              endTime: calendar.formState.endTime,
              location: calendar.formState.location,
              assignedUserId: calendar.formState.assignedUserId ? Number(calendar.formState.assignedUserId) : undefined,
              presenterUserId: calendar.formState.presenterUserId ? Number(calendar.formState.presenterUserId) : undefined,
              notes: calendar.formState.notes,
              color: calendar.formState.color
            })
          ];
    setSeriesId(normalizedSeriesId);
    setSeriesName(calendar.formState.seriesName || existingSeriesExperiments[0]?.seriesName || calendar.formState.title || "Lab meeting");
    setSeriesRows(rows);
    setSeriesError(null);
    setSeriesEditorOpen(true);
  };

  const renderTaskPills = (dateStr: string, limit?: number) => {
    const tasks = tasksForDate(calendar.filteredExperiments, dateStr);
    const visibleTasks = typeof limit === "number" ? tasks.slice(0, limit) : tasks;
    return (
      <>
        <div className="space-y-1">
          {visibleTasks.map((task, index) => (
            <div
              key={`${dateStr}-${task.experimentId}-${index}`}
              className="truncate rounded px-1.5 py-0.5 text-[10px]"
              style={
                {
                  background: getCalendarEventColor(task.color).tint,
                  color: task.hasTask ? getCalendarEventColor(task.color).text : "var(--muted)"
                } satisfies CSSProperties
              }
              title={`${task.experiment}: ${task.text}`}
            >
              {task.isPrivate ? "Private · " : ""}
              {task.text}
            </div>
          ))}
        </div>
        {typeof limit === "number" && tasks.length > limit ? (
          <div className="mt-1 text-[10px] font-semibold text-[var(--muted)]">+{tasks.length - limit} more</div>
        ) : null}
      </>
    );
  };

  const renderTimedCalendarGrid = () => {
    const rangeDates = calendar.calendarRangeDates;
    const slotLabels = Array.from({ length: DAY_VIEW_SLOT_COUNT }, (_, index) => index * DAY_VIEW_SLOT_MINUTES);
    return (
      <div className="h-full overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)]">
        <div
          className="grid min-w-[720px]"
          style={{ gridTemplateColumns: `72px repeat(${Math.max(rangeDates.length, 1)}, minmax(0, 1fr))` }}
        >
          <div className="sticky left-0 top-0 z-20 border-b border-r border-[var(--border)] bg-[var(--panel)]" />
          {rangeDates.map((date) => {
            const dateStr = toISODate(date);
            const isToday = dateStr === todayIso;
            const isSelected = calendar.selectedDate === dateStr;
            return (
              <button
                key={`header-${dateStr}`}
                type="button"
                onPointerDown={(event) => handleDayPointerDown(event, dateStr)}
                onPointerEnter={() => calendar.updateDateDrag(dateStr)}
                onClick={() => calendar.selectDate(dateStr, { toggle: !calendar.formOpen })}
                className={`sticky top-0 z-10 border-b border-[var(--border)] px-3 py-2 text-left ${
                  isSelected ? "bg-[var(--accent-light)]" : "bg-[var(--panel)]"
                }`}
              >
                <div className={`text-xs font-semibold ${isToday ? "text-[var(--accent)]" : "text-[var(--ink)]"}`}>
                  {formatDateValue(date, calendar.dateFormat, { weekday: "short", month: "short", day: "numeric" })}
                </div>
              </button>
            );
          })}

          <div className="sticky left-0 z-10 border-r border-[var(--border)] bg-[var(--panel)]">
            {slotLabels.map((minutes) => (
              <div
                key={`time-${minutes}`}
                className="relative border-b border-[var(--border)] pr-2 text-right text-[10px] text-[var(--muted)]"
                style={{ height: `${DAY_VIEW_SLOT_HEIGHT}px` }}
              >
                {minutes % 60 === 0 ? (
                  <span className="absolute -top-2 right-2 bg-[var(--panel)] px-1">{formatHourLabel(minutes)}</span>
                ) : null}
              </div>
            ))}
          </div>

          {rangeDates.map((date) => {
            const dateStr = toISODate(date);
            const inDraftRange = calendar.formOpen
              ? isDateWithinRange(dateStr, calendar.formState.startDate, calendar.formState.endDate)
              : false;
            const draftSelectionStyle = calendar.formOpen ? getDraftSelectionStyle(dateStr, calendar.formState) : null;
            const dayExperiments = calendar.filteredExperiments.filter((experiment) => experimentOccursOnDate(experiment, dateStr));
            const timedExperiments = dayExperiments.filter((experiment) => experiment.startTime || experiment.endTime);
            const allDayExperiments = dayExperiments.filter((experiment) => !experiment.startTime && !experiment.endTime);

            return (
              <div
                key={`col-${dateStr}`}
                className={`relative border-r border-[var(--border)] ${inDraftRange ? "bg-[color:var(--accent-light)]/30" : "bg-[var(--panel)]"}`}
                style={{ height: `${DAY_VIEW_SLOT_COUNT * DAY_VIEW_SLOT_HEIGHT}px` }}
              >
                {slotLabels.map((minutes) => (
                  <button
                    key={`${dateStr}-slot-${minutes}`}
                    type="button"
                    onPointerDown={(event) => {
                      if (event.button !== 0) return;
                      event.preventDefault();
                      calendar.startDateDrag(dateStr, {
                        openFormOnComplete: !calendar.formOpen,
                        startMinutes: minutes
                      });
                    }}
                    onPointerEnter={() => calendar.updateDateDrag(dateStr, { currentMinutes: minutes })}
                    onClick={() => {
                      calendar.selectDate(dateStr, { toggle: false });
                      if (calendar.formOpen) {
                        calendar.setFormState((current) => ({
                          ...current,
                          startDate: dateStr,
                          endDate: dateStr,
                          startTime: minutesToTime(minutes),
                          endTime: minutesToTime(Math.min(minutes + DAY_VIEW_SLOT_MINUTES, DAY_VIEW_TOTAL_MINUTES - 1))
                        }));
                      }
                    }}
                    className={`absolute left-0 right-0 rounded-none border-b border-l-0 border-r-0 border-t-0 p-0 text-left ${
                      minutes % 60 === 0 ? "border-[var(--border)]" : "border-[color:var(--border)]/50"
                    } ${slotIntersectsDraft(dateStr, minutes, calendar.formState) ? "bg-[color:var(--accent)]/10" : "bg-transparent"}`}
                    style={{ top: `${(minutes / DAY_VIEW_SLOT_MINUTES) * DAY_VIEW_SLOT_HEIGHT}px`, height: `${DAY_VIEW_SLOT_HEIGHT}px` }}
                    aria-label={`${dateStr} ${minutesToTime(minutes)}`}
                  />
                ))}

                {draftSelectionStyle ? (
                  <div
                    className="pointer-events-none absolute left-0 right-0 z-[3] border-y-2 border-[var(--accent)] bg-[color:var(--accent)]/30 shadow-[inset_0_0_0_1px_rgba(13,186,118,0.18)]"
                    style={{
                      top: `${draftSelectionStyle.top}px`,
                      height: `${draftSelectionStyle.height}px`
                    }}
                  >
                    <div className="absolute left-2 top-1 z-[4] rounded bg-[var(--accent)] px-2 py-1 text-[11px] font-semibold leading-none text-[var(--primary-text)] shadow-sm">
                      {draftSelectionStyle.label}
                    </div>
                  </div>
                ) : null}

                {allDayExperiments.length > 0 ? (
                  <div className="pointer-events-none absolute left-2 right-2 top-2 z-[1] space-y-1">
                    {allDayExperiments.map((experiment) => (
                      <button
                        key={`${dateStr}-${experiment.id}-allday`}
                        type="button"
                        className="pointer-events-auto block w-full truncate rounded px-2 py-1 text-left text-[10px] font-medium"
                        style={{
                          background: getCalendarEventColor(experiment.color).tint,
                          color: getCalendarEventColor(experiment.color).text
                        }}
                        onClick={() => {
                          calendar.selectDate(dateStr, { toggle: false });
                          calendar.loadExperimentIntoForm(experiment, { openForm: false });
                        }}
                      >
                        {experiment.title || "Untitled"}
                      </button>
                    ))}
                  </div>
                ) : null}

                {timedExperiments.map((experiment) => {
                  const startMinutes = timeToMinutes(experiment.startTime) ?? 9 * 60;
                  const endMinutes = timeToMinutes(experiment.endTime) ?? startMinutes + 60;
                  const normalizedEnd = Math.max(endMinutes, startMinutes + 30);
                  const top = (startMinutes / DAY_VIEW_SLOT_MINUTES) * DAY_VIEW_SLOT_HEIGHT;
                  const height = Math.max(((normalizedEnd - startMinutes) / DAY_VIEW_SLOT_MINUTES) * DAY_VIEW_SLOT_HEIGHT, 24);
                  return (
                    <button
                      key={`${dateStr}-${experiment.id}-timed`}
                      type="button"
                      className="absolute left-1 right-1 z-[2] overflow-hidden rounded-md border px-2 py-1 text-left shadow-sm"
                      style={{
                        top: `${top}px`,
                        height: `${height}px`,
                        background: getCalendarEventColor(experiment.color).tint,
                        borderColor: getCalendarEventColor(experiment.color).fill,
                        color: getCalendarEventColor(experiment.color).text
                      }}
                      onClick={() => {
                        calendar.selectDate(dateStr, { toggle: false });
                        calendar.loadExperimentIntoForm(experiment, { openForm: false });
                      }}
                    >
                      <div className="truncate text-[10px] font-semibold">{experiment.title || "Untitled"}</div>
                      <div className="truncate text-[10px]">
                        {experiment.startTime}
                        {experiment.endTime ? ` - ${experiment.endTime}` : ""}
                      </div>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-4">
      {calendar.statusMessage ? (
        <p className="sr-only" role={calendar.statusError ? "alert" : "status"} aria-live={calendar.statusError ? "assertive" : "polite"}>
          {calendar.statusMessage}
        </p>
      ) : null}

      <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-sm">
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2">
            <button
              className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--ui-hover)]"
              type="button"
              onClick={() => calendar.handleCalendarNav(-1)}
            >
              Prev
            </button>
            <button
              className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--ui-hover)]"
              type="button"
              onClick={() => calendar.handleCalendarNav(1)}
            >
              Next
            </button>
            <button
              className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold hover:bg-[var(--ui-hover)]"
              type="button"
              onClick={calendar.handleGoToToday}
            >
              Today
            </button>
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--accent-light)] px-3 py-1.5 text-xs font-semibold text-[var(--accent)]">
            {calendar.calendarLabel}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2 text-xs">
            <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
              View
              <select
                value={calendar.calendarView}
                onChange={(event) => calendar.setCalendarView(event.target.value as typeof calendar.calendarView)}
                className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 text-xs text-[var(--ink)]"
              >
                <option value="day">Day</option>
                <option value="three">3-day</option>
                <option value="week">Week</option>
                <option value="month">Month</option>
                <option value="year">Year</option>
              </select>
            </label>
            {calendar.formOpen ? (
              <span className="rounded-full border border-[var(--accent)] bg-[var(--accent-light)] px-3 py-1 text-[var(--accent)]">
                Drag on the calendar to set dates
              </span>
            ) : null}
          </div>
        </div>

        <div className="calendar-native-canvas h-[760px] overflow-hidden">
          {calendar.calendarView === "month" ? (
            <div className="grid h-full grid-rows-[auto_minmax(0,1fr)] gap-2">
              <div className="grid grid-cols-7 gap-2">
                {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                  <div key={day} className="px-1 text-center text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid h-full grid-cols-7 grid-rows-6 gap-2">
                {calendar.calendarDays.map((cell) => {
                  const dateStr = toISODate(cell.date);
                  const isToday = dateStr === todayIso;
                  const isSelected = calendar.selectedDate === dateStr;
                  const inDraftRange = calendar.formOpen
                    ? isDateWithinRange(dateStr, calendar.formState.startDate, calendar.formState.endDate)
                    : false;
                  return (
                    <button
                      key={dateStr}
                      type="button"
                      onPointerDown={(event) => handleDayPointerDown(event, dateStr)}
                      onPointerEnter={() => calendar.updateDateDrag(dateStr)}
                      onClick={() => calendar.selectDate(dateStr, { toggle: !calendar.formOpen })}
                      className={`min-h-0 rounded-lg border p-2 text-left transition ${
                        isSelected
                          ? "border-[var(--accent)] bg-[var(--accent-light)]"
                          : inDraftRange
                            ? "border-[var(--accent)] bg-[var(--accent-light)]"
                            : isToday
                              ? "border-[var(--accent)] bg-[var(--ui-subtle)]"
                              : "border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--ui-hover)]"
                      } ${cell.inMonth ? "text-[var(--ink)]" : "text-[var(--ui-muted-soft)]"}`}
                    >
                      <div className="mb-1 text-xs font-semibold">{cell.date.getDate()}</div>
                      {renderTaskPills(dateStr, 3)}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {calendar.calendarView === "year" ? (
            <div className="grid h-full gap-2 overflow-auto sm:grid-cols-2 xl:grid-cols-4">
              {Array.from({ length: 12 }, (_, monthIndex) => {
                const monthDate = new Date(calendar.currentMonth.getFullYear(), monthIndex, 1);
                const monthDays = (() => {
                  const firstDay = new Date(monthDate);
                  const weekday = (firstDay.getDay() + 6) % 7;
                  firstDay.setDate(firstDay.getDate() - weekday);
                  return Array.from({ length: 42 }, (_, index) => {
                    const date = new Date(firstDay);
                    date.setDate(firstDay.getDate() + index);
                    return {
                      date,
                      inMonth: date.getMonth() === monthDate.getMonth()
                    };
                  });
                })();

                return (
                  <div key={monthIndex} className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2">
                    <div className="mb-1 text-xs font-semibold text-[var(--ink)]">
                      {formatDateValue(monthDate, calendar.dateFormat, { month: "long" })}
                    </div>
                    <div className="grid grid-cols-7 gap-1 text-[9px] text-[var(--muted)]">
                      {["M", "T", "W", "T", "F", "S", "S"].map((day) => (
                        <div key={day} className="text-center">
                          {day}
                        </div>
                      ))}
                    </div>
                    <div className="mt-1 grid grid-cols-7 gap-1">
                      {monthDays.map((cell) => {
                        const dateStr = toISODate(cell.date);
                        const isToday = dateStr === todayIso;
                        const isSelected = calendar.selectedDate === dateStr;
                        const inDraftRange = calendar.formOpen
                          ? isDateWithinRange(dateStr, calendar.formState.startDate, calendar.formState.endDate)
                          : false;
                        const hasTasks = tasksForDate(calendar.filteredExperiments, dateStr).length > 0;
                        return (
                          <button
                            key={`${monthIndex}-${dateStr}`}
                            type="button"
                            onPointerDown={(event) => handleDayPointerDown(event, dateStr)}
                            onPointerEnter={() => calendar.updateDateDrag(dateStr)}
                            onClick={() => calendar.selectDate(dateStr, { toggle: !calendar.formOpen })}
                            className={`h-5 rounded text-[9px] ${
                              isSelected
                                ? "bg-[var(--accent)] text-[var(--primary-text)]"
                                : inDraftRange
                                  ? "border border-[var(--accent)] bg-[var(--accent-light)] text-[var(--accent)]"
                                  : isToday
                                    ? "border border-[var(--accent)] text-[var(--accent)]"
                                    : hasTasks
                                      ? "bg-[var(--accent-light)] text-[var(--accent)]"
                                      : "bg-[var(--ui-subtle)] text-[var(--ink)]"
                            } ${cell.inMonth ? "" : "opacity-40"}`}
                          >
                            {cell.date.getDate()}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}

          {calendar.calendarView !== "month" && calendar.calendarView !== "year" ? renderTimedCalendarGrid() : null}
        </div>
      </section>

      <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-sm">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-[var(--ink)]">
            {calendar.selectedDate ? `Events on ${selectedDateLabel}` : "Select a day"}
          </h3>
          <div className="flex items-center gap-2">
            {calendar.selectedDate ? (
              <button
                type="button"
                className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                onClick={() => calendar.openCreateForm({ seedDate: calendar.selectedDate })}
              >
                New event
              </button>
            ) : null}
            {calendar.selectedDate ? (
              <button
                type="button"
                className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                onClick={() => calendar.selectDate(null)}
              >
                Clear
              </button>
            ) : null}
          </div>
        </div>
        {!calendar.selectedDate ? (
          <div className="empty">Pick a date in the calendar to inspect events and open the timeline.</div>
        ) : calendar.selectedDayExperiments.length === 0 ? (
          <div className="empty">No events scheduled for this date.</div>
        ) : (
          <div className="grid gap-2">
            {calendar.selectedDayExperiments.map((experiment) => {
              const tasks = (experiment.timeline || []).filter((item) => item.date === calendar.selectedDate);
              return (
                <button
                  key={experiment.id}
                  type="button"
                  className={`w-full rounded-lg border p-3 text-left ${
                    calendar.selectedExperimentId === experiment.id
                      ? "border-[var(--accent)] bg-[var(--accent-light)]"
                      : "border-[var(--border)] bg-[var(--panel)] hover:bg-[var(--ui-hover)]"
                  }`}
                  onClick={() => calendar.loadExperimentIntoForm(experiment, { openForm: true })}
                >
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                    <div className="text-sm font-semibold text-[var(--ink)]">{experiment.title || "Untitled"}</div>
                    <div className="text-xs text-[var(--muted)]">{formatExperimentSchedule(experiment, calendar.dateFormat)}</div>
                    {formatExperimentTimeRange(experiment) ? (
                      <div className="text-xs text-[var(--muted)]">{formatExperimentTimeRange(experiment)}</div>
                    ) : null}
                    <span
                      className="rounded-full px-2 py-0.5 text-[10px] font-semibold"
                      style={
                        {
                          background: getCalendarEventColor(experiment.color).tint,
                          color: getCalendarEventColor(experiment.color).text
                        } satisfies CSSProperties
                      }
                    >
                      {getCalendarEventColor(experiment.color).label}
                    </span>
                    <span className="text-[10px] text-[var(--muted)]">
                      {experiment.isPrivate !== false
                        ? "Private"
                        : experiment.sharedWithAllLabMembers
                          ? "Shared with lab"
                          : "Shared with selected members"}
                    </span>
                    {experiment.createdByName && experiment.createdByUserId !== calendar.currentUserId ? (
                      <span className="text-[10px] text-[var(--muted)]">Owner: {experiment.createdByName}</span>
                    ) : null}
                    {experiment.seriesName ? <span className="text-[10px] text-[var(--muted)]">Series: {experiment.seriesName}</span> : null}
                  </div>
                  {experiment.project ? <div className="mt-1 text-xs text-[var(--muted)]">{experiment.project}</div> : null}
                  {experiment.location ? <div className="mt-1 text-xs text-[var(--muted)]">Location: {experiment.location}</div> : null}
                  {experiment.presenterUserName ? (
                    <div className="mt-1 text-xs text-[var(--muted)]">Presenter: {experiment.presenterUserName}</div>
                  ) : null}
                  {experiment.assignedUserName ? (
                    <div className="mt-1 text-xs text-[var(--muted)]">Assigned: {experiment.assignedUserName}</div>
                  ) : null}
                  {tasks.length > 0 ? (
                    <div className="mt-2 space-y-1">
                      {tasks.map((task, index) => (
                        <div key={`${experiment.id}-task-${index}`} className="text-xs text-[var(--ink)]">
                          {task.startTime ? `${task.startTime}${task.endTime ? `-${task.endTime}` : ""} ` : ""}
                          {task.text}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </button>
              );
            })}
          </div>
        )}
      </section>

      {calendar.selectedDate ? (
        <section className="rounded-xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-sm">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-[var(--ink)]">Timeline</h3>
            <div className="flex items-center gap-2">
              <span className="rounded-lg border border-[var(--border)] bg-[var(--accent-light)] px-2 py-1 text-[11px] text-[var(--accent)]">
                {formatTimelineWindow(calendar.timelineDates, calendar.dateFormat)}
              </span>
              <button
                className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                type="button"
                onClick={() => calendar.handleTimelineShift(-1)}
              >
                ◀ Day
              </button>
              <button
                className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                type="button"
                onClick={() => calendar.handleTimelineShift(1)}
              >
                Day ▶
              </button>
            </div>
          </div>
          <div className="overflow-auto">
            <table className="w-full min-w-[980px] border-separate border-spacing-0 text-xs">
              <thead>
                <tr>
                  <th className="sticky left-0 z-10 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-left text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">
                    Event
                  </th>
                  {calendar.timelineDates.map((date) => {
                    const dateStr = toISODate(date);
                    const isToday = dateStr === todayIso;
                    const isSelected = calendar.selectedDate === dateStr;
                    return (
                      <th
                        key={`hdr-${dateStr}`}
                        className={`border-b border-[var(--border)] px-2 py-2 text-[11px] font-semibold ${
                          isSelected ? "bg-[var(--accent-light)] text-[var(--accent)]" : "bg-[var(--panel)] text-[var(--muted)]"
                        } ${isToday ? "underline decoration-[var(--accent)] underline-offset-4" : ""}`}
                      >
                        {formatDateValue(date, calendar.dateFormat, { weekday: "short", month: "short", day: "numeric" })}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                {timelineExperiments.map((experiment) => {
                  const dayMap = new Map<string, string[]>();
                  (experiment.timeline || []).forEach((item) => {
                    if (!item.date) return;
                    const existing = dayMap.get(item.date) || [];
                    const time = item.startTime ? `${item.startTime}${item.endTime ? `-${item.endTime}` : ""} ` : "";
                    existing.push(`${time}${item.text}`.trim());
                    dayMap.set(item.date, existing);
                  });
                  return (
                    <tr key={experiment.id} className={calendar.selectedExperimentId === experiment.id ? "bg-[var(--accent-light)]" : ""}>
                      <td className="sticky left-0 z-10 border-b border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                        <button
                          type="button"
                          className="text-left text-xs font-semibold text-[var(--ink)]"
                          onClick={() => calendar.loadExperimentIntoForm(experiment, { openForm: true })}
                        >
                          {experiment.title || "Untitled"}
                        </button>
                      </td>
                      {calendar.timelineDates.map((date) => {
                        const dateStr = toISODate(date);
                        const isSelected = calendar.selectedDate === dateStr;
                        let texts = dayMap.get(dateStr);
                        if (!texts && experimentOccursOnDate(experiment, dateStr)) {
                          texts = [experiment.title || "Untitled"];
                        }
                        return (
                          <td
                            key={`${experiment.id}-${dateStr}`}
                            className={`border-b border-[var(--border)] p-1 align-top ${
                              isSelected ? "bg-[var(--accent-light)]" : "bg-[var(--panel)]"
                            }`}
                          >
                            <button
                              type="button"
                              className="min-h-[34px] w-full rounded border border-transparent px-1.5 py-1 text-left hover:border-[var(--border)]"
                              onClick={() => {
                                calendar.selectDate(dateStr, { toggle: false });
                                calendar.loadExperimentIntoForm(experiment, { openForm: false });
                              }}
                            >
                              {texts && texts.length > 0 ? (
                                <span
                                  className="block max-w-[180px] truncate rounded px-1 py-0.5 text-[10px]"
                                  style={
                                    {
                                      background: getCalendarEventColor(experiment.color).tint,
                                      color: getCalendarEventColor(experiment.color).text
                                    } satisfies CSSProperties
                                  }
                                  title={texts.join("\n")}
                                >
                                  {texts.join("; ")}
                                </span>
                              ) : (
                                <span className="text-[10px] text-[var(--ui-muted-soft)]">·</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {calendar.formOpen ? (
        <div className="calendar-event-flyout">
          <div className="modal calendar-event-modal calendar-event-flyout-panel">
            <div className="modal-header">
              <div>
                <h3>{calendar.formState.id ? "Edit event" : "New event"}</h3>
                {!calendar.isSelectedExperimentOwnedByCurrentUser && calendar.formState.id ? (
                  <p className="muted">This event is view-only for you.</p>
                ) : null}
              </div>
              <button
                type="button"
                className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                onClick={() => calendar.setFormOpen(false)}
              >
                Close
              </button>
            </div>
            <form
              className="calendar-event-form"
              onSubmit={(event: FormEvent<HTMLFormElement>) => {
                event.preventDefault();
                void calendar.saveExperiment();
              }}
            >
              <label className="field">
                Title
                <input
                  type="text"
                  value={calendar.formState.title}
                  onChange={(event) => calendar.setFormState((current) => ({ ...current, title: event.target.value }))}
                  required
                  disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                />
              </label>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="field">
                  Location
                  <input
                    type="text"
                    value={calendar.formState.location}
                    onChange={(event) => calendar.setFormState((current) => ({ ...current, location: event.target.value }))}
                    disabled={!canEditSelectedEvent}
                  />
                </label>
                <label className="field">
                  Series name
                  <input
                    type="text"
                    value={calendar.formState.seriesName}
                    onChange={(event) => calendar.setFormState((current) => ({ ...current, seriesName: event.target.value }))}
                    disabled={!canEditSelectedEvent}
                  />
                </label>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="field">
                  Assigned user
                  <select
                    value={calendar.formState.assignedUserId}
                    onChange={(event) => calendar.setFormState((current) => ({ ...current, assignedUserId: event.target.value }))}
                    disabled={!canEditSelectedEvent}
                  >
                    {allUsers.map((member) => (
                      <option key={`assigned-${member.id}`} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="field">
                  Presenter
                  <select
                    value={calendar.formState.presenterUserId}
                    onChange={(event) => calendar.setFormState((current) => ({ ...current, presenterUserId: event.target.value }))}
                    disabled={!canEditSelectedEvent}
                  >
                    <option value="">Unassigned</option>
                    {allUsers.map((member) => (
                      <option key={`presenter-${member.id}`} value={member.id}>
                        {member.name}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <div className="rounded-xl border border-[var(--border)] bg-[var(--ui-subtle)] p-3">
                  <div className="mb-2 text-xs font-semibold text-[var(--ink)]">Privacy and sharing</div>
                  <label className="flex items-center gap-2 text-xs text-[var(--ink)]">
                    <input
                      type="checkbox"
                      checked={calendar.formState.isPrivate}
                      onChange={(event) =>
                        calendar.setFormState((current) => ({
                          ...current,
                          isPrivate: event.target.checked,
                          sharedWithAllLabMembers: event.target.checked ? false : current.sharedWithAllLabMembers,
                          sharedWithUserIds: event.target.checked ? [] : current.sharedWithUserIds
                        }))
                      }
                      disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                    />
                    Private event
                  </label>
                  <div className="mt-3 space-y-3">
                    <label className="flex items-center gap-2 text-xs text-[var(--ink)]">
                      <input
                        type="checkbox"
                        checked={calendar.formState.sharedWithAllLabMembers}
                        onChange={(event) =>
                          calendar.setFormState((current) => ({
                            ...current,
                            sharedWithAllLabMembers: event.target.checked,
                            sharedWithUserIds: event.target.checked ? [] : current.sharedWithUserIds
                          }))
                        }
                        disabled={
                          calendar.formState.isPrivate ||
                          (!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id))
                        }
                      />
                      Share with all lab members
                    </label>
                    <div
                      className={`flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 ${
                        calendar.formState.isPrivate || calendar.formState.sharedWithAllLabMembers ? "opacity-60" : ""
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-semibold uppercase tracking-wide text-[var(--muted)]">Specific members</div>
                        <div className="mt-1 text-xs text-[var(--ink)]">
                          {calendar.formState.sharedWithUserIds.length > 0
                            ? `${calendar.formState.sharedWithUserIds.length} selected`
                            : "No members selected"}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                        onClick={() => setMemberPickerOpen(true)}
                        disabled={
                          calendar.formState.isPrivate ||
                          calendar.formState.sharedWithAllLabMembers ||
                          (!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id))
                        }
                      >
                        Choose members
                      </button>
                    </div>
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--border)] bg-[var(--ui-subtle)] p-3">
                  <div className="mb-3 text-xs font-semibold text-[var(--ink)]">Repeat</div>
                  <div className="grid gap-3">
                    {calendar.formState.recurrenceFrequency !== "none" ? (
                      <label className="field">
                        Repeat until
                        <input
                          type="date"
                          value={calendar.formState.recurrenceUntil}
                          min={calendar.formState.startDate || undefined}
                          onChange={(event) => calendar.setFormState((current) => ({ ...current, recurrenceUntil: event.target.value }))}
                          disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                        />
                      </label>
                    ) : null}
                    <label className="field">
                      Frequency
                      <select
                        value={calendar.formState.recurrenceFrequency}
                        onChange={(event) =>
                          calendar.setFormState((current) => ({
                            ...current,
                            recurrenceFrequency: event.target.value as typeof current.recurrenceFrequency,
                            recurrenceUntil: event.target.value === "none" ? "" : current.recurrenceUntil || current.startDate || current.endDate
                          }))
                        }
                        disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                      >
                        <option value="none">Does not repeat</option>
                        <option value="daily">Daily</option>
                        <option value="weekly">Weekly</option>
                        <option value="biweekly">Every 2 weeks</option>
                        <option value="monthly">Monthly</option>
                      </select>
                    </label>
                  </div>
                </div>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--ui-subtle)] p-3">
                <div className="mb-2 text-xs font-semibold text-[var(--ink)]">Booking color</div>
                <div className="grid grid-cols-5 gap-1.5 sm:grid-cols-6">
                  {CALENDAR_EVENT_COLOR_OPTIONS.map((option) => (
                    <button
                      key={option.id}
                      type="button"
                      className={`flex h-8 items-center justify-center rounded-md border ${
                        calendar.formState.color === option.id ? "border-[var(--ink)]" : "border-[var(--border)]"
                      }`}
                      style={{ background: option.tint } satisfies CSSProperties}
                      title={option.label}
                      onClick={() => calendar.setFormState((current) => ({ ...current, color: option.id }))}
                      disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                    >
                      <span className="h-3.5 w-3.5 rounded-full" style={{ background: option.fill } satisfies CSSProperties} />
                    </button>
                  ))}
                </div>
              </div>
              <div className="calendar-event-range-card">
                <div>
                  <div className="calendar-event-range-label">Date range</div>
                  <div className="calendar-event-range-value">{draftRangeLabel}</div>
                  {draftTimeLabel ? <div className="calendar-event-link-meta">{draftTimeLabel}</div> : null}
                </div>
                <button
                  type="button"
                  className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                  onClick={() =>
                    calendar.setFormState((current) => ({
                      ...current,
                      startDate: "",
                      endDate: ""
                    }))
                  }
                  disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                >
                  Clear dates
                </button>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="field">
                  Start time
                  <input
                    type="time"
                    value={calendar.formState.startTime}
                    onChange={(event) => calendar.setFormState((current) => ({ ...current, startTime: event.target.value }))}
                    disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                  />
                </label>
                <label className="field">
                  End time
                  <input
                    type="time"
                    value={calendar.formState.endTime}
                    onChange={(event) => calendar.setFormState((current) => ({ ...current, endTime: event.target.value }))}
                    disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                  />
                </label>
              </div>
              <div className="rounded-xl border border-[var(--border)] bg-[var(--ui-subtle)] p-3">
                <div className="mb-2 text-xs font-semibold text-[var(--ink)]">Reminders</div>
                <div className="flex flex-wrap gap-3 text-xs text-[var(--ink)]">
                  {[7, 3, 1].map((offset) => (
                    <label key={`reminder-${offset}`} className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={calendar.formState.reminderOffsetsDays.includes(offset)}
                        onChange={(event) =>
                          calendar.setFormState((current) => ({
                            ...current,
                            reminderOffsetsDays: event.target.checked
                              ? [...current.reminderOffsetsDays, offset].sort((left, right) => right - left)
                              : current.reminderOffsetsDays.filter((value) => value !== offset)
                          }))
                        }
                        disabled={!canEditSelectedEvent}
                      />
                      {offset} day{offset === 1 ? "" : "s"}
                    </label>
                  ))}
                </div>
              </div>
              <div className="calendar-event-link-card">
                <div>
                  <div className="calendar-event-range-label">BenchOS file</div>
                  <div className="calendar-event-range-value">
                    {calendar.linkedEntry
                      ? calendar.linkedEntry.title || `Entry #${calendar.linkedEntry.id}`
                      : calendar.formState.labbookTitle || "No file linked"}
                  </div>
                  {calendar.linkedEntry?.project ? <div className="calendar-event-link-meta">{calendar.linkedEntry.project}</div> : null}
                </div>
                <div className="calendar-event-link-actions">
                  <button
                    type="button"
                    className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                    onClick={() => calendar.setEntryPickerOpen(true)}
                    disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                  >
                    Select file
                  </button>
                  {calendar.formState.labbookEntryId ? (
                    <button
                      type="button"
                      className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                      onClick={calendar.clearLabbookEntry}
                      disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                    >
                      Clear
                    </button>
                  ) : null}
                </div>
              </div>
              <label className="field">
                Notes
                <textarea
                  rows={3}
                  value={calendar.formState.notes}
                  onChange={(event) => calendar.setFormState((current) => ({ ...current, notes: event.target.value }))}
                  disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                />
              </label>
              <div className="calendar-event-actions">
                <button
                  type="submit"
                  className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-text)] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={!calendar.isSelectedExperimentOwnedByCurrentUser && Boolean(calendar.formState.id)}
                >
                  Save
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                  onClick={() => calendar.openCreateForm({ seedDate: calendar.selectedDate })}
                >
                  New
                </button>
                <button
                  type="button"
                  className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                  onClick={() => openSeriesEditor(calendar.formState.seriesId)}
                  disabled={!canEditSelectedEvent}
                >
                  {calendar.formState.seriesId ? "Edit series" : "New series"}
                </button>
                {calendar.formState.id ? (
                  <button
                    type="button"
                    className="danger rounded-lg px-3 py-1.5 text-xs font-semibold disabled:cursor-not-allowed disabled:opacity-50"
                    onClick={() => void calendar.deleteExperiment()}
                    disabled={!calendar.isSelectedExperimentOwnedByCurrentUser}
                  >
                    Delete
                  </button>
                ) : null}
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {calendar.entryPickerOpen ? (
        <div className="modal-backdrop" onClick={() => calendar.setEntryPickerOpen(false)}>
          <div className="modal calendar-entry-picker-modal calendar-series-editor-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Select BenchOS file</h3>
                <p className="muted">Choose an existing notebook file to link to this calendar event.</p>
              </div>
              <button
                type="button"
                className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                onClick={() => calendar.setEntryPickerOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="calendar-entry-picker-body">
              <label className="sidebar-search-input">
                <Search size={14} />
                <input
                  type="search"
                  placeholder="Search notebook files"
                  value={calendar.entryPickerSearch}
                  onChange={(event) => calendar.setEntryPickerSearch(event.target.value)}
                />
              </label>
              <div className="calendar-entry-picker-list">
                {calendar.filteredEntries.length === 0 ? (
                  <div className="empty">No notebook files match this search.</div>
                ) : (
                  calendar.filteredEntries.map((entry) => (
                    <button
                      key={entry.id}
                      type="button"
                      className={`entry-row ${Number(calendar.formState.labbookEntryId) === entry.id ? "active" : ""}`}
                      onClick={() => calendar.selectLabbookEntry(entry)}
                    >
                      <span className="entry-title">{entry.title || `Untitled #${entry.id}`}</span>
                      <span className="template-row-meta">
                        {[entry.project, formatDateValue(entry.updatedAt, calendar.dateFormat, { month: "short", day: "numeric", year: "numeric" })]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {seriesEditorOpen ? (
        <div className="modal-backdrop" onClick={() => !seriesSaving && setSeriesEditorOpen(false)}>
          <div className="modal calendar-entry-picker-modal calendar-series-editor-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Lab meeting series</h3>
                <p className="muted">Edit one row per meeting date. Each row becomes its own calendar event.</p>
              </div>
              <button
                type="button"
                className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                onClick={() => setSeriesEditorOpen(false)}
                disabled={seriesSaving}
              >
                Close
              </button>
            </div>
            <div className="calendar-entry-picker-body calendar-series-editor-body">
              <div className="grid gap-3 sm:grid-cols-2">
                <label className="field">
                  Series name
                  <input type="text" value={seriesName} onChange={(event) => setSeriesName(event.target.value)} />
                </label>
                <label className="field">
                  Default title
                  <input
                    type="text"
                    value={calendar.formState.title}
                    onChange={(event) => calendar.setFormState((current) => ({ ...current, title: event.target.value }))}
                  />
                </label>
              </div>
              <div className="calendar-series-grid-wrap">
                <table className="calendar-series-grid">
                  <thead className="bg-[var(--ui-subtle)] text-left text-xs uppercase tracking-wide text-[var(--muted)]">
                    <tr>
                      <th>Date</th>
                      <th>Start</th>
                      <th>End</th>
                      <th>Location</th>
                      <th>Presenter</th>
                      <th>Assigned</th>
                      <th>Title</th>
                      <th>Notes</th>
                      <th>Color</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {seriesRows.map((row, index) => (
                      <tr key={`series-row-${row.id || index}`} className="border-t border-[var(--border)] align-top">
                        <td>
                          <input
                            className="w-full min-w-0"
                            type="date"
                            value={row.date}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, date: event.target.value } : candidate
                                )
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="w-full min-w-0"
                            type="time"
                            value={row.startTime}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, startTime: event.target.value } : candidate
                                )
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="w-full min-w-0"
                            type="time"
                            value={row.endTime}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, endTime: event.target.value } : candidate
                                )
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            className="w-full min-w-0"
                            type="text"
                            value={row.location}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, location: event.target.value } : candidate
                                )
                              )
                            }
                          />
                        </td>
                        <td>
                          <select
                            className="w-full min-w-0"
                            value={row.presenterUserId}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, presenterUserId: event.target.value } : candidate
                                )
                              )
                            }
                          >
                            <option value="">Unassigned</option>
                            {allUsers.map((member) => (
                              <option key={`series-presenter-${row.id}-${member.id}`} value={member.id}>
                                {member.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <select
                            className="w-full min-w-0"
                            value={row.assignedUserId}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, assignedUserId: event.target.value } : candidate
                                )
                              )
                            }
                          >
                            {allUsers.map((member) => (
                              <option key={`series-assigned-${row.id}-${member.id}`} value={member.id}>
                                {member.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <input
                            className="w-full min-w-0"
                            type="text"
                            value={row.title}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, title: event.target.value } : candidate
                                )
                              )
                            }
                          />
                        </td>
                        <td>
                          <textarea
                            className="w-full min-w-0"
                            rows={2}
                            value={row.notes}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, notes: event.target.value } : candidate
                                )
                              )
                            }
                          />
                        </td>
                        <td>
                          <select
                            className="w-full min-w-0"
                            value={row.color}
                            onChange={(event) =>
                              setSeriesRows((current) =>
                                current.map((candidate, candidateIndex) =>
                                  candidateIndex === index ? { ...candidate, color: event.target.value } : candidate
                                )
                              )
                            }
                          >
                            {CALENDAR_EVENT_COLOR_OPTIONS.map((option) => (
                              <option key={`series-color-${option.id}`} value={option.id}>
                                {option.label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="calendar-series-grid-actions">
                          <button
                            type="button"
                            className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-xs text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                            onClick={() => setSeriesRows((current) => current.filter((_, candidateIndex) => candidateIndex !== index))}
                            disabled={seriesRows.length <= 1}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {seriesError ? <div className="text-xs text-[var(--danger)]">{seriesError}</div> : null}
              <div className="calendar-event-actions">
                <button
                  type="button"
                  className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                  onClick={() =>
                    setSeriesRows((current) => [
                      ...current,
                      calendar.createSeriesRow({
                        title: seriesName || calendar.formState.title || "Lab meeting",
                        startDate: current[current.length - 1]?.date || calendar.selectedDate || "",
                        startTime: current[current.length - 1]?.startTime || calendar.formState.startTime,
                        endTime: current[current.length - 1]?.endTime || calendar.formState.endTime,
                        location: current[current.length - 1]?.location || calendar.formState.location,
                        assignedUserId: current[current.length - 1]?.assignedUserId
                          ? Number(current[current.length - 1].assignedUserId)
                          : calendar.currentUserId ?? undefined,
                        presenterUserId: current[current.length - 1]?.presenterUserId
                          ? Number(current[current.length - 1].presenterUserId)
                          : undefined,
                        color: current[current.length - 1]?.color || calendar.formState.color
                      })
                    ])
                  }
                >
                  Add row
                </button>
                <button
                  type="button"
                  className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--primary-text)] disabled:cursor-not-allowed disabled:opacity-50"
                  disabled={seriesSaving}
                  onClick={() => {
                    const validRows = seriesRows.filter((row) => row.date.trim());
                    if (validRows.length === 0) {
                      setSeriesError("Add at least one dated meeting row.");
                      return;
                    }
                    setSeriesSaving(true);
                    setSeriesError(null);
                    void calendar
                      .saveSeriesExperiments({
                        seriesId: seriesId || undefined,
                        seriesName: seriesName.trim() || calendar.formState.title || "Lab meeting",
                        rows: validRows.map((row) => ({
                          ...row,
                          title: row.title.trim() || seriesName.trim() || calendar.formState.title || "Lab meeting"
                        }))
                      })
                      .then((result) => {
                        setSeriesId(result.seriesId || "");
                        setSeriesEditorOpen(false);
                      })
                      .catch((error: Error) => {
                        setSeriesError(error.message);
                      })
                      .finally(() => {
                        setSeriesSaving(false);
                      });
                  }}
                >
                  {seriesSaving ? "Saving..." : "Save series"}
                </button>
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {memberPickerOpen ? (
        <div className="modal-backdrop" onClick={() => setMemberPickerOpen(false)}>
          <div className="modal calendar-entry-picker-modal" onClick={(event) => event.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h3>Select members</h3>
                <p className="muted">Choose which lab members can see this event.</p>
              </div>
              <button
                type="button"
                className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--ui-hover)]"
                onClick={() => setMemberPickerOpen(false)}
              >
                Close
              </button>
            </div>
            <div className="calendar-entry-picker-body">
              <div className="calendar-entry-picker-list">
                {calendar.shareableUsers.length === 0 ? (
                  <div className="empty">No other lab members are available.</div>
                ) : (
                  calendar.shareableUsers.map((member) => (
                    <label
                      key={member.id}
                      className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-sm text-[var(--ink)]"
                    >
                      <span className="min-w-0 truncate">{member.name}</span>
                      <input
                        type="checkbox"
                        checked={calendar.formState.sharedWithUserIds.includes(member.id)}
                        onChange={(event) =>
                          calendar.setFormState((current) => ({
                            ...current,
                            sharedWithUserIds: event.target.checked
                              ? [...current.sharedWithUserIds, member.id].sort((left, right) => left - right)
                              : current.sharedWithUserIds.filter((id) => id !== member.id)
                          }))
                        }
                      />
                    </label>
                  ))
                )}
              </div>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
