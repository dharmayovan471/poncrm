export interface ThemePreset {
  code: string;
  name: string;
  primary: string;
  accent: string;
}

/** 6 preset color themes. GRAY (Corporate Gray) is the default, paired with the RED accent. */
export const THEME_PRESETS: ThemePreset[] = [
  { code: 'NAVY', name: 'Professional Navy', primary: '#1E1B3A', accent: '#FF6B81' },
  { code: 'ROYAL_BLUE', name: 'Royal Blue', primary: '#1E40AF', accent: '#3B82F6' },
  { code: 'EMERALD', name: 'Emerald Green', primary: '#065F46', accent: '#10B981' },
  { code: 'PURPLE', name: 'Purple Enterprise', primary: '#5B21B6', accent: '#8B5CF6' },
  { code: 'ORANGE', name: 'Orange Business', primary: '#C2410C', accent: '#F97316' },
  { code: 'GRAY', name: 'Corporate Gray', primary: '#374151', accent: '#6B7280' },
];

export const THEME_PRESET_CODES = THEME_PRESETS.map((t) => t.code) as [string, ...string[]];

export interface AccentColor {
  code: string;
  name: string;
  hex: string;
}

/** 8 accent colors, selectable independently of the primary theme. */
export const ACCENT_COLORS: AccentColor[] = [
  { code: 'BLUE', name: 'Blue', hex: '#3B82F6' },
  { code: 'GREEN', name: 'Green', hex: '#10B981' },
  { code: 'PURPLE', name: 'Purple', hex: '#8B5CF6' },
  { code: 'ORANGE', name: 'Orange', hex: '#F97316' },
  { code: 'RED', name: 'Red', hex: '#EF4444' },
  { code: 'PINK', name: 'Pink', hex: '#EC4899' },
  { code: 'CYAN', name: 'Cyan', hex: '#06B6D4' },
  { code: 'INDIGO', name: 'Indigo', hex: '#6366F1' },
];

export const ACCENT_COLOR_CODES = ACCENT_COLORS.map((a) => a.code) as [string, ...string[]];

export const THEME_MODES = ['LIGHT', 'DARK', 'SYSTEM'] as const;
export type ThemeMode = (typeof THEME_MODES)[number];

export const FONT_SIZES = ['SMALL', 'MEDIUM', 'LARGE'] as const;
export type FontSize = (typeof FONT_SIZES)[number];
export const FONT_SIZE_SCALE: Record<FontSize, string> = { SMALL: '14px', MEDIUM: '16px', LARGE: '18px' };

export const DENSITIES = ['COMFORTABLE', 'COMPACT'] as const;
export type Density = (typeof DENSITIES)[number];

export const BORDER_RADII = ['SHARP', 'ROUNDED', 'EXTRA_ROUNDED'] as const;
export type BorderRadius = (typeof BORDER_RADII)[number];
export const BORDER_RADIUS_SCALE: Record<BorderRadius, string> = { SHARP: '0px', ROUNDED: '0.5rem', EXTRA_ROUNDED: '1rem' };

export const CARD_STYLES = ['FLAT', 'ELEVATED', 'OUTLINED'] as const;
export type CardStyle = (typeof CARD_STYLES)[number];

/** Not yet user-facing — stored for forward compatibility, only one value exists today. */
export const MENU_STYLES = ['VERTICAL_SIDEBAR'] as const;
export type MenuStyle = (typeof MENU_STYLES)[number];

/** Not yet user-facing — stored for forward compatibility, only English exists today. */
export const LANGUAGES = ['en'] as const;
export type Language = (typeof LANGUAGES)[number];

export function findThemePreset(code: string): ThemePreset {
  return THEME_PRESETS.find((t) => t.code === code) ?? THEME_PRESETS[0]!;
}

export function findAccentColor(code: string): AccentColor {
  return ACCENT_COLORS.find((a) => a.code === code) ?? ACCENT_COLORS[0]!;
}
