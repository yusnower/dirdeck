import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { ipcMock, notifyMock } = vi.hoisted(() => ({
  ipcMock: {
    trashPath: vi.fn(),
    forceDeletePath: vi.fn(),
    preflightWorktreeRemove: vi.fn(),
    getGitStatuses: vi.fn(),
  },
  notifyMock: vi.fn(),
}));

vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  return { ...actual, ipc: ipcMock };
});

vi.mock('@mantine/notifications', () => ({
  notifications: { show: notifyMock },
}));

const { DeleteEntryDialog } = await import('@/features/tree/DeleteEntryDialog');
const { BatchDeleteDialog } = await import('@/features/tree/BatchDeleteDialog');
const { useAppStore } = await import('@/stores/app-store');
import type { DirEntry } from '@/lib/types';

function folder(path: string): DirEntry {
  return {
    path,
    name: path.split('/').pop() ?? path,
    kind: 'directory',
    worktreeCount: 0,
    repoCount: 0,
    hasChildren: false,
    sizeBytes: 0,
    mtimeMs: 0,
    isSymlink: false,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  ipcMock.trashPath.mockResolvedValue('trashed');
  ipcMock.forceDeletePath.mockResolvedValue(undefined);
  ipcMock.getGitStatuses.mockResolvedValue([]);
});

describe('deleting a folder', () => {
  it('limits simultaneous Git checks and stops queuing them when the batch dialog closes', async () => {
    const nodes = Array.from({ length: 9 }, (_, index) => ({
      ...folder(`/root/worktree-${index}`),
      kind: 'worktree' as const,
    }));
    let finish!: (value: { safeToRemove: boolean }) => void;
    const pending = new Promise((resolve) => {
      finish = resolve;
    });
    ipcMock.preflightWorktreeRemove.mockReturnValue(pending);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const view = render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <BatchDeleteDialog nodes={nodes} onClose={() => undefined} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    await waitFor(() => expect(ipcMock.preflightWorktreeRemove).toHaveBeenCalledTimes(4));
    expect(screen.getByRole('button', { name: /remove 9/i })).toBeDisabled();
    view.unmount();
    await act(async () => {
      finish({ safeToRemove: true });
      await pending;
    });
    expect(ipcMock.preflightWorktreeRemove).toHaveBeenCalledTimes(4);
    expect(ipcMock.trashPath).not.toHaveBeenCalled();
  });

  it('removes only successful batch entries and skips descendants of a selected folder', async () => {
    const nodes = ['/root/one', '/root/one/sub', '/root/two'].map(folder);
    useAppStore.setState({
      nodes: Object.fromEntries(nodes.map((node) => [node.path, node])),
      selectedPaths: nodes.map((node) => node.path),
    });
    ipcMock.trashPath.mockResolvedValueOnce('trashed').mockRejectedValueOnce(new Error('in use'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    const onClose = vi.fn();
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <BatchDeleteDialog nodes={nodes} onClose={onClose} />
        </QueryClientProvider>
      </MantineProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: /remove 2/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(ipcMock.trashPath.mock.calls.map(([path]) => path)).toEqual(['/root/one', '/root/two']);
    expect(useAppStore.getState().selectedPaths).toEqual(['/root/two']);
    expect(useAppStore.getState().nodes['/root/one/sub']).toBeUndefined();
  });

  it('does not report the deleted path as missing', async () => {
    const node = folder('/root/gone');
    useAppStore.setState({
      nodes: { '/root': folder('/root'), '/root/gone': node },
      children: { '/root': ['/root/gone'] },
      previewTabs: { pinned: [], live: '/root/gone', active: '/root/gone' },
      selectedPath: '/root/gone',
      selectedPaths: ['/root/gone'],
      selectionAnchor: '/root/gone',
    });

    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <DeleteEntryDialog node={node} onClose={() => undefined} />
        </QueryClientProvider>
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));

    await waitFor(() => {
      expect(ipcMock.trashPath).toHaveBeenCalledWith('/root/gone');
      expect(ipcMock.forceDeletePath).not.toHaveBeenCalled();
    });

    // The app deleted the path, so the panel must not say that it is gone.
    await waitFor(() => {
      expect(useAppStore.getState().previewTabs.active).toBeNull();
    });
    const titles = notifyMock.mock.calls.map((call) => call[0]?.title);
    expect(titles).toContain('Moved to Trash');
    expect(titles).not.toContain('Path no longer exists');
  });

  it('reports permanent deletion when the system Trash was unavailable', async () => {
    const node = { ...folder('/root/file.txt'), kind: 'file' } as DirEntry;
    ipcMock.trashPath.mockResolvedValue('deleted');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <DeleteEntryDialog node={node} onClose={() => undefined} />
        </QueryClientProvider>
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: /^delete$/i }));

    await waitFor(() => {
      expect(ipcMock.trashPath).toHaveBeenCalledWith('/root/file.txt');
      expect(notifyMock).toHaveBeenCalledWith(
        expect.objectContaining({ title: 'Permanently deleted' }),
      );
    });
  });

  it('only invokes force deletion after the confirmation checkbox is selected', async () => {
    const node = folder('/root/gone');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <DeleteEntryDialog node={node} onClose={() => undefined} />
        </QueryClientProvider>
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole('checkbox', { name: /force delete permanently/i }));
    fireEvent.click(screen.getByRole('button', { name: /force delete permanently/i }));

    await waitFor(() => {
      expect(ipcMock.forceDeletePath).toHaveBeenCalledWith('/root/gone');
      expect(ipcMock.trashPath).not.toHaveBeenCalled();
    });
  });

  it('uses the system Trash for a safe linked worktree', async () => {
    const node = { ...folder('/root/worktree'), kind: 'worktree' } as DirEntry;
    ipcMock.preflightWorktreeRemove.mockResolvedValue({
      blockers: [],
      warnings: [],
      safeToRemove: true,
      locked: false,
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
    render(
      <MantineProvider>
        <QueryClientProvider client={client}>
          <DeleteEntryDialog node={node} onClose={() => undefined} />
        </QueryClientProvider>
      </MantineProvider>,
    );

    fireEvent.click(await screen.findByRole('button', { name: /^delete$/i }));

    await waitFor(() => {
      expect(ipcMock.trashPath).toHaveBeenCalledWith('/root/worktree');
      expect(ipcMock.forceDeletePath).not.toHaveBeenCalled();
    });
  });
});
