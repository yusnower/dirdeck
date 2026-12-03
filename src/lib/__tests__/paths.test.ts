import { describe, expect, it } from 'vitest';
import {
  ancestorsBetween,
  basename,
  buildBreadcrumbs,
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
  it('preserves drive and share roots when navigating up or undoing a move', () => {
    expect(dirname('C:/child')).toBe('C:/');
    expect(dirname('C:\\')).toBe('C:\\');
    expect(dirname('//server/share')).toBe('//server/share');
    expect(ancestorsBetween('C:/child/file', 'C:/')).toEqual(['C:/', 'C:/child']);
    expect(resolveFrom('//server/share', '../file')).toBe('//server/share/file');
  });

  it('keeps literal backslashes inside POSIX file names', () => {
    const name = 'draft\\final';
    const path = '/data/' + name;
    expect(basename(path)).toBe(name);
    expect(dirname(path)).toBe('/data');
    expect(isPathInside(path, '/data/draft')).toBe(false);
    expect(buildBreadcrumbs(path, '/data').at(-1)).toEqual({ name, path });
    expect(resolveFrom(path, 'file')).toBe(path + '/file');
    expect(relativeTo('/data/\\file', '/data')).toBe('\\file');
    expect(relativeTo('/data', '/data/')).toBe('.');
  });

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

describe('buildBreadcrumbs', () => {
  it('anchors POSIX paths at the root with an optional label', () => {
    expect(buildBreadcrumbs('/work/root/a/b', '/work/root', 'Workspace')).toEqual([
      { name: 'Workspace', path: '/work/root' },
      { name: 'a', path: '/work/root/a' },
      { name: 'b', path: '/work/root/a/b' },
    ]);
  });

  it('returns only the root segment when viewing the root itself', () => {
    expect(buildBreadcrumbs('/work/root', '/work/root')).toEqual([
      { name: 'root', path: '/work/root' },
    ]);
  });

  it('handles filesystem roots and Windows drive roots without doubling separators', () => {
    expect(buildBreadcrumbs('/a/b', '/', 'Root')).toEqual([
      { name: 'Root', path: '/' },
      { name: 'a', path: '/a' },
      { name: 'b', path: '/a/b' },
    ]);
    expect(buildBreadcrumbs('D:/projects/app', 'D:/', 'D:')).toEqual([
      { name: 'D:', path: 'D:/' },
      { name: 'projects', path: 'D:/projects' },
      { name: 'app', path: 'D:/projects/app' },
    ]);
  });

  it('preserves Windows backslash separators', () => {
    expect(buildBreadcrumbs('C:\\work\\sub\\deep', 'C:\\work')).toEqual([
      { name: 'work', path: 'C:\\work' },
      { name: 'sub', path: 'C:\\work\\sub' },
      { name: 'deep', path: 'C:\\work\\sub\\deep' },
    ]);
  });

  it('falls back to a single segment when outside the root', () => {
    expect(buildBreadcrumbs('/other/dir', '/work/root')).toEqual([
      { name: 'dir', path: '/other/dir' },
    ]);
  });
});

describe('ancestorsBetween', () => {
  it('returns top-down ancestors from the root down to the parent directory', () => {
    expect(ancestorsBetween('/root/a/b/c', '/root')).toEqual(['/root', '/root/a', '/root/a/b']);
  });

  it('returns empty for the root itself or out-of-root paths', () => {
    expect(ancestorsBetween('/root', '/root')).toEqual([]);
    expect(ancestorsBetween('/other/a', '/root')).toEqual([]);
    expect(ancestorsBetween('', '/root')).toEqual([]);
  });
});
