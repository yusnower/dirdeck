import { useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Loader,
  Modal,
  ScrollArea,
  Stack,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  IconAlertCircle,
  IconArchive,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { errorMessage, ipc } from '@/lib/ipc';
import { useI18n } from '@/lib/i18n';
import { formatRelative } from '@/lib/format';
import { useGitOperation } from './useGitOperation';

const messages = {
  headerStashes: { en: 'Stashes', 'zh-CN': '贮藏' },
  tooltipRefreshStashes: { en: 'Refresh stashes', 'zh-CN': '刷新贮藏' },
  ariaRefreshStashes: { en: 'Refresh stashes', 'zh-CN': '刷新贮藏' },
  tooltipStashChanges: { en: 'Stash changes', 'zh-CN': '贮藏更改' },
  ariaStashChanges: { en: 'Stash changes', 'zh-CN': '贮藏更改' },
  errorLoadStashes: { en: 'Could not load stashes', 'zh-CN': '无法加载贮藏' },
  emptyNoStashes: { en: 'No stashes', 'zh-CN': '没有贮藏' },
  buttonStashCurrent: { en: 'Stash current changes', 'zh-CN': '贮藏当前更改' },
  buttonApply: { en: 'Apply', 'zh-CN': '应用' },
  buttonPop: { en: 'Pop', 'zh-CN': '弹出' },
  tooltipDropStash: { en: 'Drop stash', 'zh-CN': '丢弃贮藏' },
  ariaDropStash: { en: 'Drop stash', 'zh-CN': '丢弃贮藏' },
  titleDropStash: { en: 'Drop stash?', 'zh-CN': '丢弃贮藏？' },
  dropLead: { en: 'Drop', 'zh-CN': '丢弃' },
  dropTrail: { en: '? This cannot be undone.', 'zh-CN': '？此操作无法撤销。' },
  confirmDrop: { en: 'Drop', 'zh-CN': '丢弃' },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },
  modalStashChanges: { en: 'Stash changes', 'zh-CN': '贮藏更改' },
  labelMessage: { en: 'Message (optional)', 'zh-CN': '信息（可选）' },
  placeholderWip: { en: 'WIP: describe the work', 'zh-CN': '进行中：描述本次工作' },
  includeUntracked: { en: 'Include untracked files', 'zh-CN': '包含未跟踪文件' },
  buttonStash: { en: 'Stash', 'zh-CN': '贮藏' },
};

export function StashTab({ repo }: { repo: string }) {
  const { t } = useI18n();
  const [pushModal, setPushModal] = useState(false);
  const [message, setMessage] = useState('');
  const [includeUntracked, setIncludeUntracked] = useState(true);

  const stashQuery = useQuery({
    queryKey: ['git', repo, 'stashes'],
    queryFn: () => ipc.getGitStashes(repo),
    staleTime: 3000,
    refetchOnWindowFocus: false,
  });

  const operation = useGitOperation({
    onSuccess: (result) => {
      if (result.ok && result.kind === 'stash_push') {
        setPushModal(false);
        setMessage('');
      }
    },
  });

  const busy = operation.isPending;
  const stashes = stashQuery.data ?? [];

  const push = () => {
    operation.mutate({
      kind: 'stash_push',
      payload: { repo, message: message.trim() || null, includeUntracked },
    });
  };

  const drop = (index: number, name: string) => {
    modals.openConfirmModal({
      title: t(messages.titleDropStash),
      centered: true,
      children: (
        <Text size="sm">
          {t(messages.dropLead)} <strong>{name}</strong>
          {t(messages.dropTrail)}
        </Text>
      ),
      labels: { confirm: t(messages.confirmDrop), cancel: t(messages.cancel) },
      confirmProps: { color: 'red' },
      onConfirm: () => operation.mutate({ kind: 'stash_drop', payload: { repo, index } }),
    });
  };

  return (
    <div className="dd-refs">
      <div className="dd-refs-toolbar">
        <Group gap={6} wrap="nowrap">
          <Text size="10.5px" fw={650} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.5 }}>
            {t(messages.headerStashes)}
          </Text>
          <span className="dd-scan-badge">{stashes.length}</span>
        </Group>
        <Group gap={2} wrap="nowrap">
          <Tooltip label={t(messages.tooltipRefreshStashes)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.ariaRefreshStashes)}
              onClick={() => void stashQuery.refetch()}
            >
              <IconRefresh size={13} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.tooltipStashChanges)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.ariaStashChanges)}
              onClick={() => setPushModal(true)}
            >
              <IconPlus size={13} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      {stashQuery.isLoading ? (
        <div className="dd-git-empty">
          <Loader size="sm" color="indigo" />
        </div>
      ) : stashQuery.isError ? (
        <Box p="sm">
          <Alert
            color="red"
            variant="light"
            title={t(messages.errorLoadStashes)}
            icon={<IconAlertCircle size={15} />}
          >
            <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {errorMessage(stashQuery.error)}
            </Text>
          </Alert>
        </Box>
      ) : stashes.length === 0 ? (
        <div className="dd-git-empty">
          <IconArchive size={22} color="var(--mantine-color-dimmed)" />
          <Text size="xs" c="dimmed">
            {t(messages.emptyNoStashes)}
          </Text>
          <Button size="compact-xs" variant="light" onClick={() => setPushModal(true)}>
            {t(messages.buttonStashCurrent)}
          </Button>
        </div>
      ) : (
        <ScrollArea className="dd-refs-scroll" type="auto">
          <Stack gap={2} p={6}>
            {stashes.map((stash) => (
              <div className="dd-stash-row" key={stash.name}>
                <Badge
                  size="xs"
                  variant="light"
                  color="violet"
                  radius="sm"
                  styles={{
                    label: {
                      textTransform: 'none',
                      fontSize: 9,
                      fontFamily: 'var(--mantine-font-family-monospace)',
                    },
                  }}
                >
                  {stash.name}
                </Badge>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Text size="11px" truncate title={stash.message}>
                    {stash.message}
                  </Text>
                  <Group gap={6} wrap="nowrap">
                    {stash.branch && (
                      <Text size="9px" c="dimmed">
                        {stash.branch}
                      </Text>
                    )}
                    <Text size="9px" c="dimmed">
                      {formatRelative(stash.timestamp)}
                    </Text>
                  </Group>
                </div>
                <Group gap={2} wrap="nowrap" className="dd-row-actions">
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    disabled={busy}
                    onClick={() =>
                      operation.mutate({
                        kind: 'stash_apply',
                        payload: { repo, index: stash.index, pop: false },
                      })
                    }
                  >
                    {t(messages.buttonApply)}
                  </Button>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    disabled={busy}
                    onClick={() =>
                      operation.mutate({
                        kind: 'stash_apply',
                        payload: { repo, index: stash.index, pop: true },
                      })
                    }
                  >
                    {t(messages.buttonPop)}
                  </Button>
                  <Tooltip label={t(messages.tooltipDropStash)}>
                    <ActionIcon
                      size={20}
                      color="red"
                      aria-label={t(messages.ariaDropStash)}
                      disabled={busy}
                      onClick={() => drop(stash.index, stash.name)}
                    >
                      <IconTrash size={11} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              </div>
            ))}
          </Stack>
        </ScrollArea>
      )}

      <Modal
        opened={pushModal}
        onClose={() => setPushModal(false)}
        title={t(messages.modalStashChanges)}
        centered
        size="sm"
      >
        <Stack gap="sm">
          <TextInput
            label={t(messages.labelMessage)}
            size="xs"
            value={message}
            onChange={(event) => setMessage(event.currentTarget.value)}
            placeholder={t(messages.placeholderWip)}
            data-autofocus
          />
          <Checkbox
            size="xs"
            label={t(messages.includeUntracked)}
            checked={includeUntracked}
            onChange={(event) => setIncludeUntracked(event.currentTarget.checked)}
          />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setPushModal(false)}>
              {t(messages.cancel)}
            </Button>
            <Button size="xs" onClick={push} loading={busy}>
              {t(messages.buttonStash)}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  );
}
