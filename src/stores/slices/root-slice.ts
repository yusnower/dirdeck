import { ipc } from '@/lib/ipc';
import { t, type LocalizedMessage } from '@/lib/i18n';
import { reportError } from '@/lib/notify';
import { clearActiveRootId, readActiveRootId, writeActiveRootId } from '@/stores/persistence';
import type { RootSlice, SliceCreator } from './types';

const messages: Record<string, LocalizedMessage> = {
  initFailed: { en: 'Could not initialize DirDeck', 'zh-CN': '无法初始化 DirDeck' },
  addFailed: { en: 'Could not add root', 'zh-CN': '无法添加根目录' },
  removeFailed: { en: 'Could not remove root', 'zh-CN': '无法移除根目录' },
  renameFailed: { en: 'Could not rename root', 'zh-CN': '无法重命名根目录' },
};

export const createRootSlice: SliceCreator<RootSlice> = (set, get) => ({
  roots: [],
  activeRootId: null,

  bootstrap: async () => {
    try {
      const [roots, prefs, runtime] = await Promise.all([
        ipc.listRoots(),
        ipc.getPreferences(),
        ipc.getRuntimeInfo(),
      ]);
      set({ roots, prefs, runtime, bootstrapped: true });
      if (roots.length === 0) return;
      const saved = readActiveRootId();
      const root =
        roots.find((candidate) => candidate.id === saved) ??
        roots.find((candidate) => candidate.lastOpenedAt) ??
        roots[0];
      if (root) await get().selectRoot(root.id);
    } catch (error) {
      set({ bootstrapped: true });
      reportError(t(messages.initFailed), error);
    }
  },

  addRoot: async (path) => {
    try {
      const root = await ipc.addRoot(path);
      set((state) => ({ roots: [...state.roots, root] }));
      await get().selectRoot(root.id);
    } catch (error) {
      reportError(t(messages.addFailed), error);
    }
  },

  removeRoot: async (id) => {
    try {
      await ipc.removeRoot(id);
      const roots = get().roots.filter((root) => root.id !== id);
      set({ roots });
      if (get().activeRootId === id) {
        const next = roots[0];
        if (next) {
          await get().selectRoot(next.id);
        } else {
          clearActiveRootId();
          set({
            activeRootId: null,
            nodes: {},
            children: {},
            expanded: {},
            selectedPath: null,
            selectedPaths: [],
            selectionAnchor: null,
            statuses: {},
            scan: null,
            scanning: false,
          });
        }
      }
    } catch (error) {
      reportError(t(messages.removeFailed), error);
    }
  },

  renameRoot: async (id, name) => {
    try {
      const renamed = await ipc.renameRoot(id, name);
      set((state) => {
        const next: Partial<typeof state> = {
          roots: state.roots.map((root) => (root.id === id ? renamed : root)),
        };
        if (state.activeRootId === id && state.scan) {
          const rootPath = state.scan.root.path;
          next.scan = {
            ...state.scan,
            root: { ...state.scan.root, name: renamed.name },
          };
          if (state.nodes[rootPath]) {
            next.nodes = {
              ...state.nodes,
              [rootPath]: { ...state.nodes[rootPath], name: renamed.name },
            };
          }
        }
        return next;
      });
    } catch (error) {
      reportError(t(messages.renameFailed), error);
    }
  },

  selectRoot: async (id) => {
    invalidateScan();
    writeActiveRootId(id);
    set({
      activeRootId: id,
      nodes: {},
      children: {},
      expanded: {},
      loading: {},
      selectedPath: null,
      selectedPaths: [],
      selectionAnchor: null,
      statuses: {},
      scan: null,
      scanError: null,
    });
    await get().scanActive();
    ipc.touchRoot(id).catch(() => undefined);
  },
});

/**
 * Guards against a stale scan overwriting a newer one.
 *
 * The counter lives outside the store because it is request bookkeeping, not
 * application state: a scan that resolves after the user switched roots must
 * be discarded rather than applied.
 */
let scanToken = 0;

export function invalidateScan(): void {
  scanToken += 1;
}

export function nextScanToken(): number {
  scanToken += 1;
  return scanToken;
}

export function isCurrentScan(token: number): boolean {
  return token === scanToken;
}
