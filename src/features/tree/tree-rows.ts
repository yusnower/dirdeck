import type { DirEntry, FilterMode, GitStatus } from '@/lib/types';

export interface TreeRowModel {
  path: string;
  node: DirEntry;
  depth: number;
  contextOnly: boolean;
}

/** Traverse only expanded nodes for browsing; search includes matching ancestors. */
export function buildTreeRows({
  rootPath,
  nodes,
  children,
  expanded,
  search,
  filter,
  statuses,
}: {
  rootPath?: string;
  nodes: Record<string, DirEntry>;
  children: Record<string, string[]>;
  expanded: Record<string, boolean>;
  search: string;
  filter: FilterMode;
  statuses: Record<string, GitStatus>;
}): TreeRowModel[] {
  if (!rootPath || !nodes[rootPath]) return [];
  const query = search.trim().toLowerCase();
  const filtering = Boolean(query) || filter !== 'all';
  const rows: TreeRowModel[] = [];
  const parents = new Map<string, string>();
  const visited = new Set<string>([rootPath]);
  const stack: Array<{ path: string; depth: number }> = [];
  const rootChildren = children[rootPath] ?? [];
  for (let index = rootChildren.length - 1; index >= 0; index -= 1) {
    const child = rootChildren[index];
    if (!visited.has(child)) stack.push({ path: child, depth: 0 });
  }
  while (stack.length) {
    const { path, depth } = stack.pop()!;
    const node = nodes[path];
    if (!node || visited.has(path)) continue;
    visited.add(path);
    rows.push({ path, node, depth, contextOnly: false });
    if (!filtering && !expanded[path]) continue;
    const entries = children[path] ?? [];
    for (let index = entries.length - 1; index >= 0; index -= 1) {
      const child = entries[index];
      if (visited.has(child)) continue;
      parents.set(child, path);
      stack.push({ path: child, depth: depth + 1 });
    }
  }
  if (!filtering) return rows;
  const matched = new Set<string>();
  for (const { node, path } of rows) {
    if (
      query &&
      !`${node.name} ${path} ${node.git?.branch ?? ''} ${node.kind}`.toLowerCase().includes(query)
    )
      continue;
    if (filter === 'repositories' && node.kind !== 'repository' && node.kind !== 'bare') continue;
    if (filter === 'worktrees' && node.kind !== 'worktree' && node.kind !== 'submodule') continue;
    if (filter === 'dirty' && !statuses[path]?.dirty) continue;
    if (filter === 'broken' && node.kind !== 'broken' && !node.git?.prunable) continue;
    matched.add(path);
  }
  const included = new Set<string>();
  for (const path of matched) {
    let cursor: string | undefined = path;
    while (cursor && !included.has(cursor)) {
      included.add(cursor);
      cursor = parents.get(cursor);
    }
  }
  return rows
    .filter((row) => included.has(row.path))
    .map((row) => ({ ...row, contextOnly: !matched.has(row.path) }));
}
