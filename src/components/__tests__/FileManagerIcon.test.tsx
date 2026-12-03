import { afterEach, expect, it, vi } from 'vitest';
import { fireEvent, render, waitFor } from '@testing-library/react';

const { fileManagerIcon } = vi.hoisted(() => ({ fileManagerIcon: vi.fn() }));
vi.mock('@/lib/ipc', () => ({ ipc: { fileManagerIcon } }));

const { FileManagerIcon } = await import('@/components/FileManagerIcon');

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI_INTERNALS__');
});

it('shows a colored fallback until the installed file manager icon is ready', async () => {
  let resolveIcon!: (icon: string) => void;
  fileManagerIcon.mockReturnValue(
    new Promise<string>((resolve) => {
      resolveIcon = resolve;
    }),
  );
  Object.defineProperty(window, '__TAURI_INTERNALS__', { value: {}, configurable: true });

  const { container } = render(<FileManagerIcon platform="linux" size={14} />);
  expect(container.querySelector('svg')).not.toBeNull();

  resolveIcon('data:image/png;base64,test');
  await waitFor(() => expect(container.querySelector('img')).not.toBeNull());
  expect(container.querySelector('svg')).toBeNull();

  fireEvent.error(container.querySelector('img')!);
  await waitFor(() => expect(container.querySelector('svg')).not.toBeNull());
});
