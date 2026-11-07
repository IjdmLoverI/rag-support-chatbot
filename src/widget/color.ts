type Rgb = [number, number, number];

export function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = Number.parseInt(m[1] as string, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b].map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, "0")).join("")}`;
}

function luminance([r, g, b]: Rgb): number {
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

function mix(a: Rgb, b: Rgb, t: number): Rgb {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/** Darkens (or lightens) a colour until it reaches the contrast ratio against a background. */
function ensureContrast(color: Rgb, background: Rgb, ratio: number): Rgb {
  const target: Rgb = luminance(background) > 0.5 ? [0, 0, 0] : [255, 255, 255];
  let c = color;
  for (let step = 0; step < 20 && contrast(c, background) < ratio; step++) c = mix(c, target, 0.1);
  return c;
}

export interface ThemeColors {
  accent: string;
  onAccent: string;
  accentHover: string;
  /** Accent usable as text on the light panel (4.5:1). */
  accentText: string;
  /** Accent usable as text on the dark panel. */
  accentTextDark: string;
}

/**
 * Any brand colour works: text on the accent switches between white and near-black, and links
 * in the accent colour are adjusted until they meet WCAG AA on the panel background.
 */
export function themeFrom(hex: string): ThemeColors {
  let accent = parseHex(hex) ?? ([15, 118, 110] as Rgb);
  const white: Rgb = [255, 255, 255];
  const ink: Rgb = [17, 24, 39];
  // Buttons need 4.5:1 for their label; nudge mid-tone brand colours until one side passes.
  if (contrast(accent, white) < 4.5 && contrast(accent, ink) < 4.5) accent = ensureContrast(accent, white, 4.5);
  const onAccent = contrast(accent, white) >= contrast(accent, ink) ? white : ink;
  const hover = mix(accent, onAccent === white ? [0, 0, 0] : white, 0.12);
  return {
    accent: toHex(accent),
    onAccent: toHex(onAccent),
    accentHover: toHex(hover),
    accentText: toHex(ensureContrast(accent, white, 4.6)),
    accentTextDark: toHex(ensureContrast(accent, [24, 27, 34], 4.6)),
  };
}
