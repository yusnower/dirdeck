/**
 * The themes of the app.
 *
 * The two axes are independent: the **interface theme** paints the chrome of
 * the window, the **code theme** paints the code view. Both come from VS
 * Code, so the app looks like the editor the user already knows — and both
 * can be any theme the user has, because the community adds new ones every
 * day.
 *
 * The **icon theme** is a third thing of its own: it says which icon belongs
 * to which file. The icons of the app are used for everything a theme does
 * not name.
 */
import { useComputedColorScheme } from '@mantine/core';
import { useAppStore } from '@/stores/app-store';
import { DEFAULT_CODE_THEME_ID, DEFAULT_ICON_THEME_ID, DEFAULT_UI_THEME_ID } from './defaults';
import type { CodeTheme, ThemeType, UiTheme } from './types';
import { iconThemeForScheme, type IconTheme } from './icons';
import { themeById, useIconThemes, useThemes } from './store';

export type { ParsedTheme } from './parse';
export {
  assetPathsOf,
  fontCharacter,
  iconDefinition,
  iconIdForFile,
  iconIdForFolder,
  iconThemeForScheme,
} from './icons';
export type { IconDefinition, IconFont, IconTheme, IconThemeVariant } from './icons';
export { deriveLight, deriveDark, partnerThemeId, themeType } from './parse';
export {
  ensureThemes,
  refreshThemes,
  setThemes,
  subscribeThemes,
  useIconThemes,
  useThemes,
} from './store';
export {
  clearIconAssets,
  fontFamily,
  iconFont,
  iconImage,
  isIconReady,
  loadIconFont,
  loadIconImage,
  useIconAssets,
} from './icon-assets';

export { DEFAULT_CODE_THEME_ID, DEFAULT_ICON_THEME_ID, DEFAULT_UI_THEME_ID } from './defaults';

/** The code theme of the current preferences. */
export function useCodeTheme(): CodeTheme {
  const themes = useThemes();
  const id = useAppStore((state) => state.prefs?.codeTheme);
  return themeById(themes, id ?? DEFAULT_CODE_THEME_ID).code;
}

/** The interface theme of the current preferences. */
export function useUiTheme(): UiTheme {
  const themes = useThemes();
  const id = useAppStore((state) => state.prefs?.uiTheme);
  return themeById(themes, id ?? DEFAULT_UI_THEME_ID).ui;
}

/**
 * The icon theme of the current preferences.
 *
 * `null` means the icons of the app are used, which is the case when no
 * icon theme is picked.
 */
export function useIconTheme(): IconTheme | null {
  const themes = useIconThemes();
  const id = useAppStore((state) => state.prefs?.iconTheme);
  // An empty value means the icons of the app; a theme that is not installed
  // falls back to the default one.
  if (id === '') return null;
  const wanted = id ?? DEFAULT_ICON_THEME_ID;
  return themes.find((theme) => theme.id === wanted) ?? null;
}

/** The scheme of the window, for the themes that have one for it. */
export function useThemeScheme(): ThemeType {
  return useComputedColorScheme('light');
}

/**
 * The rules of the icon theme for the current scheme.
 *
 * A theme may have another set of icons for the light scheme.
 */
export function useIconVariant() {
  const theme = useIconTheme();
  const scheme = useThemeScheme();
  if (!theme) return null;
  return iconThemeForScheme(theme, scheme);
}

/** The options of the theme pickers. */
export function themeOptions(themes: { id: string; name: string }[]) {
  return themes.map((theme) => ({ value: theme.id, label: theme.name }));
}
