import { describe, expect, it } from 'vitest';
import {
  EMPTY_TERMINAL_WORKSPACE,
  MAX_TERMINAL_TABS,
  newTerminalId,
  terminalWorkspaceReducer,
} from '@/features/terminal/terminal-workspace';

function add(state = EMPTY_TERMINAL_WORKSPACE, id: string, cwd: string) {
  return terminalWorkspaceReducer(state, { type: 'add', id, cwd });
}

describe('terminalWorkspaceReducer', () => {
  it('adds a tab and makes it active', () => {
    const state = add(undefined as never, 'a', '/projects/dirdeck');
    expect(state.tabs).toHaveLength(1);
    expect(state.activeId).toBe('a');
    expect(state.tabs[0].title).toBe('dirdeck');
    expect(state.tabs[0].state).toBe('running');
  });

  it('numbers tabs that share a directory', () => {
    let state = add(undefined as never, 'a', '/projects/dirdeck');
    state = add(state, 'b', '/projects/dirdeck');
    expect(state.tabs.map((tab) => tab.title)).toEqual(['dirdeck', 'dirdeck (2)']);
  });

  it('selects the neighbouring tab when the active tab closes', () => {
    let state = add(undefined as never, 'a', '/a');
    state = add(state, 'b', '/b');
    state = add(state, 'c', '/c');
    state = terminalWorkspaceReducer(state, { type: 'select', id: 'b' });

    state = terminalWorkspaceReducer(state, { type: 'close', id: 'b' });

    expect(state.tabs.map((tab) => tab.id)).toEqual(['a', 'c']);
    expect(state.activeId).toBe('c');
  });

  it('keeps the active tab when another tab closes', () => {
    let state = add(undefined as never, 'a', '/a');
    state = add(state, 'b', '/b');

    state = terminalWorkspaceReducer(state, { type: 'close', id: 'a' });

    expect(state.activeId).toBe('b');
  });

  it('marks an exited tab and accepts a shell title', () => {
    let state = add(undefined as never, 'a', '/a');
    state = terminalWorkspaceReducer(state, { type: 'mark', id: 'a', state: 'exited' });
    state = terminalWorkspaceReducer(state, { type: 'title', id: 'a', title: '~/projects' });

    expect(state.tabs[0].state).toBe('exited');
    expect(state.tabs[0].title).toBe('~/projects');
  });

  it('caps the number of tabs', () => {
    let state = EMPTY_TERMINAL_WORKSPACE;
    for (let index = 0; index < MAX_TERMINAL_TABS + 2; index += 1) {
      state = add(state, `t${index}`, `/p${index}`);
    }
    expect(state.tabs).toHaveLength(MAX_TERMINAL_TABS);
  });

  it('generates ids the backend accepts', () => {
    const id = newTerminalId();
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(id.length).toBeLessThanOrEqual(64);
  });
});
