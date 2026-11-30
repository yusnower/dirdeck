import { StrictMode, useEffect, useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { DirEntry } from '@/lib/types';
import { I18nProvider, useI18n, type Locale } from '@/lib/i18n';

const { terminalViewRenderSpy } = vi.hoisted(() => ({
  terminalViewRenderSpy: vi.fn(),
}));

const { ipcMock, listenMock, terminalInstances } = vi.hoisted(() => {
  const instances: Array<{
    cols: number;
    rows: number;
    options: Record<string, unknown>;
    write: ReturnType<typeof vi.fn>;
    focus: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    open: ReturnType<typeof vi.fn>;
    loadAddon: ReturnType<typeof vi.fn>;
    dataHandlers: Array<(data: string) => void>;
    titleHandlers: Array<(title: string) => void>;
    resizeHandlers: Array<() => void>;
    renderHandlers: Array<() => void>;
  }> = [];
  const listeners = new Map<string, (event: { payload: unknown }) => void>();
  return {
    terminalInstances: instances,
    ipcMock: {
      openTerminal: vi.fn(),
      writeTerminal: vi.fn(),
      resizeTerminal: vi.fn(),
      closeTerminal: vi.fn(),
      ackTerminal: vi.fn(),
    },
    listenMock: vi.fn(async (event: string, handler: (event: { payload: unknown }) => void) => {
      listeners.set(event, handler);
      return () => listeners.delete(event);
    }),
    listeners,
  };
});

vi.mock('@tauri-apps/api/event', () => ({ listen: listenMock }));

vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  return { ...actual, ipc: ipcMock };
});

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    cols = 100;
    rows = 30;
    options: Record<string, unknown>;
    write = vi.fn((_data: string | Uint8Array, callback?: () => void) => callback?.());
    focus = vi.fn();
    dispose = vi.fn();
    open = vi.fn();
    loadAddon = vi.fn();
    attachCustomKeyEventHandler = vi.fn();
    dataHandlers: Array<(data: string) => void> = [];
    titleHandlers: Array<(title: string) => void> = [];
    resizeHandlers: Array<() => void> = [];
    renderHandlers: Array<() => void> = [];

    constructor(options: Record<string, unknown>) {
      this.options = options;
      terminalInstances.push(this);
    }

    onData(handler: (data: string) => void) {
      this.dataHandlers.push(handler);
      return { dispose: vi.fn() };
    }

    onTitleChange(handler: (title: string) => void) {
      this.titleHandlers.push(handler);
      return { dispose: vi.fn() };
    }

    onResize(handler: () => void) {
      this.resizeHandlers.push(handler);
      return { dispose: vi.fn() };
    }

    onRender(handler: () => void) {
      this.renderHandlers.push(handler);
      return { dispose: vi.fn() };
    }
  }
  return { Terminal: MockTerminal };
});

vi.mock('@xterm/addon-fit', () => {
  class MockFitAddon {
    /**
     * The size the addon measures. `null` means the character cell has not
     * been measured yet, which is what the real addon reports before the
     * terminal renders for the first time.
     */
    static measured: { cols: number; rows: number } | null = { cols: 120, rows: 24 };

    proposeDimensions = vi.fn(() => MockFitAddon.measured ?? undefined);

    fit = vi.fn(() => {
      const terminal = terminalInstances[terminalInstances.length - 1];
      if (terminal && MockFitAddon.measured) {
        terminal.cols = MockFitAddon.measured.cols;
        terminal.rows = MockFitAddon.measured.rows;
      }
    });
  }
  return { FitAddon: MockFitAddon };
});

vi.mock('@xterm/addon-web-links', () => ({
  WebLinksAddon: class {
    constructor(_handler: unknown) {}
  },
}));

// Wrap the real view with a render spy so tests can prove that tree and tab
// churn does not reconcile terminal sessions that did not change.
vi.mock('@/features/terminal/TerminalView', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/features/terminal/TerminalView')>();
  return {
    ...actual,
    TerminalView: function TerminalView(props: Parameters<typeof actual.TerminalView>[0]) {
      terminalViewRenderSpy(props.id);
      return <actual.TerminalView {...props} />;
    },
  };
});

const { TerminalPanel } = await import('@/features/terminal/TerminalPanel');
const { useAppStore } = await import('@/stores/app-store');
const { FitAddon } = await import('@xterm/addon-fit');

/** The mocked fit addon, with the size it measures. */
const fitAddon = FitAddon as unknown as {
  measured: { cols: number; rows: number } | null;
};

const root = {
  id: 'root-1',
  path: '/projects/dirdeck',
  name: 'dirdeck',
  createdAt: 1,
  sortOrder: 0,
};

const fileNode: DirEntry = {
  path: '/projects/dirdeck/src/main.ts',
  name: 'main.ts',
  kind: 'file',
  isSymlink: false,
  mtimeMs: 1,
  sizeBytes: 10,
  repoCount: 0,
  worktreeCount: 0,
  hasChildren: false,
};

function renderPanel() {
  return render(
    <MantineProvider>
      <TerminalPanel />
    </MantineProvider>,
  );
}

function listeners() {
  return listenMock.mock;
}

function outputListener() {
  return listeners().calls.find(([event]) => event === 'terminal://output')?.[1] as
    ((event: { payload: unknown }) => void) | undefined;
}

function exitListener() {
  return listeners().calls.find(([event]) => event === 'terminal://exit')?.[1] as
    ((event: { payload: unknown }) => void) | undefined;
}

function b64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function decodeWritten(instance: (typeof terminalInstances)[number]): string {
  return instance.write.mock.calls
    .map((call) => new TextDecoder().decode(call[0] as Uint8Array))
    .join('');
}

function ackedBytes(sessionId: string): number {
  return ipcMock.ackTerminal.mock.calls
    .filter(([id]) => id === sessionId)
    .reduce((total, [, bytes]) => total + (bytes as number), 0);
}

beforeEach(() => {
  vi.clearAllMocks();
  terminalInstances.length = 0;
  fitAddon.measured = { cols: 120, rows: 24 };
  ipcMock.openTerminal.mockResolvedValue(undefined);
  ipcMock.writeTerminal.mockResolvedValue(undefined);
  ipcMock.resizeTerminal.mockResolvedValue(undefined);
  ipcMock.closeTerminal.mockResolvedValue(undefined);
  ipcMock.ackTerminal.mockResolvedValue(undefined);
  useAppStore.setState({
    activeRootId: 'root-1',
    roots: [root],
    selectedPath: null,
    nodes: {},
    terminalOpen: true,
    terminalRequest: null,
  });
  // jsdom has no layout. The terminal only starts when the host has a size.
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
    configurable: true,
    get: () => 900,
  });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
    configurable: true,
    get: () => 400,
  });
});

describe('TerminalPanel', () => {
  it('opens one shell in the active root and renders its output', async () => {
    renderPanel();

    const tab = await screen.findByRole('tab', { name: /dirdeck/i });
    expect(tab).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => {
      expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1);
    });
    const [id, cwd] = ipcMock.openTerminal.mock.calls[0] as [string, string];
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(cwd).toBe('/projects/dirdeck');

    const listener = listeners().calls.find(([event]) => event === 'terminal://output')?.[1];
    expect(listener).toBeTruthy();
    act(() => {
      listener?.({ payload: { id, data: btoa('hello') } });
    });

    expect(terminalInstances).toHaveLength(1);
    // Output is coalesced and flushed on the next frame, not synchronously.
    await waitFor(() => expect(terminalInstances[0].write).toHaveBeenCalled());
    const written = terminalInstances[0].write.mock.calls[0][0] as Uint8Array;
    expect(new TextDecoder().decode(written)).toBe('hello');
  });

  it('uses the selected file parent directory for a new tab', async () => {
    useAppStore.setState({
      selectedPath: fileNode.path,
      nodes: { [fileNode.path]: fileNode },
    });

    renderPanel();

    expect(await screen.findByRole('tab', { name: /src/i })).toBeInTheDocument();
    await waitFor(() => {
      expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1);
    });
    expect(ipcMock.openTerminal.mock.calls[0][1]).toBe('/projects/dirdeck/src');
  });

  it('honours an open-in-integrated-terminal request', async () => {
    useAppStore.setState({ terminalRequest: { cwd: '/projects/dirdeck/docs' } });

    renderPanel();

    expect(await screen.findByRole('tab', { name: /docs/i })).toBeInTheDocument();
    expect(screen.getAllByRole('tab')).toHaveLength(1);
    await waitFor(() => {
      expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1);
    });
    expect(ipcMock.openTerminal.mock.calls[0][1]).toBe('/projects/dirdeck/docs');
    expect(useAppStore.getState().terminalRequest).toBeNull();
  });

  it('adds tabs and marks a shell as exited', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));

    fireEvent.click(screen.getByRole('button', { name: 'New terminal' }));
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2));
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(2));

    const [id] = ipcMock.openTerminal.mock.calls[0] as [string, string];
    const listener = listeners().calls.find(([event]) => event === 'terminal://exit')?.[1];
    act(() => {
      listener?.({ payload: { id, code: 0 } });
    });

    expect(screen.getByText('exited')).toBeInTheDocument();
    expect(terminalInstances[0].write).toHaveBeenCalledWith(
      expect.stringContaining('process exited with code 0'),
    );
  });

  it('closes a tab and its backend session', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const [id] = ipcMock.openTerminal.mock.calls[0] as [string, string];

    fireEvent.click(screen.getByRole('button', { name: 'Close dirdeck' }));

    await waitFor(() => expect(ipcMock.closeTerminal).toHaveBeenCalledWith(id));
    expect(useAppStore.getState().terminalOpen).toBe(false);
  });

  it('opens the shell with the size the terminal was fitted to', async () => {
    renderPanel();

    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const [, , cols, rows] = ipcMock.openTerminal.mock.calls[0] as [string, string, number, number];
    expect([cols, rows]).toEqual([120, 24]);
  });

  it('waits for a measurable terminal before it starts the shell', async () => {
    // The character cell is measured when the terminal renders for the first
    // time. Until then the fit addon cannot propose a size, and a shell that
    // starts with the size of an unmeasured terminal is a shell whose window
    // does not match the terminal on screen.
    fitAddon.measured = null;

    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(terminalInstances).toHaveLength(1));
    expect(ipcMock.openTerminal).not.toHaveBeenCalled();

    fitAddon.measured = { cols: 120, rows: 24 };
    act(() => terminalInstances[0].renderHandlers[0]?.());
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
  });

  it('tells the shell the size of the terminal that is on screen', async () => {
    renderPanel();

    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(ipcMock.resizeTerminal).toHaveBeenCalled());
    const [id, cols, rows] = ipcMock.resizeTerminal.mock.calls[0] as [string, number, number];
    expect(id).toMatch(/^[A-Za-z0-9_-]+$/);
    expect([cols, rows]).toEqual([120, 24]);
  });

  it('sends the keys of one moment to the shell together', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));

    act(() => {
      terminalInstances[0].dataHandlers[0]?.('l');
      terminalInstances[0].dataHandlers[0]?.('s');
    });

    await waitFor(() => expect(ipcMock.writeTerminal).toHaveBeenCalledTimes(1));
    expect(ipcMock.writeTerminal.mock.calls[0][1]).toBe('ls');
  });

  it('renames the tab when the shell reports a title', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(terminalInstances).toHaveLength(1));

    act(() => {
      terminalInstances[0].titleHandlers[0]?.('~/projects/dirdeck');
    });

    expect(await screen.findByRole('tab', { name: /~\/projects\/dirdeck/ })).toBeInTheDocument();
  });
  it('keeps the same shell and scrollback when the panel is hidden and reopened', async () => {
    const panel = render(
      <MantineProvider>
        <TerminalPanel visible />
      </MantineProvider>,
    );
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const terminal = terminalInstances[0];
    panel.rerender(
      <MantineProvider>
        <TerminalPanel visible={false} />
      </MantineProvider>,
    );
    panel.rerender(
      <MantineProvider>
        <TerminalPanel visible />
      </MantineProvider>,
    );
    await waitFor(() => expect(terminal.focus).toHaveBeenCalled());
    expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1);
    expect(ipcMock.closeTerminal).not.toHaveBeenCalled();
    expect(terminalInstances[0]).toBe(terminal);
  });

  it('acknowledges parsed output so a fast process can continue', async () => {
    renderPanel();
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const [id] = ipcMock.openTerminal.mock.calls[0];
    const listener = listeners().calls.find(([event]) => event === 'terminal://output')?.[1];
    act(() => listener?.({ payload: { id, data: btoa('x'.repeat(65536)) } }));
    expect(ipcMock.ackTerminal).toHaveBeenCalledWith(id, 65536);
  });

  it('delivers a flood of interleaved output chunks without losing bytes', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'New terminal' }));
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(2));
    const [firstId] = ipcMock.openTerminal.mock.calls[0] as [string, string];
    const [secondId] = ipcMock.openTerminal.mock.calls[1] as [string, string];

    const firstChunks = Array.from(
      { length: 100 },
      (_, index) => `a-${index}:` + 'x'.repeat(index % 2048),
    );
    const secondChunks = Array.from({ length: 60 }, (_, index) => `b-${index}-中🙂`);
    const listener = outputListener();
    act(() => {
      for (let index = 0; index < firstChunks.length; index += 1) {
        listener?.({ payload: { id: firstId, data: b64(firstChunks[index]) } });
        if (index < secondChunks.length) {
          listener?.({ payload: { id: secondId, data: b64(secondChunks[index]) } });
        }
      }
    });

    await waitFor(() => expect(decodeWritten(terminalInstances[0])).toBe(firstChunks.join('')));
    await waitFor(() => expect(decodeWritten(terminalInstances[1])).toBe(secondChunks.join('')));

    // Backpressure: acked bytes eventually cover everything that was parsed.
    const firstBytes = new TextEncoder().encode(firstChunks.join('')).length;
    const secondBytes = new TextEncoder().encode(secondChunks.join('')).length;
    await waitFor(() => expect(ackedBytes(firstId)).toBe(firstBytes));
    await waitFor(() => expect(ackedBytes(secondId)).toBe(secondBytes));
  });

  it('keeps routing output to a background tab while another tab is active', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'New terminal' }));
    await waitFor(() => expect(screen.getAllByRole('tab')).toHaveLength(2));
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(2));
    const [firstId] = ipcMock.openTerminal.mock.calls[0] as [string, string];
    const [secondId] = ipcMock.openTerminal.mock.calls[1] as [string, string];

    const listener = outputListener();
    act(() => {
      listener?.({ payload: { id: firstId, data: b64('background-输出-1') } });
      listener?.({ payload: { id: secondId, data: b64('foreground-输出-2') } });
    });

    await waitFor(() => expect(decodeWritten(terminalInstances[0])).toBe('background-输出-1'));
    await waitFor(() => expect(decodeWritten(terminalInstances[1])).toBe('foreground-输出-2'));
  });

  it('preserves input order and Unicode while the tree reloads', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));

    act(() => {
      for (const chunk of ['echo ', '中文', '🙂', '\r']) {
        terminalInstances[0].dataHandlers[0]?.(chunk);
      }
      // Watcher batches rebuild the nodes map while the keys are being typed.
      for (let index = 0; index < 10; index += 1) {
        useAppStore.setState((state) => ({ nodes: { ...state.nodes } }));
      }
    });

    await waitFor(() => expect(ipcMock.writeTerminal).toHaveBeenCalled());
    const sent = ipcMock.writeTerminal.mock.calls.map(([, data]) => data as string).join('');
    expect(sent).toBe('echo 中文🙂\r');
  });

  it('requeues input after a transient write failure without losing it', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    ipcMock.writeTerminal.mockRejectedValueOnce(new Error('ipc down'));

    act(() => {
      terminalInstances[0].dataHandlers[0]?.('pwd');
      terminalInstances[0].dataHandlers[0]?.('\r');
    });

    await waitFor(() => expect(ipcMock.writeTerminal).toHaveBeenCalledTimes(2));
    expect(ipcMock.writeTerminal.mock.calls[1][1]).toBe('pwd\r');
  });

  it('delivers every fast keystroke while the panel churns around it', async () => {
    // Like the real backend, the write only resolves after the pty accepted
    // the bytes; keep those resolutions pending to overlap the batching.
    const pending: Array<() => void> = [];
    ipcMock.writeTerminal.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          pending.push(resolve);
        }),
    );
    const settleWrites = async () => {
      while (pending.length) pending.shift()?.();
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    };

    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'New terminal' }));
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(2));

    const type = async (instanceIndex: number, text: string) => {
      for (let index = 0; index < text.length; index += 1) {
        act(() => {
          terminalInstances[instanceIndex].dataHandlers[0]?.(text[index]);
        });
        if (index % 3 === 2) {
          await settleWrites();
          // Watcher batches rebuild the nodes map while keys are being typed.
          act(() => {
            for (let churn = 0; churn < 5; churn += 1) {
              useAppStore.setState((state) => ({ nodes: { ...state.nodes } }));
            }
          });
        }
      }
    };

    await type(0, 'git status');
    fireEvent.click(screen.getAllByRole('tab')[1]);
    await type(1, 'echo hello');
    act(() => {
      terminalInstances[0].titleHandlers[0]?.('~/projects/dirdeck');
    });
    await settleWrites();
    fireEvent.click(screen.getAllByRole('tab')[0]);
    await type(0, ' && ls -la');
    await settleWrites();

    const [firstId] = ipcMock.openTerminal.mock.calls[0] as [string];
    const [secondId] = ipcMock.openTerminal.mock.calls[1] as [string];
    const stream = (id: string) =>
      ipcMock.writeTerminal.mock.calls
        .filter(([session]) => session === id)
        .map(([, data]) => data as string)
        .join('');
    expect(stream(firstId)).toBe('git status && ls -la');
    expect(stream(secondId)).toBe('echo hello');
  });

  it('keeps in-flight input ordered when the shell exits mid-write', async () => {
    const pending: Array<() => void> = [];
    ipcMock.writeTerminal.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          pending.push(resolve);
        }),
    );

    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const [id] = ipcMock.openTerminal.mock.calls[0] as [string];

    act(() => {
      terminalInstances[0].dataHandlers[0]?.('exit');
      terminalInstances[0].dataHandlers[0]?.('\r');
    });
    expect(ipcMock.writeTerminal).toHaveBeenCalledTimes(1);
    expect(ipcMock.writeTerminal.mock.calls[0][1]).toBe('exit\r');

    // The exit event lands while the write is still in flight; the disposed
    // input must not keep retrying it.
    act(() => {
      exitListener()?.({ payload: { id, code: 0 } });
    });
    while (pending.length) pending.shift()?.();
    await new Promise<void>((resolve) => setTimeout(resolve, 30));
    expect(ipcMock.writeTerminal).toHaveBeenCalledTimes(1);
  });

  it('registers the output listener before the exit listener', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    const events = listeners().calls.map(([event]) => event);
    const outputAt = events.indexOf('terminal://output');
    const exitAt = events.indexOf('terminal://exit');
    expect(outputAt).toBeGreaterThanOrEqual(0);
    expect(outputAt).toBeLessThan(exitAt);
  });

  it('does not rerender terminal sessions when the tree changes elsewhere', async () => {
    useAppStore.setState({
      selectedPath: fileNode.path,
      nodes: { [fileNode.path]: fileNode },
    });

    renderPanel();
    await screen.findByRole('tab', { name: /src/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    terminalViewRenderSpy.mockClear();

    // Directory reloads rebuild the nodes map without touching the selected
    // entry; sessions must not re-render for tree churn they do not use.
    act(() => {
      for (let index = 0; index < 25; index += 1) {
        useAppStore.setState((state) => ({
          nodes: { ...state.nodes, [`/projects/dirdeck/loose-${index}`]: fileNode },
        }));
      }
    });

    expect(terminalViewRenderSpy).not.toHaveBeenCalled();
  });

  it('rerenders only the session whose tab state changed', async () => {
    renderPanel();
    await screen.findByRole('tab', { name: /dirdeck/i });
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'New terminal' }));
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(2));
    const [firstId] = ipcMock.openTerminal.mock.calls[0] as [string, string];
    const firstTabId = screen.getAllByRole('tab')[0]?.id.replace('terminal-tab-', '');
    terminalViewRenderSpy.mockClear();

    const listener = exitListener();
    act(() => {
      listener?.({ payload: { id: firstId, code: 0 } });
    });

    expect(screen.getByText('exited')).toBeInTheDocument();
    expect(terminalViewRenderSpy.mock.calls.map(([id]) => id)).toEqual([firstTabId]);
  });

  it('isolates late startup replies across StrictMode effect replays', async () => {
    render(
      <StrictMode>
        <MantineProvider>
          <TerminalPanel />
        </MantineProvider>
      </StrictMode>,
    );
    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const [liveId] = ipcMock.openTerminal.mock.calls[0];
    expect(ipcMock.closeTerminal.mock.calls.every(([id]) => id !== liveId)).toBe(true);
  });

  it('renders Simplified Chinese labels when the locale is zh-CN', async () => {
    let setLocale: ((locale: Locale) => void) | null = null;
    function ZhHarness() {
      const i18n = useI18n();
      const applied = useRef(false);
      useEffect(() => {
        if (applied.current) return;
        applied.current = true;
        i18n.setLocale('zh-CN');
      }, [i18n]);
      setLocale = i18n.setLocale;
      return <TerminalPanel />;
    }

    render(
      <MantineProvider>
        <I18nProvider>
          <ZhHarness />
        </I18nProvider>
      </MantineProvider>,
    );

    await screen.findByRole('tab', { name: /dirdeck/i });
    expect(screen.getByRole('tablist', { name: '终端会话' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '新建终端' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: '隐藏终端面板（会话将继续运行）' }),
    ).toBeInTheDocument();

    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const [id] = ipcMock.openTerminal.mock.calls[0] as [string, string];
    const listener = listeners().calls.find(([event]) => event === 'terminal://exit')?.[1];
    act(() => {
      listener?.({ payload: { id, code: 0 } });
    });

    expect(screen.getByText('已退出')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '关闭 dirdeck' })).toBeInTheDocument();

    act(() => setLocale?.('en'));
  });
});
