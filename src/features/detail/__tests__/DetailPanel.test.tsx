import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { DirEntry } from '@/lib/types';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { ipcMock, notifyMock } = vi.hoisted(() => ({
  ipcMock: {
    getRepoDetail: vi.fn(),
    getGitStatuses: vi.fn(),
    listDir: vi.fn(),
  },
  notifyMock: vi.fn(),
}));

vi.mock('@mantine/notifications', () => ({
  notifications: { show: notifyMock },
}));

vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  return { ...actual, ipc: ipcMock };
});

const pathActions = vi.hoisted(() => ({
  revealPath: vi.fn(),
  copyPath: vi.fn(),
  openFile: vi.fn(),
}));
vi.mock('@/lib/actions', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/actions')>()),
  ...pathActions,
}));
vi.mock('@/features/files/FileDetailPanel', () => ({
  FileDetailPanel: () => <div>File preview</div>,
}));

const { DetailPanel } = await import('@/features/detail/DetailPanel');
const { useAppStore } = await import('@/stores/app-store');

function renderPanel(path: string, nodes: Record<string, DirEntry> = {}) {
  useAppStore.setState({
    previewTabs: { pinned: [], live: path, active: path },
    nodes,
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <DetailPanel />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({
    selectedPath: null,
    selectedPaths: [],
    folderViews: {},
    children: {},
    loading: {},
    terminalOpen: false,
    terminalRequest: null,
  });
  ipcMock.getGitStatuses.mockResolvedValue([]);
  ipcMock.listDir.mockResolvedValue([]);
});

describe('the detail panel', () => {
  it('shows only the repository path and kind in its header', async () => {
    ipcMock.getRepoDetail.mockResolvedValue({
      path: '/root/repo',
      name: 'repo',
      kind: 'repository',
      git: null,
      status: null,
      family: null,
      recentCommits: [],
    });

    const { container } = renderPanel('/root/repo');
    await waitFor(() => expect(container.querySelector('.dd-git-detail-head')).not.toBeNull());
    const header = container.querySelector('.dd-git-detail-head') as HTMLElement;
    expect(within(header).getByText('/root/repo')).toBeInTheDocument();
    expect(within(header).getByText('Repository')).toBeInTheDocument();
    expect(within(header).queryByText('repo')).toBeNull();
  });

  it('does not warn when the scan found no repository', async () => {
    ipcMock.getRepoDetail.mockRejectedValue({
      code: 'not_a_repository',
      message: 'Not a Git repository: /root/plain',
    });

    renderPanel('/root/plain');

    await waitFor(() => {
      expect(screen.getByText('Not a Git repository')).toBeInTheDocument();
    });
    expect(screen.queryByText('Could not load repository')).toBeNull();
    expect(screen.queryByText('Retry')).toBeNull();
  });

  it('reports a path that vanished on its own', async () => {
    ipcMock.getRepoDetail.mockRejectedValue({
      code: 'path_not_found',
      message: 'That path no longer exists.',
    });

    renderPanel('/root/gone');

    await waitFor(() => {
      expect(notifyMock).toHaveBeenCalled();
    });
    expect(notifyMock.mock.calls[0][0].title).toBe('Path no longer exists');
  });

  it('does not report a path the app has just deleted', async () => {
    ipcMock.getRepoDetail.mockRejectedValue({
      code: 'path_not_found',
      message: 'That path no longer exists.',
    });

    renderPanel('/root/gone');
    // The app deleted the path, so the tab of the panel goes with it and
    // the panel never asks for a path that is not there.
    useAppStore.getState().removeDeletedPath('/root/gone');

    await waitFor(() => {
      expect(screen.getByText('Select a directory')).toBeInTheDocument();
    });
    expect(notifyMock).not.toHaveBeenCalled();
  });

  it('still reports a real failure', async () => {
    ipcMock.getRepoDetail.mockRejectedValue({
      code: 'git_failed',
      message: 'fatal: unable to read the repository',
    });

    renderPanel('/root/repo');

    await waitFor(() => {
      expect(screen.getByText('Could not load repository')).toBeInTheDocument();
    });
    expect(screen.getByText('Retry')).toBeInTheDocument();
  });
});

function previewNode(path: string, kind: 'directory' | 'file'): DirEntry {
  return {
    path,
    name: path.split('/').pop()!,
    kind,
    isSymlink: false,
    mtimeMs: 0,
    sizeBytes: 0,
    repoCount: 0,
    worktreeCount: 0,
    hasChildren: false,
  };
}

describe('active preview tab actions', () => {
  it('shares the tab row and follows the viewed tab rather than a stale tree selection', () => {
    const folder = previewNode('/root/folder', 'directory');
    const file = previewNode('/root/docs/readme.md', 'file');
    renderPanel(folder.path, { [folder.path]: folder, [file.path]: file });
    const toolbar = screen.getByRole('region', { name: 'Preview toolbar' });
    expect(screen.queryByText('Details', { exact: true })).toBeNull();
    expect(toolbar).toContainElement(screen.getByRole('tablist', { name: 'Preview tabs' }));
    expect(
      within(screen.getByRole('tablist', { name: 'Preview tabs' })).queryByRole('button', {
        name: 'Reveal',
      }),
    ).toBeNull();
    act(() => {
      useAppStore.getState().togglePreviewTabPin(folder.path);
      useAppStore.getState().openPreviewTab(file.path);
      useAppStore.setState({ selectedPath: folder.path });
    });
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Reveal' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Copy path' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Open file' }));
    expect(pathActions.revealPath).toHaveBeenLastCalledWith(file.path);
    expect(pathActions.copyPath).toHaveBeenLastCalledWith(file.path);
    expect(pathActions.openFile).toHaveBeenLastCalledWith(file.path);
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Open in terminal' }));
    expect(useAppStore.getState().terminalRequest?.cwd).toBe('/root/docs');
  });

  it('retargets actions to the remaining pinned tab after the active tab closes', () => {
    const folder = previewNode('/root/folder', 'directory');
    const file = previewNode('/root/docs/readme.md', 'file');
    renderPanel(folder.path, { [folder.path]: folder, [file.path]: file });
    act(() => {
      useAppStore.getState().togglePreviewTabPin(folder.path);
      useAppStore.getState().openPreviewTab(file.path);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Close readme.md' }));
    const toolbar = screen.getByRole('region', { name: 'Preview toolbar' });
    expect(within(toolbar).queryByRole('button', { name: 'Open file' })).toBeNull();
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Copy path' }));
    expect(pathActions.copyPath).toHaveBeenLastCalledWith(folder.path);
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Open in terminal' }));
    expect(useAppStore.getState().terminalRequest?.cwd).toBe(folder.path);
  });

  it('targets the browsed subfolder inside a folder tab while keeping tree selection unchanged', async () => {
    const folder = previewNode('/root/folder', 'directory');
    const sub = previewNode('/root/folder/sub', 'directory');
    renderPanel(folder.path, { [folder.path]: folder, [sub.path]: sub });
    act(() => {
      useAppStore.setState({ selectedPath: folder.path, selectedPaths: [folder.path] });
      useAppStore.getState().browseFolderInTab(folder.path, sub.path);
    });

    const toolbar = screen.getByRole('region', { name: 'Preview toolbar' });
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Reveal' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Copy path' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Open in terminal' }));
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Refresh folder' }));

    expect(pathActions.revealPath).toHaveBeenLastCalledWith(sub.path);
    expect(pathActions.copyPath).toHaveBeenLastCalledWith(sub.path);
    expect(useAppStore.getState().terminalRequest?.cwd).toBe(sub.path);
    expect(useAppStore.getState().selectedPath).toBe(folder.path);
    await waitFor(() => {
      expect(ipcMock.listDir).toHaveBeenCalledWith(sub.path);
    });
  });
});
