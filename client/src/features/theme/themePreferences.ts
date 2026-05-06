export type ThemeDefinition = {
  id: string;
  name: string;
  description: string;
  swatches: string[];
};

export type CustomField = {
  id: string;
  key: string;
  label: string;
};

export const THEMES: ThemeDefinition[] = [
  { id: "plain", name: "Plain Light", description: "Neutral light", swatches: ["#f4f5f7", "#ffffff", "#2563eb", "#dbeafe"] },
  { id: "linen", name: "Linen", description: "Warm light", swatches: ["#f5efe6", "#fffaf4", "#8f4c2d", "#f1dfcf"] },
  { id: "graphite", name: "Graphite", description: "Dark slate", swatches: ["#0d1117", "#161b22", "#7dd3fc", "#1d3342"] },
  { id: "spruce", name: "Spruce", description: "Soft evergreen", swatches: ["#edf4ef", "#fbfdfb", "#2f6e54", "#dceee3"] },
  { id: "ember", name: "Ember", description: "Warm terracotta", swatches: ["#fff3eb", "#fffaf6", "#c55a11", "#f7dfcf"] },
  { id: "tide", name: "Tide", description: "Cool coastal blue", swatches: ["#edf5fb", "#fbfdff", "#0f5f8c", "#d9e9f4"] },
  { id: "custom", name: "Custom", description: "Your colors", swatches: ["#f5f1ea", "#ffffff", "#1b4d5f", "#e9f0f3"] },
];

export const CUSTOM_FIELDS: CustomField[] = [
  { id: "customBg", key: "bg", label: "Background color" },
  { id: "customBgMid", key: "bg-mid", label: "Background gradient (mid)" },
  { id: "customBgAlt", key: "bg-alt", label: "Background gradient (alt)" },
  { id: "customCard", key: "card", label: "Card surfaces" },
  { id: "customText", key: "text", label: "Primary text" },
  { id: "customMuted", key: "muted", label: "Muted text" },
  { id: "customAccent", key: "accent", label: "Primary buttons" },
  { id: "customAccentLight", key: "accent-light", label: "Light accent" },
  { id: "customBorder", key: "border", label: "Borders" },
  { id: "customChipBg", key: "chip-bg", label: "Chips background" },
  { id: "customChipText", key: "chip-text", label: "Chips text" },
  { id: "customCellBg", key: "cell-bg", label: "Calendar cells" },
  { id: "customTimelineHeader", key: "timeline-header", label: "Timeline header" },
  { id: "customToday", key: "today", label: "Today highlight" }
];

export const DEFAULT_CUSTOM_THEME: Record<string, string> = {
  bg: "#f5f1ea",
  "bg-mid": "#f7f4ee",
  "bg-alt": "#f1e7db",
  card: "#ffffff",
  text: "#1f1d1b",
  muted: "#6b645b",
  accent: "#1b4d5f",
  "accent-light": "#e1f0f5",
  border: "#e4dfd6",
  "chip-bg": "#e9f0f3",
  "chip-text": "#1b3b44",
  "cell-bg": "#fbfaf8",
  "timeline-header": "#f6f2eb",
  today: "#fff2cc"
};

export const DEFAULT_THEME_ID = "plain";

export const LEGACY_THEME_STORAGE_KEYS = {
  theme: "labbook.theme",
  customTheme: "labbook.customTheme"
} as const;

function parseHexColor(value: string) {
  const normalized = value.trim();
  const hex = normalized.startsWith("#") ? normalized.slice(1) : normalized;
  if (!/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(hex)) return null;
  const expanded = hex.length === 3 ? hex.split("").map((part) => `${part}${part}`).join("") : hex;
  const red = Number.parseInt(expanded.slice(0, 2), 16);
  const green = Number.parseInt(expanded.slice(2, 4), 16);
  const blue = Number.parseInt(expanded.slice(4, 6), 16);
  return { red, green, blue };
}

function toHexChannel(value: number) {
  return Math.max(0, Math.min(255, Math.round(value))).toString(16).padStart(2, "0");
}

function mixColors(base: string, overlay: string, overlayWeight: number) {
  const baseRgb = parseHexColor(base);
  const overlayRgb = parseHexColor(overlay);
  if (!baseRgb || !overlayRgb) {
    return overlayWeight >= 0.5 ? overlay : base;
  }
  const weight = Math.max(0, Math.min(1, overlayWeight));
  return `#${toHexChannel(baseRgb.red * (1 - weight) + overlayRgb.red * weight)}${toHexChannel(
    baseRgb.green * (1 - weight) + overlayRgb.green * weight
  )}${toHexChannel(baseRgb.blue * (1 - weight) + overlayRgb.blue * weight)}`;
}

export function isColorDark(value: string) {
  const rgb = parseHexColor(value);
  if (!rgb) return false;
  const channels = [rgb.red, rgb.green, rgb.blue].map((channel) => {
    const normalized = channel / 255;
    return normalized <= 0.03928
      ? normalized / 12.92
      : ((normalized + 0.055) / 1.055) ** 2.4;
  });
  const luminance = channels[0] * 0.2126 + channels[1] * 0.7152 + channels[2] * 0.0722;
  return luminance < 0.4;
}

function pickReadableText(background: string, darkText = "#0f1720", lightText = "#f6fbff") {
  return isColorDark(background) ? lightText : darkText;
}

const LEGACY_THEME_ID_MAP: Record<string, string> = {
  benchling: "plain",
  "github-light": "plain",
  blueprint: "tide",
  seafoam: "tide",
  sage: "spruce",
  copper: "ember",
  midnight: "graphite",
  carbon: "graphite",
  "github-dark": "graphite",
  "github-soft-dark": "graphite"
};

export function normalizeThemeId(themeId: string | null | undefined) {
  if (!themeId) return DEFAULT_THEME_ID;
  if (themeId === "custom") return "custom";
  return LEGACY_THEME_ID_MAP[themeId] ?? themeId;
}

function getThemeBase(themeId: string) {
  const normalizedThemeId = normalizeThemeId(themeId);
  const theme = THEMES.find((entry) => entry.id === normalizedThemeId) ?? THEMES.find((entry) => entry.id === DEFAULT_THEME_ID) ?? THEMES[0];
  const [bg, panel, accent, chipBg] = theme.swatches;
  const dark = normalizedThemeId === "graphite" || isColorDark(bg);

  if (normalizedThemeId === "plain") {
    return {
      bg,
      panel,
      accent,
      chipBg,
      dark,
      ink: "#111827",
      muted: "#667085",
      navRailBg: "#111827",
      navTreeBg: "#172033",
      navTreeText: "#d9e2f1"
    };
  }

  if (normalizedThemeId === "linen") {
    return {
      bg,
      panel,
      accent,
      chipBg,
      dark,
      ink: "#2f241d",
      muted: "#7b6a5d",
      navRailBg: "#49342c",
      navTreeBg: "#5b4337",
      navTreeText: "#f5ede6"
    };
  }

  if (normalizedThemeId === "graphite") {
    return {
      bg,
      panel,
      accent,
      chipBg,
      dark,
      ink: "#eef4fb",
      muted: "#99a7b8",
      navRailBg: "#06090d",
      navTreeBg: "#10161d",
      navTreeText: "#dce7f3"
    };
  }

  if (normalizedThemeId === "spruce") {
    return {
      bg,
      panel,
      accent,
      chipBg,
      dark,
      ink: "#17261e",
      muted: "#5b7064",
      navRailBg: "#163126",
      navTreeBg: "#1f3b30",
      navTreeText: "#e0f0e7"
    };
  }

  if (normalizedThemeId === "ember") {
    return {
      bg,
      panel,
      accent,
      chipBg,
      dark,
      ink: "#311d14",
      muted: "#826150",
      navRailBg: "#5a2f1d",
      navTreeBg: "#6a3924",
      navTreeText: "#fde9dd"
    };
  }

  if (normalizedThemeId === "tide") {
    return {
      bg,
      panel,
      accent,
      chipBg,
      dark,
      ink: "#152633",
      muted: "#60798b",
      navRailBg: "#123246",
      navTreeBg: "#1a465e",
      navTreeText: "#def0fa"
    };
  }

  return { bg, panel, accent, chipBg, dark };
}

function buildThemeTokens(input: {
  bg: string;
  panel: string;
  accent: string;
  chipBg: string;
  dark: boolean;
  ink?: string;
  muted?: string;
  navRailBg?: string;
  navTreeBg?: string;
  navTreeText?: string;
  navTreeActiveText?: string;
}) {
  const bg = input.bg;
  const panel = input.panel;
  const accent = input.accent;
  const chipBg = input.chipBg;
  const dark = input.dark;
  const ink = input.ink ?? (dark ? "#f3f7fb" : "#0f1720");
  const muted = input.muted ?? (dark ? mixColors(ink, bg, 0.5) : mixColors(ink, bg, 0.58));
  const border = dark ? mixColors(bg, "#ffffff", 0.16) : mixColors(bg, "#0f1720", 0.12);
  const bgMid = dark ? mixColors(bg, panel, 0.32) : mixColors(bg, panel, 0.62);
  const bgAlt = dark ? mixColors(bg, accent, 0.1) : mixColors(bg, accent, 0.06);
  const accentLight = dark ? mixColors(bg, accent, 0.2) : mixColors("#ffffff", accent, 0.14);
  const panelAlt = dark ? mixColors(panel, "#ffffff", 0.04) : mixColors(panel, bg, 0.28);
  const uiSubtle = dark ? mixColors(panel, "#ffffff", 0.05) : mixColors(panel, bg, 0.34);
  const uiHover = dark ? mixColors(uiSubtle, "#ffffff", 0.05) : mixColors(uiSubtle, "#0f1720", 0.03);
  const uiActiveBg = dark ? mixColors(bg, accent, 0.2) : mixColors("#ffffff", accent, 0.16);
  const navRailBg = input.navRailBg ?? (dark ? mixColors(bg, "#05070a", 0.38) : mixColors(accent, "#0f1720", 0.76));
  const navTreeBg = input.navTreeBg ?? (dark ? mixColors(bg, "#0b0f13", 0.28) : mixColors(navRailBg, "#ffffff", 0.08));
  const navTreeText = input.navTreeText ?? pickReadableText(navTreeBg, "#17212b", "#e5edf7");
  const navTreeMuted = dark ? mixColors(navTreeText, navTreeBg, 0.36) : mixColors(navTreeText, navTreeBg, 0.52);
  const navTreeActiveBg = dark ? mixColors(navTreeBg, accent, 0.2) : mixColors(navTreeBg, accent, 0.18);
  const navTreeActiveText =
    input.navTreeActiveText ??
    pickReadableText(
      navTreeActiveBg,
      mixColors("#0f1720", accent, 0.38),
      mixColors("#ffffff", accent, 0.18)
    );
  const chipText = pickReadableText(chipBg, "#0f1720", "#f6fbff");
  return {
    bg,
    "bg-mid": bgMid,
    "bg-alt": bgAlt,
    surface: bgMid,
    border,
    card: panel,
    panel,
    "panel-alt": panelAlt,
    text: ink,
    ink,
    muted,
    accent,
    "accent-light": accentLight,
    "chip-bg": chipBg,
    "chip-text": chipText,
    "cell-bg": dark ? mixColors(panel, "#ffffff", 0.03) : mixColors(panel, bg, 0.18),
    "timeline-header": dark ? mixColors(bg, "#ffffff", 0.06) : mixColors(bg, panel, 0.55),
    today: dark ? mixColors(accent, "#ffffff", 0.18) : mixColors("#ffffff", accent, 0.22),
    "btn-bg": panel,
    "btn-text": dark ? ink : muted,
    "btn-border": border,
    "btn-hover": uiHover,
    "btn-ghost-bg": "transparent",
    "btn-active-text": ink,
    "primary-text": pickReadableText(accent, "#0f1720", "#f6fbff"),
    "danger-bg": dark ? "#4b1720" : "#fef2f2",
    "danger-text": dark ? "#fecdd3" : "#991b1b",
    "danger-hover": dark ? "#5d1d29" : "#fee2e2",
    "topbar-bg": panel,
    "footer-bg": panel,
    "chrome-shadow-line": dark ? "rgba(255,255,255,0.08)" : "rgba(15,23,32,0.08)",
    "status-border": dark ? mixColors(accent, "#ffffff", 0.16) : mixColors(accent, "#ffffff", 0.45),
    "status-bg": dark ? mixColors(bg, accent, 0.14) : mixColors("#ffffff", accent, 0.08),
    "status-text": dark ? "#d7f5e8" : mixColors("#0f1720", accent, 0.42),
    "ui-subtle": uiSubtle,
    "ui-subtle-border": border,
    "ui-hover": uiHover,
    "ui-active-bg": uiActiveBg,
    "ui-active-border": mixColors(border, accent, 0.4),
    "ui-muted-strong": dark ? mixColors(ink, bg, 0.26) : mixColors(ink, bg, 0.22),
    "ui-muted-soft": dark ? mixColors(ink, bg, 0.46) : mixColors(ink, bg, 0.52),
    "panel-border": border,
    "panel-border-strong": border,
    "panel-bg": panelAlt,
    "nav-rail-bg": navRailBg,
    "nav-rail-border": dark ? mixColors(navRailBg, "#ffffff", 0.1) : mixColors(navRailBg, "#ffffff", 0.14),
    "nav-rail-text": dark ? mixColors(navTreeText, navRailBg, 0.36) : mixColors("#ffffff", navRailBg, 0.4),
    "nav-rail-hover": dark ? mixColors(navRailBg, "#ffffff", 0.08) : mixColors(navRailBg, "#ffffff", 0.12),
    "nav-rail-active": accent,
    "nav-rail-active-bg": dark ? mixColors(navRailBg, accent, 0.14) : mixColors(navRailBg, accent, 0.22),
    "nav-tree-bg": navTreeBg,
    "nav-tree-border": dark ? mixColors(navTreeBg, "#ffffff", 0.08) : mixColors(navTreeBg, "#ffffff", 0.12),
    "nav-tree-text": navTreeText,
    "nav-tree-muted": navTreeMuted,
    "nav-tree-active-text": navTreeActiveText,
    "nav-tree-input-bg": dark ? mixColors(navTreeBg, "#000000", 0.16) : mixColors(navTreeBg, "#000000", 0.08),
    "nav-tree-active-bg": navTreeActiveBg,
    "details-panel-bg": dark ? mixColors(panel, bg, 0.22) : mixColors(panel, bg, 0.5),
    shadow: dark ? "0 18px 44px rgba(0,0,0,0.34)" : "0 16px 36px rgba(15, 23, 32, 0.08)",
    "accent-2": dark ? mixColors(accent, "#fbbf24", 0.36) : "#fff2cc",
    "accent-2-light": dark ? mixColors(bg, "#fbbf24", 0.12) : mixColors("#ffffff", "#fbbf24", 0.2),
    "seqviz-primer-color": dark ? "#fb923c" : "#c2410c",
    "widget-bg": bg,
    "widget-panel": panel,
    "widget-ink": ink,
    "widget-muted": muted,
    "widget-accent": accent,
    "widget-accent-light": accentLight,
    "widget-gold": dark ? mixColors(accent, "#fbbf24", 0.36) : "#fff2cc",
    "widget-gold-light": dark ? mixColors(bg, "#fbbf24", 0.12) : mixColors("#ffffff", "#fbbf24", 0.2),
    "widget-border": border
  };
}

export function getThemeTokenValues(themeId: string, customTheme?: Record<string, string> | null) {
  if (themeId === "custom" && customTheme) {
    const bg = customTheme.bg || DEFAULT_CUSTOM_THEME.bg;
    const panel = customTheme.card || DEFAULT_CUSTOM_THEME.card;
    const accent = customTheme.accent || DEFAULT_CUSTOM_THEME.accent;
    const chipBg = customTheme["chip-bg"] || DEFAULT_CUSTOM_THEME["chip-bg"];
    return {
      ...buildThemeTokens({
        bg,
        panel,
        accent,
        chipBg,
        dark: isColorDark(bg),
        ink: customTheme.text || DEFAULT_CUSTOM_THEME.text,
        muted: customTheme.muted || DEFAULT_CUSTOM_THEME.muted
      }),
      ...customTheme
    };
  }
  return buildThemeTokens(getThemeBase(themeId));
}

type ThemeStorageKeys = {
  theme: string;
  customTheme: string;
};

export function getThemeStorageKeys(userId: number | null | undefined): ThemeStorageKeys {
  const scope = userId != null ? `user:${userId}` : "anon";
  return {
    theme: `labbook.theme:${scope}`,
    customTheme: `labbook.customTheme:${scope}`
  };
}

export function parseStoredCustomTheme(raw: string | null): Record<string, string> | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const sanitized = Object.entries(parsed as Record<string, unknown>).reduce<Record<string, string>>((acc, [key, value]) => {
      if (typeof value === "string") {
        acc[key] = value;
      }
      return acc;
    }, {});
    return sanitized;
  } catch {
    return null;
  }
}
