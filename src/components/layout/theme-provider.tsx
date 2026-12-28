"use client";

import * as React from "react";
import { ThemeProvider as NextThemesProvider } from "next-themes";
import {
  isColorScheme,
  isUiDensity,
  isUiRadius,
  STORAGE_KEYS,
  type ColorSchemeId,
  type UiDensityId,
  type UiRadiusId,
} from "@/lib/theme/palettes";
import { createClient, isSupabaseConfigured } from "@/lib/supabase/client";

export interface ThemeCustomizationState {
  colorScheme: ColorSchemeId;
  uiRadius: UiRadiusId;
  uiDensity: UiDensityId;
  setColorScheme: (scheme: ColorSchemeId, persistRemote?: boolean) => void;
  setUiRadius: (radius: UiRadiusId, persistRemote?: boolean) => void;
  setUiDensity: (density: UiDensityId, persistRemote?: boolean) => void;
  hydrateFromServer: (prefs: {
    colorScheme?: string | null;
    uiRadius?: string | null;
    uiDensity?: string | null;
  }) => void;
  persistThemeMode: (mode: "light" | "dark" | "system") => Promise<void>;
}

const ThemeCustomizationContext = React.createContext<ThemeCustomizationState | null>(null);

function applyDomAttributes(scheme: ColorSchemeId, radius: UiRadiusId, density: UiDensityId) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  root.dataset.colorScheme = scheme;
  root.dataset.radius = radius;
  root.dataset.density = density;
}

async function persistUserSettings(patch: Record<string, string>) {
  if (!isSupabaseConfigured()) return;
  try {
    const supabase = createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return;
    await supabase
      .from("user_settings")
      .upsert(
        {
          user_id: user.id,
          ...patch,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      );
  } catch {
    // Non-fatal: local preference remains active immediately
  }
}

export function ThemeCustomizationProvider({ children }: { children: React.ReactNode }) {
  const [colorScheme, setColorSchemeState] = React.useState<ColorSchemeId>("emerald");
  const [uiRadius, setUiRadiusState] = React.useState<UiRadiusId>("default");
  const [uiDensity, setUiDensityState] = React.useState<UiDensityId>("comfortable");

  React.useEffect(() => {
    try {
      const savedScheme = window.localStorage.getItem(STORAGE_KEYS.colorScheme);
      const savedRadius = window.localStorage.getItem(STORAGE_KEYS.uiRadius);
      const savedDensity = window.localStorage.getItem(STORAGE_KEYS.uiDensity);

      const nextScheme = isColorScheme(savedScheme) ? savedScheme : "emerald";
      const nextRadius = isUiRadius(savedRadius) ? savedRadius : "default";
      const nextDensity = isUiDensity(savedDensity) ? savedDensity : "comfortable";

      setColorSchemeState(nextScheme);
      setUiRadiusState(nextRadius);
      setUiDensityState(nextDensity);
      applyDomAttributes(nextScheme, nextRadius, nextDensity);
    } catch {
      applyDomAttributes("emerald", "default", "comfortable");
    }
  }, []);

  const setColorScheme = React.useCallback((scheme: ColorSchemeId, persistRemote = true) => {
    setColorSchemeState(scheme);
    try {
      window.localStorage.setItem(STORAGE_KEYS.colorScheme, scheme);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== "undefined") {
      document.documentElement.dataset.colorScheme = scheme;
    }
    if (persistRemote) {
      void persistUserSettings({ color_scheme: scheme });
    }
  }, []);

  const setUiRadius = React.useCallback((radius: UiRadiusId, persistRemote = true) => {
    setUiRadiusState(radius);
    try {
      window.localStorage.setItem(STORAGE_KEYS.uiRadius, radius);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== "undefined") {
      document.documentElement.dataset.radius = radius;
    }
    if (persistRemote) {
      void persistUserSettings({ ui_radius: radius });
    }
  }, []);

  const setUiDensity = React.useCallback((density: UiDensityId, persistRemote = true) => {
    setUiDensityState(density);
    try {
      window.localStorage.setItem(STORAGE_KEYS.uiDensity, density);
    } catch {
      // ignore storage errors
    }
    if (typeof document !== "undefined") {
      document.documentElement.dataset.density = density;
    }
    if (persistRemote) {
      void persistUserSettings({ ui_density: density });
    }
  }, []);

  const hydrateFromServer = React.useCallback(
    (prefs: {
      colorScheme?: string | null;
      uiRadius?: string | null;
      uiDensity?: string | null;
    }) => {
      if (isColorScheme(prefs.colorScheme)) {
        setColorSchemeState(prefs.colorScheme);
        try {
          window.localStorage.setItem(STORAGE_KEYS.colorScheme, prefs.colorScheme);
        } catch {
          // ignore
        }
        if (typeof document !== "undefined") {
          document.documentElement.dataset.colorScheme = prefs.colorScheme;
        }
      }
      if (isUiRadius(prefs.uiRadius)) {
        setUiRadiusState(prefs.uiRadius);
        try {
          window.localStorage.setItem(STORAGE_KEYS.uiRadius, prefs.uiRadius);
        } catch {
          // ignore
        }
        if (typeof document !== "undefined") {
          document.documentElement.dataset.radius = prefs.uiRadius;
        }
      }
      if (isUiDensity(prefs.uiDensity)) {
        setUiDensityState(prefs.uiDensity);
        try {
          window.localStorage.setItem(STORAGE_KEYS.uiDensity, prefs.uiDensity);
        } catch {
          // ignore
        }
        if (typeof document !== "undefined") {
          document.documentElement.dataset.density = prefs.uiDensity;
        }
      }
    },
    []
  );

  const persistThemeMode = React.useCallback(async (mode: "light" | "dark" | "system") => {
    await persistUserSettings({ theme: mode });
  }, []);

  const value = React.useMemo<ThemeCustomizationState>(
    () => ({
      colorScheme,
      uiRadius,
      uiDensity,
      setColorScheme,
      setUiRadius,
      setUiDensity,
      hydrateFromServer,
      persistThemeMode,
    }),
    [
      colorScheme,
      uiRadius,
      uiDensity,
      setColorScheme,
      setUiRadius,
      setUiDensity,
      hydrateFromServer,
      persistThemeMode,
    ]
  );

  return (
    <ThemeCustomizationContext.Provider value={value}>
      {children}
    </ThemeCustomizationContext.Provider>
  );
}

export function useThemeCustomization(): ThemeCustomizationState {
  const ctx = React.useContext(ThemeCustomizationContext);
  if (!ctx) {
    throw new Error("useThemeCustomization must be used within ThemeCustomizationProvider");
  }
  return ctx;
}

export function ThemeProvider({
  children,
  ...props
}: React.ComponentProps<typeof NextThemesProvider>) {
  return (
    <NextThemesProvider {...props}>
      <ThemeCustomizationProvider>{children}</ThemeCustomizationProvider>
    </NextThemesProvider>
  );
}
