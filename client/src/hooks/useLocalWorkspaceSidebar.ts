import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent
} from "react";

import { clampNumber } from "../features/app-shell/appShellPreferences";

type UseLocalWorkspaceSidebarOptions = {
  storageKey: string;
  defaultWidth: number;
  minWidth: number;
  maxWidth: number;
};

function readStoredNumber(key: string, fallback: number, min: number, max: number) {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(key);
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed)) return fallback;
  return clampNumber(parsed, min, max);
}

function readStoredBoolean(key: string) {
  if (typeof window === "undefined") return false;
  return window.localStorage.getItem(key) === "true";
}

export function useLocalWorkspaceSidebar(options: UseLocalWorkspaceSidebarOptions) {
  const { storageKey, defaultWidth, minWidth, maxWidth } = options;
  const widthStorageKey = `${storageKey}:width`;
  const collapsedStorageKey = `${storageKey}:collapsed`;
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readStoredNumber(widthStorageKey, defaultWidth, minWidth, maxWidth)
  );
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => readStoredBoolean(collapsedStorageKey));

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(widthStorageKey, String(sidebarWidth));
  }, [sidebarWidth, widthStorageKey]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(collapsedStorageKey, String(sidebarCollapsed));
  }, [collapsedStorageKey, sidebarCollapsed]);

  const handleResizePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0 || sidebarCollapsed) return;
      event.preventDefault();

      const startX = event.clientX;
      const startWidth = sidebarWidth;
      const maxAllowed = clampNumber(window.innerWidth - 280, minWidth, maxWidth);
      const previousUserSelect = document.body.style.userSelect;
      const previousCursor = document.body.style.cursor;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";

      const handlePointerMove = (moveEvent: PointerEvent) => {
        const deltaX = moveEvent.clientX - startX;
        setSidebarWidth(clampNumber(startWidth + deltaX, minWidth, maxAllowed));
      };

      const handlePointerUp = () => {
        document.body.style.userSelect = previousUserSelect;
        document.body.style.cursor = previousCursor;
        window.removeEventListener("pointermove", handlePointerMove);
        window.removeEventListener("pointercancel", handlePointerUp);
      };

      window.addEventListener("pointermove", handlePointerMove);
      window.addEventListener("pointerup", handlePointerUp, { once: true });
      window.addEventListener("pointercancel", handlePointerUp, { once: true });
    },
    [maxWidth, minWidth, sidebarCollapsed, sidebarWidth]
  );

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((previous) => !previous);
  }, []);

  const resetSidebarWidth = useCallback(() => {
    const maxAllowed = clampNumber(window.innerWidth - 280, minWidth, maxWidth);
    setSidebarWidth(clampNumber(defaultWidth, minWidth, maxAllowed));
  }, [defaultWidth, maxWidth, minWidth]);

  const layoutStyle = useMemo(
    () =>
      ({
        ["--local-sidebar-width" as string]: `${sidebarWidth}px`
      }) as CSSProperties,
    [sidebarWidth]
  );

  const resizerTitle = sidebarCollapsed
    ? "Double-click to expand sidebar"
    : "Drag to resize sidebar. Double-click to collapse.";

  return {
    sidebarCollapsed,
    sidebarWidth,
    layoutStyle,
    resizerTitle,
    handleResizePointerDown,
    resetSidebarWidth,
    toggleSidebarCollapsed
  };
}
