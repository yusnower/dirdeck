import { describe, expect, it } from 'vitest';
import {
  basename,
  dirname,
  isPathInside,
  normalizePath,
  pathDepth,
  relativeTo,
  resolveFrom,
} from '@/lib/paths';

describe('basename', () => {
  it('handles POSIX and Windows separators', () => {
    expect(basename('/a/b/c.ts')).toBe('c.ts');
    expect(basename('C:\\a\\b\\c.ts')).toBe('c.ts');
  });

  it('ignores trailing separators', () => {
    expect(basename('/a/b/')).toBe('b');
    expect(basename('C:\\a\\b\\')).toBe('b');
  });

  it('falls back to the original path when empty', () => {
    expect(basename('')).toBe('');
  });
});

describe('dirname', () => {
  it('returns the parent directory', () => {
    expect(dirname('/a/b/c')).toBe('/a/b');
    expect(dirname('C:\\a\\b')).toBe('C:\\a');
  });

  it('ignores trailing separators', () => {
    expect(dirname('/a/b/')).toBe('/a');
  });

  it('returns the root for a single-segment path', () => {
    expect(dirname('/a')).toBe('/');
    expect(dirname('a')).toBe('.');
  });
});

describe('pathDepth', () => {
  it('counts segments, ignoring empties', () => {
    expect(pathDepth('/a/b/c')).toBe(3);
    expect(pathDepth('/a/b/')).toBe(2);
    expect(pathDepth('')).toBe(0);
  });
});

describe('isPathInside', () => {
  it('accepts the directory itself', () => {
    expect(isPathInside('/root', '/root')).toBe(true);
  });

  it('accepts direct and nested children', () => {
    expect(isPathInside('/root/a', '/root')).toBe(true);
    expect(isPathInside('/root/a/b/c', '/root')).toBe(true);
  });

  it('rejects unrelated paths', () => {
    expect(isPathInside('/other', '/root')).toBe(false);
    expect(isPathInside('/root', '/other')).toBe(false);
  });

  it('enforces the separator boundary', () => {
    // "/rootother" merely shares a prefix with "/root".
    expect(isPathInside('/rootother/a', '/root')).toBe(false);
    expect(isPathInside('/root', '/rootother')).toBe(false);
  });

  it('works with Windows separators', () => {
    expect(isPathInside('C:\\root\\a', 'C:\\root')).toBe(true);
    expect(isPathInside('C:\\root\\a\\b', 'C:\\root')).toBe(true);
    expect(isPathInside('C:\\rootother\\a', 'C:\\root')).toBe(false);
  });

  it('handles filesystem roots', () => {
    expect(isPathInside('/a/b', '/')).toBe(true);
    expect(isPathInside('C:\\a\\b', 'C:\\')).toBe(true);
  });

  it('tolerates trailing separators on the parent', () => {
    expect(isPathInside('/root/a', '/root/')).toBe(true);
    expect(isPathInside('C:\\root\\a', 'C:\\root\\')).toBe(true);
  });

  it('never treats a parent as being inside its child', () => {
    expect(isPathInside('/root', '/root/a')).toBe(false);
  });
});

describe('relativeTo', () => {
  it('returns "." for the root itself', () => {
    expect(relativeTo('/root', '/root')).toBe('.');
  });

  it('strips the root prefix', () => {
    expect(relativeTo('/root/a/b', '/root')).toBe('a/b');
  });

  it('returns the input when it is outside the root', () => {
    expect(relativeTo('/other', '/root')).toBe('/other');
  });

  it('does not treat a sibling with a shared prefix as relative', () => {
    expect(relativeTo('/rootother/a', '/root')).toBe('/rootother/a');
  });

  it('works with Windows separators', () => {
    expect(relativeTo('C:\\root\\a\\b', 'C:\\root')).toBe('a\\b');
    expect(relativeTo('C:\\rootother\\a', 'C:\\root')).toBe('C:\\rootother\\a');
  });
});

describe('normalizePath', () => {
  it('collapses duplicate separators and dot segments', () => {
    expect(normalizePath('/root//docs/./guide.md')).toBe('/root/docs/guide.md');
    expect(normalizePath('/root/docs/../README.md')).toBe('/root/README.md');
  });

  it('keeps the filesystem root when parent segments run past it', () => {
    expect(normalizePath('/../../etc/passwd')).toBe('/etc/passwd');
  });

  it('handles Windows drive and UNC paths', () => {
    expect(normalizePath('C:\\root\\docs\\..\\README.md')).toBe('C:\\root\\README.md');
    expect(normalizePath('C:/root/docs/../README.md')).toBe('C:/root/README.md');
    expect(normalizePath('\\\\server\\share\\docs\\..\\README.md')).toBe(
      '\\\\server\\share\\README.md',
    );
  });

  it('keeps relative paths relative', () => {
    expect(normalizePath('docs/../README.md')).toBe('README.md');
    expect(normalizePath('../../README.md')).toBe('../../README.md');
  });
});

describe('resolveFrom', () => {
  it('resolves POSIX links against the document directory', () => {
    expect(resolveFrom('/root/docs', 'img/logo.png')).toBe('/root/docs/img/logo.png');
    expect(resolveFrom('/root/docs', '../README.md')).toBe('/root/README.md');
  });

  it('resolves Windows links against the document directory', () => {
    expect(resolveFrom('C:\\root\\docs', 'img\\logo.png')).toBe('C:\\root\\docs\\img\\logo.png');
    expect(resolveFrom('C:\\root\\docs', '..\\README.md')).toBe('C:\\root\\README.md');
  });

  it('passes absolute links through normalization', () => {
    expect(resolveFrom('/root/docs', '/etc/hosts')).toBe('/etc/hosts');
    expect(resolveFrom('C:\\root\\docs', 'D:\\assets\\logo.png')).toBe('D:\\assets\\logo.png');
  });

  it('returns the base directory for an empty link', () => {
    expect(resolveFrom('/root/docs', '   ')).toBe('/root/docs');
  });
});
