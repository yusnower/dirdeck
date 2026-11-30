import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * The viewer surfaces are scoped: the code surfaces take their colours from
 * the code theme and the rendered previews follow the application theme.
 * These tests load the real stylesheet and check that both scopes actually
 * resolve, so a typo in a custom property name cannot silently leave a
 * surface unstyled.
 */

// Vitest runs with the project root as the working directory.
const stylesheet = readFileSync(resolvePath(process.cwd(), 'src/styles/global.css'), 'utf8');

function scopeStyle(): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = stylesheet;
  document.head.appendChild(style);
  return style;
}

/** Resolve a custom property on a scope element. */
function resolve(scope: 'code' | 'app', property: string): string {
  const host = document.createElement('div');
  host.setAttribute('data-dd-viewer', scope);
  document.body.appendChild(host);
  const value = getComputedStyle(host).getPropertyValue(property).trim();
  host.remove();
  return value;
}

describe('viewer scope stylesheet', () => {
  beforeAll(() => {
    scopeStyle();
  });

  it('defines the scopes for the code surfaces and for the rendered previews', () => {
    expect(stylesheet).toContain("[data-dd-viewer='code']");
    expect(stylesheet).toContain("[data-dd-viewer='app']");
    expect(stylesheet).not.toContain("[data-dd-viewer='dark']");
  });

  it('takes the colours of the code surfaces from the code theme', () => {
    expect(resolve('code', '--dd-viewer-bg')).toBe('var(--dd-code-bg)');
    expect(resolve('code', '--dd-viewer-text')).toBe('var(--dd-code-text)');
    expect(resolve('code', '--dd-viewer-border')).toBe('var(--dd-code-border)');
  });

  it('lets the rendered previews follow the application theme', () => {
    expect(resolve('app', '--dd-viewer-bg')).toBe('var(--mantine-color-body)');
    expect(resolve('app', '--dd-viewer-text')).toBe('var(--mantine-color-text)');
  });

  it('re-points the Mantine text colour inside the code scope', () => {
    // Otherwise a Mantine <Text> inside the viewer would keep the
    // application theme's colour and become unreadable on the code pane.
    expect(resolve('code', '--mantine-color-text')).toBe('var(--dd-viewer-text)');
    expect(resolve('code', '--mantine-color-body')).toBe('var(--dd-viewer-bg)');
  });

  it('paints the line numbers with their own colour', () => {
    expect(stylesheet).toContain('color: var(--dd-viewer-line-number)');
  });

  it('defines every custom property that the stylesheet uses', () => {
    const used = new Set(
      [...stylesheet.matchAll(/var\((--dd-viewer-[a-z-]+)\)/g)].map((match) => match[1]),
    );
    const defined = new Set(
      [...stylesheet.matchAll(/^\s*(--dd-viewer-[a-z-]+):/gm)].map((match) => match[1]),
    );
    expect(used.size).toBeGreaterThan(0);
    for (const property of used) {
      expect(defined.has(property)).toBe(true);
    }
  });
});
