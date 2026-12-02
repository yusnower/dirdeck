import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Group, Loader, Modal, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { useQueries, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import type { DirEntry, GitOperation } from '@/lib/types';
import { errorMessage, ipc } from '@/lib/ipc';
import { Trans, useI18n } from '@/lib/i18n';
import { useAppStore } from '@/stores/app-store';
import { KindIcon } from '@/components/KindIcon';
import { collapseToTopLevel } from './tree-selection';
import { worktreeNoticeText } from '@/features/worktrees/notices';

const messages = {
  someItemsFailed: 'batchDeleteDialog.someItemsFailed',
  selectedItemsRemoved: 'batchDeleteDialog.selectedItemsRemoved',
  removedFailedDetail: 'batchDeleteDialog.removedFailedDetail',
  oneItemRemoved: 'batchDeleteDialog.oneItemRemoved',
  manyItemsRemoved: 'batchDeleteDialog.manyItemsRemoved',
  removeOneTitle: 'batchDeleteDialog.removeOneTitle',
  removeManyTitle: 'batchDeleteDialog.removeManyTitle',
  batchRemove: 'batchDeleteDialog.batchRemove',
  checkingWorktrees: 'batchDeleteDialog.checkingWorktrees',
  worktreesUncommittedTitle: 'batchDeleteDialog.worktreesUncommittedTitle',
  notSafeToRemove: 'batchDeleteDialog.notSafeToRemove',
  gitFailed: 'batchDeleteDialog.gitFailed',
  showingFirst: 'batchDeleteDialog.showingFirst',
  irreversible: 'batchDeleteDialog.irreversible',
  removingProgress: 'batchDeleteDialog.removingProgress',
  cancel: 'batchDeleteDialog.cancel',
  removeCount: 'batchDeleteDialog.removeCount',
} as const;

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
      return [
        `${node.name}: ${query.data.blockers.map((notice) => worktreeNoticeText(notice, t)).join(' · ') || t(messages.notSafeToRemove)}`,
      ];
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
      closeButtonProps={{ 'aria-label': t('common.close') }}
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
          <Trans id={messages.batchRemove} values={{ command: <code>git worktree remove</code> }} />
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
                      {t('batchDeleteDialog.worktree')}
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
          <Trans
            id={messages.irreversible}
            values={{ command: <code>git worktree remove</code> }}
          />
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
