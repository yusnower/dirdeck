import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import type { DirEntry, GitOperation } from '@/lib/types';
import { errorMessage, ipc } from '@/lib/ipc';
import { useI18n } from '@/lib/i18n';
import { useAppStore } from '@/stores/app-store';
import { KindIcon } from '@/components/KindIcon';
import { collapseToTopLevel } from './tree-selection';

const messages = {
  someItemsFailed: {
    en: 'Some items could not be removed',
    'zh-CN': '部分项目无法移除',
  },
  selectedItemsRemoved: {
    en: 'Selected items removed',
    'zh-CN': '已移除选中项目',
  },
  removedFailedDetail: {
    en: '{removed} removed; {failed} failed. {details}',
    'zh-CN': '已移除 {removed} 项；{failed} 项失败。{details}',
  },
  oneItemRemoved: { en: '{count} item removed', 'zh-CN': '已移除 {count} 项' },
  manyItemsRemoved: { en: '{count} items removed', 'zh-CN': '已移除 {count} 项' },
  removeOneTitle: {
    en: 'Remove {count} selected item?',
    'zh-CN': '移除选中的 {count} 项？',
  },
  removeManyTitle: {
    en: 'Remove {count} selected items?',
    'zh-CN': '移除选中的 {count} 项？',
  },
  batchRemoveBefore: {
    en: 'Linked worktrees are removed with',
    'zh-CN': '链接的 worktree 将通过',
  },
  batchRemoveAfter: {
    en: '. Other paths are moved to the system Trash. Directories containing worktrees remove those worktrees first. Only uncommitted changes block removal.',
    'zh-CN':
      ' 移除。其他路径将移入系统废纸篓。包含 worktree 的目录会先移除其中的 worktree。只有未提交的更改会阻止移除。',
  },
  checkingWorktrees: {
    en: 'Checking selected worktrees…',
    'zh-CN': '正在检查选中的 worktree…',
  },
  worktreesUncommittedTitle: {
    en: 'Some selected worktrees have uncommitted changes',
    'zh-CN': '部分选中的 worktree 存在未提交的更改',
  },
  notSafeToRemove: { en: 'not safe to remove', 'zh-CN': '无法安全移除' },
  gitFailed: { en: 'Git failed', 'zh-CN': 'Git 操作失败' },
  showingFirst: {
    en: 'Showing the first 100 of {total} items.',
    'zh-CN': '仅显示前 100 项（共 {total} 项）。',
  },
  irreversibleAfter: {
    en: ' is irreversible and does not use the Trash. Unpushed branches are retained; locked worktrees are unlocked automatically.',
    'zh-CN': ' 不可撤销，也不会移入废纸篓。未推送的分支会保留；已锁定的 worktree 会自动解锁。',
  },
  removingProgress: {
    en: 'Removing {current} of {total}…',
    'zh-CN': '正在移除第 {current} 项（共 {total} 项）…',
  },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },
  removeCount: { en: 'Remove {count}', 'zh-CN': '移除 {count} 项' },
};

export function BatchDeleteDialog({
  nodes,
  onClose,
}: {
  nodes: DirEntry[] | null;
  onClose: () => void;
}) {
  const [running, setRunning] = useState(false);
  const [processed, setProcessed] = useState(0);
  const [remaining, setRemaining] = useState<DirEntry[]>([]);
  const rootPath = useAppStore((state) => state.scan?.root.path);
  const removeDeletedPath = useAppStore((state) => state.removeDeletedPath);
  const scanMetadataInPlace = useAppStore((state) => state.scanMetadataInPlace);
  const queryClient = useQueryClient();
  const { t } = useI18n();

  const initialSelected = useMemo(
    () => (nodes ? collapseToTopLevel(nodes, rootPath) : []),
    [nodes, rootPath],
  );
  useEffect(() => {
    setRemaining(initialSelected);
    setProcessed(0);
  }, [initialSelected]);

  const worktrees = remaining.filter((node) => node.kind === 'worktree');

  const preflights = useQueries({
    queries: worktrees.map((node) => ({
      queryKey: ['worktreePreflight', node.path],
      queryFn: () => ipc.preflightWorktreeRemove(node.path),
      staleTime: 0,
      retry: false,
      refetchOnWindowFocus: false,
    })),
  });
  const checking = preflights.some((query) => query.isLoading);
  const blockers = preflights.flatMap((query, index) => {
    const node = worktrees[index];
    if (!node) return [];
    if (query.isError) return [`${node.name}: ${errorMessage(query.error)}`];
    if (query.data && !query.data.safeToRemove) {
      return [`${node.name}: ${query.data.blockers.join(' · ') || t(messages.notSafeToRemove)}`];
    }
    return [];
  });

  if (!nodes) return null;

  const removeSelected = async () => {
    if (blockers.length > 0 || running) return;
    setRunning(true);
    const queue = remaining;
    const queueWorktrees = queue.filter((node) => node.kind === 'worktree');
    const queueOthers = queue.filter((node) => node.kind !== 'worktree');
    const failures: string[] = [];
    let removed = 0;
    let done = 0;

    const removeFromDialog = (path: string) => {
      setRemaining((current) => current.filter((node) => node.path !== path));
    };

    for (const node of queueWorktrees) {
      const operation: GitOperation = {
        kind: 'remove_worktree',
        payload: { path: node.path, force: false },
      };
      try {
        const result = await ipc.runGitOperation(operation);
        if (result.ok) {
          removeDeletedPath(node.path);
          removeFromDialog(node.path);
          removed += 1;
        } else {
          failures.push(
            `${node.name}: ${result.message || result.stderr || t(messages.gitFailed)}`,
          );
        }
      } catch (error) {
        failures.push(`${node.name}: ${errorMessage(error)}`);
      }
      done += 1;
      setProcessed(done);
    }

    for (const node of queueOthers) {
      try {
        await ipc.trashPath(node.path);
        removeDeletedPath(node.path);
        removeFromDialog(node.path);
        removed += 1;
      } catch (error) {
        failures.push(`${node.name}: ${errorMessage(error)}`);
      }
      done += 1;
      setProcessed(done);
    }

    await scanMetadataInPlace();
    await queryClient.invalidateQueries({ queryKey: ['git'] });
    await queryClient.invalidateQueries({ queryKey: ['repoDetail'] });
    await queryClient.invalidateQueries({ queryKey: ['gitCommit'] });
    await queryClient.invalidateQueries({ queryKey: ['gitDiff'] });
    await queryClient.invalidateQueries({ queryKey: ['preview'] });
    await queryClient.invalidateQueries({ queryKey: ['worktreePreflight'] });
    await queryClient.invalidateQueries({ queryKey: ['operations'] });

    notifications.show({
      title: failures.length ? t(messages.someItemsFailed) : t(messages.selectedItemsRemoved),
      message: failures.length
        ? t(messages.removedFailedDetail, {
            removed,
            failed: failures.length,
            details: failures.slice(0, 3).join(' | '),
          })
        : removed === 1
          ? t(messages.oneItemRemoved, { count: removed })
          : t(messages.manyItemsRemoved, { count: removed }),
      color: failures.length ? 'orange' : 'teal',
      autoClose: failures.length ? 12000 : 4000,
    });

    setRunning(false);
    onClose();
  };

  return (
    <Modal
      opened
      onClose={running ? () => undefined : onClose}
      centered
      size="md"
      title={
        remaining.length === 1
          ? t(messages.removeOneTitle, { count: remaining.length })
          : t(messages.removeManyTitle, { count: remaining.length })
      }
    >
      <Stack gap="sm">
        <Text size="xs" c="dimmed">
          {t(messages.batchRemoveBefore)} <code>git worktree remove</code>
          {t(messages.batchRemoveAfter)}
        </Text>

        {checking && (
          <Group gap="xs">
            <Loader size="xs" />
            <Text size="xs" c="dimmed">
              {t(messages.checkingWorktrees)}
            </Text>
          </Group>
        )}

        {blockers.length > 0 && (
          <Alert
            color="red"
            variant="light"
            title={t(messages.worktreesUncommittedTitle)}
            icon={<IconAlertTriangle size={15} />}
          >
            <Stack gap={2}>
              {blockers.map((blocker) => (
                <Text key={blocker} size="xs">
                  • {blocker}
                </Text>
              ))}
            </Stack>
          </Alert>
        )}

        <div className="dd-multi-list">
          {remaining.slice(0, 100).map((node) => (
            <div className="dd-multi-item" key={node.path}>
              <KindIcon node={node} size={14} />
              <div style={{ minWidth: 0, flex: 1 }}>
                <Group gap={5} wrap="nowrap">
                  <Text size="xs" fw={550} truncate>
                    {node.name}
                  </Text>
                  {node.kind === 'worktree' && (
                    <Badge size="xs" color="violet" variant="light" radius="sm">
                      worktree
                    </Badge>
                  )}
                </Group>
                <Text className="dd-path" title={node.path}>
                  {node.path}
                </Text>
              </div>
            </div>
          ))}
        </div>
        {remaining.length > 100 && (
          <Text size="xs" c="dimmed">
            {t(messages.showingFirst, { total: remaining.length })}
          </Text>
        )}

        <Text size="xs" c="orange.5">
          <code>git worktree remove</code>
          {t(messages.irreversibleAfter)}
        </Text>

        {running && (
          <Text size="xs" c="dimmed">
            {t(messages.removingProgress, {
              current: Math.min(processed + 1, Math.max(initialSelected.length, 1)),
              total: initialSelected.length,
            })}
          </Text>
        )}

        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose} disabled={running}>
            {t(messages.cancel)}
          </Button>
          <Button
            size="xs"
            color="red"
            leftSection={<IconTrash size={12} />}
            loading={running}
            disabled={checking || blockers.length > 0 || remaining.length === 0}
            onClick={() => void removeSelected()}
          >
            {t(messages.removeCount, { count: remaining.length })}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
