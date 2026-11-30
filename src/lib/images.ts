/**
 * Image formats the preview understands.
 *
 * This list mirrors `src-tauri/src/images.rs`. The frontend uses it to
 * decide which command to call, and the backend independently decides the
 * MIME type — if the two ever disagree the backend rejects the file and the
 * frontend falls back to the text preview.
 */
export const IMAGE_EXTENSIONS = [
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'bmp',
  'ico',
  'avif',
  'heic',
  'heif',
  'tif',
  'tiff',
  'svg',
] as const;

const IMAGE_EXTENSION_SET = new Set<string>(IMAGE_EXTENSIONS);

/** The lower-cased extension of a path, without the dot. */
export function pathExtension(path: string): string {
  const name = path.split(/[\\/]/).pop()?.toLowerCase() ?? '';
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return '';
  return name.slice(dot + 1);
}

/** Whether the path points at a supported image. */
export function isImagePath(path: string): boolean {
  const extension = pathExtension(path);
  return extension.length > 0 && IMAGE_EXTENSION_SET.has(extension);
}

/** Build the data URI the webview renders the image from. */
export function imageDataUri(mimeType: string, base64: string): string {
  return `data:${mimeType};base64,${base64}`;
}
