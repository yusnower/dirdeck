import { isPathInside } from '@/lib/paths';
import { describe, expect, it } from 'vitest';
import {
  createFolderView,
  navigateFolderView,
  pruneFolderViews,
  reconcileFolderViewsOnRemove,
  resolveTreeLocateTarget,
  selectFolderEntry,
  stepFolderHistory,
} from '@/stores/folder-views';

describe('folder views', () => {
  it('creates an initial folder view at the tab path', () => {
    expect(createFolderView('/root/a')).toEqual({
      currentPath: '/root/a',
      selectedEntryPath: null,
      history: ['/root/a'],
      historyIndex: 0,
    });
  });

  it('navigates forward, clears entry selection, and truncates forward history', () => {
    let view = navigateFolderView(undefined, '/root/a', '/root/a/sub');
    view = selectFolderEntry(view, '/root/a', '/root/a/sub/file.ts');
    view = navigateFolderView(view, '/root/a', '/root/a/sub/deep');
    expect(view).toEqual({
      currentPath: '/root/a/sub/deep',
      selectedEntryPath: null,
      history: ['/root/a', '/root/a/sub', '/root/a/sub/deep'],
      historyIndex: 2,
    });

    view = stepFolderHistory(view, '/root/a', -1);
    expect(view.currentPath).toBe('/root/a/sub');
    expect(view.historyIndex).toBe(1);

    view = navigateFolderView(view, '/root/a', '/root/a/sub/other');
    expect(view.history).toEqual(['/root/a', '/root/a/sub', '/root/a/sub/other']);
    expect(view.historyIndex).toBe(2);
  });

  it('steps back and forward cleanly within history bounds', () => {
    let view = navigateFolderView(undefined, '/root/a', '/root/a/b');
    view = stepFolderHistory(view, '/root/a', -1);
    expect(view.currentPath).toBe('/root/a');
    expect(stepFolderHistory(view, '/root/a', -1)).toBe(view);

    view = stepFolderHistory(view, '/root/a', 1);
    expect(view.currentPath).toBe('/root/a/b');
    expect(stepFolderHistory(view, '/root/a', 1)).toBe(view);
  });

  it('selects and clears entries without mutating history', () => {
    const first = selectFolderEntry(undefined, '/root/a', '/root/a/file.ts');
    expect(first.selectedEntryPath).toBe('/root/a/file.ts');
    expect(first.history).toEqual(['/root/a']);
    expect(selectFolderEntry(first, '/root/a', '/root/a/file.ts')).toBe(first);
  });

  it('prunes views for closed tabs and keeps the reference when unchanged', () => {
    const views = {
      '/root/a': createFolderView('/root/a'),
      '/root/b': createFolderView('/root/b'),
    };
    expect(pruneFolderViews(views, ['/root/a', '/root/b'])).toBe(views);
    expect(pruneFolderViews(views, ['/root/a'])).toEqual({
      '/root/a': createFolderView('/root/a'),
    });
  });

  it('reconciles views when a path inside history, selection, or tab is removed', () => {
    const views = {
      '/root/a': {
        currentPath: '/root/a/sub/gone',
        selectedEntryPath: '/root/a/sub/gone/file.ts',
        history: ['/root/a', '/root/a/sub', '/root/a/sub/gone'],
        historyIndex: 2,
      },
      '/root/gone-tab': createFolderView('/root/gone-tab'),
    };
    const next = reconcileFolderViewsOnRemove(views, (path) =>
      isPathInside(path, '/root/a/sub/gone'),
    );
    expect(next['/root/a']).toEqual({
      currentPath: '/root/a/sub',
      selectedEntryPath: null,
      history: ['/root/a', '/root/a/sub'],
      historyIndex: 1,
    });

    const afterTabRemoval = reconcileFolderViewsOnRemove(next, (path) =>
      isPathInside(path, '/root/gone-tab'),
    );
    expect(afterTabRemoval['/root/gone-tab']).toBeUndefined();
    expect(
      reconcileFolderViewsOnRemove(afterTabRemoval, (path) =>
        isPathInside(path, '/root/unrelated'),
      ),
    ).toBe(afterTabRemoval);
  });

  it('preserves the current visit when a later history entry revisits the same folder', () => {
    const views = {
      '/r': {
        currentPath: '/r/a',
        selectedEntryPath: null,
        history: ['/r', '/r/a', '/r/b', '/r/a'],
        historyIndex: 1,
      },
    };
    expect(reconcileFolderViewsOnRemove(views, (path) => isPathInside(path, '/r/other'))).toBe(
      views,
    );
    const next = reconcileFolderViewsOnRemove(views, (path) => isPathInside(path, '/r/b'));
    expect(next['/r']).toMatchObject({ history: ['/r', '/r/a', '/r/a'], historyIndex: 1 });
  });

  it('resolves the tree locate target from active folder entry, folder path, active tab, or selection', () => {
    expect(
      resolveTreeLocateTarget({
        previewTabs: { pinned: [], live: '/root/a', active: '/root/a' },
        folderViews: {
          '/root/a': {
            currentPath: '/root/a/sub',
            selectedEntryPath: '/root/a/sub/child',
            history: ['/root/a', '/root/a/sub'],
            historyIndex: 1,
          },
        },
        selectedPath: '/root/a',
      }),
    ).toBe('/root/a/sub/child');

    expect(
      resolveTreeLocateTarget({
        previewTabs: { pinned: [], live: '/root/a', active: '/root/a' },
        folderViews: {
          '/root/a': {
            currentPath: '/root/a/sub',
            selectedEntryPath: null,
            history: ['/root/a', '/root/a/sub'],
            historyIndex: 1,
          },
        },
        selectedPath: '/root/a',
      }),
    ).toBe('/root/a/sub');

    expect(
      resolveTreeLocateTarget({
        previewTabs: { pinned: [], live: '/root/repo', active: '/root/repo' },
        folderViews: {},
        selectedPath: '/root/other',
      }),
    ).toBe('/root/repo');

    expect(
      resolveTreeLocateTarget({
        previewTabs: { pinned: [], live: null, active: null },
        folderViews: {},
        selectedPath: '/root/other',
      }),
    ).toBe('/root/other');
  });
});
