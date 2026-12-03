import { describe, expect, it } from 'vitest';
import { splitTileName } from '../tile-name';

describe('splitTileName', () => {
  it('keeps short names whole', () => {
    expect(splitTileName('README.md')).toBeNull();
    expect(splitTileName('项目')).toBeNull();
  });

  it.each([
    'a-very-long-document-name.backup.tar.gz',
    '这是一个非常非常长的目录名称后缀',
    'project archive for customer 2026 final.zip',
    'document.with.a.superlongextension',
  ])('preserves the end of %s when shortening for two tile lines', (name) => {
    const split = splitTileName(name);
    expect(split).not.toBeNull();
    expect(name.startsWith(split!.first + split!.continuation)).toBe(true);
    expect(name.endsWith(split!.suffix)).toBe(true);
    expect(split!.first.length).toBeGreaterThan(0);
    expect(split!.continuation.length).toBeGreaterThan(0);
    expect(split!.suffix.length).toBeGreaterThan(0);
    expect(split!.first.length + split!.continuation.length + split!.suffix.length).toBeLessThan(
      name.length,
    );
  });

  it('breaks inside an unspaced word before starting the second line', () => {
    const name = 'supercalifragilisticexpialidocious.txt';
    const split = splitTileName(name);
    expect(split).not.toBeNull();
    expect(split!.first + split!.continuation).toBe(
      name.slice(0, (split!.first + split!.continuation).length),
    );
    expect(split!.first).not.toMatch(/[\s-]$/);
    expect(split!.continuation).not.toMatch(/^[\s-]/);
    expect(split!.suffix).toMatch(/\.txt$/);
  });
});
