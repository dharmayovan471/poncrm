'use client';

import { useState } from 'react';
import {
  ACCENT_COLORS,
  BORDER_RADII,
  CARD_STYLES,
  DENSITIES,
  FONT_SIZES,
  THEME_MODES,
  THEME_PRESETS,
  type UserPreferences,
} from '@pon/shared';
import { useTheme } from './theme-provider';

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

function OptionButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-theme border px-3 py-1.5 text-sm font-medium transition-colors ${
        active ? 'border-accent bg-accent text-accent-foreground' : 'border-slate-300 text-slate-700 hover:bg-slate-50'
      }`}
    >
      {children}
    </button>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{title}</h3>
      {children}
    </div>
  );
}

export function ThemeCustomizer() {
  const [open, setOpen] = useState(false);
  const { preferences, setPreference } = useTheme();

  function update<K extends keyof UserPreferences>(key: K, value: UserPreferences[K]) {
    setPreference({ [key]: value } as Partial<UserPreferences>);
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open theme settings"
        className="rounded-full p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-900"
      >
        <GearIcon />
      </button>

      {open ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/30" onClick={() => setOpen(false)} />
          <div className="relative flex h-full w-full max-w-sm flex-col gap-6 overflow-y-auto bg-white p-6 shadow-xl">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-slate-900">Theme settings</h2>
              <button type="button" onClick={() => setOpen(false)} className="text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </div>

            <Section title="Mode">
              <div className="flex gap-2">
                {THEME_MODES.map((mode) => (
                  <OptionButton key={mode} active={preferences.themeMode === mode} onClick={() => update('themeMode', mode)}>
                    {MODE_LABELS[mode]}
                  </OptionButton>
                ))}
              </div>
            </Section>

            <Section title="Theme color">
              <div className="grid grid-cols-3 gap-2">
                {THEME_PRESETS.map((preset) => (
                  <button
                    key={preset.code}
                    type="button"
                    onClick={() => update('primaryTheme', preset.code as UserPreferences['primaryTheme'])}
                    className={`flex flex-col items-center gap-1 rounded-theme border p-2 ${
                      preferences.primaryTheme === preset.code ? 'border-primary ring-2 ring-primary' : 'border-slate-200'
                    }`}
                  >
                    <span className="h-8 w-8 rounded-full" style={{ backgroundColor: preset.primary }} />
                    <span className="text-center text-[11px] leading-tight text-slate-600">{preset.name}</span>
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Accent color">
              <div className="grid grid-cols-4 gap-2">
                {ACCENT_COLORS.map((accent) => (
                  <button
                    key={accent.code}
                    type="button"
                    title={accent.name}
                    onClick={() => update('accentColor', accent.code as UserPreferences['accentColor'])}
                    className={`flex items-center justify-center rounded-theme border p-2 ${
                      preferences.accentColor === accent.code ? 'border-accent ring-2 ring-accent' : 'border-slate-200'
                    }`}
                  >
                    <span className="h-6 w-6 rounded-full" style={{ backgroundColor: accent.hex }} />
                  </button>
                ))}
              </div>
            </Section>

            <Section title="Font size">
              <div className="flex gap-2">
                {FONT_SIZES.map((size) => (
                  <OptionButton key={size} active={preferences.fontSize === size} onClick={() => update('fontSize', size)}>
                    {FONT_SIZE_LABELS[size]}
                  </OptionButton>
                ))}
              </div>
            </Section>

            <Section title="Density">
              <div className="flex gap-2">
                {DENSITIES.map((density) => (
                  <OptionButton key={density} active={preferences.density === density} onClick={() => update('density', density)}>
                    {DENSITY_LABELS[density]}
                  </OptionButton>
                ))}
              </div>
            </Section>

            <Section title="Border radius">
              <div className="flex gap-2">
                {BORDER_RADII.map((radius) => (
                  <OptionButton key={radius} active={preferences.borderRadius === radius} onClick={() => update('borderRadius', radius)}>
                    {RADIUS_LABELS[radius]}
                  </OptionButton>
                ))}
              </div>
            </Section>

            <Section title="Card style">
              <div className="flex gap-2">
                {CARD_STYLES.map((style) => (
                  <OptionButton key={style} active={preferences.cardStyle === style} onClick={() => update('cardStyle', style)}>
                    {CARD_STYLE_LABELS[style]}
                  </OptionButton>
                ))}
              </div>
            </Section>
          </div>
        </div>
      ) : null}
    </>
  );
}

function GearIcon() {
  return (
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.75} className="h-5 w-5">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 0 0 2.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 0 0 1.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 0 0-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 0 0-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 0 0-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 0 0-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 0 0 1.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065Z"
      />
      <path strokeLinecap="round" strokeLinejoin="round" d="M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" />
    </svg>
  );
}
