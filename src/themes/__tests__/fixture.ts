import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { loadTheme, type ParsedTheme } from '@/themes/parse';

/**
 * The theme files of the app, read from disk.
 *
 * The tests use the real files, so the include chain of the themes of VS Code
 * is resolved the way it is at runtime.
 */

const root = process.cwd();

/** Read a theme file of the app. */
export function themeFileReader(): (fileName: string) => Promise<string | null> {
  const dir = resolvePath(root, 'src-tauri/themes');
  return async (fileName: string) => {
    try {
      return readFileSync(resolvePath(dir, fileName), 'utf8');
    } catch {
      return null;
    }
  };
}

/** One of the themes that ship with the app. */
export function shippedTheme(id: string, name: string, file: string): Promise<ParsedTheme> {
  return loadTheme(id, name, file, 'shipped', themeFileReader());
}

/** The Dark+ theme of VS Code. */
export function darkPlus(): Promise<ParsedTheme> {
  return shippedTheme('dark-plus', 'Dark+', 'dark_plus.json');
}
