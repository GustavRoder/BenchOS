import {
  BookOpen,
  Database,
  Dna,
  Calendar,
  CalendarClock,
  Archive,
  CircleHelp,
  KeyRound,
  Mail,
  Globe,
  MessageCircle,
  PenTool,
  Snowflake,
  LogOut,
  Settings,
  Wrench
} from "lucide-react";
import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import LabbookLogo from "./LabbookLogo";

export type DashboardView =
  | "home"
  | "notebook"
  | "sequence"
  | "registry"
  | "storage"
  | "cryo"
  | "templates"
  | "calendar"
  | "equipment-calendar"
  | "universe"
  | "tools"
  | "chat"
  | "skills"
  | "help"
  | "settings";

export const DASHBOARD_LINKS: { label: string; id: DashboardView; Icon: typeof BookOpen }[] = [
  { label: "Notebook", id: "notebook", Icon: BookOpen },
  { label: "Sequence", id: "sequence", Icon: Dna },
  { label: "Registry", id: "registry", Icon: Database },
  { label: "Storage", id: "storage", Icon: Archive },
  { label: "Cryo Tracker", id: "cryo", Icon: Snowflake },
  { label: "Lab Calendar", id: "calendar", Icon: Calendar },
  { label: "Equipment Calendar", id: "equipment-calendar", Icon: CalendarClock },
  { label: "Universe", id: "universe", Icon: Globe },
  { label: "Tools", id: "tools", Icon: Wrench },
  { label: "Chat", id: "chat", Icon: MessageCircle },
  { label: "Skills", id: "skills", Icon: PenTool },
  { label: "Settings", id: "settings", Icon: Settings }
];

const PRIMARY_IDS: DashboardView[] = ["notebook", "sequence", "registry", "storage", "cryo", "calendar", "equipment-calendar", "universe"];
const SECONDARY_IDS: DashboardView[] = ["tools", "chat", "skills"];

type DashboardNavProps = {
  activeView: DashboardView;
  onSelect: (view: DashboardView) => void;
  navOrder: DashboardView[];
  onUpdateNavOrder: (nextOrder: DashboardView[]) => void;
  onLogout: () => void;
  signedInFirstName: string;
  currentUserName: string;
  currentUserEmail: string;
  onOpenHelp: () => void;
  onOpenFeedback: () => void;
  onOpenChangePassword: () => void;
};

function BenchlingBrandIcon({ onClick }: { onClick: () => void }) {
  return (
    <button
      className="benchling-brand"
      type="button"
      title="Home"
      aria-label="Home"
      onClick={onClick}
    >
      <LabbookLogo size={32} />
    </button>
  );
}

function BenchlingAvatar({ initials }: { initials: string }) {
  return (
    <div className="benchling-avatar" title="Profile">
      {initials.slice(0, 2).toUpperCase()}
    </div>
  );
}

export default function DashboardNav({
  activeView,
  onSelect,
  navOrder,
  onUpdateNavOrder,
  onLogout,
  signedInFirstName,
  currentUserName,
  currentUserEmail,
  onOpenHelp,
  onOpenFeedback,
  onOpenChangePassword
}: DashboardNavProps) {
  const iconSize = 18;
  const iconStrokeWidth = 1.8;
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);
  const accountMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const [accountMenuStyle, setAccountMenuStyle] = useState<CSSProperties | undefined>(undefined);

  const visibleLinks = useMemo(() => DASHBOARD_LINKS, []);
  const linkMap = new Map(visibleLinks.map((link) => [link.id, link]));
  const orderedLinkIds = useMemo(() => {
    const seen = new Set<DashboardView>();
    const next: DashboardView[] = [];
    navOrder.forEach((id) => {
      if (id !== "settings" && linkMap.has(id) && !seen.has(id)) {
        seen.add(id);
        next.push(id);
      }
    });
    visibleLinks.forEach((link) => {
      if (link.id !== "settings" && !seen.has(link.id)) {
        seen.add(link.id);
        next.push(link.id);
      }
    });
    return next;
  }, [linkMap, navOrder, visibleLinks]);
  const primaryLinks = orderedLinkIds
    .filter((id) => PRIMARY_IDS.includes(id))
    .map((id) => linkMap.get(id))
    .filter(Boolean) as typeof DASHBOARD_LINKS;
  const secondaryLinks = orderedLinkIds
    .filter((id) => SECONDARY_IDS.includes(id))
    .map((id) => linkMap.get(id))
    .filter(Boolean) as typeof DASHBOARD_LINKS;

  const initials = signedInFirstName
    ? signedInFirstName.split(" ").map((w) => w[0]).join("").slice(0, 2)
    : "?";

  useEffect(() => {
    if (!accountMenuOpen) return;
    const updateMenuPosition = () => {
      const anchor = accountMenuButtonRef.current;
      if (!anchor || typeof window === "undefined") return;
      const rect = anchor.getBoundingClientRect();
      const menuWidth = 220;
      const viewportPadding = 12;
      const left = Math.min(
        window.innerWidth - menuWidth - viewportPadding,
        rect.right + viewportPadding
      );
      const bottom = Math.max(viewportPadding, window.innerHeight - rect.bottom);
      setAccountMenuStyle({
        left: `${Math.max(viewportPadding, left)}px`,
        bottom: `${bottom}px`
      });
    };

    updateMenuPosition();
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (accountMenuRef.current?.contains(target)) return;
      setAccountMenuOpen(false);
    };
    const handleViewportChange = () => updateMenuPosition();
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("resize", handleViewportChange);
    window.addEventListener("scroll", handleViewportChange, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("resize", handleViewportChange);
      window.removeEventListener("scroll", handleViewportChange, true);
    };
  }, [accountMenuOpen]);

  const moveNavItem = (sourceId: DashboardView, targetId: DashboardView) => {
    if (sourceId === targetId || sourceId === "settings" || targetId === "settings") return;
    const next = orderedLinkIds.filter((id) => id !== sourceId);
    const targetIndex = next.indexOf(targetId);
    if (targetIndex === -1) return;
    next.splice(targetIndex, 0, sourceId);
    onUpdateNavOrder(next);
  };

  const renderNavIcon = (link: (typeof DASHBOARD_LINKS)[number]) => (
    <button
      key={link.id}
      className={`benchling-nav-icon${link.id === activeView ? " active" : ""}`}
      onClick={() => onSelect(link.id)}
      title={link.label}
      aria-label={link.label}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", link.id);
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }}
      onDrop={(event) => {
        event.preventDefault();
        const sourceId = event.dataTransfer.getData("text/plain") as DashboardView;
        if (!sourceId) return;
        moveNavItem(sourceId, link.id);
      }}
    >
      <link.Icon size={iconSize} strokeWidth={iconStrokeWidth} />
    </button>
  );

  return (
    <nav className="dashboard-nav benchling-nav">
      <BenchlingBrandIcon onClick={() => onSelect("home")} />

      <div className="benchling-nav-links">
        {primaryLinks.map(renderNavIcon)}
        {primaryLinks.length > 0 && secondaryLinks.length > 0 ? <div className="benchling-nav-divider" /> : null}
        {secondaryLinks.map(renderNavIcon)}
      </div>

      <div className="benchling-nav-bottom">
        <div className="benchling-nav-divider" />
        <button
          className={`benchling-nav-icon${activeView === "settings" ? " active" : ""}`}
          onClick={() => onSelect("settings")}
          title="Settings"
          aria-label="Settings"
        >
          <Settings size={iconSize} strokeWidth={iconStrokeWidth} />
        </button>
        <div className="benchling-account-menu-anchor" ref={accountMenuRef}>
          <button
            ref={accountMenuButtonRef}
            className={`benchling-avatar-button${accountMenuOpen ? " active" : ""}`}
            type="button"
            title={currentUserName ? `${currentUserName} account menu` : "Account menu"}
            aria-label="Account menu"
            aria-expanded={accountMenuOpen}
            onClick={() => setAccountMenuOpen((current) => !current)}
          >
            <BenchlingAvatar initials={initials} />
          </button>
          {accountMenuOpen ? (
            <div className="benchling-account-menu" style={accountMenuStyle}>
              <div className="benchling-account-menu-header">
                <strong>{currentUserName || "Current user"}</strong>
                <span>{currentUserEmail}</span>
              </div>
              <button
                className="benchling-account-menu-item"
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenChangePassword();
                }}
              >
                <KeyRound size={14} />
                <span>Change password</span>
              </button>
              <button
                className="benchling-account-menu-item"
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenHelp();
                }}
              >
                <CircleHelp size={14} />
                <span>Help</span>
              </button>
              <button
                className="benchling-account-menu-item"
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onOpenFeedback();
                }}
              >
                <Mail size={14} />
                <span>Feedback</span>
              </button>
              <button
                className="benchling-account-menu-item danger"
                type="button"
                onClick={() => {
                  setAccountMenuOpen(false);
                  onLogout();
                }}
              >
                <LogOut size={14} />
                <span>Sign out</span>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </nav>
  );
}
