import { useEffect, useState } from 'react';
import { Alert, Button, Group, Modal, Stack, Text, TextInput } from '@mantine/core';
import { IconAlertTriangle, IconCopy, IconFolderPlus, IconPencil } from '@tabler/icons-react';
import { useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import type { DirEntry } from '@/lib/types';
import { errorMessage, ipc } from '@/lib/ipc';
import { dirname } from '@/lib/paths';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';
import { useAppStore } from '@/stores/app-store';

export type PathAction = 'create' | 'rename' | 'duplicate';

const TITLES: Record<PathAction, LocalizedMessage> = {
  create: { en: 'New folder', 'zh-CN': '新建文件夹' },
  rename: { en: 'Rename', 'zh-CN': '重命名' },
  duplicate: { en: 'Duplicate / Copy', 'zh-CN': '创建副本' },
};

const ICONS = {
  create: IconFolderPlus,
  rename: IconPencil,
  duplicate: IconCopy,
};

const messages = {
  folderCreated: { en: 'Folder created', 'zh-CN': '文件夹已创建' },
  renamed: { en: 'Renamed', 'zh-CN': '已重命名' },
  copied: { en: 'Copied', 'zh-CN': '已复制' },
  nameRequired: { en: 'A name is required', 'zh-CN': '名称不能为空' },
  gitWarning: {
    en: 'This is a Git working tree. Renaming or copying its directory can break `.git` links; prefer Git worktree commands where possible.',
    'zh-CN':
      '这是一个 Git 工作树。重命名或复制其目录可能破坏 `.git` 链接；请尽可能使用 Git worktree 命令。',
  },
  folderName: { en: 'Folder name', 'zh-CN': '文件夹名称' },
  newName: { en: 'New name', 'zh-CN': '新名称' },
  copyName: { en: 'Copy name', 'zh-CN': '副本名称' },
  copyPlaceholder: {
    en: 'Leave blank to use “name copy”',
    'zh-CN': '留空则命名为“名称 copy”',
  },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },
  create: { en: 'Create', 'zh-CN': '创建' },
  rename: { en: 'Rename', 'zh-CN': '重命名' },
  copy: { en: 'Copy', 'zh-CN': '复制' },
};

export function PathActionDialog({
  mode,
  node,
  onClose,
}: {
  mode: PathAction;
  node: DirEntry;
  onClose: () => void;
}) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const queryClient = useQueryClient();
  const { t } = useI18n();
  const loadDir = useAppStore((state) => state.loadDir);
  const selectPath = useAppStore((state) => state.selectPath);
  const scanMetadataInPlace = useAppStore((state) => state.scanMetadataInPlace);

  const parent =
    mode === 'create'
      ? node.kind === 'directory'
        ? node.path
        : dirname(node.path)
      : dirname(node.path);
  const gitWarning =
    mode !== 'create' &&
    (node.kind === 'repository' ||
      node.kind === 'worktree' ||
      node.kind === 'submodule' ||
      node.kind === 'bare');

  useEffect(() => {
    setError(null);
    setName(mode === 'rename' ? node.name : '');
  }, [mode, node.name]);

  const submit = async () => {
    if (busy) return;
    if (mode !== 'duplicate' && !name.trim()) {
      setError(t(messages.nameRequired));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created =
        mode === 'create'
          ? await ipc.createDirectory(parent, name)
          : mode === 'rename'
            ? await ipc.renamePath(node.path, name)
            : await ipc.duplicatePath(node.path, name);
      const parentPath = dirname(created);
      await loadDir(parentPath, true, true);
      selectPath(created);
      await scanMetadataInPlace();
      await queryClient.invalidateQueries({ queryKey: ['git'] });
      await queryClient.invalidateQueries({ queryKey: ['repoDetail'] });
      await queryClient.invalidateQueries({ queryKey: ['preview'] });
      await queryClient.invalidateQueries({ queryKey: ['operations'] });
      notifications.show({
        title:
          mode === 'create'
            ? t(messages.folderCreated)
            : mode === 'rename'
              ? t(messages.renamed)
              : t(messages.copied),
        message: created,
        color: 'teal',
        autoClose: 3500,
      });
      onClose();
    } catch (submitError) {
      setError(errorMessage(submitError));
    } finally {
      setBusy(false);
    }
  };

  const Icon = ICONS[mode];

  return (
    <Modal
      opened
      onClose={busy ? () => undefined : onClose}
      centered
      size="sm"
      title={t(TITLES[mode])}
    >
      <Stack gap="sm">
        <Text
          size="11px"
          ff="monospace"
          c="dimmed"
          title={parent}
          style={{ wordBreak: 'break-all' }}
        >
          {parent}
        </Text>
        {gitWarning && (
          <Alert color="yellow" variant="light" icon={<IconAlertTriangle size={15} />}>
            <Text size="xs">{t(messages.gitWarning)}</Text>
          </Alert>
        )}
        <TextInput
          label={
            mode === 'create'
              ? t(messages.folderName)
              : mode === 'rename'
                ? t(messages.newName)
                : t(messages.copyName)
          }
          placeholder={mode === 'duplicate' ? t(messages.copyPlaceholder) : ''}
          value={name}
          autoFocus
          data-autofocus
          disabled={busy}
          onChange={(event) => setName(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter') void submit();
            if (event.key === 'Escape') onClose();
          }}
        />
        {error && (
          <Alert color="red" variant="light">
            <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {error}
            </Text>
          </Alert>
        )}
        <Group justify="flex-end" gap="xs">
          <Button size="xs" variant="default" onClick={onClose} disabled={busy}>
            {t(messages.cancel)}
          </Button>
          <Button
            size="xs"
            leftSection={<Icon size={12} />}
            loading={busy}
            onClick={() => void submit()}
          >
            {mode === 'create'
              ? t(messages.create)
              : mode === 'rename'
                ? t(messages.rename)
                : t(messages.copy)}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
