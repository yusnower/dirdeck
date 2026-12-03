import type { DirEntry } from '@/lib/types';
import { pathOrAncestorIn } from '@/lib/paths';

/**
 * Collapse a selection to the entries that actually need to be acted on.
 *
 * When both a directory and one of its descendants are selected, acting on
 * the directory already covers the descendant — so only the outermost
 * entries survive, including for a large selection of siblings.
 *
 * The root itself is dropped: registered roots are not removable from the tree.
 */
export function collapseToTopLevel(nodes: DirEntry[], rootPath?: string): DirEntry[] {
  const sorted = [...nodes].sort((a, b) => a.path.length - b.path.length);
  const folders = new Set<string>();
  return sorted.filter((node) => {
    if (node.path === rootPath || pathOrAncestorIn(node.path, folders)) return false;
    if (node.kind !== 'file') folders.add(node.path);
    return true;
  });
}
