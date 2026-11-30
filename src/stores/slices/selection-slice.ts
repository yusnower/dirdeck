import type { SelectionSlice, SliceCreator } from './types';

/**
 * Picks the path that stays "active" after the selection changes.
 *
 * The previously active path wins when it is still selected, so removing an
 * extra entry from a multi-selection does not move the focus.
 */
function resolveActivePath(paths: string[], current: string | null): string | null {
  if (current && paths.includes(current)) return current;
  return paths[paths.length - 1] ?? null;
}

export const createSelectionSlice: SliceCreator<SelectionSlice> = (set, get) => ({
  selectedPath: null,
  selectedPaths: [],
  selectionAnchor: null,

  selectPath: (path) => {
    set({
      selectedPath: path,
      selectedPaths: path ? [path] : [],
      selectionAnchor: path,
      detailOpen: path ? true : get().detailOpen,
    });
    if (path) get().openPreviewTab(path);
  },

  setSelection: (paths, active, anchor) => {
    const unique = Array.from(new Set(paths));
    const selectedPath =
      active && unique.includes(active) ? active : (unique[unique.length - 1] ?? null);
    set({
      selectedPaths: unique,
      selectedPath,
      selectionAnchor: anchor ?? selectedPath,
      detailOpen: selectedPath ? true : get().detailOpen,
    });
    // A multi-selection shows the bulk panel, so it does not open a tab.
    if (selectedPath && unique.length === 1) get().openPreviewTab(selectedPath);
  },

  toggleSelected: (path) => {
    const state = get();
    const exists = state.selectedPaths.includes(path);
    const selectedPaths = exists
      ? state.selectedPaths.filter((candidate) => candidate !== path)
      : [...state.selectedPaths, path];
    const selectedPath =
      exists && state.selectedPath === path
        ? (selectedPaths[selectedPaths.length - 1] ?? null)
        : (resolveActivePath(selectedPaths, state.selectedPath) ?? (exists ? null : path));
    set({
      selectedPaths,
      selectedPath,
      selectionAnchor: path,
      detailOpen: selectedPath ? true : get().detailOpen,
    });
    // Back to a single entry: the panel shows it again.
    if (selectedPath && selectedPaths.length === 1) get().openPreviewTab(selectedPath);
  },
});
