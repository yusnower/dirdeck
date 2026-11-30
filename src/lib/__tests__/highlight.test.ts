import { beforeAll, describe, expect, it } from 'vitest';
import {
  escapeHtml,
  highlightCode,
  highlightLine,
  highlightLines,
  highlightSkipped,
  languageForPath,
  resolveLanguageId,
} from '@/lib/highlight';
import { darkPlus } from '@/themes/__tests__/fixture';

let theme: Awaited<ReturnType<typeof darkPlus>>;

beforeAll(async () => {
  theme = await darkPlus();
});

describe('languageForPath', () => {
  it('maps common extensions to a TextMate scope', () => {
    expect(languageForPath('/a/b/main.ts').id).toBe('source.ts');
    expect(languageForPath('/a/b/main.rs').id).toBe('source.rust');
    expect(languageForPath('/a/b/main.py').id).toBe('source.python');
  });

  it('resolves special filenames before extensions', () => {
    expect(languageForPath('/a/Dockerfile').id).toBe('source.dockerfile');
    expect(languageForPath('/a/Makefile').id).toBe('source.makefile');
    expect(languageForPath('/a/package.json').id).toBe('source.json.comments');
  });

  it('falls back to plain text', () => {
    expect(languageForPath('/a/b.unknown')).toEqual({ id: null, label: 'Plain text' });
  });

  it('handles extensionless files', () => {
    expect(languageForPath('/a/LICENSE').id).toBeNull();
  });
});

describe('escapeHtml', () => {
  it('escapes the dangerous characters', () => {
    expect(escapeHtml('<script>alert("x")</script>')).toBe(
      '&lt;script&gt;alert("x")&lt;/script&gt;',
    );
  });

  it('escapes ampersands before the rest', () => {
    expect(escapeHtml('a & <b>')).toBe('a &amp; &lt;b&gt;');
  });
});

describe('highlightCode', () => {
  it('returns escaped plain text for an unknown scope', () => {
    expect(highlightCode('<b>', null, theme.code)).toBe('&lt;b&gt;');
    expect(highlightCode('<b>', 'not-a-scope', theme.code)).toBe('&lt;b&gt;');
  });

  it('keeps the line breaks of the source', () => {
    const html = highlightCode('a\nb', null, theme.code);
    expect(html).toBe('a\nb');
  });

  it('skips highlighting above the size limit', () => {
    const huge = 'a'.repeat(200_001);
    expect(highlightCode(huge, 'source.ts', theme.code)).toBe(huge);
  });
});

describe('highlightLines', () => {
  it('returns one entry per line', () => {
    expect(highlightLines(['a', 'b', 'c'], null, theme.code)).toEqual(['a', 'b', 'c']);
  });

  it('escapes the text of every line', () => {
    expect(highlightLines(['<b>'], null, theme.code)).toEqual(['&lt;b&gt;']);
  });
});

describe('highlightSkipped', () => {
  it('reports whether highlighting was skipped', () => {
    expect(highlightSkipped('a'.repeat(200_001))).toBe(true);
    expect(highlightSkipped('short')).toBe(false);
  });
});

describe('highlightLine', () => {
  it('escapes when no scope is given', () => {
    expect(highlightLine('<x>', null, theme.code)).toBe('&lt;x&gt;');
  });

  it('returns a stable result for repeated calls', () => {
    const first = highlightLine('const x = 1;', 'source.ts', theme.code);
    const second = highlightLine('const x = 1;', 'source.ts', theme.code);
    expect(first).toBe(second);
  });
});

describe('resolveLanguageId', () => {
  it('accepts registered grammar names', () => {
    expect(resolveLanguageId('typescript')).toBe('source.ts');
    expect(resolveLanguageId('RUST')).toBe('source.rust');
  });

  it('maps the common Markdown fence aliases', () => {
    expect(resolveLanguageId('ts')).toBe('source.ts');
    expect(resolveLanguageId('tsx')).toBe('source.tsx');
    expect(resolveLanguageId('js')).toBe('source.js');
    expect(resolveLanguageId('sh')).toBe('source.shell');
    expect(resolveLanguageId('html')).toBe('text.xml');
    expect(resolveLanguageId('yml')).toBe('source.yaml');
    expect(resolveLanguageId('c++')).toBe('source.cpp');
  });

  it('returns null for an unknown fence', () => {
    expect(resolveLanguageId('not-a-language')).toBeNull();
    expect(resolveLanguageId('')).toBeNull();
    expect(resolveLanguageId(null)).toBeNull();
  });
});
