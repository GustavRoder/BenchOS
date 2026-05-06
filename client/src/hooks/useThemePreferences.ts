import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from "react";

import { fetchTheme, saveTheme } from "../api";
import {
  CUSTOM_FIELDS,
  DEFAULT_CUSTOM_THEME,
  DEFAULT_THEME_ID,
  getThemeTokenValues,
  isColorDark,
  LEGACY_THEME_STORAGE_KEYS,
  getThemeStorageKeys,
  normalizeThemeId,
  parseStoredCustomTheme
} from "../features/theme/themePreferences";

type ThemePreferences = {
  currentTheme: string;
  customTheme: Record<string, string> | null;
  customDraft: Record<string, string>;
  setCustomDraft: Dispatch<SetStateAction<Record<string, string>>>;
  customThemeModalOpen: boolean;
  closeCustomThemeModal: () => void;
  handleThemeSelection: (themeId: string) => void;
  handleApplyCustomTheme: () => void;
  handleResetCustomTheme: () => void;
};

export function useThemePreferences(userId: number | null | undefined): ThemePreferences {
  const themeStorageKeys = useMemo(() => getThemeStorageKeys(userId), [userId]);
  const [currentTheme, setCurrentTheme] = useState(
    () => localStorage.getItem(LEGACY_THEME_STORAGE_KEYS.theme) ?? DEFAULT_THEME_ID
  );
  const [customTheme, setCustomTheme] = useState<Record<string, string> | null>(() => {
    return parseStoredCustomTheme(localStorage.getItem(LEGACY_THEME_STORAGE_KEYS.customTheme));
  });
  const customThemeRef = useRef<Record<string, string> | null>(customTheme);
  const [customDraft, setCustomDraft] = useState<Record<string, string>>(() => customTheme ?? DEFAULT_CUSTOM_THEME);
  const [customThemeModalOpen, setCustomThemeModalOpen] = useState(false);
  const lastThemeSyncRef = useRef<string | null>(null);

  const applyThemeVariables = useCallback((themeId: string, themeCustom: Record<string, string> | null | undefined) => {
    const root = document.documentElement;
    const tokenValues = getThemeTokenValues(themeId, themeCustom);
    Object.entries(tokenValues).forEach(([key, value]) => {
      if (!value) return;
      root.style.setProperty(`--${key}`, value);
    });
    const dark = themeId === "custom"
      ? isColorDark(themeCustom?.bg ?? DEFAULT_CUSTOM_THEME.bg)
      : isColorDark(tokenValues.bg ?? "#ffffff");
    root.style.colorScheme = dark ? "dark" : "light";
  }, []);

  const applyCustomThemeVariables = useCallback((values: Record<string, string>, persist = true) => {
    const root = document.documentElement;
    root.setAttribute("data-theme", "custom");
    applyThemeVariables("custom", values);
    if (persist) {
      localStorage.setItem(themeStorageKeys.customTheme, JSON.stringify(values));
    }
  }, [applyThemeVariables, themeStorageKeys.customTheme]);

  const saveThemeToServer = useCallback(async (themeId: string, themeCustom: Record<string, string> | null) => {
    try {
      await saveTheme({
        themeId,
        customTheme: themeId === "custom" ? themeCustom : null
      });
    } catch {
      // ignore
    }
  }, []);

  const applyTheme = useCallback(
    (themeId: string, persist = true, themeCustomOverride?: Record<string, string> | null) => {
      const normalizedThemeId = normalizeThemeId(themeId);
      const themeCustom = themeCustomOverride !== undefined ? themeCustomOverride : customThemeRef.current;
      if (normalizedThemeId === "custom" && themeCustom) {
        applyCustomThemeVariables(themeCustom, persist);
      } else {
        document.documentElement.setAttribute("data-theme", normalizedThemeId);
        applyThemeVariables(normalizedThemeId, themeCustom ?? null);
      }
      setCurrentTheme(normalizedThemeId);
      if (persist) {
        localStorage.setItem(themeStorageKeys.theme, normalizedThemeId);
        void saveThemeToServer(normalizedThemeId, themeCustom ?? null);
      }
    },
    [applyCustomThemeVariables, applyThemeVariables, saveThemeToServer, themeStorageKeys.theme]
  );

  useEffect(() => {
    const storedTheme = localStorage.getItem(themeStorageKeys.theme);
    const storedCustomRaw = localStorage.getItem(themeStorageKeys.customTheme);
    const legacyTheme = localStorage.getItem(LEGACY_THEME_STORAGE_KEYS.theme);
    const legacyCustom = parseStoredCustomTheme(localStorage.getItem(LEGACY_THEME_STORAGE_KEYS.customTheme));
    const nextTheme = normalizeThemeId(storedTheme ?? legacyTheme ?? DEFAULT_THEME_ID);
    const nextCustom = storedCustomRaw === null ? legacyCustom : parseStoredCustomTheme(storedCustomRaw);
    setCustomTheme(nextCustom);
    applyTheme(nextTheme, false, nextCustom);
    if (storedTheme === null) {
      localStorage.setItem(themeStorageKeys.theme, nextTheme);
    }
    if (storedCustomRaw === null && nextCustom) {
      localStorage.setItem(themeStorageKeys.customTheme, JSON.stringify(nextCustom));
    }
    if (storedCustomRaw !== null && nextCustom === null) {
      localStorage.removeItem(themeStorageKeys.customTheme);
    }
  }, [applyTheme, themeStorageKeys.customTheme, themeStorageKeys.theme]);

  const syncThemeFromServer = useCallback(async () => {
    try {
      const data = await fetchTheme();
      if (!data || !data.themeId) return;
      const nextTheme = normalizeThemeId(data.themeId as string);
      const nextCustom = (data.customTheme as Record<string, string> | null) ?? null;
      const snapshot = JSON.stringify({ theme: nextTheme, custom: nextCustom });
      if (snapshot === lastThemeSyncRef.current) return;
      lastThemeSyncRef.current = snapshot;
      setCustomTheme(nextCustom);
      applyTheme(nextTheme, false, nextCustom);
      localStorage.setItem(themeStorageKeys.theme, nextTheme);
      if (nextCustom) {
        localStorage.setItem(themeStorageKeys.customTheme, JSON.stringify(nextCustom));
      } else {
        localStorage.removeItem(themeStorageKeys.customTheme);
      }
    } catch {
      // ignore
    }
  }, [applyTheme, themeStorageKeys.customTheme, themeStorageKeys.theme]);

  const getCurrentThemeValues = useCallback(() => {
    const styles = getComputedStyle(document.documentElement);
    const values: Record<string, string> = { ...DEFAULT_CUSTOM_THEME };
    CUSTOM_FIELDS.forEach((field) => {
      const value = styles.getPropertyValue(`--${field.key}`).trim();
      if (value) {
        values[field.key] = value;
      }
    });
    return values;
  }, []);

  const openCustomThemeModal = useCallback(() => {
    setCustomDraft(customTheme ?? getCurrentThemeValues());
    setCustomThemeModalOpen(true);
  }, [customTheme, getCurrentThemeValues]);

  const handleThemeSelection = useCallback(
    (themeId: string) => {
      if (themeId === "custom") {
        openCustomThemeModal();
        return;
      }
      applyTheme(themeId);
    },
    [applyTheme, openCustomThemeModal]
  );

  const handleApplyCustomTheme = useCallback(() => {
    setCustomTheme(customDraft);
    applyTheme("custom", true, customDraft);
    setCustomThemeModalOpen(false);
  }, [applyTheme, customDraft]);

  const handleResetCustomTheme = useCallback(() => {
    setCustomTheme(null);
    localStorage.removeItem(themeStorageKeys.customTheme);
    const resetThemeId = currentTheme === "custom" ? DEFAULT_THEME_ID : currentTheme;
    applyTheme(resetThemeId, true, null);
    setCustomDraft(getThemeTokenValues(resetThemeId));
    setCustomThemeModalOpen(false);
  }, [applyTheme, currentTheme, themeStorageKeys.customTheme]);

  const closeCustomThemeModal = useCallback(() => {
    setCustomThemeModalOpen(false);
  }, []);

  useEffect(() => {
    if (customTheme) {
      setCustomDraft(customTheme);
    }
    customThemeRef.current = customTheme;
  }, [customTheme]);

  useEffect(() => {
    applyTheme(currentTheme, false, customTheme ?? undefined);
  }, [applyTheme, currentTheme, customTheme]);

  useEffect(() => {
    void syncThemeFromServer();
    const interval = window.setInterval(() => {
      void syncThemeFromServer();
    }, 60 * 1000);
    return () => window.clearInterval(interval);
  }, [syncThemeFromServer]);

  useEffect(() => {
    lastThemeSyncRef.current = null;
  }, [userId]);

  useEffect(() => {
    if (userId == null) return;
    void syncThemeFromServer();
  }, [userId, syncThemeFromServer]);

  return {
    currentTheme,
    customTheme,
    customDraft,
    setCustomDraft,
    customThemeModalOpen,
    closeCustomThemeModal,
    handleThemeSelection,
    handleApplyCustomTheme,
    handleResetCustomTheme
  };
}
