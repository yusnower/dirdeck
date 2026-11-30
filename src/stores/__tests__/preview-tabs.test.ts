import { describe, expect, it } from 'vitest';
import {
  closePreview,
  EMPTY_PREVIEW_TABS,
  openPreview,
  pinPreview,
  previewTabPaths,
  unpinPreview,
} from '@/stores/preview-tabs';

describe('preview tabs', () => {
  it('opens the first path as the preview tab', () => {
    const state = openPreview(EMPTY_PREVIEW_TABS, '/a');

    expect(state.live).toBe('/a');
    expect(state.pinned).toEqual([]);
    expect(state.active).toBe('/a');
    expect(previewTabPaths(state)).toEqual(['/a']);
  });

  it('keeps a single tab while nothing is pinned', () => {
    let state = openPreview(EMPTY_PREVIEW_TABS, '/a');
    state = openPreview(state, '/b');
    state = openPreview(state, '/c');

    // The preview tab follows the selection and is replaced by the next one.
    expect(previewTabPaths(state)).toEqual(['/c']);
    expect(state.active).toBe('/c');
  });

  it('keeps a pinned tab when the selection moves on', () => {
    let state = openPreview(EMPTY_PREVIEW_TABS, '/a');
    state = pinPreview(state, '/a');
    state = openPreview(state, '/b');

    expect(state.pinned).toEqual(['/a']);
    expect(state.live).toBe('/b');
    expect(state.active).toBe('/b');
    expect(previewTabPaths(state)).toEqual(['/a', '/b']);
  });

  it('replaces the preview tab and leaves the pinned ones alone', () => {
    let state = openPreview(EMPTY_PREVIEW_TABS, '/a');
    state = pinPreview(state, '/a');
    state = openPreview(state, '/b');
    state = openPreview(state, '/c');

    expect(previewTabPaths(state)).toEqual(['/a', '/c']);
  });

  it('shows a pinned path without dropping the preview tab', () => {
    let state = openPreview(EMPTY_PREVIEW_TABS, '/a');
    state = pinPreview(state, '/a');
    state = openPreview(state, '/b');
    state = openPreview(state, '/a');

    expect(state.active).toBe('/a');
    expect(state.live).toBe('/b');
    expect(previewTabPaths(state)).toEqual(['/a', '/b']);
  });

  it('turns an unpinned tab back into the preview tab', () => {
    let state = openPreview(EMPTY_PREVIEW_TABS, '/a');
    state = pinPreview(state, '/a');
    state = openPreview(state, '/b');
    state = unpinPreview(state, '/a');

    expect(state.pinned).toEqual([]);
    expect(state.live).toBe('/a');
    expect(state.active).toBe('/a');
    expect(previewTabPaths(state)).toEqual(['/a']);
  });

  it('falls back to the last pinned tab when the active tab is closed', () => {
    let state = openPreview(EMPTY_PREVIEW_TABS, '/a');
    state = pinPreview(state, '/a');
    state = openPreview(state, '/b');
    state = closePreview(state, '/b');

    expect(state.active).toBe('/a');
    expect(state.live).toBeNull();
    expect(previewTabPaths(state)).toEqual(['/a']);
  });

  it('closes the preview tab and keeps the pinned ones', () => {
    let state = openPreview(EMPTY_PREVIEW_TABS, '/a');
    state = pinPreview(state, '/a');
    state = openPreview(state, '/b');
    state = closePreview(state, '/b');

    expect(state.live).toBeNull();
    expect(state.pinned).toEqual(['/a']);
  });

  it('empties the panel when the last tab is closed', () => {
    const state = closePreview(openPreview(EMPTY_PREVIEW_TABS, '/a'), '/a');

    expect(state.active).toBeNull();
    expect(state.live).toBeNull();
    expect(previewTabPaths(state)).toEqual([]);
  });

  it('pins a path only once', () => {
    const state = pinPreview(EMPTY_PREVIEW_TABS, '/a');

    expect(state.pinned).toEqual(['/a']);
    expect(pinPreview(state, '/a')).toBe(state);
  });
});
