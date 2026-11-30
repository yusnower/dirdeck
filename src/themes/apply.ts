import type { CodeTheme, UiTheme } from './types';

/**
 * The themes on the document.
 *
 * Mantine carries the colours of the window, so the interface theme only
 * needs to announce itself. The code view is painted with CSS variables,
 * because its colours belong to the code theme and not to the window.
 */

/** The CSS variables of the code view. */
const CODE_VARIABLES: Record<string, keyof CodeTheme['viewer']> = {
  '--dd-code-bg': 'bg',
  '--dd-code-surface': 'surface',
  '--dd-code-text': 'text',
  '--dd-code-dimmed': 'dimmed',
  '--dd-code-line-number': 'lineNumber',
  '--dd-code-border': 'border',
  '--dd-code-hover': 'hover',
  '--dd-code-selection': 'selection',
  '--dd-code-add-bg': 'addBg',
  '--dd-code-del-bg': 'delBg',
  '--dd-code-add-text': 'addText',
  '--dd-code-del-text': 'delText',
  '--dd-code-hunk-bg': 'hunkBg',
  '--dd-code-hunk-text': 'hunkText',
};

/** Paint the code view with the colours of the code theme. */
export function applyCodeTheme(theme: CodeTheme): void {
  const style = document.documentElement.style;
  for (const [name, key] of Object.entries(CODE_VARIABLES)) {
    style.setProperty(name, theme.viewer[key]);
  }
  document.documentElement.setAttribute('data-dd-code-theme', theme.id);
}

/** Announce the interface theme on the document. */
export function applyUiTheme(theme: UiTheme): void {
  document.documentElement.setAttribute('data-dd-ui-theme', theme.id);
}
