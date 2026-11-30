import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { MantineProvider } from '@mantine/core';
import type { DirEntry } from '@/lib/types';
import { I18nProvider } from '@/lib/i18n';
import { TreeRow } from '@/features/tree/TreeRow';

/**
 * The tree truncates long names, but it never changes the size of the UI:
 * the font and the icon keep the same size for every row, no matter how long
 * the name is or how narrow the panel is.
 */

const stylesheet = readFileSync(resolvePath(process.cwd(), 'src/styles/global.css'), 'utf8');

function scopeStyle(): HTMLStyleElement {
  const style = document.createElement('style');
  style.textContent = stylesheet;
  document.head.appendChild(style);
  return style;
}

function entry(name: string): DirEntry {
  return {
    path: `/root/${name}`,
    name,
    kind: 'directory',
    isSymlink: false,
    mtimeMs: 0,
    sizeBytes: 0,
    repoCount: 0,
    worktreeCount: 0,
    hasChildren: true,
  };
}

function renderRow(name: string) {
  const noop = () => undefined;
  return render(
    <MantineProvider>
      <I18nProvider>
        <TreeRow
          node={entry(name)}
          depth={0}
          expanded={false}
          selected={false}
          contextOnly={false}
          onSelect={noop}
          onToggle={noop}
          onOpenFile={noop}
          onContextMenu={noop}
        />
      </I18nProvider>
    </MantineProvider>,
  );
}

/** The width and height of the row icon, as the browser would lay it out. */
function iconSize(container: HTMLElement): string {
  const icon = container.querySelector('svg');
  return `${icon?.getAttribute('width')}x${icon?.getAttribute('height')}`;
}

/**
 * Every `@media` and `@container` block of a stylesheet, with their full body.
 *
 * A regular expression stops at the first closing brace, which would only
 * cover the first rule of a query.
 */
function queryBlocks(css: string): string[] {
  const blocks: string[] = [];
  const pattern = /@(?:media|container)[^{]*\{/g;
  let match = pattern.exec(css);
  while (match) {
    let depth = 1;
    let index = match.index + match[0].length;
    while (index < css.length && depth > 0) {
      if (css[index] === '{') depth += 1;
      else if (css[index] === '}') depth -= 1;
      index += 1;
    }
    blocks.push(css.slice(match.index, index));
    match = pattern.exec(css);
  }
  return blocks;
}

describe('tree typography', () => {
  beforeAll(() => {
    scopeStyle();
  });

  it('gives every tree row the same font size', () => {
    const row = document.createElement('div');
    row.className = 'dd-row';
    const name = document.createElement('span');
    name.className = 'dd-row-name';
    name.textContent = 'name';
    row.appendChild(name);
    document.body.appendChild(row);

    expect(getComputedStyle(row).fontSize).toBe('12px');
    expect(getComputedStyle(name).fontSize).toBe('12px');
    row.remove();
  });

  it('never changes the tree font size in a media or container query', () => {
    // A responsive rule could shrink the text of a narrow panel; the names
    // are truncated instead.
    for (const block of queryBlocks(stylesheet)) {
      expect(block).not.toMatch(/\.dd-row(-name)?\b[^{}]*\{[^}]*font-size/);
    }
  });

  it('keeps the row icon the same size for a short and a long name', () => {
    const short = renderRow('ai');
    const long = renderRow('backend-stars-issue-1234-a-very-long-worktree-name');

    expect(iconSize(short.container)).toBe(iconSize(long.container));
  });

  it('keeps the name text the same size for a short and a long name', () => {
    const short = renderRow('ai');
    const long = renderRow('backend-stars-issue-1234-a-very-long-worktree-name');

    const sizeOf = (container: HTMLElement) =>
      getComputedStyle(container.querySelector('.dd-row-name') as Element).fontSize;

    expect(sizeOf(short.container)).toBe(sizeOf(long.container));
  });
});
