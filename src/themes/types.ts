/**
 * The themes of the app.
 *
 * The two axes are independent: the **interface theme** paints the chrome of
 * the window, the **code theme** paints the code view. The code theme follows
 * the VS Code model, so its syntax colours come from real TextMate scope
 * rules rather than an approximation.
 */

/** Whether a theme is meant for a dark or a light surface. */
export type ThemeType = 'dark' | 'light';

/** One rule of a VS Code theme: the scopes it matches and the colour. */
export interface TokenColorRule {
  name?: string;
  /** The scopes the rule applies to; a rule without a scope is the default. */
  scope?: string | string[];
  settings: {
    foreground?: string;
    background?: string;
    fontStyle?: string;
  };
}

/** The surfaces of the code view and of the diff. */
export interface ViewerTokens {
  bg: string;
  surface: string;
  text: string;
  dimmed: string;
  /** The colour of the line numbers. */
  lineNumber: string;
  border: string;
  hover: string;
  selection: string;
  addBg: string;
  delBg: string;
  addText: string;
  delText: string;
  hunkBg: string;
  hunkText: string;
}

/** The colours of the integrated terminal. */
export interface TerminalTokens {
  background: string | null;
  foreground: string | null;
  cursor: string | null;
  selectionBackground: string | null;
  black: string;
  red: string;
  green: string;
  yellow: string;
  blue: string;
  magenta: string;
  cyan: string;
  white: string;
  brightBlack: string;
  brightRed: string;
  brightGreen: string;
  brightYellow: string;
  brightBlue: string;
  brightMagenta: string;
  brightCyan: string;
  brightWhite: string;
}

/** A theme for the code view. */
export interface CodeTheme {
  id: string;
  name: string;
  type: ThemeType;
  viewer: ViewerTokens;
  terminal: TerminalTokens;
  /** The scope rules, in the VS Code format. */
  tokenColors: TokenColorRule[];
}

/** The colours of the window chrome. */
export interface UiPalette {
  /** The background of the window. */
  body: string;
  /** The background of the panels and the sidebars. */
  surface: string;
  /** The primary text colour. */
  text: string;
  /** The secondary text colour. */
  dimmed: string;
  /** The colour of the borders. */
  border: string;
  /** The background of a hovered row. */
  hover: string;
  /** The background of a selected row. */
  selection: string;
  /** The accent colour of the window. */
  accent: string;
}

/** A theme for the chrome of the window. */
export interface UiTheme {
  id: string;
  name: string;
  type: ThemeType;
  /** The accent colour, in both schemes. */
  accent: string;
  /** The palette of the window, in both schemes. */
  palette: {
    dark: UiPalette;
    light: UiPalette;
  };
}
