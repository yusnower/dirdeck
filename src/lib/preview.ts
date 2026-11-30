import { isImagePath, pathExtension } from './images';

/**
 * How the detail panel should present a file.
 *
 * `text` is the syntax-highlighted source viewer. The document kinds are
 * rendered by their own viewer but keep the source view: a Markdown file that
 * does not render correctly can still be inspected as text.
 */
export type PreviewKind = 'text' | 'image' | 'markdown' | 'html' | 'pdf';

const MARKDOWN_EXTENSIONS = new Set(['md', 'markdown', 'mdx', 'mdown', 'mkd', 'mkdn']);
const HTML_EXTENSIONS = new Set(['html', 'htm', 'xhtml', 'shtml']);

/** Pick the viewer for a file path. */
export function previewKindForPath(path: string): PreviewKind {
  if (isImagePath(path)) return 'image';
  const extension = pathExtension(path);
  if (MARKDOWN_EXTENSIONS.has(extension)) return 'markdown';
  if (HTML_EXTENSIONS.has(extension)) return 'html';
  if (extension === 'pdf') return 'pdf';
  return 'text';
}

/** Whether the kind has a rendered view and a source view. */
export function hasSourceView(kind: PreviewKind): boolean {
  return kind === 'markdown' || kind === 'html';
}
