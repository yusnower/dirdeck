import type { DirEntry } from '@/lib/types';

/** A directory can contain repositories. HEAD and config also identify a bare repository. */
export function mayChangeRepositoryLayout(entry: DirEntry | undefined): boolean {
  return !entry || entry.kind !== 'file' || /^(HEAD|config)$/i.test(entry.name);
}

export function shallowEqual<T extends object>(
  a: T | null | undefined,
  b: T | null | undefined,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  const keys = Object.keys(a) as Array<keyof T>;
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

/** Preserve row identity when a watcher reports an unchanged directory. */
export function reconcileEntry(previous: DirEntry | undefined, next: DirEntry): DirEntry {
  if (!previous) return next;
  const git = shallowEqual(previous.git, next.git) ? previous.git : next.git;
  const candidate = git === next.git ? next : { ...next, git };
  return shallowEqual(previous, candidate) ? previous : candidate;
}
