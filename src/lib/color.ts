/**
 * The colour helpers of the themes.
 *
 * The themes hand over a single accent colour; Mantine wants a palette of
 * ten shades. The ramp is built from the accent, so the accent is always
 * one of the shades and the window keeps the colour of the theme.
 */

/** The parts of a colour in the HSL space. */
export interface Hsl {
  h: number;
  s: number;
  l: number;
}

/** Read a `#rgb` or `#rrggbb` colour. */
export function hexToHsl(hex: string): Hsl {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => char + char)
          .join('')
      : value;
  const r = parseInt(full.slice(0, 2), 16) / 255;
  const g = parseInt(full.slice(2, 4), 16) / 255;
  const b = parseInt(full.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return { h: 0, s: 0, l };
  const s = l > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / delta) % 6;
  else if (max === g) h = (b - r) / delta + 2;
  else h = (r - g) / delta + 4;
  h *= 60;
  if (h < 0) h += 360;
  return { h, s, l };
}

/** Write a colour back as `#rrggbb`. */
export function hslToHex({ h, s, l }: Hsl): string {
  const chroma = (1 - Math.abs(2 * l - 1)) * s;
  const sector = (((h % 360) + 360) % 360) / 60;
  const x = chroma * (1 - Math.abs((sector % 2) - 1));
  const m = l - chroma / 2;
  let rgb: [number, number, number];
  if (sector < 1) rgb = [chroma, x, 0];
  else if (sector < 2) rgb = [x, chroma, 0];
  else if (sector < 3) rgb = [0, chroma, x];
  else if (sector < 4) rgb = [0, x, chroma];
  else if (sector < 5) rgb = [x, 0, chroma];
  else rgb = [chroma, 0, x];
  const part = (n: number) =>
    Math.max(0, Math.min(255, Math.round((n + m) * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${part(rgb[0])}${part(rgb[1])}${part(rgb[2])}`;
}

/** Read a colour as red, green and blue. */
function hexToRgb(hex: string): [number, number, number] {
  const value = hex.replace('#', '');
  const full =
    value.length === 3
      ? value
          .split('')
          .map((char) => char + char)
          .join('')
      : value;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/** Blend two colours; `amount` is how much of `b` ends up in the result. */
export function mix(a: string, b: string, amount: number): string {
  const first = hexToRgb(a);
  const second = hexToRgb(b);
  const part = (channel: number, other: number) =>
    Math.max(0, Math.min(255, Math.round(channel + (other - channel) * amount)))
      .toString(16)
      .padStart(2, '0');
  return `#${part(first[0], second[0])}${part(first[1], second[1])}${part(first[2], second[2])}`;
}

/** A colour with an alpha channel. */
export function withAlpha(hex: string, opacity: number): string {
  const [r, g, b] = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${opacity})`;
}

/** How bright a colour is, from 0 (black) to 1 (white). */
export function luminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((channel) => channel / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/**
 * The ten shades of a colour, from the lightest to the darkest.
 *
 * Mantine uses the sixth shade on a light surface and the seventh on a dark
 * one, so the accent itself is the sixth shade and the seventh is only a
 * touch darker.
 */
export function colorPalette(accent: string): string[] {
  const { h, s, l } = hexToHsl(accent);
  const at = (lightness: number, saturation: number) =>
    hslToHex({
      h,
      s: Math.min(1, Math.max(0, saturation)),
      l: Math.min(1, Math.max(0, lightness)),
    });
  return [
    at(Math.min(0.96, l + 0.4), s * 0.4),
    at(Math.min(0.9, l + 0.3), s * 0.55),
    at(Math.min(0.84, l + 0.21), s * 0.7),
    at(Math.min(0.76, l + 0.12), s * 0.85),
    at(Math.max(0.22, l + 0.04), s * 0.95),
    at(Math.max(0.18, l - 0.04), s),
    at(l, s),
    at(Math.max(0.14, l - 0.08), s * 1.05),
    at(Math.max(0.12, l - 0.16), s * 1.1),
    at(Math.max(0.1, l - 0.24), s * 1.15),
  ];
}
