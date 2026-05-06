import { useCallback, useEffect, useMemo, useState, type Dispatch, type SetStateAction } from "react";

import type { DashboardView } from "../components/DashboardNav";
import {
  DEFAULT_NAV_ORDER,
  getAppShellStorageKeys,
  parseStoredContextSidebarWidth,
  parseStoredDateFormat,
  parseStoredDashboardView,
  parseStoredNotebookDividerVariant,
  parseStoredNavOrder,
  parseStoredNavPosition,
  type DateFormatPreference,
  type NotebookDividerVariant,
  type NavPosition
} from "../features/app-shell/appShellPreferences";

type AppShellPreferences = {
  view: DashboardView;
  setView: Dispatch<SetStateAction<DashboardView>>;
  sidebarCompact: boolean;
  setSidebarCompact: Dispatch<SetStateAction<boolean>>;
  navPosition: NavPosition;
  setNavPosition: Dispatch<SetStateAction<NavPosition>>;
  contextSidebarWidth: number;
  setContextSidebarWidth: Dispatch<SetStateAction<number>>;
  dateFormat: DateFormatPreference;
  setDateFormat: Dispatch<SetStateAction<DateFormatPreference>>;
  notebookDividerDefault: NotebookDividerVariant;
  setNotebookDividerDefault: Dispatch<SetStateAction<NotebookDividerVariant>>;
  navOrder: DashboardView[];
  handleUpdateNavOrder: (nextOrder: DashboardView[]) => void;
};

export function useAppShellPreferences(userId: number | null | undefined): AppShellPreferences {
  const [view, setView] = useState<DashboardView>(() => {
    const hash = parseStoredDashboardView(window.location.hash.replace(/^#\/?/, "").trim());
    if (hash) return hash;
    const saved = parseStoredDashboardView(localStorage.getItem("labbook.activeView"));
    if (saved) return saved;
    return "home";
  });
  const [sidebarCompact, setSidebarCompact] = useState(() => {
    const saved = localStorage.getItem("labbook.sidebarCompact");
    if (saved === null) return true;
    return saved === "true";
  });
  const [navPosition, setNavPosition] = useState<NavPosition>(() =>
    parseStoredNavPosition(localStorage.getItem("labbook.navPosition"))
  );
  const [contextSidebarWidth, setContextSidebarWidth] = useState<number>(() =>
    parseStoredContextSidebarWidth(localStorage.getItem("labbook.contextSidebarWidth"))
  );
  const [dateFormat, setDateFormat] = useState<DateFormatPreference>(() =>
    parseStoredDateFormat(localStorage.getItem("labbook.dateFormat"))
  );
  const [notebookDividerDefault, setNotebookDividerDefault] = useState<NotebookDividerVariant>(() =>
    parseStoredNotebookDividerVariant(localStorage.getItem("labbook.notebookDividerDefault"))
  );
  const [notebookDividerDefaultHydratedKey, setNotebookDividerDefaultHydratedKey] = useState<string | null>(null);
  const [navOrder, setNavOrder] = useState<DashboardView[]>(() => DEFAULT_NAV_ORDER);
  const storageKeys = useMemo(() => getAppShellStorageKeys(userId), [userId]);

  useEffect(() => {
    localStorage.setItem("labbook.activeView", view);
    window.history.replaceState(null, "", `#${view}`);
  }, [view]);

  useEffect(() => {
    localStorage.setItem("labbook.sidebarCompact", String(sidebarCompact));
  }, [sidebarCompact]);

  useEffect(() => {
    const stored = localStorage.getItem(storageKeys.navOrder);
    setNavOrder(parseStoredNavOrder(stored, DEFAULT_NAV_ORDER));
  }, [storageKeys.navOrder]);

  useEffect(() => {
    localStorage.setItem(storageKeys.navOrder, JSON.stringify(navOrder));
  }, [navOrder, storageKeys.navOrder]);

  useEffect(() => {
    const scoped = localStorage.getItem(storageKeys.navPosition);
    const legacy = localStorage.getItem("labbook.navPosition");
    setNavPosition(parseStoredNavPosition(scoped ?? legacy));
  }, [storageKeys.navPosition]);

  useEffect(() => {
    localStorage.setItem(storageKeys.navPosition, navPosition);
  }, [navPosition, storageKeys.navPosition]);

  useEffect(() => {
    const scoped = localStorage.getItem(storageKeys.contextSidebarWidth);
    const legacy = localStorage.getItem("labbook.contextSidebarWidth");
    setContextSidebarWidth(parseStoredContextSidebarWidth(scoped ?? legacy));
  }, [storageKeys.contextSidebarWidth]);

  useEffect(() => {
    localStorage.setItem(storageKeys.contextSidebarWidth, String(contextSidebarWidth));
  }, [contextSidebarWidth, storageKeys.contextSidebarWidth]);

  useEffect(() => {
    const scoped = localStorage.getItem(storageKeys.dateFormat);
    const legacy = localStorage.getItem("labbook.dateFormat");
    setDateFormat(parseStoredDateFormat(scoped ?? legacy));
  }, [storageKeys.dateFormat]);

  useEffect(() => {
    localStorage.setItem(storageKeys.dateFormat, dateFormat);
  }, [dateFormat, storageKeys.dateFormat]);

  useEffect(() => {
    const scoped = localStorage.getItem(storageKeys.notebookDividerDefault);
    const legacy = localStorage.getItem("labbook.notebookDividerDefault");
    setNotebookDividerDefault(parseStoredNotebookDividerVariant(scoped ?? legacy));
    setNotebookDividerDefaultHydratedKey(storageKeys.notebookDividerDefault);
  }, [storageKeys.notebookDividerDefault]);

  useEffect(() => {
    if (notebookDividerDefaultHydratedKey !== storageKeys.notebookDividerDefault) return;
    localStorage.setItem(storageKeys.notebookDividerDefault, notebookDividerDefault);
  }, [notebookDividerDefault, notebookDividerDefaultHydratedKey, storageKeys.notebookDividerDefault]);

  const handleUpdateNavOrder = useCallback((nextOrder: DashboardView[]) => {
    setNavOrder(parseStoredNavOrder(JSON.stringify(nextOrder), DEFAULT_NAV_ORDER));
  }, []);

  return {
    view,
    setView,
    sidebarCompact,
    setSidebarCompact,
    navPosition,
    setNavPosition,
    contextSidebarWidth,
    setContextSidebarWidth,
    dateFormat,
    setDateFormat,
    notebookDividerDefault,
    setNotebookDividerDefault,
    navOrder,
    handleUpdateNavOrder
  };
}
