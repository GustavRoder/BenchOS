import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ArrowUpDown, CalendarDays, Check, ChevronDown, History, Plus, Search, Shield, SlidersHorizontal } from "lucide-react";

import {
  fetchEquipmentCalendarStore,
  type EquipmentCalendarBooking,
  type EquipmentCalendarItem
} from "../api";
import {
  EQUIPMENT_CALENDAR_OPEN_ADMIN_EVENT,
  EQUIPMENT_CALENDAR_OPEN_BOOKING_EVENT,
  EQUIPMENT_CALENDAR_OPEN_NEW_EVENT,
  EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT
} from "../utils/equipmentCalendarEvents";
import { parseBookingNotes } from "../utils/equipmentCalendarBooking";
import WorkspaceSidebarChatAction from "./WorkspaceSidebarChatAction";

type EquipmentBookingSidebarProps = {
  compact?: boolean;
  currentUserId: number;
  isAdmin: boolean;
  onCloseMobileNav?: () => void;
  onOpenChat: () => void;
};

type SidebarStore = {
  bookings: EquipmentCalendarBooking[];
  equipment: EquipmentCalendarItem[];
};

type BookingFilterState = {
  status: "all" | "current" | "upcoming" | "past";
  equipmentId: string;
};

type BookingSortValue = "start_asc" | "start_desc" | "title_asc" | "title_desc";

const SIDEBAR_FILTER_MENU_WIDTH = 336;
const SIDEBAR_FILTER_MENU_ESTIMATED_HEIGHT = 360;
const SIDEBAR_SORT_MENU_WIDTH = 240;
const SIDEBAR_SORT_MENU_ESTIMATED_HEIGHT = 220;
const CONTEXT_MENU_VIEWPORT_PADDING = 10;
const CONTEXT_MENU_CURSOR_OFFSET = 6;

const SIDEBAR_MENU_SURFACE_CLASS =
  "sidebar-menu-surface !rounded-xl !border !p-2 !backdrop-blur-none";
const SIDEBAR_MENU_HEADER_CLASS =
  "sidebar-menu-header !grid !gap-1 !border-b !px-2 !pb-2 !pt-1 text-[10px] uppercase tracking-[0.12em]";
const SIDEBAR_MENU_ITEM_CLASS =
  "sidebar-menu-item !grid !w-full !grid-cols-[minmax(0,1fr)_auto] !items-center !gap-2 !rounded-lg !border !border-transparent !bg-transparent !px-2 !py-1.5 !text-left !text-[12px]";
const SIDEBAR_MENU_ITEM_ACTIVE_CLASS = "sidebar-menu-item-active";
const SIDEBAR_MENU_CLEAR_BUTTON_CLASS =
  "sidebar-menu-clear-button !w-auto !rounded-full !border !px-2 !py-1 !text-[10px]";

const SORT_OPTIONS: Array<{ value: BookingSortValue; label: string }> = [
  { value: "start_asc", label: "Start date: soonest first" },
  { value: "start_desc", label: "Start date: latest first" },
  { value: "title_asc", label: "Title: A to Z" },
  { value: "title_desc", label: "Title: Z to A" }
];

function formatBookingDate(date: string, start: string, end: string) {
  const parsed = new Date(`${date}T12:00:00`);
  const dateLabel = Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
  return `${dateLabel} ${start}-${end}`;
}

function getBookingEquipmentLabel(booking: EquipmentCalendarBooking, equipmentById: Map<string, EquipmentCalendarItem>) {
  return booking.equipmentIds
    .map((equipmentId) => equipmentById.get(equipmentId)?.name)
    .filter((name): name is string => Boolean(name))
    .join(", ");
}

function getBookingStartTime(booking: EquipmentCalendarBooking) {
  return new Date(`${booking.date}T${booking.start}:00`).getTime();
}

function getBookingEndTime(booking: EquipmentCalendarBooking) {
  return new Date(`${booking.date}T${booking.end}:00`).getTime();
}

function getClampedMenuPosition(
  x: number,
  y: number,
  width: number,
  estimatedHeight: number,
  containerRect?: { left: number; right: number; top: number; bottom: number } | null
) {
  const minLeft = (containerRect?.left ?? 0) + CONTEXT_MENU_VIEWPORT_PADDING;
  const maxLeft = (containerRect?.right ?? window.innerWidth) - width - CONTEXT_MENU_VIEWPORT_PADDING;
  const minTop = (containerRect?.top ?? 0) + CONTEXT_MENU_VIEWPORT_PADDING;
  const maxTop = (containerRect?.bottom ?? window.innerHeight) - estimatedHeight - CONTEXT_MENU_VIEWPORT_PADDING;
  const preferredLeft =
    containerRect && x + CONTEXT_MENU_CURSOR_OFFSET + width > containerRect.right - CONTEXT_MENU_VIEWPORT_PADDING
      ? x - width - CONTEXT_MENU_CURSOR_OFFSET
      : x + CONTEXT_MENU_CURSOR_OFFSET;

  return {
    left: Math.min(Math.max(preferredLeft, minLeft), Math.max(minLeft, maxLeft)),
    top: Math.min(Math.max(y, minTop), Math.max(minTop, maxTop))
  };
}

function getAnchorMenuPosition(
  anchor: HTMLElement | null,
  width: number,
  estimatedHeight: number,
  containerRect?: { left: number; right: number; top: number; bottom: number } | null
) {
  if (!anchor) return null;
  const rect = anchor.getBoundingClientRect();
  return getClampedMenuPosition(rect.left, rect.bottom + 6, width, estimatedHeight, containerRect);
}

function countAppliedFilters(filters: BookingFilterState) {
  let count = 0;
  if (filters.status !== "all") count += 1;
  if (filters.equipmentId) count += 1;
  return count;
}

function getSortLabel(value: BookingSortValue) {
  return SORT_OPTIONS.find((option) => option.value === value)?.label ?? SORT_OPTIONS[0].label;
}

export default function EquipmentBookingSidebar({
  compact = false,
  currentUserId,
  isAdmin,
  onCloseMobileNav,
  onOpenChat
}: EquipmentBookingSidebarProps) {
  const [store, setStore] = useState<SidebarStore>({ bookings: [], equipment: [] });
  const [searchValue, setSearchValue] = useState("");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [filters, setFilters] = useState<BookingFilterState>({ status: "all", equipmentId: "" });
  const [sortValue, setSortValue] = useState<BookingSortValue>("start_asc");
  const [sectionsOpen, setSectionsOpen] = useState({
    current: true,
    upcoming: true,
    past: false
  });
  const [filterMenuOpen, setFilterMenuOpen] = useState(false);
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sidebarRef = useRef<HTMLElement | null>(null);
  const filterButtonRef = useRef<HTMLButtonElement | null>(null);
  const sortButtonRef = useRef<HTMLButtonElement | null>(null);

  const loadStore = useCallback(async () => {
    try {
      const nextStore = await fetchEquipmentCalendarStore();
      setStore({
        bookings: nextStore.bookings ?? [],
        equipment: nextStore.equipment ?? []
      });
      setStatusMessage(null);
    } catch (error) {
      setStatusMessage(error instanceof Error ? error.message : "Failed to load bookings.");
    }
  }, []);

  useEffect(() => {
    void loadStore();
  }, [loadStore]);

  useEffect(() => {
    const handleStoreChanged = () => {
      void loadStore();
    };
    window.addEventListener(EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT, handleStoreChanged);
    return () => window.removeEventListener(EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT, handleStoreChanged);
  }, [loadStore]);

  useEffect(() => {
    if (!filterMenuOpen && !sortMenuOpen) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (sidebarRef.current?.contains(target)) return;
      setFilterMenuOpen(false);
      setSortMenuOpen(false);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    return () => window.removeEventListener("pointerdown", handlePointerDown);
  }, [filterMenuOpen, sortMenuOpen]);

  const equipmentById = useMemo(() => new Map(store.equipment.map((item) => [item.id, item])), [store.equipment]);
  const visibleBookings = useMemo(
    () =>
      store.bookings.filter(
        (booking) =>
          booking.createdByUserId === currentUserId ||
          booking.bookedByUserId === currentUserId
      ),
    [currentUserId, store.bookings]
  );
  const searchedBookings = useMemo(() => {
    const normalizedSearch = searchValue.trim().toLowerCase();
    return visibleBookings
      .filter((booking) => {
        if (!normalizedSearch) return true;
        const haystack = [
          booking.title,
          booking.date,
          booking.start,
          booking.end,
          booking.bookedByName,
          booking.notes,
          getBookingEquipmentLabel(booking, equipmentById)
        ]
          .filter(Boolean)
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedSearch);
      });
  }, [equipmentById, searchValue, visibleBookings]);

  const filteredBookings = useMemo(() => {
    const now = Date.now();
    return searchedBookings.filter((booking) => {
      if (filters.equipmentId && !booking.equipmentIds.includes(filters.equipmentId)) return false;
      if (filters.status === "all") return true;
      const startsAt = getBookingStartTime(booking);
      const endsAt = getBookingEndTime(booking);
      if (Number.isNaN(startsAt) || Number.isNaN(endsAt)) return false;
      if (filters.status === "current") return startsAt <= now && endsAt > now;
      if (filters.status === "upcoming") return startsAt > now;
      return endsAt <= now;
    });
  }, [filters, searchedBookings]);

  const sortBookings = useCallback(
    (bookings: EquipmentCalendarBooking[]) => {
      const sorted = [...bookings];
      sorted.sort((left, right) => {
        if (sortValue === "title_asc") return (left.title || "").localeCompare(right.title || "");
        if (sortValue === "title_desc") return (right.title || "").localeCompare(left.title || "");
        const leftStart = getBookingStartTime(left);
        const rightStart = getBookingStartTime(right);
        if (sortValue === "start_desc") return rightStart - leftStart;
        return leftStart - rightStart;
      });
      return sorted;
    },
    [sortValue]
  );

  const currentBookings = useMemo(() => {
    const now = Date.now();
    return sortBookings(
      filteredBookings
      .filter((booking) => {
        const startsAt = getBookingStartTime(booking);
        const endsAt = getBookingEndTime(booking);
        if (Number.isNaN(startsAt) || Number.isNaN(endsAt)) return false;
        return startsAt <= now && endsAt > now;
      })
    );
  }, [filteredBookings, sortBookings]);

  const upcomingBookings = useMemo(() => {
    const now = Date.now();
    return sortBookings(
      filteredBookings
      .filter((booking) => {
        const startsAt = getBookingStartTime(booking);
        return !Number.isNaN(startsAt) && startsAt > now;
      })
    );
  }, [filteredBookings, sortBookings]);

  const pastBookings = useMemo(() => {
    const now = Date.now();
    return sortBookings(
      filteredBookings
      .filter((booking) => {
        const endsAt = getBookingEndTime(booking);
        return !Number.isNaN(endsAt) && endsAt <= now;
      })
    );
  }, [filteredBookings, sortBookings]);

  const appliedFilterCount = useMemo(() => countAppliedFilters(filters), [filters]);
  const selectedSortLabel = useMemo(() => getSortLabel(sortValue), [sortValue]);
  const sidebarBounds = sidebarRef.current?.getBoundingClientRect() ?? null;
  const filterMenuPosition = filterMenuOpen
    ? getAnchorMenuPosition(filterButtonRef.current, SIDEBAR_FILTER_MENU_WIDTH, SIDEBAR_FILTER_MENU_ESTIMATED_HEIGHT, sidebarBounds)
    : null;
  const sortMenuPosition = sortMenuOpen
    ? getAnchorMenuPosition(sortButtonRef.current, SIDEBAR_SORT_MENU_WIDTH, SIDEBAR_SORT_MENU_ESTIMATED_HEIGHT, sidebarBounds)
    : null;

  const toggleSection = (key: keyof typeof sectionsOpen) => {
    setSectionsOpen((current) => ({
      ...current,
      [key]: !current[key]
    }));
  };

  const renderSection = (
    key: keyof typeof sectionsOpen,
    label: string,
    bookings: EquipmentCalendarBooking[],
    emptyLabel: string,
    icon: ReactNode
  ) => (
    <div className="sidebar-section">
      <button
        className="sidebar-section-header sidebar-section-toggle"
        type="button"
        onClick={() => toggleSection(key)}
        aria-expanded={sectionsOpen[key]}
      >
        {icon}
        <span>{label}</span>
        <span className="template-row-meta">{bookings.length}</span>
        <span className="sidebar-section-caret" aria-hidden="true">
          <ChevronDown
            size={12}
            style={{ transform: sectionsOpen[key] ? "rotate(0deg)" : "rotate(-90deg)", transition: "transform 120ms ease" }}
          />
        </span>
      </button>
      {sectionsOpen[key] ? (
        <div className="sidebar-section-list">
          {bookings.length === 0 ? (
            <div className="calendar-sidebar-empty">{emptyLabel}</div>
          ) : (
            bookings.map((booking) => {
              const equipmentId = booking.equipmentIds[0] ?? "";
              const equipmentLabel = getBookingEquipmentLabel(booking, equipmentById);
              const { generalNote, feedbackNote } = parseBookingNotes(booking.notes);
              return (
                <button
                  key={booking.id}
                  className="entry-row"
                  type="button"
                  onClick={() => {
                    if (!equipmentId) return;
                    window.dispatchEvent(
                      new CustomEvent(EQUIPMENT_CALENDAR_OPEN_BOOKING_EVENT, {
                        detail: {
                          bookingId: booking.id,
                          equipmentId,
                          date: booking.date
                        }
                      })
                    );
                    onCloseMobileNav?.();
                  }}
                >
                  <span className="entry-title">{booking.title || "Untitled booking"}</span>
                  <span className="template-row-meta">{formatBookingDate(booking.date, booking.start, booking.end)}</span>
                  {equipmentLabel ? <span className="template-row-meta">{equipmentLabel}</span> : null}
                  {generalNote ? (
                    <span className="template-row-meta whitespace-pre-wrap rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px] text-[var(--ink)]">
                      Note: {generalNote}
                    </span>
                  ) : null}
                  {feedbackNote ? (
                    <span className="template-row-meta whitespace-pre-wrap rounded-md border border-[var(--accent)] bg-[var(--accent-light)] px-2 py-1 text-[11px] text-[var(--ink)]">
                      Feedback note: {feedbackNote}
                    </span>
                  ) : null}
                </button>
              );
            })
          )}
        </div>
      ) : null}
    </div>
  );

  return (
    <aside
      className={`sidebar workspace-sidebar-shell ${compact ? "sidebar-compact sidebar-toolbar-compact" : ""}`}
      ref={sidebarRef}
    >
      <div className="sidebar-header minimal">
        <div className="sidebar-heading">
          <h2>Booking</h2>
        </div>
      </div>

      <div className="sidebar-toolbar calendar-sidebar-toolbar">
        <label className="sidebar-search-input">
          <Search size={14} />
          <input
            type="search"
            placeholder={compact ? "Search..." : "Search bookings"}
            value={searchValue}
            onChange={(event) => setSearchValue(event.target.value)}
          />
        </label>
        <div
          className="sidebar-toolbar-actions"
          style={{ gridTemplateColumns: `repeat(${isAdmin ? 4 : 3}, minmax(0, 1fr))` }}
        >
          <button
            className="sidebar-toolbar-button"
            type="button"
            onClick={() => {
              window.dispatchEvent(new Event(EQUIPMENT_CALENDAR_OPEN_NEW_EVENT));
              onCloseMobileNav?.();
            }}
          >
            <Plus size={14} />
            {!compact ? <span className="sidebar-toolbar-label">New event</span> : null}
          </button>
          <button
            ref={filterButtonRef}
            className={`sidebar-toolbar-button${filterMenuOpen ? " active" : ""}${appliedFilterCount > 0 ? " has-badge" : ""}`}
            type="button"
            onClick={() => {
              setSortMenuOpen(false);
              setFilterMenuOpen((previous) => !previous);
            }}
          >
            <SlidersHorizontal size={14} />
            {!compact ? <span className="sidebar-toolbar-label">Filter</span> : null}
            {appliedFilterCount > 0 ? <span className="sidebar-toolbar-badge">{appliedFilterCount}</span> : null}
          </button>
          <button
            ref={sortButtonRef}
            className={`sidebar-toolbar-button${sortMenuOpen ? " active" : ""}`}
            type="button"
            onClick={() => {
              setFilterMenuOpen(false);
              setSortMenuOpen((previous) => !previous);
            }}
          >
            <ArrowUpDown size={14} />
            {!compact ? <span className="sidebar-toolbar-label">Sort</span> : null}
          </button>
          {isAdmin ? (
            <button
              className="sidebar-toolbar-button"
              type="button"
              onClick={() => {
                window.dispatchEvent(new Event(EQUIPMENT_CALENDAR_OPEN_ADMIN_EVENT));
                onCloseMobileNav?.();
              }}
            >
              <Shield size={14} />
              {!compact ? <span className="sidebar-toolbar-label">Admin</span> : null}
            </button>
          ) : null}
        </div>
      </div>

      {filterMenuOpen ? (
        <div
          className={`context-menu sidebar-control-menu sidebar-filter-menu ${SIDEBAR_MENU_SURFACE_CLASS}`}
          style={
            filterMenuPosition
              ? { left: filterMenuPosition.left, top: filterMenuPosition.top }
              : { left: sidebarBounds?.left ?? 0, top: sidebarBounds?.top ?? 0 }
          }
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
            <span>Filters</span>
            <strong>{appliedFilterCount > 0 ? `${appliedFilterCount} active` : "All bookings"}</strong>
          </div>
          <div className="sidebar-control-section gap-2">
            <div className="sidebar-control-section-header">
              <span>Status</span>
              {filters.status !== "all" ? (
                <button
                  type="button"
                  className={SIDEBAR_MENU_CLEAR_BUTTON_CLASS}
                  onClick={() => setFilters((current) => ({ ...current, status: "all" }))}
                >
                  Clear
                </button>
              ) : null}
            </div>
            <div className="sidebar-option-list gap-2">
              {[
                { value: "all", label: "All bookings" },
                { value: "current", label: "Current" },
                { value: "upcoming", label: "Upcoming" },
                { value: "past", label: "Past" }
              ].map((option) => (
                <button
                  key={`booking-filter-status-${option.value}`}
                  type="button"
                  className={`${SIDEBAR_MENU_ITEM_CLASS}${filters.status === option.value ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                  onClick={() => setFilters((current) => ({ ...current, status: option.value as BookingFilterState["status"] }))}
                >
                  <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                    <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                      <CalendarDays size={12} />
                    </span>
                    <span className="sidebar-option-title">{option.label}</span>
                  </span>
                  {filters.status === option.value ? <Check size={14} /> : null}
                </button>
              ))}
            </div>
          </div>
          <div className="sidebar-control-section gap-2">
            <div className="sidebar-control-section-header">
              <span>Equipment</span>
              {filters.equipmentId ? (
                <button
                  type="button"
                  className={SIDEBAR_MENU_CLEAR_BUTTON_CLASS}
                  onClick={() => setFilters((current) => ({ ...current, equipmentId: "" }))}
                >
                  Clear
                </button>
              ) : null}
            </div>
            <div className="sidebar-option-list gap-2">
              <button
                type="button"
                className={`${SIDEBAR_MENU_ITEM_CLASS}${!filters.equipmentId ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                onClick={() => setFilters((current) => ({ ...current, equipmentId: "" }))}
              >
                <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                  <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                    <Shield size={12} />
                  </span>
                  <span className="sidebar-option-title">Any equipment</span>
                </span>
                {!filters.equipmentId ? <Check size={14} /> : null}
              </button>
              {store.equipment.map((item) => (
                <button
                  key={`booking-filter-equipment-${item.id}`}
                  type="button"
                  className={`${SIDEBAR_MENU_ITEM_CLASS}${filters.equipmentId === item.id ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                  onClick={() => setFilters((current) => ({ ...current, equipmentId: item.id }))}
                >
                  <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-x-2 !gap-y-0.5">
                    <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                      <Shield size={12} />
                    </span>
                    <span className="sidebar-option-title">{item.name}</span>
                    <span />
                    <span className="sidebar-option-meta">{item.location}</span>
                  </span>
                  {filters.equipmentId === item.id ? <Check size={14} /> : null}
                </button>
              ))}
            </div>
          </div>
          <div className="sidebar-control-footer">
            <button
              type="button"
              className={`${SIDEBAR_MENU_CLEAR_BUTTON_CLASS} !px-3`}
              disabled={appliedFilterCount === 0}
              onClick={() => setFilters({ status: "all", equipmentId: "" })}
            >
              Clear all filters
            </button>
          </div>
        </div>
      ) : null}

      {sortMenuOpen ? (
        <div
          className={`context-menu sidebar-control-menu sidebar-sort-menu ${SIDEBAR_MENU_SURFACE_CLASS}`}
          style={
            sortMenuPosition
              ? { left: sortMenuPosition.left, top: sortMenuPosition.top }
              : { left: sidebarBounds?.left ?? 0, top: sidebarBounds?.top ?? 0 }
          }
          onClick={(event) => event.stopPropagation()}
        >
          <div className={`context-menu-header ${SIDEBAR_MENU_HEADER_CLASS}`}>
            <span>Sort</span>
            <strong>{selectedSortLabel}</strong>
          </div>
          <div className="sidebar-option-list !max-h-none !overflow-visible">
            {SORT_OPTIONS.map((option) => (
              <button
                key={`booking-sort-${option.value}`}
                type="button"
                className={`${SIDEBAR_MENU_ITEM_CLASS}${sortValue === option.value ? ` ${SIDEBAR_MENU_ITEM_ACTIVE_CLASS}` : ""}`}
                onClick={() => {
                  setSortValue(option.value);
                  setSortMenuOpen(false);
                }}
              >
                <span className="sidebar-option-copy !grid-cols-[18px_minmax(0,1fr)] !items-center !gap-2">
                  <span className="sidebar-menu-icon-chip flex h-[18px] w-[18px] items-center justify-center rounded-md">
                    <ArrowUpDown size={12} />
                  </span>
                  <span className="sidebar-option-title">{option.label}</span>
                </span>
                {sortValue === option.value ? <Check size={14} /> : null}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="workspace-sidebar-content">
        <div className="sidebar-list tree">
          {statusMessage ? <div className="calendar-sidebar-empty">{statusMessage}</div> : null}
          {!statusMessage ? (
            <>
              {renderSection("current", "Current", currentBookings, "No current bookings.", <CalendarDays size={12} />)}
              {renderSection("upcoming", "Upcoming", upcomingBookings, "No upcoming bookings.", <CalendarDays size={12} />)}
              {renderSection("past", "Past", pastBookings, "No past bookings.", <History size={12} />)}
            </>
          ) : null}
        </div>
      </div>
      <WorkspaceSidebarChatAction compact={compact} onOpen={onOpenChat} />
    </aside>
  );
}
