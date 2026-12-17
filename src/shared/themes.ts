/**
 * Theme engine data. A theme is a small set of design tokens. The renderer turns the active
 * theme (plus the user's appearance overrides) into CSS custom properties.
 */

export interface ThemeColors {
  /** Window background base colour, shown under the glass panels. */
  base: string;
  /** Three colours used by the animated background gradient. */
  gradient: [string, string, string];
  /** Panel surface (glass tint). */
  surface: string;
  /** Raised surface: inputs, hovered items, active tab. */
  surfaceRaised: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentText: string;
  danger: string;
  success: string;
  warning: string;
}

export interface Theme {
  id: string;
  name: string;
  /** 'system' themes pick their light or dark palette from the OS. */
  scheme: 'dark' | 'light' | 'system';
  dark: ThemeColors;
  light: ThemeColors;
  /** Default glass tuning for the theme. */
  glass: { opacity: number; blur: number; saturation: number };
  radius: number;
  builtIn: boolean;
}

const darkBase: ThemeColors = {
  base: '#0b0d12',
  gradient: ['#1d2b64', '#3a1c71', '#0f3443'],
  surface: 'rgba(22, 25, 34, 0.62)',
  surfaceRaised: 'rgba(255, 255, 255, 0.08)',
  border: 'rgba(255, 255, 255, 0.10)',
  text: '#f4f6fb',
  textMuted: 'rgba(244, 246, 251, 0.58)',
  accent: '#7c9cff',
  accentText: '#0b0d12',
  danger: '#ff6b6b',
  success: '#4ade80',
  warning: '#fbbf24',
};

const lightBase: ThemeColors = {
  base: '#eef1f7',
  gradient: ['#c9d6ff', '#e2e2e2', '#fbd3e9'],
  surface: 'rgba(255, 255, 255, 0.62)',
  surfaceRaised: 'rgba(0, 0, 0, 0.05)',
  border: 'rgba(15, 23, 42, 0.10)',
  text: '#0f172a',
  textMuted: 'rgba(15, 23, 42, 0.55)',
  accent: '#3b6cff',
  accentText: '#ffffff',
  danger: '#dc2626',
  success: '#16a34a',
  warning: '#d97706',
};

function theme(
  id: string,
  name: string,
  scheme: Theme['scheme'],
  dark: Partial<ThemeColors>,
  light: Partial<ThemeColors>,
  glass: Theme['glass'] = { opacity: 0.62, blur: 28, saturation: 1.6 },
  radius = 14,
): Theme {
  return {
    id,
    name,
    scheme,
    dark: { ...darkBase, ...dark },
    light: { ...lightBase, ...light },
    glass,
    radius,
    builtIn: true,
  };
}

export const BUILT_IN_THEMES: Theme[] = [
  theme('liquid-glass', 'Liquid Glass', 'system', {}, {}, { opacity: 0.5, blur: 36, saturation: 1.8 }, 16),
  theme(
    'midnight-black',
    'Midnight Black',
    'dark',
    {
      base: '#05060a',
      gradient: ['#0f172a', '#111827', '#1e1b4b'],
      surface: 'rgba(12, 14, 20, 0.78)',
      accent: '#a5b4fc',
    },
    {},
    { opacity: 0.78, blur: 24, saturation: 1.3 },
  ),
  theme(
    'pure-white',
    'Pure White',
    'light',
    {},
    {
      base: '#ffffff',
      gradient: ['#f8fafc', '#eef2ff', '#fdf2f8'],
      surface: 'rgba(255, 255, 255, 0.82)',
      accent: '#111827',
      accentText: '#ffffff',
    },
    { opacity: 0.82, blur: 20, saturation: 1.2 },
  ),
  theme('aurora', 'Aurora', 'dark', {
    base: '#06121a',
    gradient: ['#00c9a7', '#845ec2', '#0081cf'],
    surface: 'rgba(8, 24, 32, 0.55)',
    accent: '#5eead4',
  }, {}),
  theme(
    'cyberpunk',
    'Cyberpunk',
    'dark',
    {
      base: '#0d0221',
      gradient: ['#ff007f', '#0d0221', '#00f0ff'],
      surface: 'rgba(20, 4, 40, 0.66)',
      border: 'rgba(255, 0, 127, 0.28)',
      accent: '#fcee0a',
      accentText: '#0d0221',
      text: '#e8f9ff',
    },
    {},
    { opacity: 0.66, blur: 18, saturation: 2 },
    6,
  ),
  theme(
    'oled-black',
    'OLED Black',
    'dark',
    {
      base: '#000000',
      gradient: ['#000000', '#000000', '#050505'],
      surface: 'rgba(0, 0, 0, 0.94)',
      surfaceRaised: 'rgba(255, 255, 255, 0.07)',
      border: 'rgba(255, 255, 255, 0.08)',
      accent: '#ffffff',
      accentText: '#000000',
    },
    {},
    { opacity: 0.94, blur: 0, saturation: 1 },
  ),
  theme(
    'macos',
    'macOS Style',
    'system',
    { base: '#1e1e1e', gradient: ['#2c2c2e', '#1c1c1e', '#3a3a3c'], accent: '#0a84ff', accentText: '#ffffff' },
    { base: '#f5f5f7', gradient: ['#ffffff', '#f2f2f7', '#e5e5ea'], accent: '#007aff' },
    { opacity: 0.55, blur: 30, saturation: 1.8 },
    10,
  ),
  theme(
    'windows-fluent',
    'Windows Fluent',
    'system',
    { base: '#202020', gradient: ['#1f2a44', '#202020', '#2b2b2b'], accent: '#60cdff', accentText: '#000000' },
    { base: '#f3f3f3', gradient: ['#dce6f5', '#f3f3f3', '#eaeaea'], accent: '#005fb8' },
    { opacity: 0.7, blur: 30, saturation: 1.25 },
    8,
  ),
  theme('tokyo-night', 'Tokyo Night', 'dark', {
    base: '#1a1b26',
    gradient: ['#24283b', '#1a1b26', '#414868'],
    surface: 'rgba(26, 27, 38, 0.7)',
    text: '#c0caf5',
    textMuted: 'rgba(192, 202, 245, 0.55)',
    accent: '#7aa2f7',
    accentText: '#1a1b26',
    danger: '#f7768e',
    success: '#9ece6a',
    warning: '#e0af68',
  }, {}),
  theme('nord', 'Nord', 'system', {
    base: '#2e3440',
    gradient: ['#3b4252', '#2e3440', '#434c5e'],
    surface: 'rgba(46, 52, 64, 0.7)',
    text: '#eceff4',
    textMuted: 'rgba(236, 239, 244, 0.6)',
    accent: '#88c0d0',
    accentText: '#2e3440',
    danger: '#bf616a',
    success: '#a3be8c',
    warning: '#ebcb8b',
  }, {
    base: '#eceff4',
    gradient: ['#e5e9f0', '#eceff4', '#d8dee9'],
    text: '#2e3440',
    accent: '#5e81ac',
  }),
  theme(
    'minimal',
    'Minimal',
    'system',
    { gradient: ['#111111', '#111111', '#111111'], surface: 'rgba(17, 17, 17, 0.96)', accent: '#e5e5e5', accentText: '#111111' },
    { gradient: ['#fafafa', '#fafafa', '#fafafa'], surface: 'rgba(250, 250, 250, 0.96)', accent: '#171717' },
    { opacity: 0.96, blur: 0, saturation: 1 },
    8,
  ),
  theme('system', 'System Adaptive', 'system', {}, {}, { opacity: 0.6, blur: 28, saturation: 1.5 }),
  theme('ocean', 'Ocean', 'system', {
    base: '#04141f',
    gradient: ['#0b3d5c', '#05668d', '#022b3a'],
    surface: 'rgba(5, 28, 42, 0.62)',
    text: '#e6f6ff',
    textMuted: 'rgba(230, 246, 255, 0.6)',
    accent: '#4cc9f0',
    accentText: '#04141f',
  }, {
    base: '#eef8fc',
    gradient: ['#caf0f8', '#ade8f4', '#e0fbfc'],
    accent: '#0077b6',
  }),
  theme(
    'graphite',
    'Graphite',
    'dark',
    {
      base: '#151618',
      gradient: ['#26282c', '#1b1c1f', '#2f3136'],
      surface: 'rgba(30, 31, 35, 0.82)',
      surfaceRaised: 'rgba(255, 255, 255, 0.07)',
      text: '#e8e9eb',
      textMuted: 'rgba(232, 233, 235, 0.56)',
      accent: '#a3aab5',
      accentText: '#151618',
    },
    {},
    { opacity: 0.82, blur: 16, saturation: 1.05 },
    10,
  ),
  theme('emerald', 'Emerald', 'system', {
    base: '#04150f',
    gradient: ['#064e3b', '#065f46', '#022c22'],
    surface: 'rgba(4, 32, 24, 0.62)',
    text: '#ecfdf5',
    textMuted: 'rgba(236, 253, 245, 0.6)',
    accent: '#34d399',
    accentText: '#04150f',
  }, {
    base: '#effaf5',
    gradient: ['#d1fae5', '#a7f3d0', '#ecfdf5'],
    accent: '#047857',
  }),
  theme(
    'frost',
    'Frost',
    'light',
    {},
    {
      base: '#f3f8fc',
      gradient: ['#e3f2fd', '#f8fbff', '#dbeafe'],
      surface: 'rgba(255, 255, 255, 0.55)',
      border: 'rgba(30, 64, 120, 0.12)',
      text: '#0c1a2b',
      accent: '#2563eb',
    },
    { opacity: 0.55, blur: 40, saturation: 1.4 },
    16,
  ),
  theme('sunset', 'Sunset', 'dark', {
    base: '#1a0b14',
    gradient: ['#ff7e5f', '#a8336b', '#2b1055'],
    surface: 'rgba(36, 12, 30, 0.6)',
    text: '#fff3ec',
    textMuted: 'rgba(255, 243, 236, 0.6)',
    accent: '#ffb38a',
    accentText: '#1a0b14',
  }, {}),
  theme(
    'monochrome',
    'Monochrome',
    'system',
    {
      base: '#0a0a0a',
      gradient: ['#1a1a1a', '#0a0a0a', '#262626'],
      surface: 'rgba(16, 16, 16, 0.9)',
      border: 'rgba(255, 255, 255, 0.14)',
      accent: '#fafafa',
      accentText: '#0a0a0a',
      danger: '#f5f5f5',
      success: '#d4d4d4',
      warning: '#a3a3a3',
    },
    {
      base: '#fafafa',
      gradient: ['#f5f5f5', '#ffffff', '#e5e5e5'],
      surface: 'rgba(255, 255, 255, 0.9)',
      border: 'rgba(0, 0, 0, 0.14)',
      text: '#0a0a0a',
      accent: '#0a0a0a',
      accentText: '#fafafa',
      danger: '#171717',
      success: '#404040',
      warning: '#525252',
    },
    { opacity: 0.9, blur: 8, saturation: 0 },
    6,
  ),
  theme(
    'paper',
    'Paper',
    'light',
    {},
    {
      base: '#f6f1e7',
      gradient: ['#f6f1e7', '#efe6d4', '#f9f5ec'],
      surface: 'rgba(251, 248, 241, 0.94)',
      surfaceRaised: 'rgba(84, 62, 30, 0.06)',
      border: 'rgba(84, 62, 30, 0.14)',
      text: '#2b2418',
      textMuted: 'rgba(43, 36, 24, 0.58)',
      accent: '#9a3412',
      accentText: '#fffaf0',
    },
    { opacity: 0.94, blur: 0, saturation: 1 },
    8,
  ),
  theme(
    'liquid-crystal',
    'Liquid Crystal',
    'system',
    {
      base: '#090b14',
      gradient: ['#6d5dfc', '#22d3ee', '#f472b6'],
      surface: 'rgba(18, 20, 36, 0.42)',
      border: 'rgba(255, 255, 255, 0.16)',
      accent: '#a5f3fc',
      accentText: '#090b14',
    },
    {
      base: '#f4f6ff',
      gradient: ['#c7d2fe', '#a5f3fc', '#fbcfe8'],
      surface: 'rgba(255, 255, 255, 0.42)',
      border: 'rgba(255, 255, 255, 0.6)',
      accent: '#4f46e5',
    },
    { opacity: 0.42, blur: 44, saturation: 2.1 },
    20,
  ),
];

/** Groups for the theme gallery. */
export type ThemeKind = 'dark' | 'light' | 'both';
export function themeKind(theme: Theme): ThemeKind {
  return theme.scheme === 'system' ? 'both' : theme.scheme;
}

export function findTheme(id: string, custom: Theme[] = []): Theme {
  return (
    custom.find((t) => t.id === id) ??
    BUILT_IN_THEMES.find((t) => t.id === id) ??
    (BUILT_IN_THEMES[0] as Theme)
  );
}

export function resolveScheme(theme: Theme, colorMode: 'system' | 'dark' | 'light', systemDark: boolean): 'dark' | 'light' {
  if (theme.scheme !== 'system') return theme.scheme;
  if (colorMode === 'system') return systemDark ? 'dark' : 'light';
  return colorMode;
}

/** Creates an editable copy of a theme, used by the "duplicate / create theme" flow. */
export function cloneTheme(source: Theme, id: string, name: string): Theme {
  return {
    ...structuredClone(source),
    id,
    name,
    builtIn: false,
  };
}
