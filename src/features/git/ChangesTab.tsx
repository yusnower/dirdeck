import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Loader,
  Text,
  Textarea,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  IconAlertCircle,
  IconArrowBackUp,
  IconCheck,
  IconGitCommit,
  IconMinus,
  IconPlus,
  IconRefresh,
  IconTrash,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useVirtualizer } from '@tanstack/react-virtual';
import { errorMessage, ipc } from '@/lib/ipc';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';
import type { ChangedFile, ChangesSummary, GitOperation } from '@/lib/types';
import { basename, dirname } from '@/lib/paths';
import { GitDiff } from './GitDiff';
import { useGitOperation } from './useGitOperation';

type Group = 'conflicts' | 'staged' | 'unstaged' | 'untracked';

type ChangeListItem =
  | { type: 'group'; group: Group; count: number }
  | { type: 'file'; group: Group; file: ChangedFile };

interface Selection {
  group: Group;
  file: ChangedFile;
}

const messages = {
  groupConflicts: { en: 'Conflicts', 'zh-CN': '冲突' },
  groupStaged: { en: 'Staged', 'zh-CN': '已暂存' },
  groupChanges: { en: 'Changes', 'zh-CN': '更改' },
  groupUntracked: { en: 'Untracked', 'zh-CN': '未跟踪' },
  tooltipUnstage: { en: 'Unstage', 'zh-CN': '取消暂存' },
  ariaUnstageFile: { en: 'Unstage file', 'zh-CN': '取消暂存文件' },
  tooltipStage: { en: 'Stage', 'zh-CN': '暂存' },
  tooltipMarkResolved: { en: 'Mark resolved (stage)', 'zh-CN': '标记为已解决（暂存）' },
  ariaStageFile: { en: 'Stage file', 'zh-CN': '暂存文件' },
  tooltipDeleteUntracked: { en: 'Delete untracked file', 'zh-CN': '删除未跟踪文件' },
  tooltipDiscardChanges: { en: 'Discard changes', 'zh-CN': '放弃更改' },
  ariaDiscardFile: { en: 'Discard file changes', 'zh-CN': '放弃文件更改' },
  titleDeleteUntracked: { en: 'Delete untracked file?', 'zh-CN': '删除未跟踪文件？' },
  titleDiscardChanges: { en: 'Discard changes?', 'zh-CN': '放弃更改？' },
  bodyDeleteUntracked: {
    en: 'The untracked file will be moved to the system Trash.',
    'zh-CN': '该未跟踪文件将被移动到系统废纸篓。',
  },
  bodyDiscardChanges: {
    en: 'Working tree changes for this file will be restored from the index or HEAD.',
    'zh-CN': '该文件的工作区更改将从索引或 HEAD 还原。',
  },
  confirmMoveToTrash: { en: 'Move to Trash', 'zh-CN': '移到废纸篓' },
  confirmDiscard: { en: 'Discard', 'zh-CN': '放弃' },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },
  loadingReading: { en: 'Reading working tree…', 'zh-CN': '正在读取工作区…' },
  errorReadChanges: { en: 'Could not read changes', 'zh-CN': '无法读取更改' },
  retry: { en: 'Retry', 'zh-CN': '重试' },
  headerChanges: { en: 'Changes', 'zh-CN': '更改' },
  tooltipRefresh: { en: 'Refresh', 'zh-CN': '刷新' },
  ariaRefreshChanges: { en: 'Refresh changes', 'zh-CN': '刷新更改' },
  tooltipStageAll: { en: 'Stage all', 'zh-CN': '全部暂存' },
  ariaStageAll: { en: 'Stage all changes', 'zh-CN': '全部暂存更改' },
  tooltipUnstageAll: { en: 'Unstage all', 'zh-CN': '全部取消暂存' },
  ariaUnstageAll: { en: 'Unstage all changes', 'zh-CN': '全部取消暂存更改' },
  emptyWorkingTreeClean: { en: 'Working tree clean', 'zh-CN': '工作区干净' },
  placeholderCommitMessage: { en: 'Commit message', 'zh-CN': '提交信息' },
  placeholderAmendMessage: { en: 'Amend message (optional)', 'zh-CN': '修改提交信息（可选）' },
  labelAmend: { en: 'Amend', 'zh-CN': '修改' },
  stagedCount: { en: '{count} staged', 'zh-CN': '已暂存 {count} 项' },
  buttonCommit: { en: 'Commit', 'zh-CN': '提交' },
  buttonAmend: { en: 'Amend', 'zh-CN': '修改' },
  errorLoadDiff: { en: 'Could not load diff', 'zh-CN': '无法加载差异' },
  emptyNoDiff: { en: 'No diff for this file', 'zh-CN': '此文件没有差异' },
  emptySelectFile: { en: 'Select a changed file', 'zh-CN': '选择一个已更改的文件' },
};

const GROUP_LABELS: Record<Group, LocalizedMessage> = {
  conflicts: messages.groupConflicts,
  staged: messages.groupStaged,
  unstaged: messages.groupChanges,
  untracked: messages.groupUntracked,
};

function statusOf(selection: Selection): string {
  const { group, file } = selection;
  if (group === 'staged') return file.indexStatus;
  if (group === 'untracked') return '?';
  if (group === 'conflicts') return 'U';
  return file.worktreeStatus;
}

function statusColor(status: string): string {
  if (status === 'A' || status === '?') return 'teal';
  if (status === 'D') return 'red';
  if (status === 'R' || status === 'C') return 'violet';
  if (status === 'U') return 'orange';
  return 'blue';
}

/** Display order of the change groups. Fixed, so it lives at module level. */
const GROUPS: Group[] = ['conflicts', 'staged', 'unstaged', 'untracked'];

function groupFiles(summary: ChangesSummary | undefined, group: Group): ChangedFile[] {
  if (!summary) return [];
  switch (group) {
    case 'conflicts':
      return summary.files.filter((file) => file.conflicted);
    case 'staged':
      return summary.files.filter((file) => file.staged);
    case 'unstaged':
      return summary.files.filter((file) => file.unstaged);
    case 'untracked':
      return summary.files.filter((file) => file.untracked);
    default:
      return [];
  }
}

function ChangeRow({
  file,
  group,
  selected,
  onSelect,
  onStage,
  onUnstage,
  onDiscard,
  busy,
}: {
  file: ChangedFile;
  group: Group;
  selected: boolean;
  onSelect: () => void;
  onStage: () => void;
  onUnstage: () => void;
  onDiscard: () => void;
  busy: boolean;
}) {
  const { t } = useI18n();
  const status = statusOf({ group, file });
  const name = basename(file.path);
  const parent = dirname(file.path);
  return (
    <div
      className="dd-change-row"
      data-selected={selected || undefined}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') onSelect();
      }}
    >
      <Badge
        size="xs"
        radius="sm"
        variant="light"
        color={statusColor(status)}
        styles={{
          label: {
            textTransform: 'none',
            fontSize: 9,
            fontFamily: 'var(--mantine-font-family-monospace)',
          },
        }}
      >
        {status}
      </Badge>
      <Box style={{ minWidth: 0, flex: 1 }}>
        <Text size="11.5px" truncate title={file.path}>
          {name}
          {file.oldPath ? (
            <Text span size="10px" c="dimmed" ml={4}>
              ← {basename(file.oldPath)}
            </Text>
          ) : null}
        </Text>
        <Text size="9.5px" c="dimmed" truncate>
          {parent === '.' ? ' ' : parent}
        </Text>
      </Box>
      <Group
        gap={0}
        wrap="nowrap"
        className="dd-row-actions"
        onClick={(event) => event.stopPropagation()}
      >
        {group === 'staged' && (
          <Tooltip label={t(messages.tooltipUnstage)}>
            <ActionIcon
              size={20}
              aria-label={t(messages.ariaUnstageFile)}
              disabled={busy}
              onClick={onUnstage}
            >
              <IconMinus size={11} />
            </ActionIcon>
          </Tooltip>
        )}
        {(group === 'unstaged' || group === 'untracked' || group === 'conflicts') && (
          <Tooltip
            label={t(group === 'conflicts' ? messages.tooltipMarkResolved : messages.tooltipStage)}
          >
            <ActionIcon
              size={20}
              aria-label={t(messages.ariaStageFile)}
              disabled={busy}
              onClick={onStage}
            >
              <IconPlus size={11} />
            </ActionIcon>
          </Tooltip>
        )}
        {group !== 'conflicts' && !(group === 'staged' && file.indexStatus === 'A') && (
          <Tooltip
            label={t(
              group === 'untracked'
                ? messages.tooltipDeleteUntracked
                : messages.tooltipDiscardChanges,
            )}
          >
            <ActionIcon
              size={20}
              color="red"
              aria-label={t(messages.ariaDiscardFile)}
              disabled={busy}
              onClick={onDiscard}
            >
              {group === 'untracked' ? <IconTrash size={11} /> : <IconArrowBackUp size={11} />}
            </ActionIcon>
          </Tooltip>
        )}
      </Group>
    </div>
  );
}

export function ChangesTab({ repo }: { repo: string }) {
  const { t } = useI18n();
  const [selection, setSelection] = useState<Selection | null>(null);
  const [message, setMessage] = useState('');
  const [amend, setAmend] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const refreshRequested = useRef(false);
  const changesQuery = useQuery({
    queryKey: ['git', repo, 'changes'],
    queryFn: () => {
      const refresh = refreshRequested.current;
      refreshRequested.current = false;
      return ipc.getGitChanges(repo, refresh);
    },
    staleTime: 1200,
    refetchOnWindowFocus: false,
  });

  const refreshChanges = () => {
    refreshRequested.current = true;
    void changesQuery.refetch();
  };
  const summary = changesQuery.data;

  const operation = useGitOperation({
    onSuccess: (result) => {
      if (result.ok && result.kind === 'commit') {
        setMessage('');
        setAmend(false);
        setSelection(null);
      }
    },
  });

  const diffQuery = useQuery({
    queryKey: ['gitDiff', repo, selection?.group, selection?.file.path],
    queryFn: () =>
      ipc.getGitDiff(
        repo,
        selection!.group === 'staged'
          ? 'staged'
          : selection!.group === 'untracked'
            ? 'untracked'
            : 'working',
        null,
        selection!.file.path,
      ),
    enabled: Boolean(selection),
    staleTime: 1500,
    refetchOnWindowFocus: false,
  });

  useEffect(() => {
    if (!summary) return;
    if (selection) {
      const stillThere = summary.files.some(
        (file) =>
          file.path === selection.file.path &&
          groupFiles(summary, selection.group).some((f) => f.path === file.path),
      );
      if (!stillThere) setSelection(null);
      return;
    }
    // Opening a huge working tree should not immediately diff arbitrary
    // files. Keep the list responsive and let the user pick a file.
    if (summary.files.length > 400) {
      setSelection(null);
      return;
    }
    const first =
      groupFiles(summary, 'conflicts')[0] ??
      groupFiles(summary, 'staged')[0] ??
      groupFiles(summary, 'unstaged')[0] ??
      groupFiles(summary, 'untracked')[0];
    if (first) {
      const group: Group = summary.files.find((f) => f.path === first.path)?.conflicted
        ? 'conflicts'
        : first.staged
          ? 'staged'
          : first.untracked
            ? 'untracked'
            : 'unstaged';
      setSelection({ group, file: first });
    }
  }, [summary, selection]);

  const run = (next: GitOperation) => operation.mutate(next);
  const busy = operation.isPending;

  const stageFile = (file: ChangedFile) =>
    run({ kind: 'stage', payload: { repo, paths: [file.path] } });
  const unstageFile = (file: ChangedFile) =>
    run({ kind: 'unstage', payload: { repo, paths: [file.path] } });

  const discardFile = (group: Group, file: ChangedFile) => {
    const untracked = group === 'untracked';
    modals.openConfirmModal({
      title: t(untracked ? messages.titleDeleteUntracked : messages.titleDiscardChanges),
      centered: true,
      children: (
        <Text size="sm">
          {t(untracked ? messages.bodyDeleteUntracked : messages.bodyDiscardChanges)}
          <br />
          <Text span size="xs" ff="monospace" c="dimmed">
            {file.path}
          </Text>
        </Text>
      ),
      labels: {
        confirm: t(untracked ? messages.confirmMoveToTrash : messages.confirmDiscard),
        cancel: t(messages.cancel),
      },
      confirmProps: { color: 'red' },
      onConfirm: () =>
        run({
          kind: 'discard',
          payload: {
            repo,
            paths: untracked ? [] : [file.path],
            untracked: untracked ? [file.path] : [],
          },
        }),
    });
  };

  const commit = () => {
    if (!amend && !message.trim()) return;
    run({ kind: 'commit', payload: { repo, message, amend } });
  };

  const items = useMemo(() => {
    const output: ChangeListItem[] = [];
    for (const group of GROUPS) {
      const files = groupFiles(summary, group);
      if (files.length === 0) continue;
      output.push({ type: 'group', group, count: files.length });
      for (const file of files) output.push({ type: 'file', group, file });
    }
    return output;
  }, [summary]);

  const virtualizer = useVirtualizer({
    count: items.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: (index) => (items[index]?.type === 'group' ? 22 : 36),
    overscan: 14,
    getItemKey: (index) => {
      const item = items[index];
      if (!item) return index;
      return item.type === 'group' ? `group:${item.group}` : `file:${item.group}:${item.file.path}`;
    },
  });

  useEffect(() => {
    if (!selection) return;
    const index = items.findIndex(
      (item) =>
        item.type === 'file' &&
        item.group === selection.group &&
        item.file.path === selection.file.path,
    );
    if (index >= 0) virtualizer.scrollToIndex(index, { align: 'auto' });
    // The virtualizer instance is stable; re-running on its identity would
    // defeat the effect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selection, items]);

  if (changesQuery.isLoading) {
    return (
      <div className="dd-git-empty">
        <Loader size="sm" color="indigo" />
        <Text size="xs" c="dimmed">
          {t(messages.loadingReading)}
        </Text>
      </div>
    );
  }

  if (changesQuery.isError) {
    return (
      <div className="dd-git-pane">
        <Alert
          color="red"
          variant="light"
          title={t(messages.errorReadChanges)}
          icon={<IconAlertCircle size={15} />}
        >
          <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
            {errorMessage(changesQuery.error)}
          </Text>
          <Button size="xs" mt="xs" variant="light" onClick={refreshChanges}>
            {t(messages.retry)}
          </Button>
        </Alert>
      </div>
    );
  }

  if (!summary) return null;

  const totalChanges = summary.staged + summary.unstaged + summary.untracked + summary.conflicts;
  const canCommit = amend
    ? Boolean(message.trim()) || summary.staged > 0
    : Boolean(message.trim()) && summary.staged > 0;

  return (
    <div className="dd-changes">
      <div className="dd-changes-list">
        <div className="dd-changes-head">
          <Group gap={5} wrap="nowrap" style={{ minWidth: 0 }}>
            <Text size="10.5px" fw={650} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.5 }}>
              {t(messages.headerChanges)}
            </Text>
            {summary.branch && (
              <Badge
                size="xs"
                variant="light"
                color="indigo"
                radius="sm"
                styles={{ label: { textTransform: 'none', fontSize: 9 } }}
              >
                {summary.branch}
              </Badge>
            )}
            {summary.upstream && (
              <Text size="9.5px" c="dimmed" truncate>
                {summary.upstream}
              </Text>
            )}
            {summary.ahead > 0 && (
              <Text size="9.5px" c="teal.5">
                ↑{summary.ahead}
              </Text>
            )}
            {summary.behind > 0 && (
              <Text size="9.5px" c="blue.5">
                ↓{summary.behind}
              </Text>
            )}
          </Group>
          <Group gap={1} wrap="nowrap">
            <Tooltip label={t(messages.tooltipRefresh)}>
              <ActionIcon
                size={22}
                aria-label={t(messages.ariaRefreshChanges)}
                onClick={refreshChanges}
              >
                <IconRefresh size={12} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t(messages.tooltipStageAll)}>
              <ActionIcon
                size={22}
                aria-label={t(messages.ariaStageAll)}
                disabled={busy || totalChanges === 0}
                onClick={() => run({ kind: 'stage', payload: { repo, paths: [] } })}
              >
                <IconPlus size={12} />
              </ActionIcon>
            </Tooltip>
            <Tooltip label={t(messages.tooltipUnstageAll)}>
              <ActionIcon
                size={22}
                aria-label={t(messages.ariaUnstageAll)}
                disabled={busy || summary.staged === 0}
                onClick={() => run({ kind: 'unstage', payload: { repo, paths: [] } })}
              >
                <IconMinus size={12} />
              </ActionIcon>
            </Tooltip>
          </Group>
        </div>

        {totalChanges === 0 ? (
          <div className="dd-git-empty">
            <IconCheck size={22} color="var(--mantine-color-teal-5)" />
            <Text size="xs" c="dimmed">
              {t(messages.emptyWorkingTreeClean)}
            </Text>
          </div>
        ) : (
          <div ref={scrollRef} className="dd-changes-scroll">
            <div className="dd-changes-inner" style={{ height: virtualizer.getTotalSize() }}>
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const item = items[virtualRow.index];
                if (!item) return null;
                return (
                  <div
                    key={virtualRow.key}
                    data-index={virtualRow.index}
                    ref={virtualizer.measureElement}
                    className="dd-changes-virtual-row"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    {item.type === 'group' ? (
                      <Group gap={5} px={5} py={3} wrap="nowrap">
                        <Text
                          size="9.5px"
                          fw={650}
                          tt="uppercase"
                          c="dimmed"
                          style={{ letterSpacing: 0.5 }}
                        >
                          {t(GROUP_LABELS[item.group])}
                        </Text>
                        <Text size="9.5px" c="dimmed">
                          {item.count}
                        </Text>
                      </Group>
                    ) : (
                      <ChangeRow
                        file={item.file}
                        group={item.group}
                        selected={
                          selection?.group === item.group && selection.file.path === item.file.path
                        }
                        onSelect={() => setSelection({ group: item.group, file: item.file })}
                        onStage={() => stageFile(item.file)}
                        onUnstage={() => unstageFile(item.file)}
                        onDiscard={() => discardFile(item.group, item.file)}
                        busy={busy}
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="dd-commit-box">
          <Textarea
            size="xs"
            autosize
            minRows={2}
            maxRows={5}
            placeholder={t(
              amend ? messages.placeholderAmendMessage : messages.placeholderCommitMessage,
            )}
            value={message}
            onChange={(event) => setMessage(event.currentTarget.value)}
            onKeyDown={(event) => {
              if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                event.preventDefault();
                commit();
              }
            }}
            styles={{ input: { fontSize: 11.5 } }}
          />
          <Group justify="space-between" gap="xs" mt={4} wrap="nowrap">
            <Checkbox
              size="xs"
              label={t(messages.labelAmend)}
              checked={amend}
              onChange={(event) => setAmend(event.currentTarget.checked)}
              styles={{ label: { fontSize: 10.5 } }}
            />
            <Group gap={4} wrap="nowrap">
              <Text size="9.5px" c="dimmed">
                {t(messages.stagedCount, { count: summary.staged })}
              </Text>
              <Button
                size="compact-xs"
                leftSection={<IconGitCommit size={12} />}
                loading={busy}
                disabled={!canCommit}
                onClick={commit}
              >
                {t(amend ? messages.buttonAmend : messages.buttonCommit)}
              </Button>
            </Group>
          </Group>
        </div>
      </div>

      <div className="dd-changes-diff">
        {diffQuery.isError ? (
          <div className="dd-git-pane">
            <Alert
              color="red"
              variant="light"
              title={t(messages.errorLoadDiff)}
              icon={<IconAlertCircle size={15} />}
            >
              <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
                {errorMessage(diffQuery.error)}
              </Text>
            </Alert>
          </div>
        ) : (
          <GitDiff
            patch={diffQuery.data?.patch}
            binary={diffQuery.data?.binary}
            truncated={diffQuery.data?.truncated}
            loading={Boolean(selection) && diffQuery.isLoading}
            file={selection?.file.path}
            emptyLabel={selection ? t(messages.emptyNoDiff) : t(messages.emptySelectFile)}
          />
        )}
      </div>
    </div>
  );
}
