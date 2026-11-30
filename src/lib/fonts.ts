/**
 * The fonts the interface can use.
 *
 * The settings only store the name of a stack; the stack itself lives here, so
 * a font is never assembled from an unvalidated string.
 *
 * The system choice follows the platform. The other choices have fallbacks
 * so they can also be used on a platform without the selected font.
 */

export interface FontOption {
  value: string;
  label: string;
  stack: string;
}

export const IS_WINDOWS =
  typeof navigator !== 'undefined' && /\bWindows\b/i.test(navigator.userAgent);

const WINDOWS_UI_STACK =
  '"Segoe UI Variable", "Segoe UI Variable Text", "Segoe UI", "Microsoft YaHei UI", system-ui, sans-serif';
const WINDOWS_MONO_STACK = '"Cascadia Mono", Consolas, "Microsoft YaHei UI", monospace';

/** The font of the interface. */
export const UI_FONTS: FontOption[] = [
  {
    value: 'system',
    label: 'System',
    stack:
      '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  },
  {
    value: 'helvetica',
    label: 'Helvetica / Arial',
    stack: '"Helvetica Neue", Helvetica, Arial, "Liberation Sans", sans-serif',
  },
  {
    value: 'verdana',
    label: 'Verdana',
    stack: 'Verdana, "DejaVu Sans", Geneva, Tahoma, sans-serif',
  },
  {
    value: 'monospace',
    label: 'Monospace',
    stack: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", monospace',
  },
];

/** The font of the code, the paths and the diff. */
export const MONO_FONTS: FontOption[] = [
  {
    value: 'system',
    label: 'System Mono',
    stack: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
  },
  {
    value: 'menlo',
    label: 'Menlo / Monaco',
    stack: 'Menlo, Monaco, "SF Mono", Consolas, monospace',
  },
  {
    value: 'consolas',
    label: 'Consolas',
    stack: 'Consolas, "Cascadia Mono", Menlo, monospace',
  },
  {
    value: 'courier',
    label: 'Courier New',
    stack: '"Courier New", Courier, monospace',
  },
];

export const DEFAULT_UI_FONT = 'system';
export const DEFAULT_MONO_FONT = 'system';

/**
 * The size of the interface text, in pixels.
 *
 * The size is the anchor of the whole interface: everything — the tree, the
 * panels, the code — is scaled by the same factor, so the window stays
 * proportional.
 */
export const DEFAULT_UI_FONT_SIZE = 13;
export const MIN_UI_FONT_SIZE = 11;
export const MAX_UI_FONT_SIZE = 20;

/** The stack of the interface font, falling back to the platform font. */
export function uiFontStack(value?: string | null, windows = IS_WINDOWS): string {
  const selected = UI_FONTS.find((font) => font.value === value);
  if (windows && (!selected || selected.value === DEFAULT_UI_FONT)) return WINDOWS_UI_STACK;
  return selected?.stack ?? UI_FONTS[0].stack;
}

/** The stack of the code font, falling back to the platform monospace font. */
export function monoFontStack(value?: string | null, windows = IS_WINDOWS): string {
  const selected = MONO_FONTS.find((font) => font.value === value);
  if (windows && (!selected || selected.value === DEFAULT_MONO_FONT)) return WINDOWS_MONO_STACK;
  return selected?.stack ?? MONO_FONTS[0].stack;
}

/** The interface size, clamped to the range the interface can render. */
export function uiFontSizeValue(value?: number | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_UI_FONT_SIZE;
  return Math.min(MAX_UI_FONT_SIZE, Math.max(MIN_UI_FONT_SIZE, Math.round(value)));
}

/** The factor the interface is scaled by, for a given size. */
export function uiScaleFromSize(size?: number | null): number {
  return uiFontSizeValue(size) / DEFAULT_UI_FONT_SIZE;
}

/**
 * The size of the code, in pixels.
 *
 * The code is read for hours, so it has a size of its own: the interface
 * scale zooms the whole window, but the size of the code is what the reader
 * asks for.
 */
export const DEFAULT_CODE_FONT_SIZE = IS_WINDOWS ? 14 : 13;
export const MIN_CODE_FONT_SIZE = 10;
export const MAX_CODE_FONT_SIZE = 24;

/** The size of the code, clamped to the range that can be read. */
export function codeFontSizeValue(value?: number | null): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return DEFAULT_CODE_FONT_SIZE;
  return Math.min(MAX_CODE_FONT_SIZE, Math.max(MIN_CODE_FONT_SIZE, Math.round(value)));
}

/**
 * The size of the code as the stylesheet sees it.
 *
 * The window is zoomed by the interface scale, so the size is divided by it:
 * what the reader sees is the size they picked.
 */
export function codeFontSizePx(size?: number | null, uiSize?: number | null): number {
  return codeFontSizeValue(size) / uiScaleFromSize(uiSize);
}

/** The height of a line of code, in the space of the stylesheet. */
export function codeLineHeight(size?: number | null, uiSize?: number | null): number {
  return Math.round(codeFontSizePx(size, uiSize) * 1.6);
}

/** The height of a row of the diff, in the space of the stylesheet. */
export function diffLineHeight(size?: number | null, uiSize?: number | null): number {
  return Math.round(codeFontSizePx(size, uiSize) * 1.8);
}
