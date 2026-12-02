import { useEffect, useMemo, useState } from 'react';
import { Alert, Badge, Button, Checkbox, Group, Modal, Stack, Text } from '@mantine/core';
import { IconAlertTriangle, IconTrash } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import type { DirEntry } from '@/lib/types';
import { errorMessage, ipc } from '@/lib/ipc';
import { useI18n } from '@/lib/i18n';
import { useAppStore } from '@/stores/app-store';
import { KindIcon } from '@/components/KindIcon';
import { collapseToTopLevel } from './tree-selection';

const messages = {
  partialFailure: 'forceDeleteDialog.partialFailure',
  permanentlyDeleted: 'forceDeleteDialog.permanentlyDeleted',
  deletedFailedDetail: 'forceDeleteDialog.deletedFailedDetail',
  oneItemDeleted: 'forceDeleteDialog.oneItemDeleted',
  manyItemsDeleted: 'forceDeleteDialog.manyItemsDeleted',
  forceDeleteOneTitle: 'forceDeleteDialog.forceDeleteOneTitle',
  forceDeleteManyTitle: 'forceDeleteDialog.forceDeleteManyTitle',
  permanentDeletion: 'forceDeleteDialog.permanentDeletion',
  bypassWarning: 'forceDeleteDialog.bypassWarning',
  finderEquivalent: 'forceDeleteDialog.finderEquivalent',
  showingFirst: 'forceDeleteDialog.showingFirst',
  acknowledge: 'forceDeleteDialog.acknowledge',
  deletingProgress: 'forceDeleteDialog.deletingProgress',
  cancel: 'forceDeleteDialog.cancel',
  permanentlyDeleteCount: 'forceDeleteDialog.permanentlyDeleteCount',
} as const;

export function ForceDeleteDialog({
  nodes,
  onClose,
}: {
  nodes: DirEntry[] | null;
  onClose: () => void;
}) {
  const [acknowledged, setAcknowledged] = useState(false);
  const [running, setRunning] = useState(false);
  const [remaining, setRemaining] = useState<DirEntry[]>([]);
  const [processed, setProcessed] = useState(0);
  const rootPath = useAppStore((state) => state.scan?.root.path);
  const removeDeletedPath = useAppStore((state) => state.removeDeletedPath);
  const scanMetadataInPlace = useAppStore((state) => state.scanMetadataInPlace);
  const queryClient = useQueryClient();
  const { t } = useI18n();

  const initial = useMemo(
    () => (nodes ? collapseToTopLevel(nodes, rootPath) : []),
    [nodes, rootPath],
  );
  useEffect(() => {
    setRemaining(initial);
    setProcessed(0);
    setAcknowledged(false);
  }, [initial]);

  if (!nodes) return null;

  const forceDelete = async () => {
    if (!acknowledged || running) return;
    setRunning(true);
    const failures: string[] = [];
    let removed = 0;
    let done = 0;
    for (const node of remaining) {
      try {
        await ipc.forceDeletePath(node.path);
        removeDeletedPath(node.path);
        removed += 1;
        setRemaining((current) => current.filter((candidate) => candidate.path !== node.path));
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
      title: failures.length ? t(messages.partialFailure) : t(messages.permanentlyDeleted),
      message: failures.length
        ? t(messages.deletedFailedDetail, {
            removed,
            failed: failures.length,
            details: failures.slice(0, 3).join(' | '),
          })
        : removed === 1
          ? t(messages.oneItemDeleted, { count: removed })
          : t(messages.manyItemsDeleted, { count: removed }),
      color: failures.length ? 'orange' : 'red',
      autoClose: failures.length ? 12000 : 5000,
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
          ? t(messages.forceDeleteOneTitle, { count: remaining.length })
          : t(messages.forceDeleteManyTitle, { count: remaining.length })
      }
    >
      <Stack gap="sm">
        <Alert
          color="red"
          variant="light"
          title={t(messages.permanentDeletion)}
          icon={<IconAlertTriangle size={16} />}
        >
          <Text size="xs">{t(messages.bypassWarning)}</Text>
        </Alert>
        <Text size="xs" c="dimmed">
          {t(messages.finderEquivalent)}
        </Text>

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

        <Checkbox
          size="xs"
          checked={acknowledged}
          disabled={running}
          onChange={(event) => setAcknowledged(event.currentTarget.checked)}
          label={t(messages.acknowledge)}
          styles={{ label: { fontSize: 11 } }}
        />

        {running && (
          <Text size="xs" c="dimmed">
            {t(messages.deletingProgress, {
              current: Math.min(processed + 1, Math.max(initial.length, 1)),
              total: initial.length,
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
            disabled={!acknowledged || remaining.length === 0}
            onClick={() => void forceDelete()}
          >
            {t(messages.permanentlyDeleteCount, { count: remaining.length })}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
