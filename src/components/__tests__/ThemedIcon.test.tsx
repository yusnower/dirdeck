import { render, waitFor } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { FileTypeIcon } from '@/components/FileTypeIcon';
import { KindIcon } from '@/components/KindIcon';
import type { DirEntry } from '@/lib/types';

/**
 * The icons of a theme of VS Code.
 *
 * The theme and the files that come with it are served the way the backend
 * serves them: the images as images, the font as a font.
 */

const THEME = {
  name: 'Community Icons',
  fonts: [
    {
      id: 'community',
      size: '120%',
      src: [{ format: 'woff', path: './fonts/icons.woff' }],
    },
  ],
  iconDefinitions: {
    typescript: { fontCharacter: '\\ea60', fontId: 'community', fontColor: '#3178c6' },
    file: { iconPath: './icons/file.svg' },
    folder: { iconPath: './icons/folder.svg' },
  },
  extensions: { ts: 'typescript' },
  file: 'file',
  folder: 'folder',
};

vi.mock('@/lib/ipc', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/ipc')>();
  return {
    ...actual,
    ipc: {
      ...actual.ipc,
      listThemes: async () => [
        {
          id: 'community',
          name: 'Community Icons',
          file: 'community/theme.json',
          origin: 'user',
          themeType: 'icon',
        },
      ],
      readThemeFile: async (name: string) =>
        name === 'community/theme.json' ? JSON.stringify(THEME) : null,
      readThemeAsset: async (file: string, path: string) => {
        if (file !== 'community/theme.json') return null;
        if (path.endsWith('.svg')) {
          return {
            mime: 'image/svg+xml',
            base64: btoa('<svg xmlns="http://www.w3.org/2000/svg"/>'),
          };
        }
        return { mime: 'font/woff', base64: btoa('not a real font') };
      },
    },
  };
});

const { useAppStore } = await import('@/stores/app-store');

/** A font that loads straight away; the window has no fonts in the test. */
class FakeFontFace {
  constructor(
    public family: string,
    public source: unknown,
  ) {}
  load() {
    return Promise.resolve(this);
  }
}

beforeAll(() => {
  vi.stubGlobal('FontFace', FakeFontFace);
  Object.defineProperty(document, 'fonts', {
    value: { add: vi.fn() },
    configurable: true,
  });
  useAppStore.setState({
    prefs: {
      ...(useAppStore.getState().prefs ?? {}),
      iconTheme: 'community',
    } as never,
  });
});

afterAll(() => {
  vi.unstubAllGlobals();
});

function folderNode(name: string): DirEntry {
  return {
    name,
    path: `/tmp/${name}`,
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

describe('the icons of a theme', () => {
  it('shows the image of a folder', async () => {
    const { container } = render(
      <MantineProvider>
        <KindIcon node={folderNode('src')} />
      </MantineProvider>,
    );
    await waitFor(() => {
      expect(container.querySelector('img.dd-file-icon-image')).not.toBeNull();
    });
  });

  it('shows the character of a file whose icon comes from a font', async () => {
    const { container } = render(
      <MantineProvider>
        <FileTypeIcon name="main.ts" />
      </MantineProvider>,
    );
    await waitFor(() => {
      expect(container.querySelector('.dd-file-icon-font')).not.toBeNull();
    });
    const glyph = container.querySelector('.dd-file-icon-font');
    expect(glyph?.textContent).toBe('\u{ea60}');
    expect((glyph as HTMLElement | null)?.style.color).toBe('rgb(49, 120, 198)');
  });

  it('shows the image of a file the theme does not name by its extension', async () => {
    const { container } = render(
      <MantineProvider>
        <FileTypeIcon name="notes.txt" />
      </MantineProvider>,
    );
    await waitFor(() => {
      expect(container.querySelector('img.dd-file-icon-image')).not.toBeNull();
    });
  });

  it('keeps the icons of the app when no theme is picked', async () => {
    useAppStore.setState({
      prefs: { ...(useAppStore.getState().prefs ?? {}), iconTheme: '' } as never,
    });
    const { container } = render(
      <MantineProvider>
        <FileTypeIcon name="main.ts" />
      </MantineProvider>,
    );
    // The icon of the app is a Tabler icon, not an image of a theme.
    expect(container.querySelector('img.dd-file-icon-image')).toBeNull();
    expect(container.querySelector('.dd-file-icon')).not.toBeNull();
  });
});
