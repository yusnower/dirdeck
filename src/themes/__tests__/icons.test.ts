import { describe, expect, it } from 'vitest';
import {
  assetPathsOf,
  fontCharacter,
  iconDefinition,
  iconIdForFile,
  iconIdForFolder,
  iconThemeForScheme,
  parseIconTheme,
} from '@/themes/icons';

/**
 * The icon themes of VS Code.
 *
 * The rules of a theme are the ones of VS Code: the name of a file first,
 * then its extension, then the icon of the theme for everything else.
 */

const THEME = {
  name: 'Community Icons',
  fonts: [
    {
      id: 'community',
      size: '120%',
      src: [{ format: 'woff', path: '../fonts/icons.woff' }],
    },
  ],
  iconDefinitions: {
    typescript: { fontCharacter: '\\ea60', fontId: 'community', fontColor: '#3178c6' },
    react: { fontCharacter: '\\eb7b', fontId: 'community', fontColor: '#61dafb' },
    file: { iconPath: './icons/file.svg' },
    folder: { iconPath: './icons/folder.svg' },
    folderOpen: { iconPath: './icons/folder-open.svg' },
  },
  extensions: { ts: 'typescript', tsx: 'react' },
  fileIcons: { 'tsconfig.json': 'typescript' },
  folderNames: { node_modules: 'folder' },
  folderNamesExpand: { node_modules: 'folderOpen' },
  file: 'file',
  folder: 'folder',
  folderExpanded: 'folderOpen',
  light: {
    file: 'file',
    iconDefinitions: { typescript: { fontCharacter: '\\ea60', fontId: 'community' } },
  },
};

describe('parseIconTheme', () => {
  it('reads the definitions, the fonts and the rules', () => {
    const theme = parseIconTheme('community', 'Community', 'community.json', THEME);
    expect(theme.name).toBe('Community');
    expect(theme.fonts).toHaveLength(1);
    expect(theme.fonts[0].src[0].path).toBe('../fonts/icons.woff');
    expect(theme.extensions?.ts).toBe('typescript');
    expect(theme.fileIcons?.['tsconfig.json']).toBe('typescript');
    expect(theme.folderNames?.node_modules).toBe('folder');
    expect(theme.fileIcon).toBe('file');
  });

  it('survives a file that has nothing in it', () => {
    const theme = parseIconTheme('empty', 'Empty', 'empty.json', {});
    expect(theme.iconDefinitions).toEqual({});
    expect(theme.fonts).toEqual([]);
    expect(theme.fileIcon).toBeUndefined();
  });
});

describe('fontCharacter', () => {
  it('reads the code point a theme writes down', () => {
    expect(fontCharacter('\\f016')).toBe('\u{f016}');
    expect(fontCharacter('\\ea60')).toBe('\u{ea60}');
  });

  it('keeps a character that is already there', () => {
    expect(fontCharacter('A')).toBe('A');
  });
});

describe('the rules of a theme', () => {
  const theme = parseIconTheme('community', 'Community', 'community.json', THEME);

  it('prefers the name of the file', () => {
    expect(iconIdForFile(theme, 'tsconfig.json', 'json')).toBe('typescript');
  });

  it('falls back to the extension', () => {
    expect(iconIdForFile(theme, 'main.ts', 'ts')).toBe('typescript');
    expect(iconIdForFile(theme, 'main.tsx', 'tsx')).toBe('react');
  });

  it('falls back to the icon of the theme', () => {
    expect(iconIdForFile(theme, 'notes.txt', 'txt')).toBe('file');
  });

  it('knows the folders by name', () => {
    expect(iconIdForFolder(theme, 'node_modules', false)).toBe('folder');
    expect(iconIdForFolder(theme, 'node_modules', true)).toBe('folderOpen');
  });

  it('falls back to the icon of the theme for a folder', () => {
    expect(iconIdForFolder(theme, 'src', false)).toBe('folder');
    expect(iconIdForFolder(theme, 'src', true)).toBe('folderOpen');
  });

  it('has the definition of an icon', () => {
    expect(iconDefinition(theme, 'typescript')?.fontColor).toBe('#3178c6');
    expect(iconDefinition(theme, 'nothing')).toBeNull();
  });
});

describe('the scheme of a theme', () => {
  const theme = parseIconTheme('community', 'Community', 'community.json', THEME);

  it('uses the icons of the theme when it has none for the scheme', () => {
    const variant = iconThemeForScheme(theme, 'dark');
    expect(variant.fileIcon).toBe('file');
  });

  it('takes the icons of the scheme when it has them', () => {
    const variant = iconThemeForScheme(theme, 'light');
    expect(variant.iconDefinitions?.typescript?.fontColor).toBeUndefined();
    expect(variant.iconDefinitions?.typescript?.fontCharacter).toBe('\\ea60');
  });
});

describe('a theme of the old format', () => {
  const LEGACY = {
    name: 'Old Theme',
    iconDefinitions: { typescript: { iconPath: './icons/ts.svg' } },
    fileExtensions: { ts: 'typescript' },
    fileNames: { 'tsconfig.json': 'typescript' },
    folderNames: { src: 'folder' },
    folderNamesExpanded: { src: 'folder-open' },
    languageIds: { typescript: 'typescript' },
    file: 'typescript',
  };

  it('reads the rules the old way', () => {
    const theme = parseIconTheme('old', 'Old', 'old.json', LEGACY);
    expect(theme.extensions?.ts).toBe('typescript');
    expect(theme.fileIcons?.['tsconfig.json']).toBe('typescript');
    expect(theme.folderNamesExpand?.src).toBe('folder-open');
    expect(theme.fileIcon).toBe('typescript');
  });

  it('finds the icon of a file with them', () => {
    const theme = parseIconTheme('old', 'Old', 'old.json', LEGACY);
    expect(iconIdForFile(theme, 'main.ts', 'ts')).toBe('typescript');
    expect(iconIdForFolder(theme, 'src', true)).toBe('folder-open');
  });
});

describe('assetPathsOf', () => {
  it('finds the images and the fonts of a theme', () => {
    expect(new Set(assetPathsOf(THEME))).toEqual(
      new Set([
        './icons/file.svg',
        './icons/folder-open.svg',
        './icons/folder.svg',
        '../fonts/icons.woff',
      ]),
    );
  });

  it('finds nothing in a theme without icons', () => {
    expect(assetPathsOf({})).toEqual([]);
  });
});
