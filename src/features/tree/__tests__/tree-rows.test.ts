import { describe, expect, it } from 'vitest';
import type { DirEntry } from '@/lib/types';
import { buildTreeRows } from '../tree-rows';
const node = (path: string): DirEntry => ({
  path,
  name: path.split('/').pop()!,
  kind: 'directory',
  isSymlink: false,
  mtimeMs: 0,
  sizeBytes: 0,
  repoCount: 0,
  worktreeCount: 0,
  hasChildren: true,
});
const root = node('/root');
const folder = node('/root/folder');
const repository = { ...node('/root/folder/repo'), kind: 'repository' as const };
const input = {
  rootPath: root.path,
  nodes: { [root.path]: root, [folder.path]: folder, [repository.path]: repository },
  children: { [root.path]: [folder.path], [folder.path]: [repository.path] },
  expanded: { [root.path]: true },
  search: '',
  filter: 'all' as const,
  statuses: {},
};
describe('tree row model', () => {
  it('does not traverse a collapsed subtree and flattens the root node', () => {
    const children = {
      ...input.children,
      get [folder.path](): string[] {
        throw new Error('collapsed subtree was visited');
      },
    };
    const rows = buildTreeRows({ ...input, expanded: {}, children });
    expect(rows.map((row) => [row.path, row.depth])).toEqual([[folder.path, 0]]);
  });
  it('includes context ancestors of a search result in a collapsed subtree', () => {
    const rows = buildTreeRows({ ...input, search: 'repo' });
    expect(rows.map((row) => [row.path, row.contextOnly, row.depth])).toEqual([
      [folder.path, true, 0],
      [repository.path, false, 1],
    ]);
  });
  it('terminates if stale directory data contains a cycle', () => {
    const rows = buildTreeRows({
      ...input,
      search: 'repo',
      children: { ...input.children, [repository.path]: [root.path] },
    });
    expect(rows).toHaveLength(2);
  });
  it('handles 20,000 visible entries without a recursive stack', () => {
    const nodes = { [root.path]: root };
    const paths = Array.from({ length: 20000 }, (_, index) => `/root/project-${index}`);
    for (const path of paths) nodes[path] = node(path);
    const rows = buildTreeRows({ ...input, nodes, children: { [root.path]: paths } });
    expect(rows).toHaveLength(20000);
    expect(rows.at(-1)?.path).toBe(paths.at(-1));
  });
});
