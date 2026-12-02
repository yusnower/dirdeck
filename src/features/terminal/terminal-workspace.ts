import { t } from '@/lib/i18n';
import { basename } from '@/lib/paths';

const messages = {
  fallbackTabTitle: 'terminalWorkspace.fallbackTabTitle',
} as const;

export type TerminalTabState = 'running' | 'exited' | 'failed';

export interface TerminalTab {
  id: string;
  cwd: string;
  title: string;
  state: TerminalTabState;
}

export interface TerminalWorkspace {
  tabs: TerminalTab[];
  activeId: string | null;
}

export type TerminalAction =
  | { type: 'add'; id: string; cwd: string }
  | { type: 'select'; id: string }
  | { type: 'close'; id: string }
  | { type: 'mark'; id: string; state: TerminalTabState }
  | { type: 'title'; id: string; title: string };

export const MAX_TERMINAL_TABS = 8;
export const EMPTY_TERMINAL_WORKSPACE: TerminalWorkspace = { tabs: [], activeId: null };

export function newTerminalId(): string {
  const random = globalThis.crypto?.randomUUID?.();
  if (random) return random;
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `term-${hex}`;
}

export function terminalWorkspaceReducer(
  state: TerminalWorkspace,
  action: TerminalAction,
): TerminalWorkspace {
  switch (action.type) {
    case 'add': {
      if (state.tabs.length >= MAX_TERMINAL_TABS) return state;
      const base = basename(action.cwd) || t(messages.fallbackTabTitle);
      const duplicate = state.tabs.filter((tab) => tab.cwd === action.cwd).length;
      return {
        tabs: [
          ...state.tabs,
          {
            id: action.id,
            cwd: action.cwd,
            title: duplicate === 0 ? base : `${base} (${duplicate + 1})`,
            state: 'running',
          },
        ],
        activeId: action.id,
      };
    }
    case 'select': {
      if (state.activeId === action.id || !state.tabs.some((tab) => tab.id === action.id))
        return state;
      return { ...state, activeId: action.id };
    }
    case 'close': {
      const index = state.tabs.findIndex((tab) => tab.id === action.id);
      if (index === -1) return state;
      const tabs = state.tabs.filter((tab) => tab.id !== action.id);
      const activeId =
        state.activeId === action.id
          ? (tabs[Math.min(index, tabs.length - 1)]?.id ?? null)
          : state.activeId;
      return { tabs, activeId };
    }
    case 'mark': {
      return {
        ...state,
        tabs: state.tabs.map((tab) =>
          tab.id === action.id ? { ...tab, state: action.state } : tab,
        ),
      };
    }
    case 'title': {
      const title = action.title.trim().slice(0, 64);
      if (!title || state.tabs.find((tab) => tab.id === action.id)?.title === title) return state;
      return {
        ...state,
        tabs: state.tabs.map((tab) => (tab.id === action.id ? { ...tab, title } : tab)),
      };
    }
    default:
      return state;
  }
}
