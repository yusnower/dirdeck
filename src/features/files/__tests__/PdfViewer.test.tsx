import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { useEffect, type ReactNode } from 'react';
import type { PdfPreview } from '@/lib/types';
import { I18nProvider, useI18n, type Locale } from '@/lib/i18n';

const { getDocumentMock } = vi.hoisted(() => ({
  getDocumentMock: vi.fn(),
}));

vi.mock('pdfjs-dist/legacy/build/pdf.min.mjs', () => ({
  GlobalWorkerOptions: { workerSrc: '' },
  PDFWorker: { fromPort: vi.fn(() => ({ destroy: vi.fn() })) },
  getDocument: getDocumentMock,
  version: 'test',
}));

const { PdfViewer } = await import('@/features/files/PdfViewer');
const { useAppStore } = await import('@/stores/app-store');

function preview(overrides: Partial<PdfPreview> = {}): PdfPreview {
  return {
    path: '/root/docs/manual.pdf',
    data: btoa('%PDF-1.7\n'),
    sizeBytes: 9,
    tooLarge: false,
    ...overrides,
  };
}

function WithLocale({ locale, children }: { locale: Locale; children: ReactNode }) {
  const { setLocale } = useI18n();
  useEffect(() => setLocale(locale), [locale, setLocale]);
  return <>{children}</>;
}

function renderViewer(
  props: { preview?: PdfPreview; loading?: boolean; error?: string | null },
  locale?: Locale,
) {
  return render(
    <MantineProvider>
      <I18nProvider>
        {locale ? (
          <WithLocale locale={locale}>
            <PdfViewer {...props} />
          </WithLocale>
        ) : (
          <PdfViewer {...props} />
        )}
      </I18nProvider>
    </MantineProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  vi.clearAllMocks();
  useAppStore.setState({ detailOpen: true, prefs: null });
  // jsdom has neither a real worker nor an HTTP origin; keep the component on
  // its blob-worker path without touching the network.
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      text: async () => 'self.onmessage = () => {};',
    }),
  );
  vi.stubGlobal(
    'Worker',
    class {
      terminate() {}
    },
  );
  URL.createObjectURL = vi.fn(() => 'blob:mock-worker');
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => ({}) as unknown as CanvasRenderingContext2D,
  );
});

describe('PdfViewer', () => {
  it('offers the system application for a document over the size cap', () => {
    renderViewer({
      preview: preview({ data: '', sizeBytes: 40 * 1024 * 1024, tooLarge: true }),
    });

    expect(screen.getByText(/too large to preview inline/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Open with the default application/i }),
    ).toBeInTheDocument();
    expect(getDocumentMock).not.toHaveBeenCalled();
  });

  it('shows the error from the preview command', () => {
    renderViewer({ error: 'That path no longer exists.' });

    expect(screen.getByText(/no longer exists/i)).toBeInTheDocument();
  });

  it('shows a loader while the bytes are being read', () => {
    const { container } = renderViewer({ loading: true });

    expect(container.querySelector('.mantine-Loader-root')).not.toBeNull();
  });

  it('loads the document with evaluation disabled and local font data', async () => {
    getDocumentMock.mockReturnValue({
      promise: new Promise(() => {}),
      destroy: vi.fn(),
    });

    renderViewer({ preview: preview() });

    await waitFor(() => {
      expect(getDocumentMock).toHaveBeenCalledTimes(1);
    });
    const options = getDocumentMock.mock.calls[0][0] as {
      data: Uint8Array;
      isEvalSupported: boolean;
      cMapUrl: string;
      standardFontDataUrl: string;
    };
    expect(options.isEvalSupported).toBe(false);
    expect(options.cMapUrl).toMatch(/\/pdfjs\/cmaps\/$/);
    expect(options.standardFontDataUrl).toMatch(/\/pdfjs\/standard_fonts\/$/);
    expect(Array.from(options.data)).toEqual(Array.from(new TextEncoder().encode('%PDF-1.7\n')));

    expect(screen.getByText('PDF')).toBeInTheDocument();
    expect(screen.getByText(/9 B/)).toBeInTheDocument();
  });

  it('navigates pages with the footer, the wheel and the keyboard', async () => {
    const page = (number: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
      cleanup: vi.fn(),
      number,
    });
    const document = {
      numPages: 3,
      getPage: vi.fn(async (number: number) => page(number)),
      destroy: vi.fn(),
    };
    getDocumentMock.mockReturnValue({ promise: Promise.resolve(document), destroy: vi.fn() });

    const { container } = renderViewer({ preview: preview() });

    expect(await screen.findByText('Page 1 / 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(screen.getByText('Page 2 / 3')).toBeInTheDocument());

    const stage = container.querySelector('.dd-pdf-stage');
    expect(stage).not.toBeNull();
    fireEvent.wheel(stage as Element, { deltaY: 120 });
    await waitFor(() => expect(screen.getByText('Page 3 / 3')).toBeInTheDocument());

    fireEvent.keyDown(stage as Element, { key: 'PageUp' });
    await waitFor(() => expect(screen.getByText('Page 2 / 3')).toBeInTheDocument());

    expect(document.getPage.mock.calls.map((call) => call[0])).toEqual([1, 2, 3, 2]);
  });

  it('reports a password-protected document', async () => {
    const error = new Error('Password required');
    error.name = 'PasswordException';
    getDocumentMock.mockReturnValue({
      promise: Promise.reject(error),
      destroy: vi.fn(),
    });

    renderViewer({ preview: preview() });

    expect(await screen.findByText(/password protected/i)).toBeInTheDocument();
  });

  it('localizes the size-cap empty state in Simplified Chinese', () => {
    renderViewer(
      { preview: preview({ data: '', sizeBytes: 40 * 1024 * 1024, tooLarge: true }) },
      'zh-CN',
    );

    expect(screen.getByText(/过大而无法内联预览/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '使用默认应用程序打开' })).toBeInTheDocument();
  });

  it('localizes the pager, zoom controls and canvas label in Simplified Chinese', async () => {
    const page = (number: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 800 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: vi.fn() }),
      cleanup: vi.fn(),
      number,
    });
    const document = {
      numPages: 3,
      getPage: vi.fn(async (number: number) => page(number)),
      destroy: vi.fn(),
    };
    getDocumentMock.mockReturnValue({ promise: Promise.resolve(document), destroy: vi.fn() });

    renderViewer({ preview: preview() }, 'zh-CN');

    expect(await screen.findByText('第 1 / 3 页')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一页' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '下一页' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '缩小' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '放大' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '适应面板' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开 PDF' })).toBeInTheDocument();
    expect(screen.getByLabelText('manual.pdf — 第 1 页')).toBeInTheDocument();
  });
});
