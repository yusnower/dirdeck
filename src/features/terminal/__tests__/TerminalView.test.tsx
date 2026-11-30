import { useCallback, useEffect, useRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { I18nProvider, useI18n } from '@/lib/i18n';
import type { RegisterTerminal, TerminalHandlers } from '../TerminalView';

const { ipcMock, terminalInstances, registered } = vi.hoisted(() => {
  const instances: Array<{
    cols: number;
    rows: number;
    options: Record<string, unknown>;
    write: ReturnType<typeof vi.fn>;
    focus: ReturnType<typeof vi.fn>;
    dispose: ReturnType<typeof vi.fn>;
    open: ReturnType<typeof vi.fn>;
    loadAddon: ReturnType<typeof vi.fn>;
  }> = [];
  return {
    terminalInstances: instances,
    registered: new Map<string, TerminalHandlers>(),
    ipcMock: {
      openTerminal: vi.fn(),
      writeTerminal: vi.fn(),
      resizeTerminal: vi.fn(),
      closeTerminal: vi.fn(),
      ackTerminal: vi.fn(),
    },
  };
});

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

    constructor(options: Record<string, unknown>) {
      this.options = options;
      terminalInstances.push(this);
    }

    onData() {
      return { dispose: vi.fn() };
    }

    onTitleChange() {
      return { dispose: vi.fn() };
    }

    onResize() {
      return { dispose: vi.fn() };
    }

    onRender() {
      return { dispose: vi.fn() };
    }
  }
  return { Terminal: MockTerminal };
});

vi.mock('@xterm/addon-fit', () => {
  class MockFitAddon {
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

const { TerminalView } = await import('../TerminalView');
const { FitAddon } = await import('@xterm/addon-fit');

const fitAddon = FitAddon as unknown as {
  measured: { cols: number; rows: number } | null;
};

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  }
  return btoa(binary);
}

function renderView() {
  const register: RegisterTerminal = (sessionId, handlers) => {
    registered.set(sessionId, handlers);
    return () => registered.delete(sessionId);
  };
  return render(
    <MantineProvider>
      <TerminalView id="view-1" cwd="/projects/dirdeck" active register={register} />
    </MantineProvider>,
  );
}

/** Render and wait until the shell is open; returns the session handlers. */
async function startTerminal() {
  renderView();
  await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
  const [sessionId] = ipcMock.openTerminal.mock.calls[0] as [string];
  const handlers = registered.get(sessionId);
  expect(handlers).toBeTruthy();
  return { sessionId, handlers: handlers! as TerminalHandlers, term: terminalInstances[0] };
}

function ackedBytes(): number {
  return ipcMock.ackTerminal.mock.calls.reduce((sum, call) => sum + (call[1] as number), 0);
}

beforeEach(() => {
  vi.clearAllMocks();
  terminalInstances.length = 0;
  registered.clear();
  fitAddon.measured = { cols: 120, rows: 24 };
  ipcMock.openTerminal.mockResolvedValue(undefined);
  ipcMock.writeTerminal.mockResolvedValue(undefined);
  ipcMock.resizeTerminal.mockResolvedValue(undefined);
  ipcMock.closeTerminal.mockResolvedValue(undefined);
  ipcMock.ackTerminal.mockResolvedValue(undefined);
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

describe('TerminalView output pipeline', () => {
  it('coalesces chunks that arrive in the same frame into one xterm write', async () => {
    const { handlers, term } = await startTerminal();

    act(() => {
      handlers.output(btoa('he'));
      handlers.output(btoa('llo'));
    });

    await waitFor(() => expect(term.write).toHaveBeenCalledTimes(1));
    const written = term.write.mock.calls[0][0] as Uint8Array;
    expect(new TextDecoder().decode(written)).toBe('hello');
  });

  it('keeps order and every byte of a high-load multibyte burst', async () => {
    const { handlers, term } = await startTerminal();
    const encoder = new TextEncoder();
    const expected: string[] = [];
    for (let index = 0; index < 300; index += 1) {
      expected.push(`第${index}段;`);
    }
    const expectedBytes = expected.reduce((sum, part) => sum + encoder.encode(part).length, 0);

    act(() => {
      for (const part of expected) handlers.output(bytesToBase64(encoder.encode(part)));
    });

    await waitFor(() => expect(ackedBytes()).toBe(expectedBytes));
    expect(term.write).toHaveBeenCalledTimes(1);
    const merged = new Uint8Array(expectedBytes);
    let offset = 0;
    for (const call of term.write.mock.calls) {
      const part = call[0] as Uint8Array;
      merged.set(part, offset);
      offset += part.byteLength;
    }
    expect(new TextDecoder().decode(merged)).toBe(expected.join(''));
  });

  it('acknowledges exactly the parsed bytes, no more and no less', async () => {
    const { handlers } = await startTerminal();

    act(() => {
      handlers.output(btoa('abc'));
      handlers.output(btoa('defgh'));
    });

    await waitFor(() => expect(ackedBytes()).toBe(8));
    expect(ipcMock.ackTerminal.mock.calls.every((call) => call[1] > 0)).toBe(true);
  });

  it('acknowledges a bulk chunk synchronously so a fast process can continue', async () => {
    const { sessionId, handlers } = await startTerminal();

    act(() => {
      handlers.output(btoa('x'.repeat(65536)));
    });

    expect(ipcMock.ackTerminal).toHaveBeenCalledWith(sessionId, 65536);
  });

  it('flushes queued output before the exit banner so final bytes keep their order', async () => {
    const { handlers, term } = await startTerminal();

    act(() => {
      handlers.output(btoa('final bytes'));
    });
    act(() => {
      handlers.exit(0);
    });

    expect(term.write).toHaveBeenCalledTimes(2);
    expect(new TextDecoder().decode(term.write.mock.calls[0][0] as Uint8Array)).toBe('final bytes');
    expect(term.write.mock.calls[1][0]).toEqual(
      expect.stringContaining('process exited with code 0'),
    );
  });

  it('keeps the session flowing when one chunk fails to decode', async () => {
    const { sessionId, handlers, term } = await startTerminal();

    // '!!!!' is not base64, but its length is well-formed: it would decode to
    // 3 bytes, which is acknowledged so the backend window cannot stall.
    act(() => {
      handlers.output('!!!!');
    });
    await waitFor(() => expect(ackedBytes()).toBe(3));

    act(() => {
      handlers.output(btoa('ok'));
    });
    await waitFor(() => expect(term.write).toHaveBeenCalledTimes(1));
    expect(new TextDecoder().decode(term.write.mock.calls[0][0] as Uint8Array)).toBe('ok');
    expect(sessionId).toMatch(/^[A-Za-z0-9-]+$/);
  });

  it('renders the exit banner in Simplified Chinese when the locale is zh-CN', async () => {
    let setLocale: ((locale: 'zh-CN' | 'en') => void) | null = null;
    function ZhHarness() {
      const i18n = useI18n();
      const applied = useRef(false);
      useEffect(() => {
        if (applied.current) return;
        applied.current = true;
        i18n.setLocale('zh-CN');
      }, [i18n]);
      setLocale = i18n.setLocale;
      const register = useCallback<RegisterTerminal>((sessionId, handlers) => {
        registered.set(sessionId, handlers);
        return () => registered.delete(sessionId);
      }, []);
      return <TerminalView id="view-zh" cwd="/projects/dirdeck" active register={register} />;
    }

    render(
      <MantineProvider>
        <I18nProvider>
          <ZhHarness />
        </I18nProvider>
      </MantineProvider>,
    );

    await waitFor(() => expect(ipcMock.openTerminal).toHaveBeenCalledTimes(1));
    const [sessionId] = ipcMock.openTerminal.mock.calls[0] as [string];
    const handlers = registered.get(sessionId)!;
    const term = terminalInstances[0];

    act(() => {
      handlers.exit(0);
    });

    expect(term.write).toHaveBeenCalledWith(expect.stringContaining('进程已退出，退出码为 0'));
    act(() => setLocale?.('en'));
  });
});
