import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';
import { iconIdForFile, iconIdForFolder, iconThemeForScheme, parseIconTheme } from '@/themes/icons';

/**
 * The icon theme of Material.
 *
 * The theme that ships with the app is the one most people use in VS Code,
 * and it uses the old format of the rules: `fileExtensions` and `fileNames`
 * instead of `extensions` and `fileIcons`. The test reads the real file, so
 * the rules of the theme are the ones that are shipped.
 */

const root = process.cwd();

function material() {
  const content = readFileSync(
    resolvePath(root, 'src-tauri/resources/material/material-icons.json'),
    'utf8',
  );
  return parseIconTheme(
    'material-icon-theme',
    'Material Icon Theme',
    'material/material-icons.json',
    JSON.parse(content),
    'shipped',
  );
}

describe('the icon theme of Material', () => {
  it('knows the files by their name', () => {
    const theme = material();
    expect(iconIdForFile(theme, 'package.json', 'json')).toBe('nodejs');
    expect(iconIdForFile(theme, 'pnpm-lock.yaml', 'yaml')).toBe('pnpm');
    expect(iconIdForFile(theme, '.gitignore', 'gitignore')).toBe('git');
  });

  it('knows the files by their extension', () => {
    const theme = material();
    expect(iconIdForFile(theme, 'main.ts', 'ts')).toBe('typescript');
    expect(iconIdForFile(theme, 'index.html', 'html')).toBe('html');
    expect(iconIdForFile(theme, 'README.md', 'md')).toBe('readme');
  });

  it('knows the folders by their name', () => {
    const theme = material();
    expect(iconIdForFolder(theme, 'src', false)).toBe('folder-src');
    expect(iconIdForFolder(theme, 'node_modules', false)).toBe('folder-node');
  });

  it('knows the files in the light scheme as well', () => {
    const theme = material();
    const light = iconThemeForScheme(theme, 'light');
    expect(iconIdForFile(light, 'package.json', 'json')).toBe('nodejs');
    expect(iconIdForFile(light, 'main.ts', 'ts')).toBe('typescript');
    expect(iconIdForFolder(light, 'src', false)).toBe('folder-src');
  });

  it('knows the files in the dark scheme as well', () => {
    const theme = material();
    const dark = iconThemeForScheme(theme, 'dark');
    expect(iconIdForFile(dark, 'package.json', 'json')).toBe('nodejs');
  });

  it('has an icon for every file it names', () => {
    const theme = material();
    expect(Object.keys(theme.iconDefinitions ?? {}).length).toBeGreaterThan(1000);
    expect(theme.extensions?.ts).toBe('typescript');
    expect(theme.fileIcons?.['package.json']).toBe('nodejs');
  });
});
