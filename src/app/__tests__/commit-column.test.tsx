import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const { ipcMock } = vi.hoisted(() => ({
  ipcMock: {
    listRoots: vi.fn(),
    addRoot: vi.fn(),
    removeRoot: vi.fn(),
    renameRoot: vi.fn(),
    touchRoot: vi.fn(),
    scanRoot: vi.fn(),
    listDir: vi.fn(),
    getGitStatuses: vi.fn(),
    getPreferences: vi.fn(),
    setPreferences: vi.fn(),
    getRuntimeInfo: vi.fn(),
    getRepoDetail: vi.fn(),
    getGitCommit: vi.fn(),
    getGitDiff: vi.fn(),
  },
}));

vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  return { ...actual, ipc: ipcMock };
});

vi.mock('@tauri-apps/api/event', () => ({
  listen: vi.fn().mockResolvedValue(() => undefined),
}));

const { App } = await import('@/app/App');
const { useAppStore } = await import('@/stores/app-store');

function renderApp() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  ipcMock.listRoots.mockResolvedValue([
    { id: 'root-1', path: '/root', name: 'root', createdAt: 0, sortOrder: 0 },
  ]);
  ipcMock.getPreferences.mockResolvedValue({ theme: 'auto' });
  ipcMock.getRuntimeInfo.mockResolvedValue({ appVersion: '0.1.0' });
  ipcMock.listDir.mockResolvedValue([]);
  ipcMock.scanRoot.mockResolvedValue({
    rootId: 'root-1',
    root: { path: '/root', name: 'root', kind: 'directory' },
    scanned: 0,
    repos: 0,
    worktrees: 0,
    submodules: 0,
    families: [],
    counts: {},
    issues: [],
    durationMs: 0,
    scannedAt: 0,
    watchActive: false,
  });
  ipcMock.getGitStatuses.mockResolvedValue([]);
  useAppStore.setState({
    roots: [],
    activeRootId: null,
    selectedPath: null,
    selectedPaths: [],
    previewTabs: { pinned: [], live: null, active: null },
    commitPanel: null,
  });
});

describe('the commit column', () => {
  it('is not part of the layout until a commit is opened', () => {
    renderApp();

    expect(screen.queryByLabelText('Close the commit column')).toBeNull();
  });

  it('joins the window layout when a commit is opened', async () => {
    useAppStore.setState({ commitPanel: { repo: '/repo', hash: 'abcdef1234567890' } });
    renderApp();

    // The column sits next to the detail panel, with its own close action.
    expect(await screen.findByLabelText('Close the commit column')).toBeInTheDocument();
    expect(screen.getByText('Commit abcdef12')).toBeInTheDocument();
  });

  it('closes again on request', async () => {
    useAppStore.setState({ commitPanel: { repo: '/repo', hash: 'abcdef1234567890' } });
    renderApp();

    (await screen.findByLabelText('Close the commit column')).click();

    expect(useAppStore.getState().commitPanel).toBeNull();
  });
});
