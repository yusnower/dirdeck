import { describe, expect, it } from 'vitest';
import { hasSourceView, previewKindForPath } from '@/lib/preview';

describe('previewKindForPath', () => {
  it('recognises markdown documents', () => {
    for (const path of ['/a/README.md', '/a/guide.markdown', 'C:\\docs\\note.MDX', '/a/x.mkd']) {
      expect(previewKindForPath(path)).toBe('markdown');
    }
  });

  it('recognises HTML documents', () => {
    for (const path of ['/a/index.html', '/a/page.htm', '/a/doc.xhtml', 'C:\\site\\a.HTML']) {
      expect(previewKindForPath(path)).toBe('html');
    }
  });

  it('recognises PDFs', () => {
    expect(previewKindForPath('/a/manual.pdf')).toBe('pdf');
    expect(previewKindForPath('C:\\docs\\Manual.PDF')).toBe('pdf');
  });

  it('keeps images on the image viewer', () => {
    expect(previewKindForPath('/a/photo.png')).toBe('image');
    expect(previewKindForPath('/a/logo.svg')).toBe('image');
  });

  it('falls back to the source viewer', () => {
    expect(previewKindForPath('/a/main.ts')).toBe('text');
    expect(previewKindForPath('/a/LICENSE')).toBe('text');
    expect(previewKindForPath('/a/notes.md.txt')).toBe('text');
  });
});

describe('hasSourceView', () => {
  it('is true for the rendered document kinds', () => {
    expect(hasSourceView('markdown')).toBe(true);
    expect(hasSourceView('html')).toBe(true);
  });

  it('is false for the other kinds', () => {
    expect(hasSourceView('text')).toBe(false);
    expect(hasSourceView('image')).toBe(false);
    expect(hasSourceView('pdf')).toBe(false);
  });
});
