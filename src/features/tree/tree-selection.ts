import type { DirEntry } from '@/lib/types';
import { isPathInside } from '@/lib/paths';

/**
 * Collapse a selection to the entries that actually need to be acted on.
 *
 * When both a directory and one of its descendants are selected, acting on
 * the directory already covers the descendant — so only the outermost
 * entries survive. Files are never collapsed into a parent, because deleting
 * a file and deleting the folder that contains it are different operations.
 *
 * The root itself is dropped: registered roots are not removable from the tree.
 */
export function collapseToTopLevel(nodes: DirEntry[], rootPath?: string): DirEntry[] {
  const sorted = [...nodes].sort((a, b) => a.path.length - b.path.length);
  const top: DirEntry[] = [];
  for (const node of sorted) {
    if (rootPath && node.path === rootPath) continue;
    const covered = top.some(
      (parent) => parent.kind !== 'file' && isPathInside(node.path, parent.path),
    );
    if (covered) continue;
    top.push(node);
  }
  return top;
}
