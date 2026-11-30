import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { useEffect } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { FileViewer } from '@/features/files/FileViewer';
import { I18nProvider, useI18n, type Locale } from '@/lib/i18n';
import type { FilePreview } from '@/lib/types';

/**
 * The source view.
 *
 * The colours of the tokens come from the engine of TextMate with the
 * grammars of VS Code, so the test serves those files and checks that the
 * source view shows the colours of the theme.
 */

/**
 * The themes are read from the files of the app, so the test runs against the
 * real themes of VS Code.
 */
vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  const { readFileSync } = await import('node:fs');
  const { resolve: resolvePath } = await import('node:path');
  const dir = resolvePath(process.cwd(), 'src-tauri/themes');
  return {
    ...actual,
    ipc: {
      ...actual.ipc,
      listThemes: async () => [
        { id: 'dark-plus', name: 'Dark+', file: 'dark_plus.json', kind: 'shipped' },
      ],
      readThemeFile: async (name: string) => readFileSync(resolvePath(dir, name), 'utf8'),
    },
  };
});

// The virtual list is replaced, so the test can see what the view asks of
// it. The wrapped view draws every line itself and does not use the list.
const { virtualMock } = vi.hoisted(() => ({
  virtualMock: {
    scrollToOffset: vi.fn(),
    measure: vi.fn(),
    getTotalSize: vi.fn(() => 210),
    getVirtualItems: vi.fn(() => []),
    options: {} as Record<string, unknown>,
  },
}));

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: (options: Record<string, unknown>) => {
    virtualMock.options = options;
    return virtualMock;
  },
}));

const root = process.cwd();

function wasmBytes(): ArrayBuffer {
  const file = readFileSync(resolvePath(root, 'node_modules/vscode-oniguruma/release/onig.wasm'));
  return file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength) as ArrayBuffer;
}

/** The files of the engine are served from disk; the window has no server. */
function serveFromDisk(url: string): Response {
  if (url.includes('onig.wasm')) return new Response(wasmBytes());
  const file = /grammars\/(.+)\.json$/.exec(url)?.[1];
  if (file) {
    return new Response(readFileSync(resolvePath(root, `public/grammars/${file}.json`), 'utf8'));
  }
  return new Response('not found', { status: 404 });
}

function preview(content: string, path = '/tmp/main.ts'): FilePreview {
  return {
    path,
    name: path.split('/').pop() ?? '',
    content,
    sizeBytes: content.length,
    truncated: false,
    binary: false,
  } as FilePreview;
}

/** Switch the locale of the surrounding provider, for localized renders. */
function SetLocale({ locale }: { locale: Locale }) {
  const { setLocale } = useI18n();
  useEffect(() => {
    setLocale(locale);
  }, [locale, setLocale]);
  return null;
}

/** Put the standalone locale back to English after a localized render. */
function resetLocale() {
  render(
    <I18nProvider>
      <SetLocale locale="en" />
    </I18nProvider>,
  );
}

beforeAll(() => {
  vi.stubGlobal('fetch', (input: string | URL) => Promise.resolve(serveFromDisk(String(input))));
});

describe('the source view', () => {
  it('shows the syntax colours of the code theme', async () => {
    const { container } = render(
      <MantineProvider>
        <FileViewer preview={preview('const answer = 42;')} />
      </MantineProvider>,
    );

    // The wrapped view shows every line, so the test does not depend on the
    // size of the pane.
    fireEvent.click(screen.getByLabelText('Wrap'));

    await waitFor(() => {
      const code = container.querySelector('.dd-code-line-code')?.innerHTML ?? '';
      // The keyword of Dark+ is blue and the number green.
      expect(code).toContain('color:#569CD6');
      expect(code).toContain('color:#B5CEA8');
    });
  });

  it('puts the list back at the first line when another file is opened', async () => {
    const { rerender } = render(
      <MantineProvider>
        <FileViewer preview={preview('const first = 1;', '/tmp/first.ts')} />
      </MantineProvider>,
    );

    await waitFor(() => {
      expect(virtualMock.scrollToOffset).toHaveBeenCalledWith(0);
    });

    virtualMock.scrollToOffset.mockClear();
    rerender(
      <MantineProvider>
        <FileViewer preview={preview('const second = 2;', '/tmp/second.ts')} />
      </MantineProvider>,
    );

    // The list keeps its own place, and it is told where to be: a list that
    // remembers the place of the previous file draws the wrong lines, and the
    // lines at the end of the new file are not drawn at all.
    await waitFor(() => {
      expect(virtualMock.scrollToOffset).toHaveBeenCalledWith(0);
    });
  });

  it('tells the list how tall a row is instead of measuring it', () => {
    // The rows are one line of code tall. A measured row can be a little
    // taller than the line it draws, and the height of the content then
    // changes under the reader: the browser pulls the scroll back and the
    // last lines of the file fall below the edge of the panel.
    expect(virtualMock.options.useCachedMeasurements).toBe(true);
    const estimate = virtualMock.options.estimateSize as () => number;
    expect(estimate()).toBe(21);
  });

  it('leaves room below the last line', async () => {
    const { container } = render(
      <MantineProvider>
        <FileViewer preview={preview('const answer = 42;')} />
      </MantineProvider>,
    );

    await waitFor(() => {
      const inner = container.querySelector('.dd-code-inner') as HTMLElement | null;
      // The room below the last line is part of the height of the content,
      // or the last line sits flush against the edge of the panel.
      expect(inner?.style.height).toBe('226px');
    });
  });

  it('escapes the text of a file that has no grammar', async () => {
    const { container } = render(
      <MantineProvider>
        <FileViewer preview={preview('<script>x</script>', '/tmp/notes')} />
      </MantineProvider>,
    );

    fireEvent.click(screen.getByLabelText('Wrap'));

    await waitFor(() => {
      const code = container.querySelector('.dd-code-line-code')?.innerHTML ?? '';
      expect(code).toContain('&lt;script&gt;');
    });
    expect(container.querySelector('.dd-code-line-code')?.innerHTML).not.toContain('<script>');
  });

  it('renders the toolbar in Simplified Chinese', () => {
    render(
      <MantineProvider>
        <I18nProvider>
          <SetLocale locale="zh-CN" />
          <FileViewer preview={preview('const answer = 42;')} />
        </I18nProvider>
      </MantineProvider>,
    );

    expect(screen.getByLabelText('自动换行')).toBeInTheDocument();
    expect(screen.getByLabelText('复制文件内容')).toBeInTheDocument();
    expect(screen.getByLabelText('打开文件')).toBeInTheDocument();
    expect(screen.getByText('1 行 · 18 B')).toBeInTheDocument();

    // The provider syncs the standalone locale; put English back so the tests
    // that render without a provider keep seeing English.
    resetLocale();
  });
});
