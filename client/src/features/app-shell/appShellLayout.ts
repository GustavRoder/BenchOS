import type { DashboardView } from "../../components/DashboardNav";

export function getViewLabel(view: DashboardView): string {
  if (view === "notebook") return "Notebook";
  if (view === "sequence") return "Sequence";
  if (view === "registry") return "Registry";
  if (view === "storage") return "Storage";
  if (view === "cryo") return "Cryo Tracker";
  if (view === "templates") return "Templates";
  if (view === "calendar") return "Lab Calendar";
  if (view === "equipment-calendar") return "Equipment Calendar";
  if (view === "universe") return "Universe";
  if (view === "tools") return "Tools";
  if (view === "chat") return "Chat";
  if (view === "skills") return "Skills";
  if (view === "help") return "Help";
  return "Settings";
}

export function getNewButtonTitle(view: DashboardView): string {
  if (view === "registry") return "New registry entry";
  if (view === "sequence") return "New sequence";
  if (view === "templates") return "New protocol";
  return "New entry";
}

export function getBottomContextLayoutClass(showBottomContextSidebar: boolean, sidebarCompact: boolean): string {
  if (!showBottomContextSidebar) return "";
  return `with-context-sidebar ${sidebarCompact ? "context-compact" : "context-expanded"}`;
}
