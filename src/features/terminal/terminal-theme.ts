import type { ITheme } from '@xterm/xterm';
import { IS_WINDOWS, monoFontStack } from '@/lib/fonts';
import type { CodeTheme } from '@/themes/types';

/**
 * The terminal palette.
 *
 * The terminal is a text surface, so it follows the code theme: the ANSI
 * colours come from the theme and the background matches the code view, so
 * the terminal sits flush with the code preview instead of looking like a
 * second, slightly different pane.
 */

export const TERMINAL_FONT_FAMILY = IS_WINDOWS
  ? monoFontStack()
  : "'SFMono-Regular', 'SF Mono', Menlo, Consolas, 'Liberation Mono', 'Courier New', monospace";

export function terminalTheme(theme: CodeTheme): ITheme {
  const tokens = theme.terminal;
  const background = tokens.background ?? theme.viewer.bg;
  const foreground = tokens.foreground ?? theme.viewer.text;
  return {
    background,
    foreground,
    cursor: tokens.cursor ?? foreground,
    cursorAccent: background,
    selectionBackground: tokens.selectionBackground ?? theme.viewer.selection,
    black: tokens.black,
    red: tokens.red,
    green: tokens.green,
    yellow: tokens.yellow,
    blue: tokens.blue,
    magenta: tokens.magenta,
    cyan: tokens.cyan,
    white: tokens.white,
    brightBlack: tokens.brightBlack,
    brightRed: tokens.brightRed,
    brightGreen: tokens.brightGreen,
    brightYellow: tokens.brightYellow,
    brightBlue: tokens.brightBlue,
    brightMagenta: tokens.brightMagenta,
    brightCyan: tokens.brightCyan,
    brightWhite: tokens.brightWhite,
  };
}
