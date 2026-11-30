import { t, type LocalizedMessage } from '@/lib/i18n';
import { errorMessage, ipc, normalizeError } from '@/lib/ipc';
import { reportError } from '@/lib/notify';
import { dirname, isPathInside, pathDepth } from '@/lib/paths';
import { readExpanded, writeExpanded } from '@/stores/persistence';
import { previewTabPaths } from '../preview-tabs';
import { isCurrentScan, nextScanToken } from './root-slice';
import { reconcileEntry } from '../reconcile';
import type { SliceCreator, TreeSlice } from './types';

const messages: Record<string, LocalizedMessage> = {
  scanFailed: { en: 'Scan failed', 'zh-CN': '扫描失败' },
  readFailed: { en: 'Could not read {path}', 'zh-CN': '无法读取 {path}' },
  readDenied: { en: 'Permission denied for {path}', 'zh-CN': '没有权限读取 {path}' },
};

export const createTreeSlice: SliceCreator<TreeSlice> = (set, get) => {
  const directoryLoads = new Set<string>();
  return {
    nodes: {},
    children: {},
    expanded: {},
    loading: {},
    scan: null,
    scanning: false,
    scanError: null,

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
          nodes: { [scan.root.path]: scan.root },
          children: {},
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
      try {
        const scan = await ipc.scanRoot(rootId);
        if (get().activeRootId !== rootId) return;
        set((state) => {
          let nodes = state.nodes;
          for (const [path, entry] of Object.entries(state.nodes)) {
            const counts = scan.counts[path];
            const next = reconcileEntry(entry, {
              ...entry,
              repoCount: counts?.repos ?? 0,
              worktreeCount: counts?.worktrees ?? 0,
            });
            if (next === entry) continue;
            if (nodes === state.nodes) nodes = { ...nodes };
            nodes[path] = next;
          }
          return { scan, nodes, scanning: false, scanError: null };
        });
        void get().refreshStatuses();
      } catch (error) {
        console.warn('Could not refresh scan metadata', error);
      }
    },

    loadDir: async (path, force = false, silent = false) => {
      if (get().loading[path]) return;
      if (!force && get().children[path] !== undefined) return;
      if (!get().nodes[path] && !get().scan) return;

      const rootId = get().activeRootId;
      const requestKey = `${rootId}:${path}`;
      if (directoryLoads.has(requestKey)) return;
      directoryLoads.add(requestKey);
      if (!silent) set((state) => ({ loading: { ...state.loading, [path]: true } }));
      try {
        const entries = await ipc.listDir(path);
        if (get().activeRootId !== rootId) return;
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
          for (const child of previousChildren) {
            if (!present.has(child) && get().nodes[child]) {
              get().removeNode(child);
            }
          }
        }
      } catch (error) {
        if (get().activeRootId !== rootId) return;
        set((state) => ({ loading: { ...state.loading, [path]: false } }));
        if (!silent) {
          const message =
            normalizeError(error).code === 'permission_denied'
              ? messages.readDenied
              : messages.readFailed;
          reportError(t(message, { path }), error);
        }
      } finally {
        directoryLoads.delete(requestKey);
      }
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
    removeDeletedPath: (path) => {
      const state = get();
      const inside = (candidate: string) => isPathInside(candidate, path);
      for (const tab of previewTabPaths(state.previewTabs)) {
        if (inside(tab)) state.closePreviewTab(tab);
      }
      state.removeNode(path);
    },

    removeNode: (path) => {
      const state = get();
      const node = state.nodes[path];
      if (!node) return;
      const inside = (candidate: string) => isPathInside(candidate, path);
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

      let scan = state.scan;
      if (scan) {
        scan = {
          ...scan,
          repos: Math.max(0, scan.repos - node.repoCount),
          worktrees: Math.max(0, scan.worktrees - node.worktreeCount),
        };
      }

      const selectedPaths = state.selectedPaths.filter((candidate) => !inside(candidate));
      const selectedPath =
        state.selectedPath && inside(state.selectedPath)
          ? (selectedPaths[selectedPaths.length - 1] ?? null)
          : state.selectedPath;
      const selectionAnchor =
        state.selectionAnchor && inside(state.selectionAnchor)
          ? selectedPath
          : state.selectionAnchor;

      set({
        nodes,
        children,
        expanded,
        loading,
        statuses,
        selectedPaths,
        selectedPath,
        selectionAnchor,
        scan,
      });
      if (state.activeRootId) writeExpanded(state.activeRootId, expanded);
    },

    reloadExpanded: async () => {
      const state = get();
      const paths = new Set<string>();
      for (const path of Object.keys(state.expanded)) {
        if (!state.expanded[path]) continue;
        paths.add(path);
        const parent = dirname(path);
        if (parent !== path) paths.add(parent);
      }
      for (const path of Array.from(paths).slice(0, 300)) {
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
        await get().loadDir(parent, true, true);
      }

      // Status is a Git operation, not a tree reload. Only refresh repositories
      // whose paths are affected by this event batch; structural .git changes
      // fall back to a small rotating batch.
      await get().refreshStatuses(paths);
    },
  };
};
