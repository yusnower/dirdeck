import { create } from 'zustand';
import { createPreviewSlice } from './slices/preview-slice';
import { createRootSlice } from './slices/root-slice';
import { createSelectionSlice } from './slices/selection-slice';
import { createStatusSlice } from './slices/status-slice';
import { createTreeSlice } from './slices/tree-slice';
import { createUiSlice } from './slices/ui-slice';
import type { AppStoreState } from './slices/types';

/**
 * The application store.
 *
 * The state is composed from independent slices, each owning one concern:
 *
 * - `root-slice`     registered roots and the active root
 * - `tree-slice`     the scanned tree, expansion and directory loading
 * - `selection-slice` the focused path and the multi-selection
 * - `preview-slice`  the tabs of the right-hand panel
 * - `status-slice`   Git status per repository
 * - `ui-slice`       view mode, filters, preferences and panel visibility
 *
 * Every slice sees the merged store, so actions can call across slices
 * through `get()` without importing each other's implementation.
 */
export const useAppStore = create<AppStoreState>()((...args) => ({
  ...createRootSlice(...args),
  ...createTreeSlice(...args),
  ...createSelectionSlice(...args),
  ...createPreviewSlice(...args),
  ...createStatusSlice(...args),
  ...createUiSlice(...args),
}));

export type { AppStoreState } from './slices/types';
export { useAppStore as appStore };
