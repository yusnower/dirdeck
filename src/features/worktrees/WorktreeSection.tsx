import { useMemo, useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Group,
  Loader,
  Menu,
  Modal,
  SegmentedControl,
  Select,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { open } from '@tauri-apps/plugin-dialog';
import {
  IconAlertTriangle,
  IconCopy,
  IconDots,
  IconFolderOpen,
  IconGitFork,
  IconLock,
  IconLockOpen,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useI18n } from '@/lib/i18n';
import { errorMessage, ipc } from '@/lib/ipc';
import type { RepoFamily, WorktreeInfo } from '@/lib/types';
import { copyPath, revealPath } from '@/lib/actions';
import { useAppStore } from '@/stores/app-store';
import { BranchBadge, DirtyDot } from '@/components/Badges';
import { useGitOperation } from '@/features/git/useGitOperation';

const messages = {
  badgeMain: { en: 'main', 'zh-CN': '主' },
  badgeLinked: { en: 'linked', 'zh-CN': '链接' },
  badgeExternal: { en: 'external', 'zh-CN': '外部' },
  badgePrunable: { en: 'prunable', 'zh-CN': '待清理' },
  outsideScanRootTooltip: { en: 'Outside the scan root', 'zh-CN': '位于扫描根目录之外' },
  prunableTooltip: {
    en: 'The directory is missing. Prune the metadata.',
    'zh-CN': '目录已丢失。请清理其元数据。',
  },
  worktreeActionsAria: { en: 'Worktree actions', 'zh-CN': '工作树操作' },
  reveal: { en: 'Reveal', 'zh-CN': '在文件管理器中显示' },
  copyPath: { en: 'Copy path', 'zh-CN': '复制路径' },
  unlockWorktree: { en: 'Unlock worktree', 'zh-CN': '解锁工作树' },
  lockWorktree: { en: 'Lock worktree', 'zh-CN': '锁定工作树' },
  repairMetadata: { en: 'Repair metadata', 'zh-CN': '修复元数据' },
  removeWorktreeEllipsis: { en: 'Remove worktree…', 'zh-CN': '移除工作树…' },
  pruneStaleMetadata: { en: 'Prune stale metadata', 'zh-CN': '清理过期元数据' },
  worktrees: { en: 'Worktrees', 'zh-CN': '工作树' },
  mainPlusLinked: { en: 'main + {count} linked', 'zh-CN': '主 + {count} 个链接' },
  linkedCount: { en: '{count} linked', 'zh-CN': '{count} 个链接' },
  pruneStaleMetadataTooltip: { en: 'Prune stale metadata', 'zh-CN': '清理过期元数据' },
  pruneStaleWorktreesAria: { en: 'Prune stale worktrees', 'zh-CN': '清理过期工作树' },
  newWorktreeTooltip: { en: 'New worktree', 'zh-CN': '新建工作树' },
  createWorktreeAria: { en: 'Create worktree', 'zh-CN': '新建工作树' },
  noWorktreesRegistered: {
    en: 'No worktrees are registered for this repository.',
    'zh-CN': '该仓库尚未注册任何工作树。',
  },
  newWorktreeTitle: { en: 'New worktree', 'zh-CN': '新建工作树' },
  repositoryLabel: { en: 'Repository: ', 'zh-CN': '仓库：' },
  newBranch: { en: 'New branch', 'zh-CN': '新分支' },
  existingBranch: { en: 'Existing branch', 'zh-CN': '已有分支' },
  branchName: { en: 'Branch name', 'zh-CN': '分支名称' },
  baseRevision: { en: 'Base revision', 'zh-CN': '基准修订' },
  baseRevisionHint: { en: 'Leave empty to start from HEAD.', 'zh-CN': '留空则从 HEAD 开始。' },
  branch: { en: 'Branch', 'zh-CN': '分支' },
  chooseBranch: { en: 'Choose a branch', 'zh-CN': '选择分支' },
  noLocalBranches: { en: 'No local branches', 'zh-CN': '没有本地分支' },
  destinationFolder: { en: 'Destination folder', 'zh-CN': '目标文件夹' },
  destinationHint: {
    en: 'Must be inside a registered root.',
    'zh-CN': '必须位于已注册的根目录内。',
  },
  browse: { en: 'Browse…', 'zh-CN': '浏览…' },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },
  createWorktree: { en: 'Create worktree', 'zh-CN': '创建工作树' },
  removeWorktreeTitle: { en: 'Remove worktree', 'zh-CN': '移除工作树' },
  checkingPreflight: {
    en: 'Checking for uncommitted and unpushed work…',
    'zh-CN': '正在检查未提交和未推送的改动…',
  },
  couldNotInspect: { en: 'Could not inspect worktree', 'zh-CN': '无法检查工作树' },
  lockedBadge: { en: 'locked', 'zh-CN': '已锁定' },
  unpushedCount: { en: '{count} unpushed', 'zh-CN': '{count} 个未推送' },
  untrackedCount: { en: '{count} untracked', 'zh-CN': '{count} 个未跟踪' },
  notSafeToRemove: { en: 'Worktree is not safe to remove', 'zh-CN': '该工作树无法安全移除' },
  safeToRemove: { en: 'Safe to remove', 'zh-CN': '可以安全移除' },
  safeToRemoveLead: {
    en: 'The worktree has no uncommitted changes. It will be removed with',
    'zh-CN': '该工作树没有未提交的改动。将使用',
  },
  safeToRemoveTail: {
    en: '; the working tree and its administrative metadata are removed together. This is not a Trash operation.',
    'zh-CN': '将其移除；工作树及其管理元数据会一并删除。此操作不会移入废纸篓。',
  },
  unlock: { en: 'Unlock', 'zh-CN': '解锁' },
  removeWorktree: { en: 'Remove worktree', 'zh-CN': '移除工作树' },
  pruneConfirmTitle: { en: 'Prune stale worktrees?', 'zh-CN': '清理过期工作树？' },
  pruneConfirmBody: {
    en: 'Git will remove metadata for worktrees whose directories no longer exist. This cannot be undone.',
    'zh-CN': 'Git 将移除目录已不存在的工作树的元数据。此操作无法撤销。',
  },
  prune: { en: 'Prune', 'zh-CN': '清理' },
  pickDestinationTitle: {
    en: 'Choose an empty folder for the new worktree',
    'zh-CN': '为新工作树选择一个空文件夹',
  },
};

function WorktreeRow({
  worktree,
  busy,
  onRemove,
  onLock,
  onUnlock,
  onPrune,
  onRepair,
}: {
  worktree: WorktreeInfo;
  busy: boolean;
  onRemove: () => void;
  onLock: () => void;
  onUnlock: () => void;
  onPrune: () => void;
  onRepair: () => void;
}) {
  const { t } = useI18n();
  const status = useAppStore((state) => state.statuses[worktree.path]);
  return (
    <div className="dd-worktree-row">
      <Badge
        size="xs"
        radius="sm"
        variant={worktree.isMain ? 'filled' : 'light'}
        color={worktree.isMain ? 'indigo' : 'violet'}
        styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
      >
        {worktree.isMain ? t(messages.badgeMain) : t(messages.badgeLinked)}
      </Badge>
      <Tooltip label={worktree.path}>
        <BranchBadge
          git={{
            kind: 'repository',
            branch: worktree.branch,
            head: worktree.head,
            detached: worktree.detached,
            worktreeCount: 0,
            locked: worktree.locked,
            prunable: worktree.prunable,
          }}
        />
      </Tooltip>
      <Text className="dd-path" style={{ flex: '1 1 auto', minWidth: 0 }} title={worktree.path}>
        {worktree.path}
      </Text>
      {worktree.external && (
        <Tooltip label={t(messages.outsideScanRootTooltip)}>
          <Badge
            size="xs"
            variant="outline"
            color="gray"
            radius="sm"
            styles={{ label: { textTransform: 'none', fontSize: 9 } }}
          >
            {t(messages.badgeExternal)}
          </Badge>
        </Tooltip>
      )}
      {worktree.locked && <IconLock size={11} color="var(--mantine-color-gray-5)" />}
      {worktree.prunable && (
        <Tooltip label={t(messages.prunableTooltip)}>
          <Badge
            size="xs"
            variant="light"
            color="orange"
            radius="sm"
            styles={{ label: { textTransform: 'none', fontSize: 9 } }}
          >
            {t(messages.badgePrunable)}
          </Badge>
        </Tooltip>
      )}
      <DirtyDot status={status} />
      <Menu position="bottom-end" withinPortal width={190}>
        <Menu.Target>
          <ActionIcon size={20} aria-label={t(messages.worktreeActionsAria)} disabled={busy}>
            <IconDots size={12} />
          </ActionIcon>
        </Menu.Target>
        <Menu.Dropdown>
          <Menu.Item
            leftSection={<IconFolderOpen size={13} />}
            disabled={worktree.prunable}
            onClick={() => void revealPath(worktree.path)}
          >
            {t(messages.reveal)}
          </Menu.Item>
          <Menu.Item
            leftSection={<IconCopy size={13} />}
            onClick={() => void copyPath(worktree.path)}
          >
            {t(messages.copyPath)}
          </Menu.Item>
          {!worktree.isMain && !worktree.prunable && (
            <>
              <Menu.Divider />
              {worktree.locked ? (
                <Menu.Item leftSection={<IconLockOpen size={13} />} onClick={onUnlock}>
                  {t(messages.unlockWorktree)}
                </Menu.Item>
              ) : (
                <Menu.Item leftSection={<IconLock size={13} />} onClick={onLock}>
                  {t(messages.lockWorktree)}
                </Menu.Item>
              )}
              <Menu.Item leftSection={<IconRefresh size={13} />} onClick={onRepair}>
                {t(messages.repairMetadata)}
              </Menu.Item>
            </>
          )}
          {!worktree.isMain && (
            <>
              <Menu.Divider />
              <Menu.Item
                color="red"
                leftSection={<IconTrash size={13} />}
                disabled={worktree.prunable}
                onClick={onRemove}
              >
                {t(messages.removeWorktreeEllipsis)}
              </Menu.Item>
            </>
          )}
          {worktree.prunable && (
            <>
              <Menu.Divider />
              <Menu.Item leftSection={<IconRefresh size={13} />} onClick={onPrune}>
                {t(messages.pruneStaleMetadata)}
              </Menu.Item>
            </>
          )}
        </Menu.Dropdown>
      </Menu>
    </div>
  );
}

export function WorktreeSection({ family }: { family: RepoFamily }) {
  const { t } = useI18n();
  const [createOpen, setCreateOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<WorktreeInfo | null>(null);
  const [branchMode, setBranchMode] = useState<'new' | 'existing'>('new');
  const [newBranch, setNewBranch] = useState('');
  const [existingBranch, setExistingBranch] = useState<string | null>(null);
  const [base, setBase] = useState('');
  const [destination, setDestination] = useState('');

  const removeDeletedPath = useAppStore((state) => state.removeDeletedPath);
  const operation = useGitOperation({
    inPlaceFor: [
      'remove_worktree',
      'lock_worktree',
      'unlock_worktree',
      'repair_worktrees',
      'prune_worktrees',
    ],
    onSuccess: (result) => {
      if (!result.ok) return;
      if (result.kind === 'remove_worktree') {
        removeDeletedPath(result.target ?? removeTarget?.path ?? '');
      }
      if (result.kind === 'create_worktree') {
        setCreateOpen(false);
        setNewBranch('');
        setExistingBranch(null);
        setBase('');
        setDestination('');
      }
      if (result.kind === 'remove_worktree') {
        setRemoveTarget(null);
      }
    },
  });
  const busy = operation.isPending;
  const repoPath = family.bare
    ? family.commonDir
    : (family.worktrees.find((worktree) => worktree.isMain && !worktree.prunable)?.path ??
      family.mainWorktreePath ??
      family.worktrees.find((worktree) => !worktree.prunable)?.path ??
      family.commonDir);
  const linked = family.worktrees.filter((worktree) => !worktree.isMain).length;
  const hasPrunable = family.worktrees.some((worktree) => worktree.prunable);

  const refsQuery = useQuery({
    queryKey: ['git', repoPath, 'refs'],
    queryFn: () => ipc.getGitRefs(repoPath),
    enabled: createOpen,
    staleTime: 3000,
  });

  const preflightQuery = useQuery({
    queryKey: ['worktreePreflight', removeTarget?.path],
    queryFn: () => ipc.preflightWorktreeRemove(removeTarget!.path),
    enabled: Boolean(removeTarget && !removeTarget.prunable),
    staleTime: 0,
  });

  const existingOptions = useMemo(
    () =>
      (refsQuery.data?.local ?? [])
        .filter((gitRef) => !gitRef.current)
        .map((gitRef) => ({ value: gitRef.name, label: gitRef.name })),
    [refsQuery.data],
  );

  const pickDestination = async () => {
    try {
      const selected = await open({
        directory: true,
        multiple: false,
        title: t(messages.pickDestinationTitle),
      });
      if (typeof selected === 'string') setDestination(selected);
    } catch {
      // The picker can be cancelled.
    }
  };

  const submitCreate = () => {
    const branch = branchMode === 'new' ? newBranch.trim() : (existingBranch ?? '');
    if (!branch || !destination.trim()) return;
    operation.mutate({
      kind: 'create_worktree',
      payload: {
        repo: repoPath,
        path: destination.trim(),
        branch,
        createBranch: branchMode === 'new',
        base: branchMode === 'new' ? base.trim() || null : null,
      },
    });
  };

  const lock = (worktree: WorktreeInfo) =>
    operation.mutate({
      kind: 'lock_worktree',
      payload: { path: worktree.path, reason: 'Locked from DirDeck' },
    });
  const unlock = (worktree: WorktreeInfo) =>
    operation.mutate({ kind: 'unlock_worktree', payload: { path: worktree.path } });
  const repair = (worktree: WorktreeInfo) =>
    operation.mutate({ kind: 'repair_worktrees', payload: { path: worktree.path } });
  const prune = () =>
    modals.openConfirmModal({
      title: t(messages.pruneConfirmTitle),
      centered: true,
      children: <Text size="sm">{t(messages.pruneConfirmBody)}</Text>,
      labels: { confirm: t(messages.prune), cancel: t(messages.cancel) },
      onConfirm: () =>
        operation.mutate({
          kind: 'prune_worktrees',
          payload: { repo: family.commonDir },
        }),
    });

  const preflight = preflightQuery.data;

  return (
    <>
      <div className="dd-section">
        <div className="dd-section-head">
          <Group gap={6}>
            <IconGitFork size={13} />
            <Text size="xs" fw={600}>
              {t(messages.worktrees)}
            </Text>
            <Badge
              size="xs"
              variant="light"
              color="violet"
              radius="sm"
              styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
            >
              {t(family.bare ? messages.linkedCount : messages.mainPlusLinked, { count: linked })}
            </Badge>
          </Group>
          <Group gap={2}>
            {hasPrunable && (
              <Tooltip label={t(messages.pruneStaleMetadataTooltip)}>
                <ActionIcon
                  size={22}
                  aria-label={t(messages.pruneStaleWorktreesAria)}
                  disabled={busy}
                  onClick={prune}
                >
                  <IconRefresh size={12} />
                </ActionIcon>
              </Tooltip>
            )}
            <Tooltip label={t(messages.newWorktreeTooltip)}>
              <ActionIcon
                size={22}
                aria-label={t(messages.createWorktreeAria)}
                onClick={() => setCreateOpen(true)}
              >
                <IconPlus size={13} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </div>
        {family.worktrees.length === 0 ? (
          <Box p={10}>
            <Text size="xs" c="dimmed">
              {t(messages.noWorktreesRegistered)}
            </Text>
          </Box>
        ) : (
          family.worktrees.map((worktree) => (
            <WorktreeRow
              key={worktree.path}
              worktree={worktree}
              busy={busy}
              onRemove={() => setRemoveTarget(worktree)}
              onLock={() => lock(worktree)}
              onUnlock={() => unlock(worktree)}
              onPrune={prune}
              onRepair={() => repair(worktree)}
            />
          ))
        )}
      </div>

      <Modal
        opened={createOpen}
        onClose={() => setCreateOpen(false)}
        title={t(messages.newWorktreeTitle)}
        centered
        size="md"
      >
        <Stack gap="sm">
          <Text size="10px" c="dimmed">
            {t(messages.repositoryLabel)}
            <span style={{ fontFamily: 'var(--mantine-font-family-monospace)' }}>{repoPath}</span>
          </Text>
          <SegmentedControl
            size="xs"
            value={branchMode}
            onChange={(value) => setBranchMode(value as 'new' | 'existing')}
            data={[
              { value: 'new', label: t(messages.newBranch) },
              { value: 'existing', label: t(messages.existingBranch) },
            ]}
          />
          {branchMode === 'new' ? (
            <>
              <TextInput
                label={t(messages.branchName)}
                size="xs"
                value={newBranch}
                onChange={(event) => setNewBranch(event.currentTarget.value)}
                placeholder="feature/my-work"
              />
              <TextInput
                label={t(messages.baseRevision)}
                description={t(messages.baseRevisionHint)}
                size="xs"
                value={base}
                onChange={(event) => setBase(event.currentTarget.value)}
                placeholder="HEAD"
              />
            </>
          ) : (
            <Select
              label={t(messages.branch)}
              size="xs"
              data={existingOptions}
              value={existingBranch}
              onChange={setExistingBranch}
              placeholder={t(messages.chooseBranch)}
              searchable
              nothingFoundMessage={t(messages.noLocalBranches)}
            />
          )}
          <Group gap="xs" align="flex-end" wrap="nowrap">
            <TextInput
              label={t(messages.destinationFolder)}
              description={t(messages.destinationHint)}
              size="xs"
              value={destination}
              onChange={(event) => setDestination(event.currentTarget.value)}
              placeholder="/path/to/new-worktree"
              style={{ flex: 1 }}
            />
            <Button size="xs" variant="default" onClick={() => void pickDestination()}>
              {t(messages.browse)}
            </Button>
          </Group>
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setCreateOpen(false)}>
              {t(messages.cancel)}
            </Button>
            <Button
              size="xs"
              loading={busy}
              disabled={
                !destination.trim() || (branchMode === 'new' ? !newBranch.trim() : !existingBranch)
              }
              onClick={submitCreate}
            >
              {t(messages.createWorktree)}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        opened={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        title={t(messages.removeWorktreeTitle)}
        centered
        size="md"
      >
        {!removeTarget ? null : preflightQuery.isLoading ? (
          <Group gap="sm">
            <Loader size="sm" />
            <Text size="xs" c="dimmed">
              {t(messages.checkingPreflight)}
            </Text>
          </Group>
        ) : preflightQuery.isError ? (
          <Alert
            color="red"
            variant="light"
            title={t(messages.couldNotInspect)}
            icon={<IconAlertTriangle size={15} />}
          >
            <Text size="xs">{errorMessage(preflightQuery.error)}</Text>
          </Alert>
        ) : preflight ? (
          <Stack gap="sm">
            <Text size="11px" ff="monospace" c="dimmed">
              {preflight.path}
            </Text>
            <Group gap={6} wrap="wrap">
              {preflight.branch && (
                <Badge
                  size="xs"
                  variant="light"
                  color="indigo"
                  radius="sm"
                  styles={{ label: { textTransform: 'none' } }}
                >
                  {preflight.branch}
                </Badge>
              )}
              {preflight.locked && (
                <Badge size="xs" color="gray" radius="sm">
                  {t(messages.lockedBadge)}
                </Badge>
              )}
              {preflight.unpushed > 0 && (
                <Badge size="xs" color="orange" radius="sm">
                  {t(messages.unpushedCount, { count: preflight.unpushed })}
                </Badge>
              )}
              {preflight.untracked > 0 && (
                <Badge size="xs" color="orange" radius="sm">
                  {t(messages.untrackedCount, { count: preflight.untracked })}
                </Badge>
              )}
            </Group>
            {preflight.blockers.length > 0 ? (
              <Alert
                color="red"
                variant="light"
                title={t(messages.notSafeToRemove)}
                icon={<IconAlertTriangle size={15} />}
              >
                <Stack gap={3}>
                  {preflight.blockers.map((blocker) => (
                    <Text key={blocker} size="xs">
                      • {blocker}
                    </Text>
                  ))}
                </Stack>
              </Alert>
            ) : (
              <Alert color="teal" variant="light" title={t(messages.safeToRemove)}>
                <Text size="xs">
                  {t(messages.safeToRemoveLead)}
                  <code> git worktree remove </code>
                  {t(messages.safeToRemoveTail)}
                </Text>
              </Alert>
            )}
            {preflight.warnings.length > 0 && (
              <Alert color="yellow" variant="light">
                <Stack gap={2}>
                  {preflight.warnings.map((warning) => (
                    <Text key={warning} size="xs">
                      • {warning}
                    </Text>
                  ))}
                </Stack>
              </Alert>
            )}
            <Group justify="space-between" gap="xs">
              <Group gap="xs">
                {preflight.locked && (
                  <Button
                    size="xs"
                    variant="light"
                    leftSection={<IconLockOpen size={12} />}
                    loading={busy}
                    onClick={() => {
                      operation.mutate(
                        { kind: 'unlock_worktree', payload: { path: removeTarget.path } },
                        { onSuccess: () => void preflightQuery.refetch() },
                      );
                    }}
                  >
                    {t(messages.unlock)}
                  </Button>
                )}
              </Group>
              <Group gap="xs">
                <Button size="xs" variant="default" onClick={() => setRemoveTarget(null)}>
                  {t(messages.cancel)}
                </Button>
                <Button
                  size="xs"
                  color="red"
                  loading={busy}
                  disabled={!preflight.safeToRemove}
                  onClick={() =>
                    operation.mutate({
                      kind: 'remove_worktree',
                      payload: { path: removeTarget.path, force: false },
                    })
                  }
                >
                  {t(messages.removeWorktree)}
                </Button>
              </Group>
            </Group>
          </Stack>
        ) : null}
      </Modal>
    </>
  );
}
