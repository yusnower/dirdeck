import { afterEach, expect, it, vi } from 'vitest';
import { fileDragPreview } from '../file-drag-preview';

afterEach(() => vi.restoreAllMocks());

it.each([
  { name: 'a', scale: 1, logicalWidth: 120, iconX: 42 },
  { name: '项目资料', scale: 2, logicalWidth: 120, iconX: 30 },
  { name: 'project-documents', scale: 4, logicalWidth: 200, iconX: 18 },
])(
  'sizes the preview for “$name” and centers its icon and label at $scale×',
  ({ name, scale, logicalWidth, iconX }) => {
    const canvas = document.createElement('canvas');
    const context = {
      measureText: (text: string) => ({ width: text.length * 8 }),
      scale: vi.fn(),
      beginPath: vi.fn(),
      roundRect: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      fillText: vi.fn(),
      translate: vi.fn(),
      drawImage: vi.fn(),
    };
    const source = document.createElement('div');
    source.innerHTML = `
    <div class="dd-folder-tile-icon"><img alt="" /></div>
    <span class="dd-folder-tile-name">…</span>
  `;
    source.querySelector('.dd-folder-tile-name')!.setAttribute('aria-label', name);
    const icon = source.querySelector('img')!;
    Object.defineProperty(icon, 'naturalWidth', { value: 24 });
    vi.spyOn(document, 'createElement').mockReturnValue(canvas);
    vi.spyOn(canvas, 'getContext').mockReturnValue(context as unknown as CanvasRenderingContext2D);
    vi.spyOn(canvas, 'toDataURL').mockReturnValue('data:image/png;base64,encoded');

    expect(fileDragPreview(source, `/资料/${name}`, scale)).toBe('encoded');
    expect(context.drawImage).toHaveBeenCalledWith(icon, 0, 0, 20, 20);
    expect(context.translate).toHaveBeenCalledWith(iconX, 5);
    expect(context.fillText).toHaveBeenCalledWith(name, iconX + 28, 15);
    expect(canvas.width).toBe(logicalWidth * scale);
    expect(canvas.height).toBe(30 * scale);
  },
);
