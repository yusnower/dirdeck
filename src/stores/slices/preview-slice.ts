import {
  closePreview,
  EMPTY_PREVIEW_TABS,
  openPreview,
  pinPreview,
  unpinPreview,
} from '@/stores/preview-tabs';
import type { PreviewSlice, SliceCreator } from './types';

/**
 * The tabs of the right-hand panel.
 *
 * The slice owns the tab state; the selection slice opens a tab whenever the
 * selection moves, so every entry point — the tree, the spotlight, the
 * repository view — lands in the same place.
 */
export const createPreviewSlice: SliceCreator<PreviewSlice> = (set, get) => ({
  previewTabs: EMPTY_PREVIEW_TABS,

  openPreviewTab: (path) => set((state) => ({ previewTabs: openPreview(state.previewTabs, path) })),

  togglePreviewTabPin: (path) =>
    set((state) => {
      const tabs = state.previewTabs;
      const pinned = tabs.pinned.includes(path);
      return { previewTabs: pinned ? unpinPreview(tabs, path) : pinPreview(tabs, path) };
    }),

  closePreviewTab: (path) => {
    const state = get();
    const wasActive = state.previewTabs.active === path;
    const previewTabs = closePreview(state.previewTabs, path);
    set({ previewTabs });
    if (wasActive && state.selectedPath === path) {
      // Keep the tree selection in step with the panel, so the two never
      // point at different paths.
      state.selectPath(previewTabs.active);
    }
  },
});
