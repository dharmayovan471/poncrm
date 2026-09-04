'use client';

import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { DEFAULT_PREFERENCES, type UserPreferences } from '@pon/shared';
import { applyTheme, readStoredPreferences, storePreferences } from '@/lib/theme';
import { apiFetch } from '@/lib/api-client';

interface ThemeContextValue {
  preferences: UserPreferences;
  setPreference: (partial: Partial<UserPreferences>) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [preferences, setPreferences] = useState<UserPreferences>(() => readStoredPreferences() ?? DEFAULT_PREFERENCES);
  const isAuthenticated = useRef(false);

  useEffect(() => {
    applyTheme(preferences);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    apiFetch<{ preferences: UserPreferences }>('/api/auth/me').then((res) => {
      if (res.success) {
        isAuthenticated.current = true;
        setPreferences(res.data.preferences);
        applyTheme(res.data.preferences);
        storePreferences(res.data.preferences);
      }
    });
  }, []);

  const setPreference = useCallback((partial: Partial<UserPreferences>) => {
    setPreferences((prev) => {
      const next = { ...prev, ...partial };
      applyTheme(next);
      storePreferences(next);
      if (isAuthenticated.current) {
        apiFetch('/api/auth/preferences', { method: 'PATCH', body: JSON.stringify(partial) }).catch(() => {
          // Best-effort persistence — the theme is already applied locally either way.
        });
      }
      return next;
    });
  }, []);

  return <ThemeContext.Provider value={{ preferences, setPreference }}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme() must be used within a ThemeProvider');
  return ctx;
}
