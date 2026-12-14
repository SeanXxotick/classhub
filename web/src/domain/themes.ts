/**
 * App color themes for ClassHub.
 *
 * Every theme sits on top of either the light or dark base scheme (data-theme="light" | "dark")
 * and applies its own palette, typography, and optional UI accents via data-palette="<slug>".
 *
 * Two kinds of themes exist:
 * - Adaptive themes (overridesClassColor: false): neutral or softly tinted surfaces that blend
 *   cleanly with any custom class accent color.
 * - Pop & Signature themes (overridesClassColor: true): expressive palettes that override custom
 *   class colors inside classes for a cohesive aesthetic, while keeping ClassHub's signature
 *   green outside classes.
 */

export type ThemeId =
  | 'LIGHT'
  | 'DARK'
  | 'PAPER'
  | 'CHATGPT'
  | 'MIDNIGHT_OLED'
  | 'CATPPUCCIN_LATTE'
  | 'SOLARIZED_LIGHT'
  | 'TOKYO_NIGHT'
  | 'NORD'
  | 'CATPPUCCIN_MOCHA'
  | 'DRACULA'
  | 'GRUVBOX_DARK'
  | 'SOLARIZED_DARK'
  | 'CLAUDE_CODE'
  | 'KAWAII_PINK'
  | 'CALICO_CAT'
  | 'MATCHA_GHIBLI'
  | 'DISCORD'
  | 'SPOTIFY'
  | 'SYNTHWAVE'
  | 'MINECRAFT'
  | 'GOTH'
  | 'CURSED';

export type ThemeMode = 'SYSTEM' | ThemeId;

export type ThemeGroup = 'classic' | 'editor' | 'pop';

export interface ThemeSpec {
  /** Persisted storage key (LIGHT and DARK stay unchanged for backward compatibility). */
  id: ThemeId;
  /** Value placed on <html data-palette="...">. */
  palette: string;
  /** Display name in the Appearance picker. */
  name: string;
  /** Short 1-line flavor description shown inside the dropdown. */
  tagline: string;
  /** Whether the theme uses dark-mode base rules and dark system bars. */
  dark: boolean;
  /** Category in the dropdown menu. */
  group: ThemeGroup;
  /** Browser address bar / Android system bar hex color. */
  barColor: string;
  /** Preview swatches [bg, surface, text, accent] rendered in the dropdown. */
  swatches: readonly [string, string, string, string];
  /** True when this theme replaces per-class custom accent colors inside classes. */
  overridesClassColor: boolean;
  /** Accent hex used inside classes when overridesClassColor is true. */
  classAccentOverride?: string;
  /** Subtle badge shown next to pop themes with bespoke typography/flairs. */
  flair?: string;
}

export const BRAND_GREEN_LIGHT = '#0F766E';
export const BRAND_GREEN_DARK = '#5EC4B6';

export const THEME_GROUPS: readonly { id: ThemeGroup; label: string; note?: string }[] = [
  { id: 'classic', label: 'Classic & minimal' },
  { id: 'editor', label: 'Editor classics' },
  { id: 'pop', label: 'Pop & signature', note: 'Overrides class colors' },
];

export const THEMES: readonly ThemeSpec[] = [
  // ---- Classic & minimal (adaptive) ----
  {
    id: 'LIGHT',
    palette: 'basic-light',
    name: 'Basic Light',
    tagline: 'Clean alabaster and crisp slate',
    dark: false,
    group: 'classic',
    barColor: '#0F766E',
    swatches: ['#f5f6f8', '#ffffff', '#0f172a', '#0f766e'],
    overridesClassColor: false,
  },
  {
    id: 'DARK',
    palette: 'basic-dark',
    name: 'Basic Dark',
    tagline: 'Deep obsidian with calm contrast',
    dark: true,
    group: 'classic',
    barColor: '#090b0f',
    swatches: ['#090b0f', '#11141b', '#f1f5f9', '#5ec4b6'],
    overridesClassColor: false,
  },
  {
    id: 'PAPER',
    palette: 'paper',
    name: 'Paper',
    tagline: 'Warm study parchment with editorial serif headings',
    dark: false,
    group: 'classic',
    barColor: '#f4efe6',
    swatches: ['#f4efe6', '#fcfaf5', '#241f1a', '#0f766e'],
    overridesClassColor: false,
    flair: 'Serif',
  },
  {
    id: 'CHATGPT',
    palette: 'chatgpt',
    name: 'ChatGPT',
    tagline: 'Sleek matte charcoal minimalism',
    dark: true,
    group: 'classic',
    barColor: '#212121',
    swatches: ['#212121', '#2a2a2a', '#ececec', '#5ec4b6'],
    overridesClassColor: false,
  },
  {
    id: 'MIDNIGHT_OLED',
    palette: 'midnight-oled',
    name: 'Midnight OLED',
    tagline: 'True pitch black for late-night screens',
    dark: true,
    group: 'classic',
    barColor: '#000000',
    swatches: ['#000000', '#0c0e12', '#f8fafc', '#5ec4b6'],
    overridesClassColor: false,
  },

  // ---- Editor classics (adaptive, inspired by RStudio & VS Code) ----
  {
    id: 'CATPPUCCIN_LATTE',
    palette: 'catppuccin-latte',
    name: 'Catppuccin Latte',
    tagline: 'Soft cool mist and slate-iris ink',
    dark: false,
    group: 'editor',
    barColor: '#eff1f5',
    swatches: ['#eff1f5', '#fafbfe', '#4c4f69', '#0f766e'],
    overridesClassColor: false,
  },
  {
    id: 'SOLARIZED_LIGHT',
    palette: 'solarized-light',
    name: 'Solarized Light',
    tagline: 'Classic RStudio and VS Code warm cream',
    dark: false,
    group: 'editor',
    barColor: '#fdf6e3',
    swatches: ['#fdf6e3', '#fffdf7', '#073642', '#0f766e'],
    overridesClassColor: false,
  },
  {
    id: 'TOKYO_NIGHT',
    palette: 'tokyo-night',
    name: 'Tokyo Night',
    tagline: 'Deep storm indigo and moonlit text',
    dark: true,
    group: 'editor',
    barColor: '#16161e',
    swatches: ['#16161e', '#1a1b26', '#d5dcff', '#5ec4b6'],
    overridesClassColor: false,
  },
  {
    id: 'NORD',
    palette: 'nord',
    name: 'Nord',
    tagline: 'Calm arctic blue-slate from VS Code and RStudio',
    dark: true,
    group: 'editor',
    barColor: '#242933',
    swatches: ['#242933', '#2e3440', '#eceff4', '#5ec4b6'],
    overridesClassColor: false,
  },
  {
    id: 'CATPPUCCIN_MOCHA',
    palette: 'catppuccin-mocha',
    name: 'Catppuccin Mocha',
    tagline: 'Velvety twilight slate, CS favorite',
    dark: true,
    group: 'editor',
    barColor: '#181825',
    swatches: ['#181825', '#1e1e2e', '#cdd6f4', '#5ec4b6'],
    overridesClassColor: false,
  },
  {
    id: 'DRACULA',
    palette: 'dracula',
    name: 'Dracula',
    tagline: 'Rich charcoal-violet editor classic',
    dark: true,
    group: 'editor',
    barColor: '#1e1f29',
    swatches: ['#1e1f29', '#282a36', '#f8f8f2', '#5ec4b6'],
    overridesClassColor: false,
  },
  {
    id: 'GRUVBOX_DARK',
    palette: 'gruvbox-dark',
    name: 'Gruvbox Dark',
    tagline: 'Retro warm espresso with cream typography',
    dark: true,
    group: 'editor',
    barColor: '#1d2021',
    swatches: ['#1d2021', '#282828', '#ebdbb2', '#5ec4b6'],
    overridesClassColor: false,
    flair: 'Grotesk',
  },
  {
    id: 'SOLARIZED_DARK',
    palette: 'solarized-dark',
    name: 'Solarized Dark',
    tagline: 'Classic RStudio deep ocean slate',
    dark: true,
    group: 'editor',
    barColor: '#00212b',
    swatches: ['#00212b', '#002b36', '#dbe7e8', '#5ec4b6'],
    overridesClassColor: false,
  },

  // ---- Pop & signature (overrides class colors + custom fonts & UI flairs) ----
  {
    id: 'CLAUDE_CODE',
    palette: 'claude-code',
    name: 'Claude Code',
    tagline: 'Warm terminal charcoal, terracotta and mono headings',
    dark: true,
    group: 'pop',
    barColor: '#1a1816',
    swatches: ['#1a1816', '#23201d', '#f3ede4', '#d97757'],
    overridesClassColor: true,
    classAccentOverride: '#bf5736',
    flair: 'Mono',
  },
  {
    id: 'KAWAII_PINK',
    palette: 'kawaii-pink',
    name: 'Kawaii Pink',
    tagline: 'Sakura anime blush, rounded type and pixel hearts',
    dark: false,
    group: 'pop',
    barColor: '#fff1f6',
    swatches: ['#fff1f6', '#fffbfd', '#3b1e2d', '#cc3774'],
    overridesClassColor: true,
    classAccentOverride: '#cc3774',
    flair: 'Pixel ♡',
  },
  {
    id: 'CALICO_CAT',
    palette: 'calico-cat',
    name: 'Calico Cat',
    tagline: 'Warm milk cream, ginger patches and a hungry pixel kitty',
    dark: false,
    group: 'pop',
    barColor: '#fff6ec',
    swatches: ['#fff6ec', '#fffdfa', '#352014', '#b84d18'],
    overridesClassColor: true,
    classAccentOverride: '#b84d18',
    flair: 'Pixel cat',
  },
  {
    id: 'MATCHA_GHIBLI',
    palette: 'matcha-ghibli',
    name: 'Matcha Ghibli',
    tagline: 'Sunlit meadow cream, storybook serif and botanical accents',
    dark: false,
    group: 'pop',
    barColor: '#f2f5eb',
    swatches: ['#f2f5eb', '#fbfcf7', '#223023', '#3f7036'],
    overridesClassColor: true,
    classAccentOverride: '#3f7036',
    flair: 'Serif',
  },
  {
    id: 'DISCORD',
    palette: 'discord',
    name: 'Discord',
    tagline: 'Dark ash surfaces with classic blurple energy',
    dark: true,
    group: 'pop',
    barColor: '#1e1f22',
    swatches: ['#23252a', '#2b2d31', '#f2f3f5', '#5865f2'],
    overridesClassColor: true,
    classAccentOverride: '#5865f2',
    flair: 'Blurple',
  },
  {
    id: 'SPOTIFY',
    palette: 'spotify',
    name: 'Spotify',
    tagline: 'Midnight studio black with vibrant green spotlight',
    dark: true,
    group: 'pop',
    barColor: '#121212',
    swatches: ['#121212', '#181818', '#ffffff', '#1ed760'],
    overridesClassColor: true,
    classAccentOverride: '#16863f',
    flair: 'Studio',
  },
  {
    id: 'SYNTHWAVE',
    palette: 'synthwave',
    name: "Synthwave '84",
    tagline: 'Retro-future violet with neon grid glow',
    dark: true,
    group: 'pop',
    barColor: '#181128',
    swatches: ['#181128', '#221938', '#f5eeff', '#ff7edb'],
    overridesClassColor: true,
    classAccentOverride: '#c92fa5',
    flair: 'Neon',
  },
  {
    id: 'MINECRAFT',
    palette: 'minecraft',
    name: 'Minecraft',
    tagline: 'Deepslate stone, blocky corners and emerald green',
    dark: true,
    group: 'pop',
    barColor: '#181b17',
    swatches: ['#181b17', '#222620', '#edf4e9', '#5ee056'],
    overridesClassColor: true,
    classAccentOverride: '#367c2b',
    flair: 'Blocky',
  },
  {
    id: 'GOTH',
    palette: 'goth',
    name: 'Goth',
    tagline: 'Velvet obsidian, blood crimson and cathedral serif',
    dark: true,
    group: 'pop',
    barColor: '#0b090d',
    swatches: ['#0b090d', '#131018', '#ede6e8', '#b91c3c'],
    overridesClassColor: true,
    classAccentOverride: '#b91c3c',
    flair: 'Noir',
  },
  {
    id: 'CURSED',
    palette: 'cursed',
    name: 'Cursed',
    tagline: 'Deep-fried 1999 fever dream. Use at your own risk.',
    dark: false,
    group: 'pop',
    barColor: '#d4ff00',
    swatches: ['#d4ff00', '#fffb38', '#2b0047', '#c80064'],
    overridesClassColor: true,
    classAccentOverride: '#c80064',
    flair: 'DO NOT',
  },
];

const BY_ID = new Map<ThemeId, ThemeSpec>(THEMES.map((t) => [t.id, t]));

/** Validates a stored localStorage theme string; unknown or missing values fall back to SYSTEM. */
export function parseThemeMode(raw: string | null | undefined): ThemeMode {
  if (!raw || raw === 'SYSTEM') return 'SYSTEM';
  return BY_ID.has(raw as ThemeId) ? (raw as ThemeId) : 'SYSTEM';
}

/** Resolves a ThemeMode (including SYSTEM) to the concrete ThemeSpec active right now. */
export function resolveTheme(mode: ThemeMode, prefersDark: boolean): ThemeSpec {
  if (mode === 'SYSTEM') return BY_ID.get(prefersDark ? 'DARK' : 'LIGHT')!;
  return BY_ID.get(mode) ?? BY_ID.get(prefersDark ? 'DARK' : 'LIGHT')!;
}

/** Looks up a theme by concrete ID. */
export function themeById(id: ThemeId): ThemeSpec {
  return BY_ID.get(id)!;
}

/** Returns the accent hex a class should render with under the given active theme. */
export function resolveClassAccent(rawHex: string | null | undefined, theme: ThemeSpec): string | null | undefined {
  if (theme.overridesClassColor && theme.classAccentOverride) return theme.classAccentOverride;
  return rawHex;
}
