import { useEffect, useState } from 'react';
import { ipc } from '@/lib/ipc';
import type { IconFont, IconTheme } from './icons';

/**
 * The images and the fonts of an icon theme.
 *
 * They are read from the folder of the theme, so they arrive after the theme
 * itself. The components ask for the icon they need and are told when it is
 * there.
 */

/** The images that are ready, by the theme and the path. */
const images = new Map<string, string>();

/** The fonts that are ready, by the theme and the font. */
const fonts = new Map<string, FontFace>();

/** The files that are being read. */
const pending = new Set<string>();

const listeners = new Set<() => void>();
let version = 0;

function publish() {
  version += 1;
  for (const listener of listeners) listener();
}

/** Re-render when an image or a font arrives. */
export function useIconAssets(): number {
  const [current, setCurrent] = useState(version);
  useEffect(() => {
    const listener = () => setCurrent(version);
    listeners.add(listener);
    listener();
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return current;
}

/** The image of an icon, when it has been read. */
export function iconImage(themeId: string, path: string): string | undefined {
  return images.get(`${themeId}|${path}`);
}

/** The font of a theme, when it has been read. */
export function iconFont(themeId: string, fontId: string): FontFace | undefined {
  return fonts.get(`${themeId}|${fontId}`);
}

/** Whether the icon of a theme is ready to be shown. */
export function isIconReady(theme: IconTheme, path?: string, fontId?: string): boolean {
  if (path) return images.has(`${theme.id}|${path}`);
  if (fontId) return fonts.has(`${theme.id}|${fontId}`);
  return true;
}

/** The name of the family of a font of a theme. */
export function fontFamily(themeId: string, fontId: string): string {
  return `dd-icon-${themeId}-${fontId}`.replace(/[^a-zA-Z0-9-]/g, '-');
}

function decodeBase64(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

/** Read the image of an icon. */
export function loadIconImage(theme: IconTheme, path: string): void {
  const key = `${theme.id}|${path}`;
  if (images.has(key) || pending.has(key)) return;
  pending.add(key);
  void ipc
    .readThemeAsset(theme.file, path)
    .then((asset) => {
      pending.delete(key);
      if (!asset) return;
      images.set(key, `data:${asset.mime};base64,${asset.base64}`);
      publish();
    })
    .catch(() => {
      pending.delete(key);
    });
}

/** Read the font of a theme. */
export function loadIconFont(theme: IconTheme, font: IconFont): void {
  const key = `${theme.id}|${font.id}`;
  if (fonts.has(key) || pending.has(key)) return;
  const source = font.src[0];
  if (!source) return;
  pending.add(key);
  void ipc
    .readThemeAsset(theme.file, source.path)
    .then(async (asset) => {
      pending.delete(key);
      if (!asset) return;
      const face = new FontFace(
        fontFamily(theme.id, font.id),
        decodeBase64(asset.base64).buffer as ArrayBuffer,
      );
      await face.load();
      document.fonts.add(face);
      fonts.set(key, face);
      publish();
    })
    .catch(() => {
      pending.delete(key);
    });
}

/** Forget everything that was read, for a theme that is not there any more. */
export function clearIconAssets(themeId: string): void {
  for (const key of [...images.keys()]) {
    if (key.startsWith(`${themeId}|`)) images.delete(key);
  }
  for (const key of [...fonts.keys()]) {
    if (key.startsWith(`${themeId}|`)) fonts.delete(key);
  }
  publish();
}
