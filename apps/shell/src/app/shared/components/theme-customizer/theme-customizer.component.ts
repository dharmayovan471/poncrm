import { Component, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import {
  ACCENT_COLORS,
  BORDER_RADII,
  CARD_STYLES,
  DENSITIES,
  FONT_SIZES,
  THEME_MODES,
  THEME_PRESETS,
  type AccentColor,
  type ThemePreset,
  type UserPreferences,
} from '@pon/shared';
import { ThemeService } from '../../../core/theme/theme.service';

const RADIUS_LABELS: Record<(typeof BORDER_RADII)[number], string> = {
  SHARP: 'Sharp',
  ROUNDED: 'Rounded',
  EXTRA_ROUNDED: 'Extra rounded',
};
const CARD_STYLE_LABELS: Record<(typeof CARD_STYLES)[number], string> = {
  FLAT: 'Flat',
  ELEVATED: 'Elevated',
  OUTLINED: 'Outlined',
};
const MODE_LABELS: Record<(typeof THEME_MODES)[number], string> = { LIGHT: 'Light', DARK: 'Dark', SYSTEM: 'System' };
const FONT_SIZE_LABELS: Record<(typeof FONT_SIZES)[number], string> = { SMALL: 'Small', MEDIUM: 'Medium', LARGE: 'Large' };
const DENSITY_LABELS: Record<(typeof DENSITIES)[number], string> = { COMFORTABLE: 'Comfortable', COMPACT: 'Compact' };

/** Gear-icon-triggered settings panel — mirrors apps/web's theme-customizer.tsx. */
@Component({
  selector: 'app-theme-customizer',
  imports: [MatButtonModule, MatIconModule],
  templateUrl: './theme-customizer.component.html',
  styleUrl: './theme-customizer.component.scss',
})
export class ThemeCustomizerComponent {
  private readonly themeService = inject(ThemeService);

  protected readonly open = signal(false);
  protected readonly preferences = this.themeService.preferences;

  protected readonly modes = THEME_MODES;
  protected readonly presets = THEME_PRESETS;
  protected readonly accents = ACCENT_COLORS;
  protected readonly fontSizes = FONT_SIZES;
  protected readonly densities = DENSITIES;
  protected readonly radii = BORDER_RADII;
  protected readonly cardStyles = CARD_STYLES;

  protected readonly modeLabels = MODE_LABELS;
  protected readonly fontSizeLabels = FONT_SIZE_LABELS;
  protected readonly densityLabels = DENSITY_LABELS;
  protected readonly radiusLabels = RADIUS_LABELS;
  protected readonly cardStyleLabels = CARD_STYLE_LABELS;

  protected toggleOpen(value: boolean): void {
    this.open.set(value);
  }

  protected update<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]): void {
    this.themeService.setPreference({ [key]: value } as Partial<UserPreferences>);
  }

  protected trackByCode(_index: number, item: ThemePreset | AccentColor): string {
    return item.code;
  }
}
