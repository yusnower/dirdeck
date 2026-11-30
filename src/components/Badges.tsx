import { Badge, Box, Group, Text, Tooltip } from '@mantine/core';
import { IconGitFork, IconGitBranch, IconLock } from '@tabler/icons-react';
import type { GitStatus, GitSummary } from '@/lib/types';
import { shortHash } from '@/lib/format';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';

const messages = {
  unbornLabel: { en: 'unborn', 'zh-CN': '无提交' },
  detachedLabel: { en: 'detached @ {hash}', 'zh-CN': '分离 @ {hash}' },
  onBranchTooltip: { en: 'On branch {branch}', 'zh-CN': '当前分支 {branch}' },
  detachedTooltip: { en: 'Detached HEAD at {hash}', 'zh-CN': '分离 HEAD 位于 {hash}' },
  unknownHash: { en: 'unknown', 'zh-CN': '未知' },
  noCommitsTooltip: { en: 'Repository has no commits yet', 'zh-CN': '仓库还没有提交' },
  stagedCount: { en: '{count} staged', 'zh-CN': '{count} 已暂存' },
  unstagedCount: { en: '{count} unstaged', 'zh-CN': '{count} 未暂存' },
  untrackedCount: { en: '{count} untracked', 'zh-CN': '{count} 未跟踪' },
  conflictsCount: { en: '{count} conflicts', 'zh-CN': '{count} 冲突' },
  uncommittedTooltip: { en: 'Uncommitted changes — {detail}', 'zh-CN': '未提交的改动 — {detail}' },
  worktreeDirty: { en: 'working tree dirty', 'zh-CN': '工作区有改动' },
  uncommittedAria: { en: 'Uncommitted changes', 'zh-CN': '未提交的改动' },
  aheadTooltip: { en: '{count} commits ahead of upstream', 'zh-CN': '领先上游 {count} 个提交' },
  behindTooltip: { en: '{count} commits behind upstream', 'zh-CN': '落后上游 {count} 个提交' },
  linkedWorktreeSingular: { en: '{count} linked worktree', 'zh-CN': '{count} 个 linked worktree' },
  linkedWorktreePlural: { en: '{count} linked worktrees', 'zh-CN': '{count} 个 linked worktree' },
  lockedWorktree: { en: 'Locked worktree', 'zh-CN': '已锁定的 worktree' },
} satisfies Record<string, LocalizedMessage>;

export function BranchBadge({
  git,
  status,
  size = 'xs',
}: {
  git?: GitSummary | null;
  status?: GitStatus | null;
  size?: 'xs' | 'sm';
}) {
  const { t } = useI18n();
  const branch = status?.branch ?? git?.branch;
  const detached = status?.detached ?? git?.detached ?? false;
  const head = status?.head ?? git?.head;
  const label =
    branch ??
    (detached && head
      ? t(messages.detachedLabel, { hash: shortHash(head) })
      : t(messages.unbornLabel));
  const tooltip = branch
    ? t(messages.onBranchTooltip, { branch })
    : detached
      ? t(messages.detachedTooltip, { hash: head ?? t(messages.unknownHash) })
      : t(messages.noCommitsTooltip);

  return (
    <Tooltip label={tooltip}>
      <Badge
        size={size}
        variant="light"
        color={detached ? 'orange' : 'indigo'}
        radius="sm"
        leftSection={<IconGitBranch size={10} stroke={2} />}
        styles={{
          label: {
            textTransform: 'none',
            fontFamily: 'var(--mantine-font-family-monospace)',
            fontWeight: 500,
          },
          root: { height: 18 },
        }}
        maw={190}
      >
        <Text span size="inherit" truncate>
          {label}
        </Text>
      </Badge>
    </Tooltip>
  );
}

export function DirtyDot({ status }: { status?: GitStatus | null }) {
  const { t } = useI18n();
  if (!status?.dirty) return null;
  const detail = [
    status.staged ? t(messages.stagedCount, { count: status.staged }) : null,
    status.unstaged ? t(messages.unstagedCount, { count: status.unstaged }) : null,
    status.untracked ? t(messages.untrackedCount, { count: status.untracked }) : null,
    status.conflicts ? t(messages.conflictsCount, { count: status.conflicts }) : null,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <Tooltip
      label={t(messages.uncommittedTooltip, { detail: detail || t(messages.worktreeDirty) })}
    >
      <Box
        aria-label={t(messages.uncommittedAria)}
        style={{
          width: 6,
          height: 6,
          borderRadius: '50%',
          background: status.conflicts
            ? 'var(--mantine-color-red-6)'
            : 'var(--mantine-color-orange-6)',
          flex: '0 0 auto',
        }}
      />
    </Tooltip>
  );
}

export function AheadBehind({ status }: { status?: GitStatus | null }) {
  const { t } = useI18n();
  if (!status || (status.ahead === 0 && status.behind === 0)) return null;
  return (
    <Group gap={3} wrap="nowrap" style={{ flex: '0 0 auto', fontVariantNumeric: 'tabular-nums' }}>
      {status.ahead > 0 && (
        <Tooltip label={t(messages.aheadTooltip, { count: status.ahead })}>
          <Text size="10px" fw={600} c="teal.5">
            ↑{status.ahead}
          </Text>
        </Tooltip>
      )}
      {status.behind > 0 && (
        <Tooltip label={t(messages.behindTooltip, { count: status.behind })}>
          <Text size="10px" fw={600} c="blue.5">
            ↓{status.behind}
          </Text>
        </Tooltip>
      )}
    </Group>
  );
}

export function WorktreeCountBadge({ count }: { count: number }) {
  const { t } = useI18n();
  if (count <= 0) return null;
  return (
    <Tooltip
      label={t(count === 1 ? messages.linkedWorktreeSingular : messages.linkedWorktreePlural, {
        count,
      })}
    >
      <Badge
        size="xs"
        variant="light"
        color="violet"
        radius="sm"
        leftSection={<IconGitFork size={9} stroke={2} />}
        styles={{
          label: { textTransform: 'none', fontWeight: 500 },
          root: { height: 18 },
        }}
      >
        {count}
      </Badge>
    </Tooltip>
  );
}

export function LockIcon() {
  const { t } = useI18n();
  return (
    <Tooltip label={t(messages.lockedWorktree)}>
      <IconLock size={11} stroke={2} color="var(--mantine-color-gray-5)" />
    </Tooltip>
  );
}
