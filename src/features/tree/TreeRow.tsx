import { memo } from 'react';
import { Loader, Text, Tooltip } from '@mantine/core';
import { IconChevronRight } from '@tabler/icons-react';
import type { DirEntry, GitStatus } from '@/lib/types';
import { repoNameFromCommon } from '@/lib/format';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';
import { DirtyDot, LockIcon } from '@/components/Badges';
import { KindIcon } from '@/components/KindIcon';

const messages = {
  collapseName: { en: 'Collapse {name}', 'zh-CN': '折叠 {name}' },
  expandName: { en: 'Expand {name}', 'zh-CN': '展开 {name}' },
  linkedWorktreeOf: { en: 'Linked worktree of {owner}', 'zh-CN': '{owner} 的链接工作树' },
  linkedWorktree: { en: 'Linked worktree', 'zh-CN': '链接工作树' },
  branchLine: { en: 'Branch {branch}', 'zh-CN': '分支 {branch}' },
  detachedHead: { en: 'Detached HEAD at {head}', 'zh-CN': 'HEAD 已分离，位于 {head}' },
  noCommitsYet: { en: 'Repository has no commits yet', 'zh-CN': '仓库还没有提交' },
  worktree: { en: 'worktree', 'zh-CN': '工作树' },
  unborn: { en: 'unborn', 'zh-CN': '尚无分支' },
  repoCount: { en: '{count} repo', 'zh-CN': '{count} 个仓库' },
  repoCountPlural: { en: '{count} repos', 'zh-CN': '{count} 个仓库' },
  worktreeCount: { en: '{count} wt', 'zh-CN': '{count} 个工作树' },
  prunable: { en: 'prunable', 'zh-CN': '可清理' },
  prunableTooltip: {
    en: 'Metadata exists but the worktree directory is missing',
    'zh-CN': '元数据仍然存在，但工作树目录已丢失',
  },
} satisfies Record<string, LocalizedMessage>;

export interface TreeRowProps {
  node: DirEntry;
  depth: number;
  expanded: boolean;
  selected: boolean;
  contextOnly: boolean;
  status?: GitStatus;
  /** The directory's children are being fetched; show progress in place of the icon. */
  loading?: boolean;
  /** DOM id, so the tree can point at the active row with aria-activedescendant. */
  rowId?: string;
  onSelect: (node: DirEntry, event: React.MouseEvent) => void;
  onToggle: (node: DirEntry) => void;
  onOpenFile: (node: DirEntry) => void;
  onContextMenu: (event: React.MouseEvent, node: DirEntry) => void;
}

export const TreeRow = memo(function TreeRow({
  node,
  depth,
  expanded,
  selected,
  contextOnly,
  status,
  loading,
  rowId,
  onSelect,
  onToggle,
  onOpenFile,
  onContextMenu,
}: TreeRowProps) {
  const { t } = useI18n();
  const git = node.git;
  const isGit = node.kind !== 'directory' && node.kind !== 'broken' && node.kind !== 'file';
  const hasCounts = node.kind === 'directory' && (node.repoCount > 0 || node.worktreeCount > 0);

  const worktreeOwner = node.kind === 'worktree' ? repoNameFromCommon(git?.commonDir) : null;
  const branch = status?.branch ?? git?.branch;
  const detached = status?.detached ?? git?.detached ?? false;
  const head = status?.head ?? git?.head;
  const branchLabel = branch ?? (detached && head ? `@${head.slice(0, 7)}` : null);
  const branchLine = branch ? `\n${t(messages.branchLine, { branch })}` : '';
  const detailContext =
    node.kind === 'worktree'
      ? worktreeOwner
        ? t(messages.linkedWorktreeOf, { owner: worktreeOwner }) + branchLine
        : t(messages.linkedWorktree)
      : branch
        ? t(messages.branchLine, { branch })
        : detached && head
          ? t(messages.detachedHead, { head })
          : t(messages.noCommitsYet);

  return (
    <div
      id={rowId}
      className="dd-row"
      data-selected={selected || undefined}
      data-context={contextOnly || undefined}
      role="treeitem"
      aria-level={depth + 1}
      aria-selected={selected}
      aria-expanded={node.hasChildren ? expanded : undefined}
      title={node.path}
      onClick={(event) => onSelect(node, event)}
      onDoubleClick={() => {
        if (node.kind === 'file') onOpenFile(node);
        else if (node.hasChildren) onToggle(node);
      }}
      onContextMenu={(event) => onContextMenu(event, node)}
      style={{ paddingLeft: 4 + depth * 14 }}
    >
      {depth > 0 &&
        Array.from({ length: depth }, (_, index) => (
          <span
            key={index}
            className="dd-row-guide"
            aria-hidden
            style={{ left: 10 + index * 14 }}
          />
        ))}
      <span
        className="dd-chevron"
        data-expanded={expanded || undefined}
        role="button"
        tabIndex={-1}
        aria-label={
          expanded
            ? t(messages.collapseName, { name: node.name })
            : t(messages.expandName, { name: node.name })
        }
        onClick={(event) => {
          event.stopPropagation();
          if (node.hasChildren) onToggle(node);
        }}
        style={{ visibility: node.hasChildren ? 'visible' : 'hidden' }}
      >
        <IconChevronRight size={11} stroke={2} />
      </span>

      {loading ? (
        <Loader size={10} color="gray" style={{ flex: '0 0 auto' }} />
      ) : (
        <KindIcon node={node} expanded={expanded} />
      )}

      <Text
        span
        className="dd-row-name"
        size="12px"
        fw={isGit ? 550 : 400}
        c={node.isSymlink ? 'dimmed' : undefined}
      >
        {node.name}
      </Text>

      {node.kind === 'worktree' ? (
        <Tooltip label={detailContext} multiline>
          <Text span className="dd-row-context" title={detailContext}>
            <span aria-hidden>↳</span> {worktreeOwner ?? t(messages.worktree)}
          </Text>
        </Tooltip>
      ) : isGit ? (
        <Tooltip label={detailContext} multiline>
          <Text span className="dd-row-context" title={detailContext}>
            <span aria-hidden>·</span> {branchLabel ?? t(messages.unborn)}
          </Text>
        </Tooltip>
      ) : null}

      {hasCounts && (
        <Text span className="dd-row-meta">
          {[
            node.repoCount > 0
              ? node.repoCount === 1
                ? t(messages.repoCount, { count: node.repoCount })
                : t(messages.repoCountPlural, { count: node.repoCount })
              : null,
            node.worktreeCount > 0
              ? t(messages.worktreeCount, { count: node.worktreeCount })
              : null,
          ]
            .filter(Boolean)
            .join(' · ')}
        </Text>
      )}

      <span className="dd-row-spacer" />

      {git?.prunable && (
        <Tooltip label={t(messages.prunableTooltip)}>
          <Text span className="dd-row-meta" c="orange.5">
            {t(messages.prunable)}
          </Text>
        </Tooltip>
      )}
      {git?.locked && <LockIcon />}
      <DirtyDot status={status} />
    </div>
  );
});
