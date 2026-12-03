import { t, type MessageId } from '@/lib/i18n';
import { errorMessage, ipc, normalizeError } from '@/lib/ipc';
import { reportError } from '@/lib/notify';
import { ancestorsBetween, dirname, isPathInside, pathDepth, pathOrAncestorIn } from '@/lib/paths';
import { buildTreeRows } from '@/features/tree/tree-rows';
import { readExpanded, writeExpanded } from '@/stores/persistence';
import { reconcileFolderViewsOnRemove } from '../folder-views';
import { closeMatchingPreviews, previewTabPaths } from '../preview-tabs';
import { currentScanToken, isCurrentScan, nextScanToken } from './root-slice';
import { previewNodes } from './preview-slice';
import { reconcileEntry } from '../reconcile';
import type { SliceCreator, TreeSlice } from './types';

let treeFocusNonce = 0;

const messages: Record<string, MessageId> = {
  scanFailed: 'treeSlice.scanFailed',
  readFailed: 'treeSlice.readFailed',
  readDenied: 'treeSlice.readDenied',
};

export const createTreeSlice: SliceCreator<TreeSlice> = (set, get) => {
  const directoryLoads = new Map<string, { promise: Promise<void>; refreshAgain: boolean }>();
  let metadataRefresh: { token: number; promise: Promise<void>; repeat: boolean } | undefined;
  function removeSubtrees(removed: Set<string>, closeTabs = false) {
    if (!removed.size) return;
    const state = get();
    const inside = (candidate: string) => pathOrAncestorIn(candidate, removed);
    const rootPath = state.scan?.root.path;

    const nodes = { ...state.nodes };
    const children = { ...state.children };
    const expanded = { ...state.expanded };
    const loading = { ...state.loading };
    const statuses = { ...state.statuses };

    for (const candidate of Object.keys(nodes)) {
      if (inside(candidate)) {
        delete nodes[candidate];
        delete expanded[candidate];
        delete loading[candidate];
        delete statuses[candidate];
      }
    }

    for (const [parent, childPaths] of Object.entries(children)) {
      if (inside(parent)) {
        delete children[parent];
        continue;
      }
      const filtered = childPaths.filter((child) => !inside(child));
      if (filtered.length !== childPaths.length) {
        children[parent] = filtered;
        if (nodes[parent]) {
          nodes[parent] = { ...nodes[parent], hasChildren: filtered.length > 0 };
        }
      }
    }

    // Keep ancestor counters consistent until the background metadata refresh
    // returns the authoritative scan summary.
    let removedRepos = 0;
    let removedWorktrees = 0;
    for (const path of removed) {
      const node = state.nodes[path];
      if (!node || (dirname(path) !== path && inside(dirname(path)))) continue;
      removedRepos += node.repoCount;
      removedWorktrees += node.worktreeCount;
      if (!node.repoCount && !node.worktreeCount) continue;
      let cursor = dirname(path);
      while (cursor && cursor !== path) {
        if (nodes[cursor]) {
          nodes[cursor] = {
            ...nodes[cursor],
            repoCount: Math.max(0, nodes[cursor].repoCount - node.repoCount),
            worktreeCount: Math.max(0, nodes[cursor].worktreeCount - node.worktreeCount),
          };
        }
        if (!rootPath || cursor === rootPath) break;
        const next = dirname(cursor);
        if (!next || next === cursor) break;
        cursor = next;
      }
    }

    let scan = state.scan;
    if (scan && (removedRepos || removedWorktrees)) {
      scan = {
        ...scan,
        repos: Math.max(0, scan.repos - removedRepos),
        worktrees: Math.max(0, scan.worktrees - removedWorktrees),
      };
    }

    const previewTabs = closeTabs
      ? closeMatchingPreviews(state.previewTabs, inside)
      : state.previewTabs;
    const selectedPaths = state.selectedPaths.filter((candidate) => !inside(candidate));
    if (
      !selectedPaths.length &&
      previewTabs.active &&
      state.selectedPath === state.previewTabs.active &&
      previewTabs.active !== state.previewTabs.active
    ) {
      selectedPaths.push(previewTabs.active);
    }
    const selectedPath =
      state.selectedPath && inside(state.selectedPath)
        ? (selectedPaths[selectedPaths.length - 1] ?? null)
        : state.selectedPath;
    const selectionAnchor =
      state.selectionAnchor && inside(state.selectionAnchor) ? selectedPath : state.selectionAnchor;
    const folderViews = reconcileFolderViewsOnRemove(state.folderViews, inside);

    set({
      nodes,
      children,
      expanded,
      loading,
      statuses,
      selectedPaths,
      selectedPath,
      selectionAnchor,
      folderViews,
      previewTabs,
      scan,
    });
    if (state.activeRootId) writeExpanded(state.activeRootId, expanded);
  }

  return {
    nodes: {},
    children: {},
    expanded: {},
    loading: {},
    scan: null,
    scanning: false,
    scanError: null,
    treeFocusRequest: null,

    scanActive: async () => {
      const rootId = get().activeRootId;
      if (!rootId) return;
      const previousSelected = get().selectedPath;
      const token = nextScanToken();
      set({ scanning: true, scanError: null });
      try {
        const scan = await ipc.scanRoot(rootId);
        if (!isCurrentScan(token) || get().activeRootId !== rootId) return;

        set({
          scan,
          scanning: false,
          statuses: {},
          nodes: {
            ...previewNodes(get(), previewTabPaths(get().previewTabs)),
            [scan.root.path]: scan.root,
          },
          children: {},
          loading: {},
          expanded: { [scan.root.path]: true },
          selectedPath: scan.root.path,
          selectedPaths: [scan.root.path],
          selectionAnchor: scan.root.path,
        });

        await get().loadDir(scan.root.path, true);
        if (!isCurrentScan(token)) return;

        // Restore a bounded set of expanded *plain* directories. Git
        // repositories and worktrees are complete checkouts; eagerly expanding
        // dozens of them makes startup and rescans needlessly expensive.
        const saved = Array.from(new Set(readExpanded(rootId))).sort(
          (a, b) => pathDepth(a) - pathDepth(b),
        );
        let restored = 0;
        for (const path of saved) {
          if (restored >= 40) break;
          if (path === scan.root.path) continue;
          const node = get().nodes[path];
          if (!node) continue;
          if (
            node.kind === 'repository' ||
            node.kind === 'worktree' ||
            node.kind === 'submodule' ||
            node.kind === 'bare'
          ) {
            continue;
          }
          set((state) => ({ expanded: { ...state.expanded, [path]: true } }));
          await get().loadDir(path, false, true);
          restored += 1;
          if (!isCurrentScan(token)) return;
        }
        writeExpanded(rootId, get().expanded);
        if (previousSelected && get().nodes[previousSelected]) {
          set({
            selectedPath: previousSelected,
            selectedPaths: [previousSelected],
            selectionAnchor: previousSelected,
          });
        }
        await get().refreshStatuses();
      } catch (error) {
        if (!isCurrentScan(token)) return;
        set({ scanning: false, scanError: errorMessage(error) });
        reportError(t(messages.scanFailed), error);
      }
    },

    scanMetadataInPlace: async () => {
      const rootId = get().activeRootId;
      if (!rootId) return;
      const token = currentScanToken();
      if (metadataRefresh?.token === token) {
        metadataRefresh.repeat = true;
        return metadataRefresh.promise;
      }
      const request = { token, promise: Promise.resolve(), repeat: false };
      metadataRefresh = request;
      request.promise = (async () => {
        try {
          do {
            request.repeat = false;
            const scan = await ipc.scanRoot(rootId);
            if (!isCurrentScan(token) || get().activeRootId !== rootId) return;
            if (request.repeat) continue;
            set((state) => {
              let nodes = state.nodes;
              for (const [path, entry] of Object.entries(state.nodes)) {
                const counts = scan.counts[path];
                const repoCount = counts?.repos ?? 0;
                const worktreeCount = counts?.worktrees ?? 0;
                if (entry.repoCount === repoCount && entry.worktreeCount === worktreeCount)
                  continue;
                if (nodes === state.nodes) nodes = { ...nodes };
                nodes[path] = { ...entry, repoCount, worktreeCount };
              }
              return { scan, nodes, scanning: false, scanError: null };
            });
          } while (request.repeat);
          void get().refreshStatuses();
        } catch (error) {
          console.warn('Could not refresh scan metadata', error);
        } finally {
          if (metadataRefresh === request) metadataRefresh = undefined;
        }
      })();
      return request.promise;
    },

    loadDir: async (path, force = false, silent = false) => {
      const rootId = get().activeRootId;
      const token = currentScanToken();
      const requestKey = `${token}:${rootId}:${path}`;
      const pending = directoryLoads.get(requestKey);
      if (pending) {
        if (force) pending.refreshAgain = true;
        return pending.promise;
      }
      if (!force && get().children[path] !== undefined) return;
      if (!get().nodes[path] && !get().scan) return;

      const request = { promise: Promise.resolve(), refreshAgain: false };
      const sourceWasLoaded = Boolean(get().nodes[path]);
      const read = async () => {
        if (!silent) set((state) => ({ loading: { ...state.loading, [path]: true } }));
        try {
          const entries = await ipc.listDir(path);
          if (!isCurrentScan(token) || get().activeRootId !== rootId || request.refreshAgain)
            return;
          if (sourceWasLoaded && !get().nodes[path]) return;
          const childPaths = entries.map((entry) => entry.path);
          const previousChildren = get().children[path] ?? [];
          set((state) => {
            let nodes = state.nodes;
            const put = (entry: (typeof entries)[number]) => {
              const next = reconcileEntry(nodes[entry.path], entry);
              if (next === nodes[entry.path]) return;
              if (nodes === state.nodes) nodes = { ...nodes };
              nodes[entry.path] = next;
            };
            for (const entry of entries) put(entry);
            if (nodes[path]) put({ ...nodes[path], hasChildren: entries.length > 0 });
            const previous = state.children[path];
            const sameChildren =
              previous?.length === childPaths.length &&
              previous.every((child, index) => child === childPaths[index]);
            return {
              nodes,
              children: sameChildren ? state.children : { ...state.children, [path]: childPaths },
              loading: state.loading[path] ? { ...state.loading, [path]: false } : state.loading,
            };
          });
          if (previousChildren.length > 0) {
            const present = new Set(childPaths);
            removeSubtrees(new Set(previousChildren.filter((child) => !present.has(child))));
          }
        } catch (error) {
          if (!isCurrentScan(token) || get().activeRootId !== rootId) return;
          set((state) => ({ loading: { ...state.loading, [path]: false } }));
          if (!silent) {
            const message =
              normalizeError(error).code === 'permission_denied'
                ? messages.readDenied
                : messages.readFailed;
            reportError(t(message, { path }), error);
          }
        }
      };
      directoryLoads.set(requestKey, request);
      const readUntilCurrent = async () => {
        try {
          do {
            request.refreshAgain = false;
            await read();
          } while (request.refreshAgain && isCurrentScan(token) && get().activeRootId === rootId);
        } finally {
          directoryLoads.delete(requestKey);
        }
      };
      request.promise = readUntilCurrent();
      return request.promise;
    },

    toggle: async (path) => {
      const state = get();
      if (!state.nodes[path]) return;
      if (state.expanded[path]) {
        const expanded = { ...state.expanded, [path]: false };
        set({ expanded });
        if (state.activeRootId) writeExpanded(state.activeRootId, expanded);
        return;
      }
      set((state) => ({ expanded: { ...state.expanded, [path]: true } }));
      await get().loadDir(path);
      const rootId = get().activeRootId;
      if (rootId) writeExpanded(rootId, get().expanded);
    },

    setExpanded: async (path, expanded) => {
      if (expanded) {
        set((state) => ({ expanded: { ...state.expanded, [path]: true } }));
        await get().loadDir(path);
      } else {
        set((state) => ({ expanded: { ...state.expanded, [path]: false } }));
      }
      const rootId = get().activeRootId;
      if (rootId) writeExpanded(rootId, get().expanded);
    },

    locatePathInTree: async (path) => {
      const rootPath = get().scan?.root.path;
      const rootId = get().activeRootId;
      if (!rootPath || !isPathInside(path, rootPath)) return;

      const nonce = ++treeFocusNonce;
      const token = currentScanToken();
      const ancestors = ancestorsBetween(path, rootPath);
      for (const ancestor of ancestors) {
        if (!get().nodes[ancestor]) return;
        if (!get().expanded[ancestor]) {
          set((state) => ({ expanded: { ...state.expanded, [ancestor]: true } }));
        }
        await get().loadDir(ancestor);
        if (get().activeRootId !== rootId || !isCurrentScan(token) || nonce !== treeFocusNonce)
          return;
      }
      if (rootId) writeExpanded(rootId, get().expanded);

      const currentState = get();
      if (!currentState.nodes[path]) return;
      if (
        path !== rootPath &&
        (currentState.filter !== 'all' || currentState.search.trim().length > 0)
      ) {
        const visibleRows = buildTreeRows({
          rootPath,
          nodes: currentState.nodes,
          children: currentState.children,
          expanded: currentState.expanded,
          search: currentState.search,
          filter: currentState.filter,
          statuses: currentState.statuses,
        });
        if (!visibleRows.some((row) => row.path === path)) {
          set({ search: '', filter: 'all' });
        }
      }

      get().selectPath(path);
      get().resetFolderViewInTab(path);
      set({ treeFocusRequest: { path, nonce } });
    },

    collapseAll: () => {
      const rootPath = get().scan?.root.path;
      const expanded = rootPath ? { [rootPath]: true } : {};
      set({ expanded });
      const rootId = get().activeRootId;
      if (rootId) writeExpanded(rootId, expanded);
    },

    /**
     * Remove a path the app has just deleted.
     *
     * The tabs of the panel go with the path: the panel would keep asking for
     * it and report it as missing, although the app is the one that deleted
     * it. A path that disappears on its own keeps its tab, so the panel can
     * still say that it is gone.
     */
    removeDeletedPath: (path) => get().removeDeletedPaths([path]),

    removeDeletedPaths: (paths) => removeSubtrees(new Set(paths), true),

    removeNode: (path) => removeSubtrees(new Set([path])),

    reloadExpanded: async () => {
      const state = get();
      const paths = new Set<string>();
      for (const path of Object.keys(state.expanded)) {
        if (!state.expanded[path]) continue;
        paths.add(path);
        const parent = dirname(path);
        if (parent !== path) paths.add(parent);
      }
      for (const view of Object.values(state.folderViews)) {
        if (state.children[view.currentPath] !== undefined) paths.add(view.currentPath);
      }
      if (state.previewTabs.active && state.children[state.previewTabs.active] !== undefined) {
        paths.add(state.previewTabs.active);
      }
      for (const path of Array.from(paths).slice(0, 300)) {
        if (get().activeRootId !== state.activeRootId) return;
        if (state.children[path] === undefined) continue;
        await get().loadDir(path, true, true);
      }
    },

    refreshFromFs: async (paths) => {
      const state = get();
      const rootPath = state.scan?.root.path;
      if (!rootPath) return;

      const parents = new Set<string>();
      for (const path of paths.slice(0, 300)) {
        if (!isPathInside(path, rootPath)) continue;
        // A directory event may be reported for the directory itself rather
        // than for its removed child. Reload both the affected directory and
        // its parent when they are already visible/loaded.
        if (state.children[path] !== undefined) parents.add(path);
        const parent = dirname(path);
        if (parent !== path && state.children[parent] !== undefined) {
          parents.add(parent);
        }
      }
      for (const parent of parents) {
        if (get().activeRootId !== state.activeRootId) return;
        await get().loadDir(parent, true, true);
      }

      // Status is a Git operation, not a tree reload. Only refresh repositories
      // whose paths are affected by this event batch; structural .git changes
      // fall back to a small rotating batch.
      if (get().activeRootId === state.activeRootId) await get().refreshStatuses(paths);
    },
  };
};
