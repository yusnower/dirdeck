import type { ThemeType } from './types';

/**
 * The icon themes of VS Code.
 *
 * An icon theme is a JSON file that says which icon belongs to which file:
 * the icons are either images next to the theme file, or characters of a
 * font that comes with it. The rules are the ones of VS Code, so a theme of
 * the community works the way it works there.
 */

/** One icon of a theme. */
export interface IconDefinition {
  /** The image of the icon, relative to the theme file. */
  iconPath?: string;
  /** The character of the icon, written as `\\f016`. */
  fontCharacter?: string;
  /** The font the character belongs to. */
  fontId?: string;
  /** The colour of the character. */
  fontColor?: string;
}

/** A font that comes with a theme. */
export interface IconFont {
  id: string;
  /** The size of the font, as VS Code writes it (`120%`). */
  size?: string;
  src: { format?: string; path: string }[];
}

/** The parts of a theme that a scheme may replace. */
export interface IconThemeVariant {
  iconDefinitions?: Record<string, IconDefinition>;
  /** The icon of a file the theme does not name. */
  fileIcon?: string;
  /** The icon of a folder the theme does not name. */
  folderIcon?: string;
  /** The icon of an open folder. */
  folderExpandedIcon?: string;
  extensions?: Record<string, string>;
  fileIcons?: Record<string, string>;
  folderNames?: Record<string, string>;
  folderNamesExpand?: Record<string, string>;
  languageIds?: Record<string, string>;
}

/** An icon theme of the app. */
export interface IconTheme extends IconThemeVariant {
  id: string;
  name: string;
  /** The file the theme was read from, relative to the themes directory. */
  file: string;
  /** `shipped` or `user`. */
  kind: string;
  fonts: IconFont[];
  light?: IconThemeVariant;
  highContrast?: IconThemeVariant;
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
}

/**
 * A map of names.
 *
 * A theme that does not have the map at all is `undefined` and not an empty
 * one, so the other spelling of a rule can be used instead.
 */
function asStringMap(value: unknown): Record<string, string> | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const out: Record<string, string> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) {
    if (typeof entry === 'string') out[key] = entry;
  }
  return out;
}

function asDefinitions(value: unknown): Record<string, IconDefinition> {
  const out: Record<string, IconDefinition> = {};
  for (const [key, entry] of Object.entries(asRecord(value))) {
    const definition = asRecord(entry);
    const icon: IconDefinition = {};
    if (typeof definition.iconPath === 'string') icon.iconPath = definition.iconPath;
    if (typeof definition.fontCharacter === 'string') {
      icon.fontCharacter = definition.fontCharacter;
    }
    if (typeof definition.fontId === 'string') icon.fontId = definition.fontId;
    if (typeof definition.fontColor === 'string') icon.fontColor = definition.fontColor;
    out[key] = icon;
  }
  return out;
}

function asFonts(value: unknown): IconFont[] {
  const fonts: IconFont[] = [];
  for (const entry of Array.isArray(value) ? value : []) {
    const font = asRecord(entry);
    if (typeof font.id !== 'string') continue;
    const src = [];
    for (const source of Array.isArray(font.src) ? font.src : []) {
      const item = asRecord(source);
      if (typeof item.path !== 'string') continue;
      src.push({
        format: typeof item.format === 'string' ? item.format : undefined,
        path: item.path,
      });
    }
    fonts.push({
      id: font.id,
      size: typeof font.size === 'string' ? font.size : undefined,
      src,
    });
  }
  return fonts;
}

function asVariant(value: unknown): IconThemeVariant {
  const variant = asRecord(value);
  return {
    iconDefinitions: asDefinitions(variant.iconDefinitions),
    // A theme may write the rules the old way, with `fileExtensions` and
    // `fileNames`; many of the themes of the community do.
    // A theme writes the icon of a file as `file` and the icon of a folder as
    // `folder`; they are the icons of the theme, not the file it lives in.
    fileIcon: typeof variant.file === 'string' ? variant.file : undefined,
    folderIcon: typeof variant.folder === 'string' ? variant.folder : undefined,
    folderExpandedIcon:
      typeof variant.folderExpanded === 'string' ? variant.folderExpanded : undefined,
    extensions: asStringMap(variant.extensions) ?? asStringMap(variant.fileExtensions),
    fileIcons: asStringMap(variant.fileIcons) ?? asStringMap(variant.fileNames),
    folderNames: asStringMap(variant.folderNames),
    folderNamesExpand:
      asStringMap(variant.folderNamesExpand) ?? asStringMap(variant.folderNamesExpanded),
    languageIds: asStringMap(variant.languageIds),
  };
}

/** Read an icon theme out of the file of the user. */
export function parseIconTheme(
  id: string,
  name: string,
  file: string,
  raw: unknown,
  kind = 'user',
): IconTheme {
  const theme = asRecord(raw);
  return {
    id,
    name,
    file,
    kind,
    fonts: asFonts(theme.fonts),
    ...asVariant(theme),
    light: theme.light ? asVariant(theme.light) : undefined,
    highContrast: theme.highContrast ? asVariant(theme.highContrast) : undefined,
  };
}

/**
 * The character of a font icon.
 *
 * A theme writes it as `\\f016`: the backslash and the number are the code
 * point of the character, in the private use area of the font.
 */
export function fontCharacter(value: string): string {
  const match = /^\\([0-9a-fA-F]{4,6})$/.exec(value);
  if (match) return String.fromCodePoint(Number.parseInt(match[1], 16));
  return value;
}

/** The theme of a scheme: a theme may have another set of icons for it. */
export function iconThemeForScheme(theme: IconTheme, type: ThemeType): IconThemeVariant {
  const variant = type === 'light' ? theme.light : undefined;
  if (!variant) return theme;
  return {
    iconDefinitions: { ...theme.iconDefinitions, ...(variant.iconDefinitions ?? {}) },
    fileIcon: variant.fileIcon ?? theme.fileIcon,
    folderIcon: variant.folderIcon ?? theme.folderIcon,
    folderExpandedIcon: variant.folderExpandedIcon ?? theme.folderExpandedIcon,
    extensions: { ...theme.extensions, ...(variant.extensions ?? {}) },
    fileIcons: { ...theme.fileIcons, ...(variant.fileIcons ?? {}) },
    folderNames: { ...theme.folderNames, ...(variant.folderNames ?? {}) },
    folderNamesExpand: {
      ...theme.folderNamesExpand,
      ...(variant.folderNamesExpand ?? {}),
    },
    languageIds: { ...theme.languageIds, ...(variant.languageIds ?? {}) },
  };
}

/**
 * The icon of a file.
 *
 * The rules are the ones of VS Code: the name of the file first, then its
 * extension, then its language, and the icon of the theme for everything
 * else.
 */
export function iconIdForFile(
  variant: IconThemeVariant,
  name: string,
  extension: string,
  languageId?: string | null,
): string | null {
  const exact = variant.fileIcons?.[name];
  if (exact) return exact;
  const lower = variant.fileIcons?.[name.toLowerCase()];
  if (lower) return lower;
  const byExtension = variant.extensions?.[extension];
  if (byExtension) return byExtension;
  const byLanguage = languageId ? variant.languageIds?.[languageId] : undefined;
  if (byLanguage) return byLanguage;
  return variant.fileIcon ?? null;
}

/** The icon of a folder. */
export function iconIdForFolder(
  variant: IconThemeVariant,
  name: string,
  expanded: boolean,
): string | null {
  const names = expanded ? variant.folderNamesExpand : variant.folderNames;
  const exact = names?.[name];
  if (exact) return exact;
  const lower = names?.[name.toLowerCase()];
  if (lower) return lower;
  if (expanded) return variant.folderExpandedIcon ?? variant.folderIcon ?? null;
  return variant.folderIcon ?? null;
}

/** The definition of an icon, or `null` when the theme does not have it. */
export function iconDefinition(
  variant: IconThemeVariant,
  id: string | null,
): IconDefinition | null {
  if (!id) return null;
  return variant.iconDefinitions?.[id] ?? null;
}

/**
 * The files of a theme that the app has to read: the images and the fonts.
 *
 * They are relative to the theme file and may be in a folder of their own.
 */
export function assetPathsOf(raw: unknown): string[] {
  const theme = asRecord(raw);
  const paths = new Set<string>();
  for (const definition of Object.values(asDefinitions(theme.iconDefinitions))) {
    if (definition.iconPath) paths.add(definition.iconPath);
  }
  for (const font of asFonts(theme.fonts)) {
    for (const source of font.src) paths.add(source.path);
  }
  return [...paths];
}
