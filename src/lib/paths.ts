/**
 * Path semantics for DirDeck.
 *
 * The app runs on macOS, Windows and Linux, so every path arrives with the
 * separator of its platform. All containment checks therefore live here,
 * instead of being re-implemented (slightly differently) at each call site.
 *
 * Rules:
 * - A path is "inside" its parent when it is the parent itself or a
 *   descendant reached through a separator boundary.
 * - `/root` is not a parent of `/rootother`; the boundary matters.
 * - Both `/` and `\` are accepted as separators regardless of host platform,
 *   because paths can cross platforms (removable volumes, shared folders).
 */

/** Strip trailing separators without eating a filesystem root. */
function trimTrailing(path: string): string {
  if (path.length <= 1) return path;
  let end = path.length;
  while (end > 1 && (path[end - 1] === '/' || path[end - 1] === '\\')) {
    end -= 1;
  }
  return path.slice(0, end);
}

export function basename(path: string): string {
  const trimmed = trimTrailing(path);
  const parts = trimmed.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

export function dirname(path: string): string {
  const trimmed = trimTrailing(path);
  const index = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (index === -1) return '.';
  if (index === 0) return trimmed.slice(0, 1);
  return trimmed.slice(0, index);
}

export function pathDepth(path: string): number {
  return path.split(/[\\/]/).filter(Boolean).length;
}

/**
 * True when `child` is `parent` itself or lives underneath it.
 *
 * The separator boundary is enforced, so `/root` does not contain
 * `/root-other`, and `/a` does not contain `/ab`.
 */
export function isPathInside(child: string, parent: string): boolean {
  if (child === parent) return true;
  const trimmedParent = trimTrailing(parent);
  const trimmedChild = trimTrailing(child);
  if (!trimmedParent || !trimmedChild) return false;
  if (trimmedChild.length <= trimmedParent.length) return false;
  if (!trimmedChild.startsWith(trimmedParent)) return false;

  const last = trimmedParent[trimmedParent.length - 1];
  // The parent already ends on a separator (filesystem root), so the prefix
  // match is already boundary-safe.
  if (last === '/' || last === '\\') return true;

  const next = trimmedChild[trimmedParent.length];
  return next === '/' || next === '\\';
}

/**
 * Path of `child` relative to `parent`, or `child` unchanged when it is not
 * inside `parent`.
 */
export function relativeTo(path: string, parent: string): string {
  if (path === parent) return '.';
  if (!isPathInside(path, parent)) return path;
  const trimmedParent = trimTrailing(parent);
  const trimmedChild = trimTrailing(path);
  if (trimmedParent.length >= trimmedChild.length) return path;
  return trimmedChild.slice(trimmedParent.length).replace(/^[\\/]+/, '');
}

/** Whether a path is absolute for POSIX, Windows drive or UNC syntax. */
export function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || path.startsWith('\\') || /^[A-Za-z]:[\\/]/.test(path);
}

/**
 * Normalize `.` and `..` segments without touching the filesystem.
 *
 * Paths may mix separators, which is common when a Windows path is displayed
 * on another platform. The first separator decides which one the result
 * uses; the leading `/`, drive letter or UNC prefix is preserved.
 */
export function normalizePath(path: string): string {
  if (!path) return '';
  const unc = path.startsWith('\\\\');
  const drive = /^([A-Za-z]:)[\\/]/.exec(path)?.[1] ?? '';
  const absolute = unc || Boolean(drive) || path.startsWith('/') || path.startsWith('\\');
  const separator = path.includes('\\') && !path.includes('/') ? '\\' : '/';

  let body = path;
  if (unc) body = path.slice(2);
  else if (drive) body = path.slice(drive.length).replace(/^[\\/]+/, '');
  else if (absolute) body = path.replace(/^[\\/]+/, '');

  const parts = body.split(/[\\/]+/);
  const stack: string[] = [];
  for (const part of parts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      if (stack.length > 0 && stack[stack.length - 1] !== '..') stack.pop();
      else if (!absolute) stack.push('..');
      continue;
    }
    stack.push(part);
  }

  const joined = stack.join(separator);
  if (unc) return `\\\\${joined}`;
  if (drive) return `${drive}${separator}${joined}`;
  if (absolute) return `${separator}${joined}`;
  return joined || '.';
}

/**
 * Resolve a relative link against a directory.
 *
 * Only used to turn a link or an image source in a rendered document into a
 * path the backend can authorize; the backend still canonicalizes the result
 * and rejects anything outside a registered root.
 */
export function resolveFrom(baseDir: string, relative: string): string {
  const target = relative.trim();
  if (!target) return baseDir;
  if (isAbsolutePath(target)) return normalizePath(target);
  const separator = baseDir.includes('\\') && !baseDir.includes('/') ? '\\' : '/';
  return normalizePath(`${baseDir}${separator}${target}`);
}
