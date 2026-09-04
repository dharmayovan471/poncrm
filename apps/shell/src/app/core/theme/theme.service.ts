import { Injectable, inject, signal } from '@angular/core';
import {
  BORDER_RADIUS_SCALE,
  DEFAULT_PREFERENCES,
  findAccentColor,
  FONT_SIZE_SCALE,
  type UserPreferences,
} from '@pon/shared';
import { ApiService } from '../api/api.service';

const STORAGE_KEY = 'pon_preferences';

const CARD_SHADOW: Record<UserPreferences['cardStyle'], string> = {
  FLAT: 'none',
  ELEVATED: '0 1px 3px 0 rgb(0 0 0 / 0.1), 0 1px 2px -1px rgb(0 0 0 / 0.1)',
  OUTLINED: 'none',
};

const CARD_BORDER: Record<UserPreferences['cardStyle'], string> = {
  FLAT: 'transparent',
  ELEVATED: 'transparent',
  OUTLINED: '#e2e8f0',
};

function themeClassFor(code: string): string {
  return `theme-${code.toLowerCase().replace(/_/g, '-')}`;
}

/**
 * Applies + persists theme preferences. Mirrors apps/web's theme-provider.tsx
 * + lib/theme.ts: Material's 12 precompiled theme/dark-mode classes (see
 * styles.scss) are toggled on <html>; accent/radius/font/density are plain
 * runtime CSS vars independent of which Material class is active.
 */
@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly api = inject(ApiService);
  private isAuthenticated = false;

  private readonly _preferences = signal<UserPreferences>(this.readStored() ?? DEFAULT_PREFERENCES);
  readonly preferences = this._preferences.asReadonly();

  /** Called once at app bootstrap (see app.config.ts) - applies the locally cached theme immediately, then syncs with the server if a session exists. */
  init(): void {
    this.apply(this._preferences());
    this.api.get<{ preferences: UserPreferences }>('/auth/me').subscribe((res) => {
      if (res.success) {
        this.isAuthenticated = true;
        this._preferences.set(res.data.preferences);
        this.apply(res.data.preferences);
        this.store(res.data.preferences);
      }
    });
  }

  setPreference(partial: Partial<UserPreferences>): void {
    const next = { ...this._preferences(), ...partial };
    this._preferences.set(next);
    this.apply(next);
    this.store(next);
    if (this.isAuthenticated) {
      this.api.patch('/auth/preferences', partial).subscribe({ error: () => {} });
    }
  }

  private apply(prefs: UserPreferences): void {
    const root = document.documentElement;
    const accent = findAccentColor(prefs.accentColor);

    const resolvedMode =
      prefs.themeMode === 'SYSTEM'
        ? window.matchMedia?.('(prefers-color-scheme: dark)').matches
          ? 'DARK'
          : 'LIGHT'
        : prefs.themeMode;

    root.className = `${themeClassFor(prefs.primaryTheme)}${resolvedMode === 'DARK' ? ' dark-mode' : ''}`;
    root.setAttribute('data-density', prefs.density.toLowerCase());

    root.style.setProperty('--app-accent', accent.hex);
    root.style.setProperty('--app-radius', BORDER_RADIUS_SCALE[prefs.borderRadius]);
    root.style.setProperty('--app-card-shadow', CARD_SHADOW[prefs.cardStyle]);
    root.style.setProperty('--app-card-border', CARD_BORDER[prefs.cardStyle]);
    root.style.fontSize = FONT_SIZE_SCALE[prefs.fontSize];
  }

  private readStored(): UserPreferences | null {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as UserPreferences) : null;
    } catch {
      return null;
    }
  }

  private store(prefs: UserPreferences): void {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));
    } catch {
      // localStorage unavailable - theme just won't persist across sessions.
    }
  }
}
