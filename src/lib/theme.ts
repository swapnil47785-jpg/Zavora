export interface ThemePalette {
  defaultTheme: 'light' | 'dark';
  accentColor: string;
  accentColorDark: string;
}

export const DEFAULT_PALETTE: ThemePalette = {
  defaultTheme: 'light',
  accentColor: '#0E6F78',
  accentColorDark: '#2FA8B2',
};

const PALETTE_STORAGE_KEY = 'zavora_palette';

export function normalizeHex(raw: string | undefined | null, fallback: string): string {
  const trimmed = (raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toUpperCase();
  }
  return fallback;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = normalizeHex(hex, DEFAULT_PALETTE.accentColor).slice(1);
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export function deriveAccentHover(hex: string, isDark: boolean): string {
  const [r, g, b] = hexToRgb(hex);
  const shift = (ch: number) =>
    isDark
      ? Math.min(255, Math.round(ch + (255 - ch) * 0.16))
      : Math.max(0, Math.round(ch * 0.82));
  const toHex = (n: number) => n.toString(16).padStart(2, '0');
  return `#${toHex(shift(r))}${toHex(shift(g))}${toHex(shift(b))}`.toUpperCase();
}

export function hexToSoftRgba(hex: string, alpha: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

const DEFAULT_THEME_SEEN_KEY = 'zavora_default_theme_seen';

export function getServerInjectedPalette(): ThemePalette | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = (window as unknown as { __ZAVORA_INITIAL_PALETTE__?: Partial<ThemePalette> })
      .__ZAVORA_INITIAL_PALETTE__;
    if (!raw || typeof raw !== 'object') return null;
    return {
      defaultTheme: raw.defaultTheme === 'dark' ? 'dark' : 'light',
      accentColor: normalizeHex(raw.accentColor, DEFAULT_PALETTE.accentColor),
      accentColorDark: normalizeHex(raw.accentColorDark, DEFAULT_PALETTE.accentColorDark),
    };
  } catch {
    return null;
  }
}

export function loadCachedPalette(): ThemePalette {
  const serverPalette = getServerInjectedPalette();
  if (serverPalette) {
    saveCachedPalette(serverPalette);
    return serverPalette;
  }
  try {
    const raw = localStorage.getItem(PALETTE_STORAGE_KEY);
    if (!raw) return DEFAULT_PALETTE;
    const parsed = JSON.parse(raw) as Partial<ThemePalette>;
    return {
      defaultTheme: parsed.defaultTheme === 'dark' ? 'dark' : 'light',
      accentColor: normalizeHex(parsed.accentColor, DEFAULT_PALETTE.accentColor),
      accentColorDark: normalizeHex(parsed.accentColorDark, DEFAULT_PALETTE.accentColorDark),
    };
  } catch {
    return DEFAULT_PALETTE;
  }
}

export function saveCachedPalette(palette: ThemePalette): void {
  try {
    const safe: ThemePalette = {
      defaultTheme: palette.defaultTheme === 'dark' ? 'dark' : 'light',
      accentColor: normalizeHex(palette.accentColor, DEFAULT_PALETTE.accentColor),
      accentColorDark: normalizeHex(palette.accentColorDark, DEFAULT_PALETTE.accentColorDark),
    };
    localStorage.setItem(PALETTE_STORAGE_KEY, JSON.stringify(safe));
  } catch {
    // ignore storage quota errors
  }
}

export function markDefaultThemeSeen(defaultTheme: 'light' | 'dark'): boolean {
  try {
    const prev = localStorage.getItem(DEFAULT_THEME_SEEN_KEY);
    if (prev !== defaultTheme) {
      localStorage.setItem(DEFAULT_THEME_SEEN_KEY, defaultTheme);
      localStorage.removeItem('zavora_theme_manual');
      localStorage.setItem('zavora_theme', defaultTheme);
      return true;
    }
  } catch {
    // ignore
  }
  return false;
}

export function applyPaletteToDocument(palette: ThemePalette, theme: 'light' | 'dark'): void {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);

  const accent = isDark
    ? normalizeHex(palette.accentColorDark, DEFAULT_PALETTE.accentColorDark)
    : normalizeHex(palette.accentColor, DEFAULT_PALETTE.accentColor);
  const hover = deriveAccentHover(accent, isDark);
  const soft = hexToSoftRgba(accent, isDark ? 0.18 : 0.1);

  root.style.setProperty('--zavora-accent', accent);
  root.style.setProperty('--zavora-accent-hover', hover);
  root.style.setProperty('--zavora-accent-soft', soft);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) {
    meta.setAttribute('content', isDark ? '#0A0F13' : '#F3F6F6');
  }
}
