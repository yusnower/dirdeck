import { useEffect, useState } from 'react';
import { ipc } from '@/lib/ipc';
import { DEFAULT_CODE_THEME_ID } from './defaults';
import { parseIconTheme, type IconTheme } from './icons';
import { deriveTheme, loadTheme, type ParsedTheme } from './parse';

/**
 * The themes that are installed.
 *
 * The app ships a handful of themes and the user can add any theme of VS
 * Code, so the list is read at runtime instead of being a constant. The
 * themes are kept in memory, because the code view needs the scope rules of
 * the active theme while it renders.
 */

/** The theme that is used before the list has been read. */
const FALLBACK: ParsedTheme = deriveTheme('fallback', 'Dark+', {
  colors: {},
  tokenColors: [],
});

let colors: ParsedTheme[] = [];
let icons: IconTheme[] = [];
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

function publish() {
  for (const listener of listeners) listener();
}

/** Subscribe to the themes of the app. */
export function subscribeThemes(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Read every installed theme. */
async function loadAll(): Promise<void> {
  const entries = await ipc.listThemes();
  const read = (file: string) => ipc.readThemeFile(file);
  const [colorThemes, iconThemes] = await Promise.all([
    Promise.all(
      entries
        .filter((entry) => entry.themeType !== 'icon')
        .map((entry) =>
          loadTheme(entry.id, entry.name, entry.file, entry.origin, (file) => read(file)),
        ),
    ),
    Promise.all(
      entries
        .filter((entry) => entry.themeType === 'icon')
        .map(async (entry) => {
          const content = await read(entry.file);
          if (!content) return null;
          try {
            return parseIconTheme(
              entry.id,
              entry.name,
              entry.file,
              JSON.parse(content.replace(/,(\s*[}\]])/g, '$1')),
              entry.origin,
            );
          } catch {
            return null;
          }
        }),
    ),
  ]);
  colors = colorThemes;
  icons = iconThemes.filter((theme): theme is IconTheme => theme !== null);
}

/**
 * Read the themes, once.
 *
 * The call is shared: several components ask for the themes at the same time,
 * and the files are read once.
 */
export function ensureThemes(): Promise<void> {
  if (loading) return loading;
  loading = loadAll()
    .then(() => {
      publish();
    })
    .catch((error) => {
      console.warn('the themes could not be read', error);
    })
    .finally(() => {
      loading = null;
    });
  return loading;
}

/** Read the themes again, after one was added or removed. */
export async function refreshThemes(): Promise<void> {
  try {
    await loadAll();
  } catch (error) {
    console.warn('the themes could not be read', error);
  }
  publish();
}

/** The colour themes that are installed. */
export function useThemes(): ParsedTheme[] {
  const [themes, setThemes] = useState<ParsedTheme[]>(colors);
  useEffect(() => {
    const unsubscribe = subscribeThemes(() => setThemes([...colors]));
    void ensureThemes();
    return unsubscribe;
  }, []);
  return themes;
}

/** The icon themes that are installed. */
export function useIconThemes(): IconTheme[] {
  const [themes, setThemes] = useState<IconTheme[]>(icons);
  useEffect(() => {
    const unsubscribe = subscribeThemes(() => setThemes([...icons]));
    void ensureThemes();
    return unsubscribe;
  }, []);
  return themes;
}

/**
 * Put the themes into the store.
 *
 * The app reads its themes from the backend; a preview or a test hands them
 * over directly.
 */
export function setThemes(themes: ParsedTheme[], iconThemes: IconTheme[] = []): void {
  colors = themes;
  icons = iconThemes;
  publish();
}

/**
 * The theme of an id.
 *
 * A theme that is not installed any more — it was removed, or the
 * preferences name one that never was — falls back to the default theme, so
 * the code view keeps its colours.
 */
export function themeById(themes: ParsedTheme[], id: string | null | undefined) {
  const found = themes.find((theme) => theme.id === id);
  if (found) return found;
  return themes.find((theme) => theme.id === DEFAULT_CODE_THEME_ID) ?? FALLBACK;
}
