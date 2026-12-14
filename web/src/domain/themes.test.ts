import { describe, expect, it } from 'vitest';
import {
  THEMES,
  THEME_GROUPS,
  parseThemeMode,
  resolveClassAccent,
  resolveTheme,
  themeById,
} from './themes';

function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(clean.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrastRatio(a: string, b: string): number {
  const l1 = relativeLuminance(a);
  const l2 = relativeLuminance(b);
  const hi = Math.max(l1, l2);
  const lo = Math.min(l1, l2);
  return (hi + 0.05) / (lo + 0.05);
}

describe('themes', () => {
  it('provides Basic Light, Basic Dark, and at least 8 additional themes', () => {
    expect(THEMES.length).toBeGreaterThanOrEqual(10);
    expect(themeById('LIGHT').name).toBe('Basic Light');
    expect(themeById('DARK').name).toBe('Basic Dark');
    expect(new Set(THEMES.map((t) => t.id)).size).toBe(THEMES.length);
    expect(new Set(THEMES.map((t) => t.palette)).size).toBe(THEMES.length);
  });

  it('keeps SYSTEM as default and resolves to Basic Light or Basic Dark from OS preference', () => {
    expect(parseThemeMode(null)).toBe('SYSTEM');
    expect(parseThemeMode(undefined)).toBe('SYSTEM');
    expect(parseThemeMode('')).toBe('SYSTEM');
    expect(parseThemeMode('UNKNOWN_THEME')).toBe('SYSTEM');
    expect(parseThemeMode('LIGHT')).toBe('LIGHT');
    expect(parseThemeMode('DARK')).toBe('DARK');
    expect(parseThemeMode('CLAUDE_CODE')).toBe('CLAUDE_CODE');
    expect(parseThemeMode('KAWAII_PINK')).toBe('KAWAII_PINK');
    expect(parseThemeMode('CALICO_CAT')).toBe('CALICO_CAT');

    expect(resolveTheme('SYSTEM', false).id).toBe('LIGHT');
    expect(resolveTheme('SYSTEM', true).id).toBe('DARK');
    expect(resolveTheme('KAWAII_PINK', true).id).toBe('KAWAII_PINK');
    expect(resolveTheme('CALICO_CAT', true).id).toBe('CALICO_CAT');
    expect(resolveTheme('CLAUDE_CODE', false).id).toBe('CLAUDE_CODE');
  });

  it('assigns every theme to a declared group and includes valid hex swatches', () => {
    const groupIds = new Set(THEME_GROUPS.map((g) => g.id));
    const hexRe = /^#[0-9a-f]{6}$/i;
    for (const t of THEMES) {
      expect(groupIds.has(t.group)).toBe(true);
      expect(hexRe.test(t.barColor)).toBe(true);
      for (const s of t.swatches) expect(hexRe.test(s)).toBe(true);
      if (t.overridesClassColor) {
        expect(t.classAccentOverride).toBeDefined();
        expect(hexRe.test(t.classAccentOverride!)).toBe(true);
      } else {
        expect(t.classAccentOverride).toBeUndefined();
      }
    }
  });

  it('meets readable WCAG AA contrast for body text and override solid buttons across every theme', () => {
    for (const t of THEMES) {
      const [bg, surface, text] = t.swatches;
      expect(contrastRatio(text, bg), `${t.name} text vs bg`).toBeGreaterThanOrEqual(7);
      expect(contrastRatio(text, surface), `${t.name} text vs surface`).toBeGreaterThanOrEqual(6.5);
      if (t.overridesClassColor && t.classAccentOverride) {
        expect(
          contrastRatio('#ffffff', t.classAccentOverride),
          `${t.name} white text on classAccentOverride`,
        ).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it('respects class color on adaptive themes and overrides it on pop themes', () => {
    expect(resolveClassAccent('#CC4A0A', themeById('TOKYO_NIGHT'))).toBe('#CC4A0A');
    expect(resolveClassAccent('#585BE8', themeById('LIGHT'))).toBe('#585BE8');
    expect(resolveClassAccent('#CC4A0A', themeById('CLAUDE_CODE'))).toBe('#bf5736');
    expect(resolveClassAccent('#585BE8', themeById('KAWAII_PINK'))).toBe('#cc3774');
    expect(resolveClassAccent('#585BE8', themeById('CALICO_CAT'))).toBe('#b84d18');
  });
});
