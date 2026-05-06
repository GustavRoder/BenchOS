import { useCallback, useMemo, type CSSProperties, type Dispatch, type PointerEvent as ReactPointerEvent, type SetStateAction } from "react";

import type { DashboardView } from "../components/DashboardNav";
import {
  clampNumber,
  DEFAULT_CONTEXT_SIDEBAR_WIDTH,
  MAX_CONTEXT_SIDEBAR_WIDTH,
  MIN_CONTEXT_SIDEBAR_WIDTH,
  type NavPosition
} from "../features/app-shell/appShellPreferences";
import { getBottomContextLayoutClass } from "../features/app-shell/appShellLayout";

type UseAppShellLayoutOptions = {
  view: DashboardView;
  navPosition: NavPosition;
  sidebarCompact: boolean;
  contextSidebarWidth: number;
  setContextSidebarWidth: Dispatch<SetStateAction<number>>;
};

export type AppShellLayoutController = {
  showContextSidebarInNav: boolean;
  showBottomContextSidebar: boolean;
  isResizableContextNav: boolean;
  notebookNavHint: string;
  bottomContextLayoutClass: string;
  layoutNavStyle: CSSProperties | undefined;
  layoutStyle: CSSProperties;
  handleResizeContextNav: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  handleResizeBottomContextSidebar: (event: ReactPointerEvent<HTMLButtonElement>) => void;
  handleResetContextNavWidth: () => void;
  handleResetBottomContextWidth: () => void;
};

export function useAppShellLayout(options: UseAppShellLayoutOptions): AppShellLayoutController {
  const { view, navPosition, sidebarCompact, contextSidebarWidth, setContextSidebarWidth } = options;

  const showContextSidebarInNav =
    navPosition !== "bottom" &&
    (view === "notebook" ||
      view === "calendar" ||
      view === "equipment-calendar" ||
      view === "templates" ||
      view === "universe" ||
      view === "cryo" ||
      view === "storage");
  const showBottomContextSidebar =
    navPosition === "bottom" &&
    (view === "notebook" ||
      view === "calendar" ||
      view === "equipment-calendar" ||
      view === "templates" ||
      view === "universe" ||
      view === "cryo" ||
      view === "storage");
  const isResizableContextNav = showContextSidebarInNav;
  const notebookNavHint = navPosition === "bottom" ? "navigation panel below" : "left navigation";
  const bottomContextLayoutClass = getBottomContextLayoutClass(showBottomContextSidebar, sidebarCompact);
  const navRailWidth = 52;
  const navColumnGap = 0;
  const navLayoutWidth = navRailWidth + navColumnGap + contextSidebarWidth;

  const layoutNavStyle = useMemo(() => {
    if (!isResizableContextNav) return undefined;
    return {
      width: `${navLayoutWidth}px`,
      ["--layout-nav-rail-width" as string]: `${navRailWidth}px`,
      ["--layout-nav-gap" as string]: `${navColumnGap}px`
    } as CSSProperties;
  }, [isResizableContextNav, navColumnGap, navLayoutWidth, navRailWidth]);

  const layoutStyle = useMemo(() => {
    if (showBottomContextSidebar) {
      return {
        ["--bottom-context-width" as string]: `${contextSidebarWidth}px`,
        ["--layout-nav-width" as string]: `${navLayoutWidth}px`
      } as CSSProperties;
    }
    return {
      ["--layout-nav-width" as string]: `${navLayoutWidth}px`
    } as CSSProperties;
  }, [contextSidebarWidth, navLayoutWidth, showBottomContextSidebar]);

  const beginResizeContextSidebar = useCallback(
    (startX: number, directionMultiplier: 1 | -1, reservedWidth: number) => {
      const startWidth = contextSidebarWidth;
      const maxAllowed = clampNumber(
        window.innerWidth - reservedWidth - 72,
        MIN_CONTEXT_SIDEBAR_WIDTH,
        MAX_CONTEXT_SIDEBAR_WIDTH
      );
      const prevUserSelect = document.body.style.userSelect;
      const prevCursor = document.body.style.cursor;
      document.body.style.userSelect = "none";
      document.body.style.cursor = "col-resize";

      const onPointerMove = (moveEvent: PointerEvent) => {
        const deltaX = (moveEvent.clientX - startX) * directionMultiplier;
        setContextSidebarWidth(clampNumber(startWidth + deltaX, MIN_CONTEXT_SIDEBAR_WIDTH, maxAllowed));
      };

      const onPointerUp = () => {
        document.body.style.userSelect = prevUserSelect;
        document.body.style.cursor = prevCursor;
        window.removeEventListener("pointermove", onPointerMove);
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", onPointerUp, { once: true });
    },
    [contextSidebarWidth, setContextSidebarWidth]
  );

  const handleResizeContextNav = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      const directionMultiplier: 1 | -1 = navPosition === "right" ? -1 : 1;
      beginResizeContextSidebar(event.clientX, directionMultiplier, navRailWidth);
    },
    [beginResizeContextSidebar, navPosition, navRailWidth]
  );

  const handleResizeBottomContextSidebar = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      if (event.button !== 0) return;
      event.preventDefault();
      beginResizeContextSidebar(event.clientX, 1, 0);
    },
    [beginResizeContextSidebar]
  );

  const handleResetContextNavWidth = useCallback(() => {
    const maxAllowed = clampNumber(
      window.innerWidth - navRailWidth - 72,
      MIN_CONTEXT_SIDEBAR_WIDTH,
      MAX_CONTEXT_SIDEBAR_WIDTH
    );
    setContextSidebarWidth(clampNumber(DEFAULT_CONTEXT_SIDEBAR_WIDTH, MIN_CONTEXT_SIDEBAR_WIDTH, maxAllowed));
  }, [navRailWidth, setContextSidebarWidth]);

  const handleResetBottomContextWidth = useCallback(() => {
    const maxAllowed = clampNumber(window.innerWidth - 72, MIN_CONTEXT_SIDEBAR_WIDTH, MAX_CONTEXT_SIDEBAR_WIDTH);
    setContextSidebarWidth(clampNumber(DEFAULT_CONTEXT_SIDEBAR_WIDTH, MIN_CONTEXT_SIDEBAR_WIDTH, maxAllowed));
  }, [setContextSidebarWidth]);

  return {
    showContextSidebarInNav,
    showBottomContextSidebar,
    isResizableContextNav,
    notebookNavHint,
    bottomContextLayoutClass,
    layoutNavStyle,
    layoutStyle,
    handleResizeContextNav,
    handleResizeBottomContextSidebar,
    handleResetContextNavWidth,
    handleResetBottomContextWidth
  };
}
