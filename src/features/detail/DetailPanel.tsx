import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Divider,
  Group,
  Loader,
  SimpleGrid,
  Skeleton,
  Stack,
  Tabs,
  Text,
  ThemeIcon,
  Tooltip,
} from '@mantine/core';
import {
  IconAlertCircle,
  IconBinaryTree,
  IconClock,
  IconCopy,
  IconExternalLink,
  IconFolderOpen,
  IconGitBranch,
  IconLink,
  IconRefresh,
  IconTerminal2,
} from '@tabler/icons-react';
import type { ReactNode } from 'react';
import { useAppStore } from '@/stores/app-store';
import { notifications } from '@mantine/notifications';
import { useI18n } from '@/lib/i18n';
import { errorMessage, ipc, normalizeError } from '@/lib/ipc';
import { formatRelative, formatTimestamp, kindColor, kindLabel, shortHash } from '@/lib/format';
import { copyPath, openFile, revealPath } from '@/lib/actions';
import { dirname } from '@/lib/paths';
import type { DirEntry } from '@/lib/types';
import { KindIcon } from '@/components/KindIcon';
import { AheadBehind, BranchBadge, WorktreeCountBadge } from '@/components/Badges';
import { EmptyState } from '@/components/EmptyState';
import { LazyFallback } from '@/components/LazyFallback';
import { FileDetailPanel } from '@/features/files/FileDetailPanel';
import { MultiSelectionPanel } from './MultiSelectionPanel';
import { PreviewTabBar } from './PreviewTabBar';
import { GitToolbar } from '@/features/git/GitToolbar';
import { WorktreeSection } from '@/features/worktrees/WorktreeSection';

const ChangesTab = lazy(() =>
  import('@/features/git/ChangesTab').then((module) => ({ default: module.ChangesTab })),
);
const LogTab = lazy(() =>
  import('@/features/git/LogTab').then((module) => ({ default: module.LogTab })),
);
const BranchesTab = lazy(() =>
  import('@/features/git/BranchesTab').then((module) => ({ default: module.BranchesTab })),
);
const StashTab = lazy(() =>
  import('@/features/git/StashTab').then((module) => ({ default: module.StashTab })),
);

const GIT_KINDS = new Set(['repository', 'worktree', 'submodule', 'bare']);

const messages = {
  folderSection: { en: 'Folder', 'zh-CN': '文件夹' },
  repositoriesBelow: { en: 'Repositories below', 'zh-CN': '下级仓库' },
  linkedWorktreesBelow: { en: 'Linked worktrees below', 'zh-CN': '下级链接工作树' },
  symlink: { en: 'Symlink', 'zh-CN': '符号链接' },
  yes: { en: 'Yes', 'zh-CN': '是' },
  no: { en: 'No', 'zh-CN': '否' },
  modified: { en: 'Modified', 'zh-CN': '修改时间' },
  brokenGitLink: { en: 'Broken Git link', 'zh-CN': 'Git 链接已损坏' },
  brokenGitLinkFallback: {
    en: 'The .git entry points to a missing or invalid Git directory. Use git worktree repair or recreate the link.',
    'zh-CN':
      '.git 入口指向缺失或无效的 Git 目录。请运行 git worktree repair 修复，或重新创建该链接。',
  },
  currentTabActions: { en: 'Current tab actions', 'zh-CN': '当前页签操作' },
  openWithDefaultApp: { en: 'Open with default application', 'zh-CN': '使用默认应用打开' },
  openFile: { en: 'Open file', 'zh-CN': '打开文件' },
  reveal: { en: 'Reveal', 'zh-CN': '在文件管理器中显示' },
  copyPath: { en: 'Copy path', 'zh-CN': '复制路径' },
  openParentInTerminal: {
    en: 'Open the parent folder in the terminal',
    'zh-CN': '在终端中打开父文件夹',
  },
  openInTerminal: { en: 'Open in Terminal', 'zh-CN': '在终端中打开' },
  openInTerminalAction: { en: 'Open in terminal', 'zh-CN': '在终端中打开' },
  refreshDetails: { en: 'Refresh details', 'zh-CN': '刷新详情' },
  pathNoLongerExists: { en: 'Path no longer exists', 'zh-CN': '路径已不存在' },
  pathRemovedNotification: {
    en: '{path} was removed or moved. The stale tree entry is being cleared; Git metadata will be pruned separately if needed.',
    'zh-CN': '{path} 已被移除或移动。正在清除过期的树条目；如有需要，Git 元数据将另行清理。',
  },
  selectDirectory: { en: 'Select a directory', 'zh-CN': '选择一个目录' },
  selectDirectoryDescription: {
    en: 'Pick a folder, repository or linked worktree in the tree to see branch, dirty state, worktree family and recent commits.',
    'zh-CN': '在树中选择一个文件夹、仓库或链接工作树，即可查看分支、脏状态、工作树族和最近提交。',
  },
  pathRemovedDescription: {
    en: '{path} was removed or moved. The tree entry is being cleared.',
    'zh-CN': '{path} 已被移除或移动。正在清除树条目。',
  },
  notARepository: { en: 'Not a Git repository', 'zh-CN': '不是 Git 仓库' },
  notARepositoryDescription: {
    en: 'The scan did not find a Git repository at {path}, so there is nothing to show here.',
    'zh-CN': '扫描未在 {path} 找到 Git 仓库，因此这里没有任何内容可显示。',
  },
  couldNotLoadRepository: { en: 'Could not load repository', 'zh-CN': '无法加载仓库' },
  retry: { en: 'Retry', 'zh-CN': '重试' },
  linkedBadge: { en: 'linked', 'zh-CN': '已链接' },
  tabOverview: { en: 'Overview', 'zh-CN': '概览' },
  tabChanges: { en: 'Changes', 'zh-CN': '更改' },
  tabLog: { en: 'Log', 'zh-CN': '日志' },
  tabBranches: { en: 'Branches', 'zh-CN': '分支' },
  tabStash: { en: 'Stash', 'zh-CN': '贮藏' },
  repositoryState: { en: 'Repository state', 'zh-CN': '仓库状态' },
  branchStat: { en: 'Branch', 'zh-CN': '分支' },
  stateStat: { en: 'State', 'zh-CN': '状态' },
  bareNoWorkingTree: { en: 'bare · no working tree', 'zh-CN': '裸仓库 · 无工作树' },
  dirtyBadge: { en: 'dirty', 'zh-CN': '有更改' },
  cleanBadge: { en: 'clean', 'zh-CN': '干净' },
  stagedCount: { en: 'staged {count}', 'zh-CN': '已暂存 {count}' },
  modifiedCount: { en: 'modified {count}', 'zh-CN': '已修改 {count}' },
  untrackedCount: { en: 'untracked {count}', 'zh-CN': '未跟踪 {count}' },
  conflictsCount: { en: 'conflicts {count}', 'zh-CN': '冲突 {count}' },
  upstreamStat: { en: 'Upstream', 'zh-CN': '上游' },
  worktreesStat: { en: 'Worktrees', 'zh-CN': '工作树' },
  worktreesBare: { en: 'bare repo · {count} linked', 'zh-CN': '裸仓库 · {count} 个已链接' },
  worktreesMain: { en: 'main + {count} linked', 'zh-CN': '主工作树 + {count} 个已链接' },
  remoteOrigin: { en: 'Remote (origin)', 'zh-CN': '远程（origin）' },
  copyRemoteUrl: { en: 'Copy remote URL', 'zh-CN': '复制远程地址' },
  recentCommits: { en: 'Recent commits', 'zh-CN': '最近提交' },
  noCommitsYet: { en: 'No commits yet.', 'zh-CN': '尚无提交。' },
  gitMetadata: { en: 'Git metadata', 'zh-CN': 'Git 元数据' },
  commonDir: { en: 'Common dir', 'zh-CN': '公共目录' },
  gitDir: { en: 'Git dir', 'zh-CN': 'Git 目录' },
  copyCommonDir: { en: 'Copy common dir', 'zh-CN': '复制公共目录' },
  copyGitDir: { en: 'Copy git dir', 'zh-CN': '复制 Git 目录' },
  gitStatusUnavailable: { en: 'Git status unavailable', 'zh-CN': 'Git 状态不可用' },
  selectAnotherWorktree: {
    en: 'Select another worktree to inspect it.',
    'zh-CN': '选择另一个工作树以查看详情。',
  },
  loadingChanges: { en: 'Loading changes', 'zh-CN': '正在加载更改' },
  loadingLog: { en: 'Loading log', 'zh-CN': '正在加载日志' },
  loadingBranches: { en: 'Loading branches', 'zh-CN': '正在加载分支' },
  loadingStash: { en: 'Loading stash', 'zh-CN': '正在加载贮藏' },
};

function Stat({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box>
      <div className="dd-stat-label">{label}</div>
      <div className="dd-stat-value">{children}</div>
    </Box>
  );
}

function NodeInfo({ node }: { node: DirEntry }) {
  const { t } = useI18n();
  return (
    <div className="dd-section">
      <div className="dd-section-head">
        <Text size="xs" fw={600}>
          {t(messages.folderSection)}
        </Text>
      </div>
      <Box p={10}>
        <SimpleGrid cols={2} spacing={10} verticalSpacing={6}>
          <Stat label={t(messages.repositoriesBelow)}>{node.repoCount}</Stat>
          <Stat label={t(messages.linkedWorktreesBelow)}>{node.worktreeCount}</Stat>
          <Stat label={t(messages.symlink)}>
            {node.isSymlink ? t(messages.yes) : t(messages.no)}
          </Stat>
          <Stat label={t(messages.modified)}>{formatTimestamp(node.mtimeMs / 1000)}</Stat>
        </SimpleGrid>
      </Box>
      {node.kind === 'broken' && (
        <Alert
          color="red"
          variant="light"
          title={t(messages.brokenGitLink)}
          icon={<IconAlertCircle size={15} />}
          m="sm"
          mt={0}
        >
          <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
            {node.git?.brokenReason ?? t(messages.brokenGitLinkFallback)}
          </Text>
        </Alert>
      )}
    </div>
  );
}

type GitTab = 'overview' | 'changes' | 'log' | 'branches' | 'stash';

/**
 * Actions for the active preview tab, fixed at the right edge of its tab bar.
 *
 * The actions depend on what the active tab shows: a file can be opened with
 * the default application, a folder can be opened in a terminal.
 */
function DetailActions({ path }: { path: string | null }) {
  const node = useAppStore((state) => (path ? state.nodes[path] : undefined));
  const queryClient = useQueryClient();
  const openTerminalAt = useAppStore((state) => state.openTerminalAt);
  const { t } = useI18n();
  const isFile = node?.kind === 'file';
  const isGit = node ? GIT_KINDS.has(node.kind) : Boolean(path);

  if (!path) return null;

  return (
    <Group gap={1} wrap="nowrap" role="group" aria-label={t(messages.currentTabActions)}>
      {isFile && (
        <Tooltip label={t(messages.openWithDefaultApp)}>
          <ActionIcon
            size={22}
            aria-label={t(messages.openFile)}
            onClick={() => void openFile(path)}
          >
            <IconExternalLink size={13} />
          </ActionIcon>
        </Tooltip>
      )}
      <Tooltip label={t(messages.reveal)}>
        <ActionIcon size={22} aria-label={t(messages.reveal)} onClick={() => void revealPath(path)}>
          <IconFolderOpen size={13} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={t(messages.copyPath)}>
        <ActionIcon size={22} aria-label={t(messages.copyPath)} onClick={() => void copyPath(path)}>
          <IconCopy size={13} />
        </ActionIcon>
      </Tooltip>
      <Tooltip label={isFile ? t(messages.openParentInTerminal) : t(messages.openInTerminal)}>
        <ActionIcon
          size={22}
          aria-label={t(messages.openInTerminalAction)}
          onClick={() => openTerminalAt(isFile ? dirname(path) : path)}
        >
          <IconTerminal2 size={13} />
        </ActionIcon>
      </Tooltip>
      {isGit && (
        <Tooltip label={t(messages.refreshDetails)}>
          <ActionIcon
            size={22}
            aria-label={t(messages.refreshDetails)}
            onClick={() => {
              void queryClient
                .fetchQuery({
                  queryKey: ['repoDetail', path],
                  queryFn: () => ipc.getRepoDetail(path, true),
                  staleTime: 0,
                  retry: false,
                })
                .catch((error: unknown) => console.warn('Repository refresh failed', error));
            }}
          >
            <IconRefresh size={13} />
          </ActionIcon>
        </Tooltip>
      )}
    </Group>
  );
}

/**
 * The right-hand panel.
 *
 * The panel shows one tab per open path, with actions beside the tabs.
 * The content below it is whatever the active tab points at.
 */
export function DetailPanel() {
  const selectedPaths = useAppStore((state) => state.selectedPaths);
  const activePath = useAppStore((state) => state.previewTabs.active);

  // A multi-selection is a bulk action, not a tab: it takes over the panel.
  if (selectedPaths.length > 1) {
    return <MultiSelectionPanel paths={selectedPaths} />;
  }

  return (
    <div className="dd-panel">
      <PreviewTabBar actions={<DetailActions path={activePath} />} />
      <DetailContent path={activePath} />
    </div>
  );
}

function DetailContent({ path }: { path: string | null }) {
  const node = useAppStore((state) => (path ? state.nodes[path] : undefined));
  const [tab, setTab] = useState<GitTab>('overview');
  const queryClient = useQueryClient();
  const handledMissing = useRef<string | null>(null);
  const { t } = useI18n();

  const isGit = node ? GIT_KINDS.has(node.kind) : true;
  const query = useQuery({
    queryKey: ['repoDetail', path],
    queryFn: () => ipc.getRepoDetail(path as string),
    enabled: Boolean(path) && isGit,
    staleTime: 3000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (query.data?.kind === 'bare' && (tab === 'changes' || tab === 'stash')) {
      setTab('overview');
    }
  }, [query.data?.kind, tab]);

  useEffect(() => {
    if (!query.isError || !path) return;
    if (normalizeError(query.error).code !== 'path_not_found') return;
    if (handledMissing.current === path) return;
    handledMissing.current = path;
    const state = useAppStore.getState();
    state.removeNode(path);
    state.selectPath(null);
    notifications.show({
      title: t(messages.pathNoLongerExists),
      message: t(messages.pathRemovedNotification, { path }),
      color: 'orange',
      autoClose: 9000,
    });
    void state.scanMetadataInPlace();
    void queryClient.invalidateQueries({ queryKey: ['repoDetail'] });
    void queryClient.invalidateQueries({ queryKey: ['git'] });
  }, [query.error, query.isError, queryClient, path, t]);

  if (!path) {
    return (
      <div className="dd-panel-content">
        <EmptyState
          icon={<IconBinaryTree size={24} />}
          title={t(messages.selectDirectory)}
          description={t(messages.selectDirectoryDescription)}
        />
      </div>
    );
  }

  if (node?.kind === 'file') {
    // Keyed by path, so another tab starts on its default (rendered) view.
    return <FileDetailPanel key={node.path} node={node} />;
  }

  if (node && !GIT_KINDS.has(node.kind)) {
    return (
      <div className="dd-detail-scroll">
        <Group justify="space-between" align="flex-start" wrap="nowrap" mb="sm">
          <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
            <KindIcon node={node} size={20} />
            <div style={{ minWidth: 0 }}>
              <Text size="md" fw={600} truncate>
                {node.name}
              </Text>
              <Badge
                size="xs"
                variant="light"
                color={kindColor(node.kind)}
                radius="sm"
                styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
              >
                {kindLabel(node.kind)}
              </Badge>
            </div>
          </Group>
        </Group>
        <Text className="dd-path" mb="md" title={path}>
          {path}
        </Text>
        <NodeInfo node={node} />
      </div>
    );
  }

  if (query.isLoading) {
    return (
      <div className="dd-detail-scroll">
        <Stack gap="sm">
          <Skeleton height={22} width="55%" />
          <Skeleton height={14} width="85%" />
          <Skeleton height={110} />
          <Skeleton height={90} />
        </Stack>
      </div>
    );
  }

  if (query.isError) {
    const code = normalizeError(query.error).code;
    if (code === 'path_not_found') {
      return (
        <div className="dd-panel-content">
          <EmptyState
            icon={<IconAlertCircle size={24} />}
            title={t(messages.pathNoLongerExists)}
            description={t(messages.pathRemovedDescription, { path })}
          />
        </div>
      );
    }
    if (code === 'not_a_repository') {
      // The scan did not find a repository here, so there is nothing to show.
      // That is not a failure, so it does not get a red alert.
      return (
        <div className="dd-panel-content">
          <EmptyState
            icon={<IconFolderOpen size={24} />}
            title={t(messages.notARepository)}
            description={t(messages.notARepositoryDescription, { path })}
          />
        </div>
      );
    }
    return (
      <div className="dd-detail-scroll">
        <Alert
          color="red"
          variant="light"
          title={t(messages.couldNotLoadRepository)}
          icon={<IconAlertCircle size={15} />}
        >
          <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
            {errorMessage(query.error)}
          </Text>
          <Button size="xs" mt="sm" variant="light" onClick={() => void query.refetch()}>
            {t(messages.retry)}
          </Button>
        </Alert>
      </div>
    );
  }

  const detail = query.data;
  if (!detail) {
    return (
      <div className="dd-empty">
        <Loader size="sm" color="indigo" />
      </div>
    );
  }

  const git = detail.git;
  const status = detail.status;
  const branchLabel =
    status?.branch ??
    git?.branch ??
    (status?.detached || git?.detached
      ? `detached @ ${shortHash(status?.head ?? git?.head)}`
      : 'unborn');
  const dirty = Boolean(status?.dirty);
  const family = detail.family;
  const linked = family?.worktrees.filter((worktree) => !worktree.isMain).length ?? 0;
  const changeCount =
    (status?.staged ?? 0) +
    (status?.unstaged ?? 0) +
    (status?.untracked ?? 0) +
    (status?.conflicts ?? 0);

  return (
    <>
      <div className="dd-git-detail-head">
        <div>
          <Group gap={8} align="flex-start" wrap="nowrap">
            {node ? (
              <KindIcon node={node} size={18} />
            ) : (
              <ThemeIcon size={20} radius="sm" variant="light" color="indigo">
                <IconGitBranch size={13} />
              </ThemeIcon>
            )}
            <div style={{ minWidth: 0, flex: 1 }}>
              <Group gap={6} wrap="nowrap">
                <Text size="sm" fw={650} truncate>
                  {detail.name}
                </Text>
                <Badge
                  size="xs"
                  variant="light"
                  color={kindColor(detail.kind)}
                  radius="sm"
                  styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                >
                  {kindLabel(detail.kind)}
                </Badge>
                {detail.kind === 'worktree' && (
                  <Badge
                    size="xs"
                    variant="outline"
                    color="gray"
                    radius="sm"
                    styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                  >
                    {t(messages.linkedBadge)}
                  </Badge>
                )}
              </Group>
              <Text className="dd-path" title={detail.path}>
                {detail.path}
              </Text>
            </div>
          </Group>
        </div>
      </div>

      <Tabs
        value={tab}
        onChange={(value) => setTab((value as GitTab) ?? 'overview')}
        className="dd-git-tabs"
        keepMounted={false}
      >
        <div className="dd-git-tabbar">
          <Tabs.List>
            <Tabs.Tab value="overview">{t(messages.tabOverview)}</Tabs.Tab>
            {detail.kind !== 'bare' && (
              <Tabs.Tab value="changes">
                <Group gap={4} wrap="nowrap">
                  {t(messages.tabChanges)}
                  {changeCount > 0 && (
                    <Badge
                      size="xs"
                      radius="sm"
                      variant="light"
                      color="orange"
                      styles={{ label: { fontSize: 9, minWidth: 14 } }}
                    >
                      {changeCount}
                    </Badge>
                  )}
                </Group>
              </Tabs.Tab>
            )}
            <Tabs.Tab value="log">{t(messages.tabLog)}</Tabs.Tab>
            <Tabs.Tab value="branches">{t(messages.tabBranches)}</Tabs.Tab>
            {detail.kind !== 'bare' && <Tabs.Tab value="stash">{t(messages.tabStash)}</Tabs.Tab>}
          </Tabs.List>
          <GitToolbar
            repo={detail.path}
            branch={status?.branch ?? git?.branch}
            upstream={status?.upstream ?? null}
            canPull={detail.kind !== 'bare'}
          />
        </div>

        <Tabs.Panel value="overview" className="dd-tab-panel">
          <div className="dd-detail-scroll">
            <Stack gap={10}>
              {detail.error && (
                <Alert
                  color="red"
                  variant="light"
                  title={t(messages.brokenGitLink)}
                  icon={<IconAlertCircle size={15} />}
                >
                  <Text size="xs">{detail.error}</Text>
                </Alert>
              )}

              {status?.error && (
                <Alert
                  color="orange"
                  variant="light"
                  title={t(messages.gitStatusUnavailable)}
                  icon={<IconAlertCircle size={15} />}
                >
                  <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
                    {status.error}
                  </Text>
                </Alert>
              )}

              <div className="dd-section">
                <div className="dd-section-head">
                  <Text size="xs" fw={600}>
                    {t(messages.repositoryState)}
                  </Text>
                  <Group gap={5}>
                    <BranchBadge git={git} status={status} size="sm" />
                    <WorktreeCountBadge count={git?.worktreeCount ?? linked} />
                  </Group>
                </div>
                <Box p={10}>
                  <SimpleGrid cols={2} spacing={10} verticalSpacing={6}>
                    <Stat label={t(messages.branchStat)}>{branchLabel}</Stat>
                    <Stat label={t(messages.stateStat)}>
                      <Group gap={5} wrap="nowrap">
                        {detail.kind === 'bare' ? (
                          <Badge
                            size="xs"
                            variant="light"
                            color="grape"
                            radius="sm"
                            styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                          >
                            {t(messages.bareNoWorkingTree)}
                          </Badge>
                        ) : dirty ? (
                          <Badge
                            size="xs"
                            variant="light"
                            color="orange"
                            radius="sm"
                            styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                          >
                            {t(messages.dirtyBadge)}
                          </Badge>
                        ) : (
                          <Badge
                            size="xs"
                            variant="light"
                            color="teal"
                            radius="sm"
                            styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                          >
                            {t(messages.cleanBadge)}
                          </Badge>
                        )}
                        {status && status.staged > 0 && (
                          <Text size="10px" c="dimmed">
                            {t(messages.stagedCount, { count: status.staged })}
                          </Text>
                        )}
                        {status && status.unstaged > 0 && (
                          <Text size="10px" c="dimmed">
                            {t(messages.modifiedCount, { count: status.unstaged })}
                          </Text>
                        )}
                        {status && status.untracked > 0 && (
                          <Text size="10px" c="dimmed">
                            {t(messages.untrackedCount, { count: status.untracked })}
                          </Text>
                        )}
                        {status && status.conflicts > 0 && (
                          <Text size="10px" c="red.5">
                            {t(messages.conflictsCount, { count: status.conflicts })}
                          </Text>
                        )}
                      </Group>
                    </Stat>
                    <Stat label="HEAD">
                      <Text span ff="monospace" size="11px">
                        {shortHash(status?.head ?? git?.head) || '—'}
                      </Text>
                    </Stat>
                    <Stat label={t(messages.upstreamStat)}>
                      <Group gap={5} wrap="nowrap">
                        {status?.upstream ?? '—'}
                        <AheadBehind status={status} />
                      </Group>
                    </Stat>
                    <Stat label={t(messages.worktreesStat)}>
                      {family ? (
                        <Text size="12.5px">
                          {family.bare
                            ? t(messages.worktreesBare, { count: linked })
                            : t(messages.worktreesMain, { count: linked })}
                        </Text>
                      ) : (
                        <Text size="12.5px" c="dimmed">
                          —
                        </Text>
                      )}
                    </Stat>
                    <Stat label={t(messages.remoteOrigin)}>
                      {family?.remoteUrl ? (
                        <Group gap={4} wrap="nowrap" style={{ minWidth: 0 }}>
                          <Text size="11px" ff="monospace" truncate title={family.remoteUrl}>
                            {family.remoteUrl}
                          </Text>
                          <ActionIcon
                            size={18}
                            aria-label={t(messages.copyRemoteUrl)}
                            onClick={() => void copyPath(family.remoteUrl!)}
                          >
                            <IconCopy size={11} />
                          </ActionIcon>
                        </Group>
                      ) : (
                        <Text size="12.5px" c="dimmed">
                          —
                        </Text>
                      )}
                    </Stat>
                  </SimpleGrid>
                </Box>
              </div>

              {family && <WorktreeSection family={family} />}

              <div className="dd-section">
                <div className="dd-section-head">
                  <Group gap={6}>
                    <IconClock size={13} />
                    <Text size="xs" fw={600}>
                      {t(messages.recentCommits)}
                    </Text>
                  </Group>
                  <Text size="10px" c="dimmed">
                    {detail.recentCommits.length}
                  </Text>
                </div>
                {detail.recentCommits.length === 0 ? (
                  <Box p="sm">
                    <Text size="xs" c="dimmed">
                      {t(messages.noCommitsYet)}
                    </Text>
                  </Box>
                ) : (
                  detail.recentCommits.map((commit) => (
                    <div className="dd-commit-row" key={commit.hash}>
                      <Text
                        span
                        ff="monospace"
                        size="10.5px"
                        c="indigo.4"
                        style={{ flex: '0 0 auto' }}
                      >
                        {commit.shortHash}
                      </Text>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <Text size="xs" truncate title={commit.subject}>
                          {commit.subject}
                        </Text>
                        <Text size="10px" c="dimmed" truncate>
                          {commit.author} · {formatRelative(commit.timestamp)}
                        </Text>
                      </div>
                      <Tooltip label={formatTimestamp(commit.timestamp)}>
                        <IconExternalLink size={11} color="var(--mantine-color-dimmed)" />
                      </Tooltip>
                    </div>
                  ))
                )}
              </div>

              <div className="dd-section">
                <div className="dd-section-head">
                  <Text size="xs" fw={600}>
                    {t(messages.gitMetadata)}
                  </Text>
                </div>
                <Box p="sm">
                  <Stack gap={7}>
                    <Group justify="space-between" gap="xs" wrap="nowrap">
                      <Text size="10px" c="dimmed" style={{ flex: '0 0 auto' }}>
                        {t(messages.commonDir)}
                      </Text>
                      <Group gap={2} wrap="nowrap" style={{ minWidth: 0 }}>
                        <Text
                          className="dd-path"
                          title={git?.commonDir ?? ''}
                          style={{ maxWidth: 300 }}
                        >
                          {git?.commonDir ?? '—'}
                        </Text>
                        {git?.commonDir && (
                          <ActionIcon
                            size={18}
                            aria-label={t(messages.copyCommonDir)}
                            onClick={() => void copyPath(git.commonDir!)}
                          >
                            <IconCopy size={10} />
                          </ActionIcon>
                        )}
                      </Group>
                    </Group>
                    <Group justify="space-between" gap="xs" wrap="nowrap">
                      <Text size="10px" c="dimmed" style={{ flex: '0 0 auto' }}>
                        {t(messages.gitDir)}
                      </Text>
                      <Group gap={2} wrap="nowrap" style={{ minWidth: 0 }}>
                        <Text
                          className="dd-path"
                          title={git?.gitDir ?? ''}
                          style={{ maxWidth: 300 }}
                        >
                          {git?.gitDir ?? '—'}
                        </Text>
                        {git?.gitDir && (
                          <ActionIcon
                            size={18}
                            aria-label={t(messages.copyGitDir)}
                            onClick={() => void copyPath(git.gitDir!)}
                          >
                            <IconCopy size={10} />
                          </ActionIcon>
                        )}
                      </Group>
                    </Group>
                    {git?.brokenReason && (
                      <>
                        <Divider />
                        <Text size="xs" c="red.5">
                          {git.brokenReason}
                        </Text>
                      </>
                    )}
                  </Stack>
                </Box>
              </div>

              <Group justify="space-between">
                <Text size="10px" c="dimmed">
                  {t(messages.selectAnotherWorktree)}
                </Text>
                <Button
                  size="xs"
                  variant="subtle"
                  leftSection={<IconLink size={12} />}
                  onClick={() => void copyPath(detail.path)}
                >
                  {t(messages.copyPath)}
                </Button>
              </Group>
            </Stack>
          </div>
        </Tabs.Panel>

        {detail.kind !== 'bare' && (
          <Tabs.Panel value="changes" className="dd-tab-panel">
            <Suspense fallback={<LazyFallback label={t(messages.loadingChanges)} />}>
              <ChangesTab repo={detail.path} />
            </Suspense>
          </Tabs.Panel>
        )}

        <Tabs.Panel value="log" className="dd-tab-panel">
          <Suspense fallback={<LazyFallback label={t(messages.loadingLog)} />}>
            <LogTab repo={detail.path} />
          </Suspense>
        </Tabs.Panel>

        <Tabs.Panel value="branches" className="dd-tab-panel">
          <Suspense fallback={<LazyFallback label={t(messages.loadingBranches)} />}>
            <BranchesTab repo={detail.path} isBare={detail.kind === 'bare'} />
          </Suspense>
        </Tabs.Panel>

        {detail.kind !== 'bare' && (
          <Tabs.Panel value="stash" className="dd-tab-panel">
            <Suspense fallback={<LazyFallback label={t(messages.loadingStash)} />}>
              <StashTab repo={detail.path} />
            </Suspense>
          </Tabs.Panel>
        )}
      </Tabs>
    </>
  );
}
