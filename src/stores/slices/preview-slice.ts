import {
  navigateFolderView,
  pruneFolderViews,
  selectFolderEntry,
  stepFolderHistory,
} from '@/stores/folder-views';
import {
  closePreview,
  EMPTY_PREVIEW_TABS,
  openPreview,
  pinPreview,
  previewTabPaths,
  unpinPreview,
} from '@/stores/preview-tabs';
import type { AppStoreState, PreviewSlice, SliceCreator } from './types';

/** Keep only enough metadata to render open previews while rebuilding the tree. */
export function previewNodes(
  state: AppStoreState,
  tabs: readonly string[],
): AppStoreState['nodes'] {
  const nodes: AppStoreState['nodes'] = {};
  for (const tab of tabs) {
    if (state.nodes[tab]) nodes[tab] = state.nodes[tab];
    const current = state.folderViews[tab]?.currentPath;
    if (current && state.nodes[current]) nodes[current] = state.nodes[current];
  }
  return nodes;
}

/**
 * The tabs of the right-hand panel.
 *
 * The slice owns the tab state; the selection slice opens a tab whenever the
 * selection moves, so every entry point — the tree, the spotlight, the
 * repository view — lands in the same place.
 */
export const createPreviewSlice: SliceCreator<PreviewSlice> = (set, get) => ({
  previewTabs: EMPTY_PREVIEW_TABS,
  folderViews: {},

  openPreviewTab: (path) =>
    set((state) => {
      const previewTabs = openPreview(state.previewTabs, path);
      return {
        previewTabs,
        folderViews: pruneFolderViews(state.folderViews, previewTabPaths(previewTabs)),
      };
    }),

  togglePreviewTabPin: (path) =>
    set((state) => {
      const tabs = state.previewTabs;
      const pinned = tabs.pinned.includes(path);
      const previewTabs = pinned ? unpinPreview(tabs, path) : pinPreview(tabs, path);
      return {
        previewTabs,
        folderViews: pruneFolderViews(state.folderViews, previewTabPaths(previewTabs)),
      };
    }),

  closePreviewTab: (path) => {
    const state = get();
    const wasActive = state.previewTabs.active === path;
    const previewTabs = closePreview(state.previewTabs, path);
    const folderViews = pruneFolderViews(state.folderViews, previewTabPaths(previewTabs));
    set({ previewTabs, folderViews });
    if (wasActive && state.selectedPath === path) {
      // Keep the tree selection in step with the panel, so the two never
      // point at different paths.
      state.selectPath(previewTabs.active);
    }
  },

  browseFolderInTab: (tabPath, targetPath) =>
    set((state) => ({
      folderViews: {
        ...state.folderViews,
        [tabPath]: navigateFolderView(state.folderViews[tabPath], tabPath, targetPath),
      },
    })),

  selectFolderEntryInTab: (tabPath, entryPath) =>
    set((state) => ({
      folderViews: {
        ...state.folderViews,
        [tabPath]: selectFolderEntry(state.folderViews[tabPath], tabPath, entryPath),
      },
    })),

  stepFolderHistoryInTab: (tabPath, delta) =>
    set((state) => ({
      folderViews: {
        ...state.folderViews,
        [tabPath]: stepFolderHistory(state.folderViews[tabPath], tabPath, delta),
      },
    })),

  resetFolderViewInTab: (tabPath) =>
    set((state) => {
      if (!(tabPath in state.folderViews)) return state;
      const next = { ...state.folderViews };
      delete next[tabPath];
      return { folderViews: next };
    }),
});
