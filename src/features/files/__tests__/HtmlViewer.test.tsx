import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { useEffect, type ReactNode } from 'react';
import type { FilePreview } from '@/lib/types';
import { I18nProvider, useI18n, type Locale } from '@/lib/i18n';

const { useAppStore } = await import('@/stores/app-store');
const { HtmlViewer } = await import('@/features/files/HtmlViewer');
function preview(content: string, overrides: Partial<FilePreview> = {}): FilePreview {
  return {
    path: '/root/site/index.html',
    content,
    sizeBytes: content.length,
    truncated: false,
    binary: false,
    ...overrides,
  };
}

function WithLocale({ locale, children }: { locale: Locale; children: ReactNode }) {
  const { setLocale } = useI18n();
  useEffect(() => setLocale(locale), [locale, setLocale]);
  return <>{children}</>;
}

function renderViewer(
  file: FilePreview,
  onViewSource = vi.fn(),
  onReload = vi.fn(),
  locale?: Locale,
) {
  return {
    onViewSource,
    onReload,
    ...render(
      <MantineProvider>
        <I18nProvider>
          {locale ? (
            <WithLocale locale={locale}>
              <HtmlViewer preview={file} onViewSource={onViewSource} onReload={onReload} />
            </WithLocale>
          ) : (
            <HtmlViewer preview={file} onViewSource={onViewSource} onReload={onReload} />
          )}
        </I18nProvider>
      </MantineProvider>,
    ),
  };
}

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ detailOpen: true, prefs: null });
});

describe('HtmlViewer', () => {
  it('renders the document in a fully sandboxed iframe', () => {
    renderViewer(preview('<h1>Hello</h1>'));

    const frame = screen.getByTitle('HTML preview of index.html');
    expect(frame.tagName).toBe('IFRAME');
    expect(frame).toHaveAttribute('sandbox', '');
    expect(frame).toHaveAttribute('referrerpolicy', 'no-referrer');
    expect(frame).toHaveAttribute('srcdoc', '<h1>Hello</h1>');
  });

  it('strips automatic navigation before rendering', () => {
    renderViewer(
      preview(
        '<base href="https://evil.example/"><meta http-equiv="refresh" content="0;url=https://evil.example"><h1>Hello</h1>',
      ),
    );

    const frame = screen.getByTitle('HTML preview of index.html');
    const document = frame.getAttribute('srcdoc') ?? '';
    expect(document).not.toContain('http-equiv');
    expect(document).not.toContain('<base');
    expect(document).toContain('<h1>Hello</h1>');
  });

  it('remounts the frame and asks for fresh content on reload', () => {
    const { onReload } = renderViewer(preview('<h1>Hello</h1>'));
    const first = screen.getByTitle('HTML preview of index.html');

    fireEvent.click(screen.getByRole('button', { name: 'Reload HTML preview' }));

    const second = screen.getByTitle('HTML preview of index.html');
    expect(second).not.toBe(first);
    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('reports the line count and marks a truncated document', () => {
    renderViewer(preview('<p>one</p>\n<p>two</p>\n', { truncated: true }));

    expect(screen.getByText(/3 lines/)).toBeInTheDocument();
    expect(screen.getByText('truncated')).toBeInTheDocument();
    expect(screen.getByText(/Preview truncated to 512 KB/i)).toBeInTheDocument();
  });

  it('switches to the source view', () => {
    const { onViewSource } = renderViewer(preview('<h1>Hello</h1>'));

    fireEvent.click(screen.getByRole('button', { name: 'View HTML source' }));

    expect(onViewSource).toHaveBeenCalledTimes(1);
  });

  it('explains a binary file instead of rendering it', () => {
    renderViewer(preview('', { binary: true }));

    expect(screen.getByText(/HTML preview is not available/i)).toBeInTheDocument();
    expect(screen.queryByTitle(/HTML preview of/)).toBeNull();
  });

  it('shows the backend error', () => {
    render(
      <MantineProvider>
        <I18nProvider>
          <HtmlViewer error="That path no longer exists." />
        </I18nProvider>
      </MantineProvider>,
    );

    expect(screen.getByText(/no longer exists/i)).toBeInTheDocument();
  });

  it('retries a failed read from the error state', () => {
    const onReload = vi.fn();
    render(
      <MantineProvider>
        <I18nProvider>
          <HtmlViewer error="The file could not be read." onReload={onReload} />
        </I18nProvider>
      </MantineProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('shows a loader while the document is loading', () => {
    const { container } = render(
      <MantineProvider>
        <I18nProvider>
          <HtmlViewer loading />
        </I18nProvider>
      </MantineProvider>,
    );

    expect(container.querySelector('.mantine-Loader-root')).not.toBeNull();
  });

  it('localizes the toolbar, badges and notices in Simplified Chinese', () => {
    renderViewer(preview('<p>one</p>\n', { truncated: true }), vi.fn(), vi.fn(), 'zh-CN');

    expect(screen.getByRole('button', { name: '重新加载 HTML 预览' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '查看 HTML 源代码' })).toBeInTheDocument();
    expect(screen.getByText('沙箱')).toBeInTheDocument();
    expect(screen.getByText('已截断')).toBeInTheDocument();
    expect(screen.getByText(/2 行/)).toBeInTheDocument();
    expect(screen.getByText(/预览已截断至 512 KB/)).toBeInTheDocument();
    expect(screen.getByTitle('index.html 的 HTML 预览')).toBeInTheDocument();
  });
});
