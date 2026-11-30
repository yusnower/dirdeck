import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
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
const { useAppStore } = await import('@/stores/app-store');
import type { DirEntry } from '@/lib/types';

function folder(path: string): DirEntry {
  return {
    path,
    name: path.split('/').pop() ?? path,
    kind: 'directory',
    depth: 1,
    hasChildren: false,
    childCount: 0,
    sizeBytes: 0,
    modifiedMs: 0,
    isSymlink: false,
    isGitIgnored: false,
    isHidden: false,
  } as unknown as DirEntry;
}

beforeEach(() => {
  vi.clearAllMocks();
  ipcMock.trashPath.mockResolvedValue(undefined);
  ipcMock.getGitStatuses.mockResolvedValue([]);
});

describe('deleting a folder', () => {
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

    fireEvent.click(screen.getByRole('button', { name: /move to trash/i }));

    await waitFor(() => {
      expect(ipcMock.trashPath).toHaveBeenCalledWith('/root/gone');
    });

    // The app deleted the path, so the panel must not say that it is gone.
    await waitFor(() => {
      expect(useAppStore.getState().previewTabs.active).toBeNull();
    });
    const titles = notifyMock.mock.calls.map((call) => call[0]?.title);
    expect(titles).toContain('Moved to Trash');
    expect(titles).not.toContain('Path no longer exists');
  });
});
