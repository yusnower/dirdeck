import { beforeEach, describe, expect, it } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { useEffect, type ReactNode } from 'react';
import type { ImagePreview } from '@/lib/types';
import { I18nProvider, useI18n, type Locale } from '@/lib/i18n';

const { useAppStore } = await import('@/stores/app-store');
const { ImageViewer } = await import('@/features/files/ImageViewer');

const PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function preview(overrides: Partial<ImagePreview> = {}): ImagePreview {
  return {
    path: '/root/pixel.png',
    mimeType: 'image/png',
    data: PNG_BASE64,
    sizeBytes: 70,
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
  props: { preview?: ImagePreview; loading?: boolean; error?: string | null },
  locale?: Locale,
) {
  return render(
    <MantineProvider>
      <I18nProvider>
        {locale ? (
          <WithLocale locale={locale}>
            <ImageViewer {...props} />
          </WithLocale>
        ) : (
          <ImageViewer {...props} />
        )}
      </I18nProvider>
    </MantineProvider>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useAppStore.setState({ detailOpen: true, prefs: null });
});

describe('ImageViewer', () => {
  it('renders the image as a data URI', async () => {
    renderViewer({ preview: preview() });

    const image = screen.getByRole('img');
    expect(image).toHaveAttribute('src', `data:image/png;base64,${PNG_BASE64}`);
    expect(image).toHaveAttribute('alt', 'pixel.png');
  });

  it('reports the file size and the MIME type', async () => {
    renderViewer({ preview: preview() });

    expect(screen.getByText('70 B')).toBeInTheDocument();
    expect(screen.getByText('image/png')).toBeInTheDocument();
  });

  it('scopes the surface with the application theme', async () => {
    const { container } = renderViewer({ preview: preview() });

    await waitFor(() => {
      expect(container.querySelector('[data-dd-viewer="app"]')).not.toBeNull();
    });
  });

  it('shows a message instead of the image when it is too large', async () => {
    renderViewer({
      preview: preview({ data: '', sizeBytes: 20 * 1024 * 1024, tooLarge: true }),
    });

    expect(screen.getByText(/too large to preview inline/i)).toBeInTheDocument();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('shows the error when the image cannot be read', async () => {
    renderViewer({ error: 'That path no longer exists.' });

    expect(screen.getByText(/no longer exists/i)).toBeInTheDocument();
  });

  it('shows a loader while the image is loading', async () => {
    const { container } = renderViewer({ loading: true });

    expect(container.querySelector('.mantine-Loader-root')).not.toBeNull();
  });

  it('localizes the empty state and toolbar in Simplified Chinese', async () => {
    renderViewer(
      { preview: preview({ data: '', sizeBytes: 20 * 1024 * 1024, tooLarge: true }) },
      'zh-CN',
    );

    expect(screen.getByText(/过大而无法内联预览/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '使用默认应用程序打开' })).toBeInTheDocument();
  });

  it('localizes the zoom toggle in Simplified Chinese', async () => {
    renderViewer({ preview: preview() }, 'zh-CN');

    expect(screen.getByRole('button', { name: '显示实际尺寸' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '打开图像' })).toBeInTheDocument();
  });
});
