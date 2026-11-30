import { useDeferredValue, useMemo } from 'react';
import { ActionIcon, Badge, Group, Loader, Stack, Text, ThemeIcon, Tooltip } from '@mantine/core';
import {
  IconAlertTriangle,
  IconCopy,
  IconDatabase,
  IconFolderOpen,
  IconGitBranch,
  IconGitFork,
  IconLink,
  IconLock,
  IconRefresh,
  IconTerminal2,
} from '@tabler/icons-react';
import { useI18n } from '@/lib/i18n';
import { useAppStore } from '@/stores/app-store';
import { shortHash } from '@/lib/format';
import { basename } from '@/lib/paths';
import { copyPath, revealPath } from '@/lib/actions';
import type { GitStatus, RepoFamily, WorktreeInfo } from '@/lib/types';
import { EmptyState } from '@/components/EmptyState';
import { AheadBehind, DirtyDot } from '@/components/Badges';

const EMPTY_STATUSES: Record<string, GitStatus> = {};

const messages = {
  panelTitle: { en: 'Repositories', 'zh-CN': '仓库' },
  repositoryFamilies: { en: 'Repository families', 'zh-CN': '仓库族' },
  discovering: {
    en: 'Discovering repositories and worktrees…',
    'zh-CN': '正在发现仓库和工作树…',
  },
  scanFailed: { en: 'Scan failed', 'zh-CN': '扫描失败' },
  notScannedYet: { en: 'Not scanned yet', 'zh-CN': '尚未扫描' },
  rescanToDiscover: {
    en: 'Rescan the root to discover repositories and worktrees.',
    'zh-CN': '重新扫描根目录，以发现仓库和工作树。',
  },
  rescanRoot: { en: 'Rescan root', 'zh-CN': '重新扫描' },
  familyCountSingular: { en: '{count} family', 'zh-CN': '{count} 个族' },
  familyCountPlural: { en: '{count} families', 'zh-CN': '{count} 个族' },
  scanSummary: {
    en: '{repos} repos · {worktrees} linked',
    'zh-CN': '{repos} 个仓库 · {worktrees} 个链接',
  },
  scanIssueSingular: {
    en: '{count} scan issue — see the status bar for details',
    'zh-CN': '{count} 个扫描问题 — 详情请查看状态栏',
  },
  scanIssuePlural: {
    en: '{count} scan issues — see the status bar for details',
    'zh-CN': '{count} 个扫描问题 — 详情请查看状态栏',
  },
  noMatchingWorktrees: { en: 'No matching worktrees', 'zh-CN': '没有匹配的工作树' },
  noRepositoriesFound: { en: 'No Git repositories found', 'zh-CN': '未找到 Git 仓库' },
  tryAnotherSearch: {
    en: 'Try another path or branch, or clear the current filters.',
    'zh-CN': '试试其他路径或分支，或清除当前筛选条件。',
  },
  adjustRootsTip: {
    en: 'Add another root, adjust ignored folders, or rescan to discover repositories and worktrees.',
    'zh-CN': '添加其他根目录、调整忽略的文件夹，或重新扫描以发现仓库和工作树。',
  },
  clearSearchAndFilter: { en: 'Clear search and filter', 'zh-CN': '清除搜索和筛选' },
  badgeMain: { en: 'main', 'zh-CN': '主' },
  badgeLinked: { en: 'linked', 'zh-CN': '链接' },
  badgeExternal: { en: 'external', 'zh-CN': '外部' },
  badgePrunable: { en: 'prunable', 'zh-CN': '待清理' },
  badgeBare: { en: 'bare', 'zh-CN': '裸' },
  linkedCount: { en: '{count} linked', 'zh-CN': '{count} 个链接' },
  detachedAt: { en: 'detached @ {hash}', 'zh-CN': '游离 @ {hash}' },
  unborn: { en: 'unborn', 'zh-CN': '未创建' },
  externalTooltip: {
    en: 'This worktree lives outside the scan root',
    'zh-CN': '此工作树位于扫描根目录之外',
  },
  lockedTooltip: { en: 'Locked worktree', 'zh-CN': '工作树已锁定' },
  prunableTooltip: {
    en: 'Worktree directory is missing; prune the metadata',
    'zh-CN': '工作树目录已丢失；可清理其元数据',
  },
  revealTooltip: { en: 'Reveal', 'zh-CN': '在文件管理器中显示' },
  revealWorktreeAria: { en: 'Reveal worktree', 'zh-CN': '在文件管理器中显示工作树' },
  openInTerminalTooltip: { en: 'Open in Terminal', 'zh-CN': '在终端中打开' },
  openWorktreeInTerminalAria: {
    en: 'Open worktree in terminal',
    'zh-CN': '在终端中打开工作树',
  },
  copyPathTooltip: { en: 'Copy path', 'zh-CN': '复制路径' },
  copyWorktreePathAria: { en: 'Copy worktree path', 'zh-CN': '复制工作树路径' },
  copyRemoteUrlTooltip: {
    en: 'Copy remote URL — {url}',
    'zh-CN': '复制远程 URL — {url}',
  },
  copyRemoteUrlAria: { en: 'Copy remote URL', 'zh-CN': '复制远程 URL' },
  inspectTarget: { en: 'Inspect {target}', 'zh-CN': '查看 {target}' },
  noWorktreesForRepo: {
    en: 'No worktrees found for this repository.',
    'zh-CN': '未找到该仓库的工作树。',
  },
};

function familyTitle(family: RepoFamily): string {
  if (family.mainWorktreePath) return basename(family.mainWorktreePath);
  return basename(family.commonDir);
}

function WorktreeBranch({ worktree }: { worktree: WorktreeInfo }) {
  const { t } = useI18n();
  const detached = worktree.detached;
  const label =
    worktree.branch ??
    (detached ? t(messages.detachedAt, { hash: shortHash(worktree.head) }) : t(messages.unborn));
  return (
    <Badge
      size="xs"
      variant="light"
      color={detached ? 'orange' : 'indigo'}
      radius="sm"
      leftSection={<IconGitBranch size={9} />}
      styles={{
        label: {
          textTransform: 'none',
          fontFamily: 'var(--mantine-font-family-monospace)',
          fontSize: 10,
        },
      }}
      maw={180}
    >
      <Text span size="10px" truncate>
        {label}
      </Text>
    </Badge>
  );
}

function WorktreeRow({ worktree }: { worktree: WorktreeInfo }) {
  const { t } = useI18n();
  const selectPath = useAppStore((state) => state.selectPath);
  const openTerminalAt = useAppStore((state) => state.openTerminalAt);
  const status = useAppStore((state) => state.statuses[worktree.path]);
  const selected = useAppStore((state) => state.selectedPath === worktree.path);

  return (
    <div
      className="dd-worktree-row"
      data-selected={selected || undefined}
      tabIndex={worktree.prunable ? undefined : 0}
      role="button"
      aria-label={t(messages.inspectTarget, { target: worktree.branch ?? worktree.path })}
      onKeyDown={(event) => {
        if (event.target !== event.currentTarget || worktree.prunable) return;
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          selectPath(worktree.path);
        }
      }}
      style={{ cursor: worktree.prunable ? 'default' : 'pointer' }}
      onClick={() => {
        if (!worktree.prunable) selectPath(worktree.path);
      }}
    >
      <Badge
        size="xs"
        radius="sm"
        variant={worktree.isMain ? 'filled' : 'light'}
        color={worktree.isMain ? 'indigo' : 'violet'}
        styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
        style={{ flex: '0 0 auto' }}
      >
        {worktree.isMain ? t(messages.badgeMain) : t(messages.badgeLinked)}
      </Badge>
      {worktree.external && (
        <Tooltip label={t(messages.externalTooltip)}>
          <Badge
            size="xs"
            variant="outline"
            color="gray"
            radius="sm"
            styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
          >
            {t(messages.badgeExternal)}
          </Badge>
        </Tooltip>
      )}
      <WorktreeBranch worktree={worktree} />
      <Text className="dd-path" style={{ flex: '1 1 auto', minWidth: 0 }} title={worktree.path}>
        {worktree.path}
      </Text>
      <DirtyDot status={status} />
      <AheadBehind status={status} />
      {worktree.locked && (
        <Tooltip label={t(messages.lockedTooltip)}>
          <IconLock size={11} color="var(--mantine-color-gray-5)" />
        </Tooltip>
      )}
      {worktree.prunable && (
        <Tooltip label={t(messages.prunableTooltip)}>
          <Badge
            size="xs"
            variant="light"
            color="orange"
            radius="sm"
            styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
          >
            {t(messages.badgePrunable)}
          </Badge>
        </Tooltip>
      )}
      <Group
        gap={1}
        wrap="nowrap"
        className="dd-row-actions"
        onClick={(event) => event.stopPropagation()}
      >
        {!worktree.prunable && (
          <>
            <Tooltip label={t(messages.revealTooltip)}>
              <ActionIcon
                size={22}
                aria-label={t(messages.revealWorktreeAria)}
                onClick={() => void revealPath(worktree.path)}
              >
                <IconFolderOpen size={12} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t(messages.openInTerminalTooltip)}>
              <ActionIcon
                size={22}
                aria-label={t(messages.openWorktreeInTerminalAria)}
                onClick={() => openTerminalAt(worktree.path)}
              >
                <IconTerminal2 size={12} />
              </ActionIcon>
            </Tooltip>
          </>
        )}
        <Tooltip label={t(messages.copyPathTooltip)}>
          <ActionIcon
            size={22}
            aria-label={t(messages.copyWorktreePathAria)}
            onClick={() => void copyPath(worktree.path)}
          >
            <IconCopy size={12} />
          </ActionIcon>
        </Tooltip>
      </Group>
    </div>
  );
}

function FamilyCard({ family }: { family: RepoFamily }) {
  const { t } = useI18n();
  const selectPath = useAppStore((state) => state.selectPath);
  const status = useAppStore((state) => state.statuses[family.mainWorktreePath ?? '']);
  const linked = family.worktrees.filter((worktree) => !worktree.isMain).length;
  const mainPath = family.mainWorktreePath ?? family.worktrees[0]?.path ?? family.commonDir;
  const mainWorktree = family.worktrees.find((worktree) => worktree.path === mainPath);
  const mainMissing = Boolean(mainWorktree?.prunable);

  return (
    <div className="dd-family-card">
      <div
        style={{
          padding: '6px 10px',
          background: 'var(--dd-chrome)',
          borderBottom: '1px solid var(--dd-border-soft, var(--mantine-color-default-border))',
          cursor: mainMissing ? 'default' : 'pointer',
        }}
        onClick={() => {
          if (!mainMissing) selectPath(mainPath);
        }}
      >
        <Group justify="space-between" wrap="nowrap" gap={8}>
          <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
            <ThemeIcon
              size={22}
              radius="sm"
              variant="light"
              color={family.bare ? 'grape' : 'indigo'}
            >
              {family.bare ? <IconDatabase size={13} /> : <IconGitBranch size={13} />}
            </ThemeIcon>
            <div style={{ minWidth: 0 }}>
              <Group gap={6} wrap="nowrap">
                <Text size="sm" fw={600} truncate>
                  {familyTitle(family)}
                </Text>
                {family.bare && (
                  <Badge
                    size="xs"
                    variant="light"
                    color="grape"
                    radius="sm"
                    styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                  >
                    {t(messages.badgeBare)}
                  </Badge>
                )}
                <DirtyDot status={status} />
                <AheadBehind status={status} />
              </Group>
              <Text className="dd-path" title={family.commonDir}>
                {family.commonDir}
              </Text>
            </div>
          </Group>
          <Group gap={6} wrap="nowrap" style={{ flex: '0 0 auto' }}>
            <Badge
              size="xs"
              variant="light"
              color="violet"
              radius="sm"
              leftSection={<IconGitFork size={9} />}
              styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
            >
              {t(messages.linkedCount, { count: linked })}
            </Badge>
            {family.remoteUrl && (
              <Tooltip label={t(messages.copyRemoteUrlTooltip, { url: family.remoteUrl })}>
                <ActionIcon
                  size={22}
                  aria-label={t(messages.copyRemoteUrlAria)}
                  onClick={() => void copyPath(family.remoteUrl!)}
                >
                  <IconLink size={12} />
                </ActionIcon>
              </Tooltip>
            )}
          </Group>
        </Group>
      </div>
      {family.worktrees.length === 0 ? (
        <div style={{ padding: '10px 12px' }}>
          <Text size="xs" c="dimmed">
            {t(messages.noWorktreesForRepo)}
          </Text>
        </div>
      ) : (
        family.worktrees.map((worktree) => <WorktreeRow key={worktree.path} worktree={worktree} />)
      )}
    </div>
  );
}

export function RepoView() {
  const { t } = useI18n();
  const scan = useAppStore((state) => state.scan);
  const scanning = useAppStore((state) => state.scanning);
  const scanError = useAppStore((state) => state.scanError);
  const scanActive = useAppStore((state) => state.scanActive);

  const setSearch = useAppStore((state) => state.setSearch);
  const setFilter = useAppStore((state) => state.setFilter);
  const rawSearch = useAppStore((state) => state.search);
  const search = useDeferredValue(rawSearch).trim().toLowerCase();
  const filter = useAppStore((state) => state.filter);
  const statuses = useAppStore((state) =>
    state.filter === 'dirty' ? state.statuses : EMPTY_STATUSES,
  );
  const families = useMemo(
    () =>
      (scan?.families ?? []).flatMap((family) => {
        const familyMatches = `${familyTitle(family)} ${family.commonDir}`
          .toLowerCase()
          .includes(search);
        const worktrees = family.worktrees.filter((worktree) => {
          if (
            search &&
            !familyMatches &&
            !`${worktree.path} ${worktree.branch ?? ''}`.toLowerCase().includes(search)
          )
            return false;
          if (filter === 'dirty') return Boolean(statuses[worktree.path]?.dirty);
          if (filter === 'worktrees') return !worktree.isMain;
          if (filter === 'repositories') return worktree.isMain;
          if (filter === 'broken') return worktree.prunable;
          return true;
        });
        if (
          worktrees.length === 0 &&
          !(family.bare && familyMatches && (filter === 'all' || filter === 'repositories'))
        )
          return [];
        return [worktrees.length === family.worktrees.length ? family : { ...family, worktrees }];
      }),
    [scan?.families, search, filter, statuses],
  );

  if (!scan && scanning) {
    return (
      <div className="dd-panel dd-repo-panel">
        <div className="dd-panel-head">
          <Text size="10.5px" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.6 }}>
            {t(messages.panelTitle)}
          </Text>
        </div>
        <div className="dd-empty">
          <Loader size="sm" color="indigo" />
          <Text size="xs" c="dimmed">
            {t(messages.discovering)}
          </Text>
        </div>
      </div>
    );
  }

  if (!scan) {
    return (
      <div className="dd-panel dd-repo-panel">
        <div className="dd-panel-head">
          <Text size="10.5px" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.6 }}>
            {t(messages.panelTitle)}
          </Text>
        </div>
        <EmptyState
          icon={<IconAlertTriangle size={24} />}
          title={scanError ? t(messages.scanFailed) : t(messages.notScannedYet)}
          description={scanError ?? t(messages.rescanToDiscover)}
          action={{
            label: t(messages.rescanRoot),
            onClick: () => void scanActive(),
            icon: <IconRefresh size={13} />,
          }}
          color="red"
        />
      </div>
    );
  }

  return (
    <div className="dd-panel dd-repo-panel">
      <div className="dd-panel-head">
        <Group gap={6} wrap="nowrap">
          <Text size="10.5px" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.6 }}>
            {t(messages.repositoryFamilies)}
          </Text>
          <span className="dd-scan-badge">
            {t(families.length === 1 ? messages.familyCountSingular : messages.familyCountPlural, {
              count: families.length,
            })}
          </span>
          <span className="dd-scan-badge">
            {t(messages.scanSummary, {
              repos: scan?.repos ?? 0,
              worktrees: scan?.worktrees ?? 0,
            })}
          </span>
        </Group>
        <Tooltip label={t(messages.rescanRoot)}>
          <ActionIcon
            size={22}
            aria-label={t(messages.rescanRoot)}
            onClick={() => void scanActive()}
            disabled={scanning}
          >
            <IconRefresh size={13} className={scanning ? 'dd-spin' : undefined} />
          </ActionIcon>
        </Tooltip>
      </div>

      {scan && scan.issues.length > 0 && (
        <Group
          gap={5}
          wrap="nowrap"
          style={{
            padding: '5px 10px',
            borderBottom: '1px solid var(--mantine-color-default-border)',
            color: 'var(--mantine-color-yellow-6)',
            fontSize: 10.5,
          }}
        >
          <IconAlertTriangle size={11} />
          <Text span size="10.5px" c="yellow.6">
            {t(scan.issues.length === 1 ? messages.scanIssueSingular : messages.scanIssuePlural, {
              count: scan.issues.length,
            })}
          </Text>
        </Group>
      )}

      {families.length === 0 ? (
        <EmptyState
          icon={<IconGitBranch size={24} />}
          title={
            search || filter !== 'all'
              ? t(messages.noMatchingWorktrees)
              : t(messages.noRepositoriesFound)
          }
          description={
            search || filter !== 'all' ? t(messages.tryAnotherSearch) : t(messages.adjustRootsTip)
          }
          action={
            search || filter !== 'all'
              ? {
                  label: t(messages.clearSearchAndFilter),
                  onClick: () => {
                    setSearch('');
                    setFilter('all');
                  },
                }
              : {
                  label: t(messages.rescanRoot),
                  onClick: () => void scanActive(),
                  icon: <IconRefresh size={13} />,
                }
          }
        />
      ) : (
        <div className="dd-tree-scroll" style={{ padding: 8 }}>
          <Stack gap={8}>
            {families.map((family) => (
              <FamilyCard key={family.commonDir} family={family} />
            ))}
          </Stack>
        </div>
      )}
    </div>
  );
}
