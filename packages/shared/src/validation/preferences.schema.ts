import { z } from 'zod';
import {
  ACCENT_COLOR_CODES,
  BORDER_RADII,
  CARD_STYLES,
  DENSITIES,
  FONT_SIZES,
  LANGUAGES,
  MENU_STYLES,
  THEME_MODES,
  THEME_PRESET_CODES,
} from '../constants/theme';

export const userPreferencesSchema = z.object({
  themeMode: z.enum(THEME_MODES).default('LIGHT'),
  primaryTheme: z.enum(THEME_PRESET_CODES).default('NAVY'),
  accentColor: z.enum(ACCENT_COLOR_CODES).default('BLUE'),
  fontSize: z.enum(FONT_SIZES).default('MEDIUM'),
  density: z.enum(DENSITIES).default('COMFORTABLE'),
  borderRadius: z.enum(BORDER_RADII).default('ROUNDED'),
  cardStyle: z.enum(CARD_STYLES).default('ELEVATED'),
  /** Stored for forward compatibility — not yet user-selectable, see MENU_STYLES. */
  menuStyle: z.enum(MENU_STYLES).default('VERTICAL_SIDEBAR'),
  /** Stored for forward compatibility — not yet user-selectable, see LANGUAGES. */
  language: z.enum(LANGUAGES).default('en'),
});
export type UserPreferences = z.infer<typeof userPreferencesSchema>;

export const updatePreferencesSchema = userPreferencesSchema.partial();
export type UpdatePreferencesInput = z.infer<typeof updatePreferencesSchema>;

export const DEFAULT_PREFERENCES: UserPreferences = userPreferencesSchema.parse({});
