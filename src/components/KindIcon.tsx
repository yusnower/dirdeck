import {
  IconAlertTriangle,
  IconDatabase,
  IconFolder,
  IconFolderOpen,
  IconGitBranch,
  IconGitFork,
  IconLink,
  IconPackage,
} from '@tabler/icons-react';
import type { DirEntry } from '@/lib/types';
import { FileTypeIcon } from './FileTypeIcon';
import { useThemedFolderIcon } from './ThemedIcon';

const COLORS = {
  directory: 'var(--mantine-color-yellow-6)',
  repository: 'var(--mantine-color-indigo-5)',
  worktree: 'var(--mantine-color-violet-5)',
  submodule: 'var(--mantine-color-cyan-6)',
  bare: 'var(--mantine-color-grape-5)',
  broken: 'var(--mantine-color-red-6)',
} as const;

export function KindIcon({
  node,
  size = 15,
  expanded = false,
}: {
  node: DirEntry;
  size?: number;
  expanded?: boolean;
}) {
  // A theme of VS Code may have an icon for this folder.
  const themed = useThemedFolderIcon(node.name, size, expanded);

  const folderStroke = size >= 28 ? 1.35 : 1.7;
  const gitStroke = size >= 28 ? 1.5 : 1.8;

  if (node.isSymlink) {
    return <IconLink size={size} stroke={folderStroke} color="var(--mantine-color-dimmed)" />;
  }
  if (node.kind === 'file') {
    return <FileTypeIcon name={node.name} size={size} />;
  }
  switch (node.kind) {
    case 'repository':
      return <IconGitBranch size={size} stroke={gitStroke} color={COLORS.repository} />;
    case 'worktree':
      return <IconGitFork size={size} stroke={gitStroke} color={COLORS.worktree} />;
    case 'submodule':
      return <IconPackage size={size} stroke={gitStroke} color={COLORS.submodule} />;
    case 'bare':
      return <IconDatabase size={size} stroke={gitStroke} color={COLORS.bare} />;
    case 'broken':
      return <IconAlertTriangle size={size} stroke={gitStroke} color={COLORS.broken} />;
    default:
      if (themed) return themed;
      return expanded ? (
        <IconFolderOpen size={size} stroke={folderStroke} color={COLORS.directory} />
      ) : (
        <IconFolder size={size} stroke={folderStroke} color={COLORS.directory} />
      );
  }
}
