import { readFileSync } from 'node:fs';
import { resolve as resolvePath } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Mantine derives the line height of a text from its size, and a raw pixel
 * size becomes a pixel line height. The line box is then tighter than the
 * glyphs, so the descenders of a truncated name are cut off. The stylesheet
 * has to give those texts room.
 */

const stylesheet = readFileSync(resolvePath(process.cwd(), 'src/styles/global.css'), 'utf8');

/** The line height factor of a rule, e.g. 1.35. */
function lineHeightFactor(rule: string): number | null {
  const match = /line-height:\s*([0-9.]+)\s*;/.exec(rule);
  return match ? Number(match[1]) : null;
}

function rulesFor(selector: string): string[] {
  // A rule may group several selectors, so the selector is looked up in the
  // selector list of every rule.
  const needle = selector.replace(/[[\]]/g, '\\$&');
  const pattern = /([^{}]+)\{([^}]*)\}/g;
  const rules: string[] = [];
  let match = pattern.exec(stylesheet);
  while (match) {
    if (new RegExp(needle).test(match[1])) rules.push(match[2]);
    match = pattern.exec(stylesheet);
  }
  return rules;
}

describe('the stylesheet typography', () => {
  it('gives the truncated texts a line height that holds the descenders', () => {
    const rule = rulesFor('[data-truncate]').join('\n');
    expect(rule).not.toBe('');

    // The line height is a custom property, so it needs the important flag
    // to win against the inline value Mantine writes.
    expect(rule).toMatch(/--text-lh:\s*[0-9.]+\s*!important/);
  });

  it('gives the clipped list texts room for the descenders', () => {
    for (const selector of [
      '.dd-row-name',
      '.dd-row-context',
      '.dd-preview-tab-title',
      '.dd-terminal-tab-title',
      '.dd-terminal-cwd',
      '.dd-path',
      '.dd-stat-value',
      '.dd-log-author',
    ]) {
      const rules = rulesFor(selector);
      expect(rules.length, `${selector} should have a rule`).toBeGreaterThan(0);
      const factors = rules
        .map((rule) => lineHeightFactor(rule))
        .filter((factor): factor is number => factor !== null);
      expect(
        factors.some((factor) => factor >= 1.2),
        `${selector} should have room for the descenders`,
      ).toBe(true);
    }
  });
});
