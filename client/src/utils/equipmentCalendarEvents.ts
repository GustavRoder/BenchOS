export const EQUIPMENT_CALENDAR_STORE_CHANGED_EVENT = "equipment-calendar:store-changed";
export const EQUIPMENT_CALENDAR_OPEN_NEW_EVENT = "equipment-calendar:open-new";
export const EQUIPMENT_CALENDAR_OPEN_ADMIN_EVENT = "equipment-calendar:open-admin";
export const EQUIPMENT_CALENDAR_OPEN_BOOKING_EVENT = "equipment-calendar:open-booking";

export type EquipmentCalendarOpenBookingDetail = {
  bookingId: string;
  equipmentId: string;
  date: string;
};
