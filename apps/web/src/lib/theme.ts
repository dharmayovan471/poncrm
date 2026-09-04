import { ACCENT_COLORS, BORDER_RADIUS_SCALE, findAccentColor, findThemePreset, FONT_SIZE_SCALE, THEME_PRESETS, type UserPreferences } from '@pon/shared';

export const PREFERENCES_STORAGE_KEY = 'pon_preferences';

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

/** Applies a preferences object to the document as CSS custom properties + data attributes. Pure DOM side effect, safe to call repeatedly. */
export function applyTheme(prefs: UserPreferences): void {
  const root = document.documentElement;
  const preset = findThemePreset(prefs.primaryTheme);
  const accent = findAccentColor(prefs.accentColor);

  root.style.setProperty('--theme-primary', preset.primary);
  root.style.setProperty('--theme-accent', accent.hex);
  root.style.setProperty('--theme-radius', BORDER_RADIUS_SCALE[prefs.borderRadius]);
  root.style.setProperty('--theme-card-shadow', CARD_SHADOW[prefs.cardStyle]);
  root.style.setProperty('--theme-card-border', CARD_BORDER[prefs.cardStyle]);
  root.style.fontSize = FONT_SIZE_SCALE[prefs.fontSize];

  const resolvedMode = prefs.themeMode === 'SYSTEM' ? resolveSystemMode() : prefs.themeMode;
  root.setAttribute('data-mode', resolvedMode.toLowerCase());
  root.setAttribute('data-density', prefs.density.toLowerCase());
}

function resolveSystemMode(): 'LIGHT' | 'DARK' {
  if (typeof window === 'undefined' || !window.matchMedia) return 'LIGHT';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'DARK' : 'LIGHT';
}

export function readStoredPreferences(): UserPreferences | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as UserPreferences) : null;
  } catch {
    return null;
  }
}

export function storePreferences(prefs: UserPreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(PREFERENCES_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // localStorage unavailable (private browsing etc.) — theme just won't persist across sessions.
  }
}

/**
 * Inline script source, injected before hydration to prevent a flash of
 * default-themed content — sets colors/radius/font/mode/density from
 * localStorage as early as possible. The preset/accent tables are inlined
 * (rather than imported) because this runs before any JS module loads.
 */
export const THEME_INIT_SCRIPT = `
(function() {
  try {
    var PRESETS = ${JSON.stringify(THEME_PRESETS)};
    var ACCENTS = ${JSON.stringify(ACCENT_COLORS)};
    var RADIUS = ${JSON.stringify(BORDER_RADIUS_SCALE)};
    var FONT_SIZE = ${JSON.stringify(FONT_SIZE_SCALE)};
    var raw = localStorage.getItem(${JSON.stringify(PREFERENCES_STORAGE_KEY)});
    var prefs = raw ? JSON.parse(raw) : null;
    if (!prefs) return;
    var root = document.documentElement;

    var preset = PRESETS.find(function (p) { return p.code === prefs.primaryTheme; }) || PRESETS[0];
    var accent = ACCENTS.find(function (a) { return a.code === prefs.accentColor; }) || ACCENTS[0];
    root.style.setProperty('--theme-primary', preset.primary);
    root.style.setProperty('--theme-accent', accent.hex);
    if (prefs.borderRadius && RADIUS[prefs.borderRadius]) root.style.setProperty('--theme-radius', RADIUS[prefs.borderRadius]);
    if (prefs.fontSize && FONT_SIZE[prefs.fontSize]) root.style.fontSize = FONT_SIZE[prefs.fontSize];

    if (prefs.themeMode) {
      var mode = prefs.themeMode === 'SYSTEM'
        ? (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
        : prefs.themeMode.toLowerCase();
      root.setAttribute('data-mode', mode);
    }
    if (prefs.density) root.setAttribute('data-density', prefs.density.toLowerCase());
  } catch (e) {}
})();
`;
