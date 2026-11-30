import { ipc } from '@/lib/ipc';
import { t, type LocalizedMessage } from '@/lib/i18n';
import { reportError } from '@/lib/notify';
import { readView, writeView } from '@/stores/persistence';
import type { SliceCreator, UiSlice } from './types';

const messages: Record<string, LocalizedMessage> = {
  savePreferencesFailed: { en: 'Could not save preferences', 'zh-CN': '无法保存设置' },
};

export const createUiSlice: SliceCreator<UiSlice> = (set, get) => ({
  view: readView(),
  search: '',
  filter: 'all',
  prefs: null,
  runtime: null,
  settingsOpen: false,
  detailOpen: true,
  terminalOpen: false,
  terminalRequest: null,
  commitPanel: null,
  bootstrapped: false,

  setView: (view) => {
    writeView(view);
    set({ view });
  },

  setSearch: (search) => set({ search }),
  setFilter: (filter) => set({ filter }),
  setDetailOpen: (open) => set({ detailOpen: open }),
  toggleDetail: () => set((state) => ({ detailOpen: !state.detailOpen })),
  setTerminalOpen: (open) => set({ terminalOpen: open }),
  toggleTerminal: () => set((state) => ({ terminalOpen: !state.terminalOpen })),
  openTerminalAt: (cwd) => set({ terminalOpen: true, terminalRequest: { cwd } }),
  clearTerminalRequest: () => set({ terminalRequest: null }),
  openSettings: () => set({ settingsOpen: true }),
  closeSettings: () => set({ settingsOpen: false }),
  openCommitPanel: (repo, hash) => set({ commitPanel: { repo, hash } }),
  closeCommitPanel: () => set({ commitPanel: null }),

  savePreferences: async (prefs, rescan = false) => {
    try {
      const saved = await ipc.setPreferences(prefs);
      set({ prefs: saved });
      if (rescan && get().activeRootId) {
        await get().scanActive();
      }
      await get().refreshRuntime();
    } catch (error) {
      reportError(t(messages.savePreferencesFailed), error);
    }
  },

  refreshRuntime: async () => {
    try {
      const runtime = await ipc.getRuntimeInfo();
      set({ runtime });
    } catch {
      // Runtime info is informational only.
    }
  },
});
