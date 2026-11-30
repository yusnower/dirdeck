import { describe, expect, it, vi } from 'vitest';

const { invoke } = vi.hoisted(() => ({ invoke: vi.fn() }));

vi.mock('@tauri-apps/api/core', () => ({ invoke }));

import { ipc } from '@/lib/ipc';

/**
 * The programs that can open a path.
 *
 * The menu of the tree asks the backend for the programs that are installed
 * and opens the path with the one that is picked.
 */
describe('the programs that can open a path', () => {
  it('asks the backend for the programs of a path', async () => {
    invoke.mockResolvedValue([]);
    await ipc.listOpenWithApps('/tmp');
    expect(invoke).toHaveBeenCalledWith('list_open_with_apps', { path: '/tmp' });
  });

  it('prepares an icon selected for a shortcut', async () => {
    invoke.mockResolvedValue('data:image/png;base64,test');
    await ipc.prepareOpenWithIcon('/tmp/icon.png');
    expect(invoke).toHaveBeenCalledWith('prepare_open_with_icon', { path: '/tmp/icon.png' });
  });

  it('opens a path with the program that is picked', async () => {
    invoke.mockResolvedValue(undefined);
    await ipc.openWithApp('/tmp', 'editor:vscode');
    expect(invoke).toHaveBeenCalledWith('open_with_app', {
      path: '/tmp',
      appId: 'editor:vscode',
    });
  });
});
