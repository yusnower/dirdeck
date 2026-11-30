import type { ViewMode } from '@/lib/types';

/**
 * localStorage persistence for the small pieces of UI state that should
 * survive a restart: the active root, the current view and the set of
 * expanded directories per root.
 *
 * Every read and write is best-effort. A corrupted or unavailable store must
 * never stop the app from starting.
 */

const ACTIVE_ROOT_KEY = 'dirdeck.activeRoot';
const VIEW_KEY = 'dirdeck.view';

const expandedKey = (rootId: string) => `dirdeck.expanded.${rootId}`;

export function readActiveRootId(): string | null {
  try {
    return localStorage.getItem(ACTIVE_ROOT_KEY);
  } catch {
    return null;
  }
}

export function writeActiveRootId(rootId: string): void {
  try {
    localStorage.setItem(ACTIVE_ROOT_KEY, rootId);
  } catch {
    // Best-effort: the app stays usable without persistence.
  }
}

export function clearActiveRootId(): void {
  try {
    localStorage.removeItem(ACTIVE_ROOT_KEY);
  } catch {
    // Best-effort.
  }
}

export function readView(): ViewMode {
  try {
    return localStorage.getItem(VIEW_KEY) === 'repository' ? 'repository' : 'directory';
  } catch {
    return 'directory';
  }
}

export function writeView(view: ViewMode): void {
  try {
    localStorage.setItem(VIEW_KEY, view);
  } catch {
    // Best-effort.
  }
}

export function readExpanded(rootId: string): string[] {
  try {
    const raw = localStorage.getItem(expandedKey(rootId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((value) => typeof value === 'string') : [];
  } catch {
    return [];
  }
}

export function writeExpanded(rootId: string, expanded: Record<string, boolean>): void {
  try {
    const paths = Object.keys(expanded).filter((path) => expanded[path]);
    localStorage.setItem(expandedKey(rootId), JSON.stringify(paths));
  } catch {
    // Best-effort: the app remains usable.
  }
}
