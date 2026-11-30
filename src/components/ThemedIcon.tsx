import type { ReactNode } from 'react';
import { fileExtension } from '@/lib/format';
import { languageIdForPath } from '@/lib/languages';
import {
  fontCharacter,
  iconDefinition,
  iconFont,
  iconIdForFile,
  iconIdForFolder,
  iconImage,
  loadIconFont,
  loadIconImage,
  useIconAssets,
  useIconTheme,
  useIconVariant,
} from '@/themes';
import type { IconTheme } from '@/themes';

/**
 * The icons of a theme of VS Code.
 *
 * The icons of the app are used for everything a theme does not name, so a
 * theme that only knows a few files does not change the rest of the tree.
 */

/** The icon of a definition, when the file behind it has been read. */
function useThemedDefinition(
  theme: IconTheme | null,
  definition: ReturnType<typeof iconDefinition>,
  name: string,
  size: number,
): ReactNode | null {
  useIconAssets();
  if (!theme || !definition) return null;

  if (definition.iconPath) {
    loadIconImage(theme, definition.iconPath);
    const source = iconImage(theme.id, definition.iconPath);
    if (!source) return null;
    return (
      <img
        className="dd-file-icon-image"
        src={source}
        width={size}
        height={size}
        alt={name}
        title={name}
      />
    );
  }

  if (definition.fontCharacter && definition.fontId) {
    const font = theme.fonts.find((entry) => entry.id === definition.fontId);
    if (!font) return null;
    loadIconFont(theme, font);
    const face = iconFont(theme.id, definition.fontId);
    if (!face) return null;
    return (
      <span
        className="dd-file-icon-font"
        title={name}
        aria-label={name}
        style={{
          fontFamily: face.family,
          color: definition.fontColor,
          fontSize: Math.round(size * fontScale(font.size)),
          lineHeight: 1,
        }}
      >
        {fontCharacter(definition.fontCharacter)}
      </span>
    );
  }

  return null;
}

/** The icon of a file, or `null` when the theme does not have one yet. */
export function useThemedFileIcon(name: string, size: number): ReactNode | null {
  const theme = useIconTheme();
  const variant = useIconVariant();
  const id = variant
    ? iconIdForFile(variant, name, fileExtension(name), languageIdForPath(name))
    : null;
  return useThemedDefinition(theme, iconDefinition(variant ?? {}, id), name, size);
}

/** The icon of a folder, or `null` when the theme does not have one yet. */
export function useThemedFolderIcon(
  name: string,
  size: number,
  expanded: boolean,
): ReactNode | null {
  const theme = useIconTheme();
  const variant = useIconVariant();
  const id = variant ? iconIdForFolder(variant, name, expanded) : null;
  return useThemedDefinition(theme, iconDefinition(variant ?? {}, id), name, size);
}

/** The size a theme asks its font to be shown at. */
function fontScale(size: string | undefined): number {
  if (!size) return 1;
  const value = Number.parseFloat(size.replace('%', ''));
  if (!Number.isFinite(value) || value <= 0) return 1;
  return value / 100;
}
