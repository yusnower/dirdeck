import { Alert, Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import type { DirEntry } from '@/lib/types';
import { errorMessage, ipc } from '@/lib/ipc';
import { useI18n } from '@/lib/i18n';
import { useAppStore } from '@/stores/app-store';
import { useGitOperation } from '@/features/git/useGitOperation';

const messages = {
  movedToTrash: { en: 'Moved to Trash', 'zh-CN': '已移入废纸篓' },
  couldNotMoveToTrash: { en: 'Could not move to Trash', 'zh-CN': '无法移入废纸篓' },
  removeWorktreeTitle: { en: 'Remove worktree?', 'zh-CN': '移除 worktree？' },
  moveToTrashTitle: { en: 'Move to Trash?', 'zh-CN': '移入废纸篓？' },
  checkingWork: {
    en: 'Checking for uncommitted and unpushed work…',
    'zh-CN': '正在检查未提交和未推送的更改…',
  },
  couldNotInspect: { en: 'Could not inspect worktree', 'zh-CN': '无法检查 worktree' },
  notSafeTitle: { en: 'Not safe to remove', 'zh-CN': '无法安全移除' },
  safeTitle: { en: 'Safe to remove', 'zh-CN': '可以安全移除' },
  safeBodyBefore: {
    en: 'The worktree has no uncommitted changes. It will be removed with',
    'zh-CN': '该 worktree 没有未提交的更改。它将通过',
  },
  safeBodyAfter: {
    en: '; the working tree and its administrative metadata are removed together. This is not a Trash operation.',
    'zh-CN': ' 移除；工作树及其管理元数据会被一并移除。此操作不会移入废纸篓。',
  },
  unlock: { en: 'Unlock', 'zh-CN': '解锁' },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },
  removeWorktree: { en: 'Remove worktree', 'zh-CN': '移除 worktree' },
  moveToTrashPromptBefore: { en: 'Move', 'zh-CN': '将' },
  moveToTrashPromptAfter: { en: 'to the system Trash?', 'zh-CN': '移入系统废纸篓？' },
  bareRepository: {
    en: 'This is a bare Git repository. Its metadata and refs will move to Trash.',
    'zh-CN': '这是一个裸 Git 仓库。其元数据和引用将移入废纸篓。',
  },
  submoduleTree: {
    en: 'This is a submodule working tree. The parent repository will see it as deleted.',
    'zh-CN': '这是一个子模块工作树。父仓库将视其为已删除。',
  },
  gitWorkingTree: {
    en: 'This is a Git working tree. Its files and .git metadata will move to Trash.',
    'zh-CN': '这是一个 Git 工作树。其文件和 .git 元数据将移入废纸篓。',
  },
  mainWorktreeOne: {
    en: 'This main worktree has {count} linked worktree. Removing it will break their shared Git metadata.',
    'zh-CN': '该主 worktree 链接了 {count} 个 worktree。移除它将破坏它们共享的 Git 元数据。',
  },
  mainWorktreeMany: {
    en: 'This main worktree has {count} linked worktrees. Removing it will break their shared Git metadata.',
    'zh-CN': '该主 worktree 链接了 {count} 个 worktree。移除它将破坏它们共享的 Git 元数据。',
  },
  repositoryCount: { en: '{count} repository', 'zh-CN': '{count} 个仓库' },
  repositoriesCount: { en: '{count} repositories', 'zh-CN': '{count} 个仓库' },
  linkedWorktreeCount: { en: '{count} linked worktree', 'zh-CN': '{count} 个链接的 worktree' },
  linkedWorktreesCount: {
    en: '{count} linked worktrees',
    'zh-CN': '{count} 个链接的 worktree',
  },
  folderContains: {
    en: 'This folder contains {repos} and {worktrees} below it.',
    'zh-CN': '该文件夹下包含 {repos} 和 {worktrees}。',
  },
  nestedWorktreesBefore: {
    en: 'Linked worktrees below this folder will first be removed with',
    'zh-CN': '该文件夹下链接的 worktree 将先通过',
  },
  nestedWorktreesAfter: {
    en: ', then the remaining folder is moved to Trash. Worktrees with uncommitted changes will block the operation.',
    'zh-CN': ' 移除，然后剩余文件夹会移入废纸篓。存在未提交更改的 worktree 会阻止此操作。',
  },
  symlinkOnly: {
    en: 'Only the symlink will be moved to Trash, not its target.',
    'zh-CN': '只有符号链接本身会被移入废纸篓，不会移动其目标。',
  },
  trashFooter: {
    en: 'The folder is moved to the system Trash and can be restored. Registered roots cannot be deleted this way.',
    'zh-CN': '文件夹会移入系统废纸篓，可以恢复。注册的根目录无法通过此方式删除。',
  },
  moveToTrash: { en: 'Move to Trash', 'zh-CN': '移入废纸篓' },
};

export function DeleteEntryDialog({
  node,
  onClose,
}: {
  node: DirEntry | null;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const isWorktree = node?.kind === 'worktree';
  const { t } = useI18n();

  const removeDeletedPath = useAppStore((state) => state.removeDeletedPath);
  const scanMetadataInPlace = useAppStore((state) => state.scanMetadataInPlace);

  const operation = useGitOperation({
    inPlaceFor: ['remove_worktree', 'unlock_worktree'],
    onSuccess: (result) => {
      if (result.ok && result.kind === 'remove_worktree') {
        removeDeletedPath(result.target ?? node?.path ?? '');
        onClose();
      }
    },
  });

  const preflight = useQuery({
    queryKey: ['worktreePreflight', node?.path],
    queryFn: () => ipc.preflightWorktreeRemove(node!.path),
    enabled: Boolean(node && isWorktree),
    staleTime: 0,
    refetchOnWindowFocus: false,
  });

  const trash = useMutation({
    mutationFn: (path: string) => ipc.trashPath(path),
    onSuccess: async () => {
      if (!node) return;
      notifications.show({
        title: t(messages.movedToTrash),
        message: node.path,
        color: 'teal',
      });
      removeDeletedPath(node.path);
      onClose();
      await scanMetadataInPlace();
      await queryClient.invalidateQueries({ queryKey: ['git'] });
      await queryClient.invalidateQueries({ queryKey: ['repoDetail'] });
      await queryClient.invalidateQueries({ queryKey: ['gitCommit'] });
      await queryClient.invalidateQueries({ queryKey: ['gitDiff'] });
      await queryClient.invalidateQueries({ queryKey: ['operations'] });
    },
    onError: (error) => {
      notifications.show({
        title: t(messages.couldNotMoveToTrash),
        message: errorMessage(error),
        color: 'red',
        autoClose: 9000,
      });
    },
  });

  if (!node) return null;

  const isRepository =
    node.kind === 'repository' || node.kind === 'bare' || node.kind === 'submodule';
  const containsWorktrees = node.kind !== 'worktree' && node.worktreeCount > 0;
  const hasChildren = node.repoCount > 0 || node.worktreeCount > 0;
  const busy = operation.isPending || trash.isPending || preflight.isFetching;

  const reposPhrase =
    node.repoCount === 1
      ? t(messages.repositoryCount, { count: node.repoCount })
      : t(messages.repositoriesCount, { count: node.repoCount });
  const worktreesPhrase =
    node.worktreeCount === 1
      ? t(messages.linkedWorktreeCount, { count: node.worktreeCount })
      : t(messages.linkedWorktreesCount, { count: node.worktreeCount });

  return (
    <Modal
      opened={Boolean(node)}
      onClose={onClose}
      centered
      size="md"
      title={isWorktree ? t(messages.removeWorktreeTitle) : t(messages.moveToTrashTitle)}
    >
      {isWorktree ? (
        preflight.isLoading ? (
          <Group gap="sm">
            <Loader size="sm" />
            <Text size="xs" c="dimmed">
              {t(messages.checkingWork)}
            </Text>
          </Group>
        ) : preflight.isError ? (
          <Alert
            color="red"
            variant="light"
            title={t(messages.couldNotInspect)}
            icon={<IconAlertTriangle size={15} />}
          >
            <Text size="xs">{errorMessage(preflight.error)}</Text>
          </Alert>
        ) : preflight.data ? (
          <Stack gap="sm">
            <Text size="11px" ff="monospace" c="dimmed">
              {node.path}
            </Text>
            {preflight.data.blockers.length > 0 ? (
              <Alert
                color="red"
                variant="light"
                title={t(messages.notSafeTitle)}
                icon={<IconAlertTriangle size={15} />}
              >
                <Stack gap={3}>
                  {preflight.data.blockers.map((blocker) => (
                    <Text key={blocker} size="xs">
                      • {blocker}
                    </Text>
                  ))}
                </Stack>
              </Alert>
            ) : (
              <Alert color="teal" variant="light" title={t(messages.safeTitle)}>
                <Text size="xs">
                  {t(messages.safeBodyBefore)}
                  <code> git worktree remove </code>
                  {t(messages.safeBodyAfter)}
                </Text>
              </Alert>
            )}
            {preflight.data.warnings.length > 0 && (
              <Alert color="yellow" variant="light">
                <Stack gap={2}>
                  {preflight.data.warnings.map((warning) => (
                    <Text key={warning} size="xs">
                      • {warning}
                    </Text>
                  ))}
                </Stack>
              </Alert>
            )}
            <Group justify="space-between" gap="xs">
              <Group gap="xs">
                {preflight.data.locked && (
                  <Button
                    size="xs"
                    variant="light"
                    loading={busy}
                    onClick={() =>
                      operation.mutate(
                        { kind: 'unlock_worktree', payload: { path: node.path } },
                        { onSuccess: () => void preflight.refetch() },
                      )
                    }
                  >
                    {t(messages.unlock)}
                  </Button>
                )}
              </Group>
              <Group gap="xs">
                <Button size="xs" variant="default" onClick={onClose}>
                  {t(messages.cancel)}
                </Button>
                <Button
                  size="xs"
                  color="red"
                  leftSection={<IconTrash size={12} />}
                  loading={busy}
                  disabled={!preflight.data.safeToRemove}
                  onClick={() =>
                    operation.mutate({
                      kind: 'remove_worktree',
                      payload: { path: node.path, force: false },
                    })
                  }
                >
                  {t(messages.removeWorktree)}
                </Button>
              </Group>
            </Group>
          </Stack>
        ) : null
      ) : (
        <Stack gap="sm">
          <Text size="sm">
            {t(messages.moveToTrashPromptBefore)} <strong>{node.name}</strong>{' '}
            {t(messages.moveToTrashPromptAfter)}
          </Text>
          <Text size="11px" ff="monospace" c="dimmed" style={{ wordBreak: 'break-all' }}>
            {node.path}
          </Text>

          {isRepository && (
            <Alert color="orange" variant="light" icon={<IconAlertTriangle size={15} />}>
              <Text size="xs">
                {node.kind === 'bare'
                  ? t(messages.bareRepository)
                  : node.kind === 'submodule'
                    ? t(messages.submoduleTree)
                    : t(messages.gitWorkingTree)}
              </Text>
            </Alert>
          )}

          {node.kind === 'repository' && (node.git?.worktreeCount ?? 0) > 0 && (
            <Alert color="red" variant="light" icon={<IconAlertTriangle size={15} />}>
              <Text size="xs">
                {(node.git?.worktreeCount ?? 0) === 1
                  ? t(messages.mainWorktreeOne, { count: node.git?.worktreeCount ?? 0 })
                  : t(messages.mainWorktreeMany, { count: node.git?.worktreeCount ?? 0 })}
              </Text>
            </Alert>
          )}

          {hasChildren && (
            <Alert
              color={containsWorktrees ? 'orange' : 'yellow'}
              variant="light"
              icon={<IconAlertTriangle size={15} />}
            >
              <Text size="xs">
                {t(messages.folderContains, {
                  repos: reposPhrase,
                  worktrees: worktreesPhrase,
                })}
              </Text>
              {containsWorktrees && (
                <Text size="xs" mt={4}>
                  {t(messages.nestedWorktreesBefore)} <code>git worktree remove</code>
                  {t(messages.nestedWorktreesAfter)}
                </Text>
              )}
            </Alert>
          )}

          {node.isSymlink && (
            <Alert color="gray" variant="light">
              <Text size="xs">{t(messages.symlinkOnly)}</Text>
            </Alert>
          )}

          <Text size="xs" c="dimmed">
            {t(messages.trashFooter)}
          </Text>

          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={onClose}>
              {t(messages.cancel)}
            </Button>
            <Button
              size="xs"
              color="red"
              leftSection={<IconTrash size={12} />}
              loading={trash.isPending}
              onClick={() => trash.mutate(node.path)}
            >
              {t(messages.moveToTrash)}
            </Button>
          </Group>
        </Stack>
      )}
    </Modal>
  );
}
