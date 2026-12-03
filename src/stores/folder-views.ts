import { dirname } from '@/lib/paths';
import type { PreviewTabState } from './preview-tabs';

/**
 * Independent navigation state for a right-hand folder preview tab.
 *
 * Browsing into subfolders or selecting entries inside the folder view never
 * alters the left tree's `selectedPath` or `expanded` state until the user
 * explicitly focuses the tree on it.
 */
export interface FolderViewState {
  currentPath: string;
  selectedEntryPath: string | null;
  history: string[];
  historyIndex: number;
}

export function createFolderView(tabPath: string): FolderViewState {
  return {
    currentPath: tabPath,
    selectedEntryPath: null,
    history: [tabPath],
    historyIndex: 0,
  };
}

export function navigateFolderView(
  view: FolderViewState | undefined,
  tabPath: string,
  targetPath: string,
): FolderViewState {
  const base = view ?? createFolderView(tabPath);
  if (base.currentPath === targetPath) {
    return base.selectedEntryPath === null ? base : { ...base, selectedEntryPath: null };
  }
  const history = [...base.history.slice(0, base.historyIndex + 1), targetPath];
  return {
    currentPath: targetPath,
    selectedEntryPath: null,
    history,
    historyIndex: history.length - 1,
  };
}

export function selectFolderEntry(
  view: FolderViewState | undefined,
  tabPath: string,
  entryPath: string | null,
): FolderViewState {
  const base = view ?? createFolderView(tabPath);
  if (base.selectedEntryPath === entryPath) return base;
  return { ...base, selectedEntryPath: entryPath };
}

export function stepFolderHistory(
  view: FolderViewState | undefined,
  tabPath: string,
  delta: -1 | 1,
): FolderViewState {
  const base = view ?? createFolderView(tabPath);
  const nextIndex = base.historyIndex + delta;
  if (nextIndex < 0 || nextIndex >= base.history.length) return base;
  return {
    ...base,
    currentPath: base.history[nextIndex],
    selectedEntryPath: null,
    historyIndex: nextIndex,
  };
}

export function pruneFolderViews(
  folderViews: Record<string, FolderViewState>,
  openTabs: string[],
): Record<string, FolderViewState> {
  const openSet = new Set(openTabs);
  let changed = false;
  const next: Record<string, FolderViewState> = {};
  for (const [tabPath, view] of Object.entries(folderViews)) {
    if (openSet.has(tabPath)) {
      next[tabPath] = view;
    } else {
      changed = true;
    }
  }
  return changed ? next : folderViews;
}

export function reconcileFolderViewsOnRemove(
  folderViews: Record<string, FolderViewState>,
  isRemoved: (path: string) => boolean,
): Record<string, FolderViewState> {
  let changed = false;
  const next: Record<string, FolderViewState> = {};
  for (const [tabPath, view] of Object.entries(folderViews)) {
    if (isRemoved(tabPath)) {
      changed = true;
      continue;
    }

    let currentPath = view.currentPath;
    if (isRemoved(currentPath)) {
      let cursor = dirname(currentPath);
      while (cursor && cursor !== currentPath && isRemoved(cursor)) {
        const parent = dirname(cursor);
        if (!parent || parent === cursor) break;
        cursor = parent;
      }
      currentPath = !isRemoved(cursor) && cursor !== '.' ? cursor : tabPath;
    }

    const before = view.history.slice(0, view.historyIndex).filter((entry) => !isRemoved(entry));
    const after = view.history.slice(view.historyIndex + 1).filter((entry) => !isRemoved(entry));
    // Keep this visit in place when a later visit happens to have the same path.
    if (currentPath === view.currentPath || before.at(-1) !== currentPath) before.push(currentPath);
    const historyIndex = before.length - 1;
    const history = [...before, ...after];
    const selectedEntryPath =
      view.selectedEntryPath && isRemoved(view.selectedEntryPath) ? null : view.selectedEntryPath;

    const entryChanged =
      currentPath !== view.currentPath ||
      selectedEntryPath !== view.selectedEntryPath ||
      historyIndex !== view.historyIndex ||
      history.length !== view.history.length ||
      history.some((item, index) => item !== view.history[index]);

    if (entryChanged) {
      changed = true;
      next[tabPath] = { currentPath, selectedEntryPath, history, historyIndex };
    } else {
      next[tabPath] = view;
    }
  }
  return changed ? next : folderViews;
}

/**
 * Resolve the path the left directory tree should focus on when the user clicks
 * the locate button.
 */
export function resolveTreeLocateTarget(state: {
  previewTabs: PreviewTabState;
  folderViews: Record<string, FolderViewState>;
  selectedPath: string | null;
}): string | null {
  const active = state.previewTabs.active;
  if (active) {
    const folderView = state.folderViews[active];
    return folderView ? (folderView.selectedEntryPath ?? folderView.currentPath) : active;
  }
  return state.selectedPath;
}
