/**
 * The preview tabs of the right-hand panel.
 *
 * The panel shows one *preview* tab and any number of *pinned* tabs:
 *
 * - The preview tab follows the selection. Selecting another entry replaces
 *   it, so browsing around never piles up tabs.
 * - A pinned tab keeps its path. Selecting another entry opens a new preview
 *   tab next to it instead of replacing it.
 *
 * While nothing is pinned there is exactly one tab, whatever the user does.
 */

/** The state of the preview tabs. */
export interface PreviewTabState {
  /** The pinned tabs, in the order they were pinned. */
  pinned: string[];
  /** The preview tab: it follows the selection. */
  live: string | null;
  /** The path whose content the panel shows. */
  active: string | null;
}

export const EMPTY_PREVIEW_TABS: PreviewTabState = {
  pinned: [],
  live: null,
  active: null,
};

/**
 * Open a path.
 *
 * A pinned tab wins: it is already showing that path, so it becomes the
 * active one and the preview tab is left alone. Otherwise the path takes the
 * preview slot, replacing whatever was there.
 */
export function openPreview(state: PreviewTabState, path: string): PreviewTabState {
  if (state.pinned.includes(path)) {
    return { ...state, active: path };
  }
  return { ...state, live: path, active: path };
}

/**
 * Pin a tab: it stays open when the selection moves on.
 *
 * Pinning the preview tab hands its path over to a pinned tab and frees the
 * preview slot, so the next selection opens a fresh preview tab.
 */
export function pinPreview(state: PreviewTabState, path: string): PreviewTabState {
  if (state.pinned.includes(path)) return state;
  const pinned = [...state.pinned, path];
  const live = state.live === path ? null : state.live;
  return { pinned, live, active: path };
}

/**
 * Unpin a tab: it becomes the preview tab again and follows the selection.
 *
 * The preview slot holds a single tab, so unpinning replaces the preview tab
 * that was there.
 */
export function unpinPreview(state: PreviewTabState, path: string): PreviewTabState {
  if (!state.pinned.includes(path)) return state;
  return {
    pinned: state.pinned.filter((candidate) => candidate !== path),
    live: path,
    active: path,
  };
}

/**
 * Close a tab.
 *
 * The active tab falls back to the preview tab, then to the last pinned tab.
 */
export function closePreview(state: PreviewTabState, path: string): PreviewTabState {
  return closeMatchingPreviews(state, (candidate) => candidate === path);
}

export function closeMatchingPreviews(
  state: PreviewTabState,
  matches: (path: string) => boolean,
): PreviewTabState {
  const pinned = state.pinned.filter((path) => !matches(path));
  const live = state.live && matches(state.live) ? null : state.live;
  const active =
    state.active && matches(state.active) ? (live ?? pinned.at(-1) ?? null) : state.active;
  if (pinned.length === state.pinned.length && live === state.live && active === state.active)
    return state;
  return { pinned, live, active };
}

/** Every open tab, pinned ones first and the preview tab last. */
export function previewTabPaths(state: PreviewTabState): string[] {
  return state.live ? [...state.pinned, state.live] : [...state.pinned];
}
