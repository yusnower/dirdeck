import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { EditorIcon } from '@/components/EditorIcon';

/**
 * The marks of the editors.
 *
 * Every editor the backend can name has a mark of its own, so the list of the
 * editors can be read at a glance. An editor without one falls back to the
 * code icon of the app.
 */
describe('the marks of the editors', () => {
  it('shows the mark of an editor', () => {
    const { container } = render(<EditorIcon id="vscode" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('viewBox')).toBeTruthy();
    expect(svg?.classList.contains('dd-editor-icon')).toBe(true);
  });

  it('shows the mark of an editor of a family', () => {
    const { container } = render(<EditorIcon id="goland" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(svg?.getAttribute('viewBox')).toBe('0 0 64 64');
  });

  it('gives the same mark to the editions of an editor', () => {
    const { container: community } = render(<EditorIcon id="intellij-idea-community" />);
    const { container: ultimate } = render(<EditorIcon id="intellij-idea-ultimate" />);
    expect(community.innerHTML).toBe(ultimate.innerHTML);
  });

  it('falls back to the code icon of the app', () => {
    const { container } = render(<EditorIcon id="an-editor-nobody-knows" />);
    const svg = container.querySelector('svg');
    expect(svg).not.toBeNull();
    expect(svg?.getAttribute('aria-hidden')).toBeNull();
    expect(svg?.classList.contains('dd-editor-icon')).toBe(true);
  });

  it('paints the plain marks in the colour of the text', () => {
    const { container } = render(<EditorIcon id="xcode" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('fill')).toBe('currentColor');
  });

  it('keeps the colours of the marks that have them', () => {
    const { container } = render(<EditorIcon id="jb-webstorm" />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('fill')).not.toBe('currentColor');
  });

  it('gives every editor the size it is asked for', () => {
    const { container } = render(<EditorIcon id="datagrip" size={18} />);
    const svg = container.querySelector('svg');
    expect(svg?.getAttribute('width')).toBe('18');
    expect(svg?.getAttribute('height')).toBe('18');
  });
});
