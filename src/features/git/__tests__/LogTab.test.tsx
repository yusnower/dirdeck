import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { GitCommit } from '@/lib/types';

const { ipcMock } = vi.hoisted(() => ({
  ipcMock: {
    getGitLog: vi.fn(),
    getGitCommit: vi.fn(),
    getGitDiff: vi.fn(),
  },
}));

vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  return { ...actual, ipc: ipcMock };
});

// jsdom has no layout, so the virtualizer would render an empty list. Every
// row is rendered instead.
vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 30,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 30,
        size: 30,
      })),
    measure: () => undefined,
  }),
}));

const { LogTab } = await import('@/features/git/LogTab');
const { useAppStore } = await import('@/stores/app-store');

function commit(overrides: Partial<GitCommit> = {}): GitCommit {
  return {
    hash: 'abcdef1234567890',
    shortHash: 'abcdef12',
    author: 'Robin',
    email: 'robin@example.com',
    timestamp: 1_700_000_000,
    subject: 'first subject',
    refs: [],
    parents: [],
    ...overrides,
  };
}

function renderLog() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <MantineProvider>
      <QueryClientProvider client={client}>
        <LogTab repo="/repo" />
      </QueryClientProvider>
    </MantineProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  useAppStore.setState({ commitPanel: null });
});

describe('LogTab', () => {
  it('focuses a commit on click without opening the column', async () => {
    ipcMock.getGitLog.mockResolvedValue([commit()]);
    renderLog();

    const subject = await screen.findByText('first subject');
    fireEvent.click(subject);

    expect(useAppStore.getState().commitPanel).toBeNull();
  });

  it('opens commit details on double-click', async () => {
    ipcMock.getGitLog.mockResolvedValue([commit()]);
    renderLog();
    fireEvent.doubleClick(await screen.findByText('first subject'));
    expect(useAppStore.getState().commitPanel).toEqual({ repo: '/repo', hash: 'abcdef1234567890' });
  });

  it('opens the commit column from the row menu', async () => {
    ipcMock.getGitLog.mockResolvedValue([commit()]);
    renderLog();

    const subject = await screen.findByText('first subject');
    fireEvent.contextMenu(subject);
    fireEvent.click(await screen.findByText('View commit details'));

    expect(useAppStore.getState().commitPanel).toEqual({
      repo: '/repo',
      hash: 'abcdef1234567890',
    });
  });
});
