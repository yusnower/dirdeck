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
  partialFailure: { en: 'Force delete partially failed', 'zh-CN': '强制删除部分失败' },
  permanentlyDeleted: { en: 'Permanently deleted', 'zh-CN': '已永久删除' },
  deletedFailedDetail: {
    en: '{removed} deleted; {failed} failed. {details}',
    'zh-CN': '已删除 {removed} 项；{failed} 项失败。{details}',
  },
  oneItemDeleted: {
    en: '{count} item permanently deleted',
    'zh-CN': '已永久删除 {count} 项',
  },
  manyItemsDeleted: {
    en: '{count} items permanently deleted',
    'zh-CN': '已永久删除 {count} 项',
  },
  forceDeleteOneTitle: { en: 'Force delete {count} item?', 'zh-CN': '强制删除 {count} 项？' },
  forceDeleteManyTitle: { en: 'Force delete {count} items?', 'zh-CN': '强制删除 {count} 项？' },
  permanentDeletion: { en: 'Permanent deletion', 'zh-CN': '永久删除' },
  bypassWarning: {
    en: 'This bypasses Git safety checks and the system Trash. Uncommitted changes, unpushed commits, worktrees and nested repositories will be removed permanently.',
    'zh-CN':
      '此操作会绕过 Git 安全检查并跳过系统废纸篓。未提交的更改、未推送的提交、worktree 和嵌套仓库都将被永久删除。',
  },
  finderEquivalent: {
    en: 'Equivalent to deleting the selected paths directly in Finder, but without Trash recovery.',
    'zh-CN': '等同于在访达中直接删除所选路径，且无法通过废纸篓恢复。',
  },
  showingFirst: {
    en: 'Showing the first 100 of {total} items.',
    'zh-CN': '仅显示前 100 项（共 {total} 项）。',
  },
  acknowledge: {
    en: 'I understand this cannot be undone',
    'zh-CN': '我明白此操作无法撤销',
  },
  deletingProgress: {
    en: 'Deleting {current} of {total}…',
    'zh-CN': '正在删除第 {current} 项（共 {total} 项）…',
  },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },
  permanentlyDeleteCount: {
    en: 'Permanently delete {count}',
    'zh-CN': '永久删除 {count} 项',
  },
};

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
