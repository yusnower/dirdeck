import { useMemo, useState, type ReactNode } from 'react';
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
  Switch,
  Text,
  TextInput,
  Tooltip,
} from '@mantine/core';
import {
  IconAlertCircle,
  IconArrowRight,
  IconCloudDownload,
  IconGitBranch,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTag,
  IconTrash,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { errorMessage, ipc } from '@/lib/ipc';
import { Trans, useI18n } from '@/lib/i18n';
import type { GitOperation, GitRef } from '@/lib/types';
import { formatRelative } from '@/lib/format';
import { useGitOperation } from './useGitOperation';

const messages = {
  badgeCurrent: 'branchesTab.badgeCurrent',
  tooltipCheckout: 'branchesTab.tooltipCheckout',
  tooltipCheckoutLocal: 'branchesTab.tooltipCheckoutLocal',
  ariaCheckout: 'branchesTab.ariaCheckout',
  tooltipDeleteBranch: 'branchesTab.tooltipDeleteBranch',
  tooltipDeleteTag: 'branchesTab.tooltipDeleteTag',
  ariaDelete: 'branchesTab.ariaDelete',
  placeholderFilter: 'branchesTab.placeholderFilter',
  tooltipFetchAll: 'branchesTab.tooltipFetchAll',
  ariaFetchAll: 'branchesTab.ariaFetchAll',
  tooltipRefresh: 'branchesTab.tooltipRefresh',
  ariaRefreshRefs: 'branchesTab.ariaRefreshRefs',
  tooltipNewBranch: 'branchesTab.tooltipNewBranch',
  ariaNewBranch: 'branchesTab.ariaNewBranch',
  tooltipNewTag: 'branchesTab.tooltipNewTag',
  ariaNewTag: 'branchesTab.ariaNewTag',
  errorLoadRefs: 'branchesTab.errorLoadRefs',
  sectionLocal: 'branchesTab.sectionLocal',
  sectionRemote: 'branchesTab.sectionRemote',
  sectionTags: 'branchesTab.sectionTags',
  emptyNoMatches: 'branchesTab.emptyNoMatches',
  modalNewBranch: 'branchesTab.modalNewBranch',
  labelBranchName: 'branchesTab.labelBranchName',
  labelStartPoint: 'branchesTab.labelStartPoint',
  descStartPoint: 'branchesTab.descStartPoint',
  switchCheckoutAfter: 'branchesTab.switchCheckoutAfter',
  cancel: 'branchesTab.cancel',
  buttonCreateBranch: 'branchesTab.buttonCreateBranch',
  modalNewTag: 'branchesTab.modalNewTag',
  labelTagName: 'branchesTab.labelTagName',
  labelTarget: 'branchesTab.labelTarget',
  descTarget: 'branchesTab.descTarget',
  labelTagMessage: 'branchesTab.labelTagMessage',
  descTagMessage: 'branchesTab.descTagMessage',
  buttonCreateTag: 'branchesTab.buttonCreateTag',
  titleDeleteTag: 'branchesTab.titleDeleteTag',
  titleDeleteBranch: 'branchesTab.titleDeleteBranch',
  deletePrompt: 'branchesTab.deletePrompt',
  forceDelete: 'branchesTab.forceDelete',
  buttonDelete: 'branchesTab.buttonDelete',
} as const;

/** Case-insensitive match across the ref name, its upstream and subject. */
function filterRefs(items: GitRef[], query: string): GitRef[] {
  if (!query) return items;
  return items.filter((item) =>
    `${item.name} ${item.upstream ?? ''} ${item.subject}`.toLowerCase().includes(query),
  );
}

function BranchRow({
  gitRef,
  current,
  onCheckout,
  onDelete,
  busy,
  isBare,
}: {
  gitRef: GitRef;
  current: boolean;
  onCheckout: () => void;
  onDelete: () => void;
  busy: boolean;
  isBare: boolean;
}) {
  const { locale, t } = useI18n();
  return (
    <div className="dd-ref-row" data-current={current || undefined}>
      {gitRef.kind === 'tag' ? (
        <IconTag size={13} color="var(--mantine-color-orange-5)" />
      ) : (
        <IconGitBranch
          size={13}
          color={
            gitRef.kind === 'remote'
              ? 'var(--mantine-color-cyan-5)'
              : 'var(--mantine-color-indigo-5)'
          }
        />
      )}
      <div style={{ minWidth: 0, flex: 1 }}>
        <Group gap={5} wrap="nowrap" style={{ minWidth: 0 }}>
          <Text size="11.5px" fw={current ? 650 : 450} truncate title={gitRef.fullName}>
            {gitRef.name}
          </Text>
          {current && (
            <Badge
              size="xs"
              variant="filled"
              color="teal"
              radius="sm"
              styles={{ label: { textTransform: 'none', fontSize: 9 } }}
            >
              {t(messages.badgeCurrent)}
            </Badge>
          )}
        </Group>
        <Group gap={7} wrap="nowrap" style={{ minWidth: 0 }}>
          {gitRef.upstream && (
            <Text size="9px" c="dimmed" truncate>
              → {gitRef.upstream}
            </Text>
          )}
          {gitRef.ahead > 0 && (
            <Text size="9px" c="teal.5">
              ↑{gitRef.ahead}
            </Text>
          )}
          {gitRef.behind > 0 && (
            <Text size="9px" c="blue.5">
              ↓{gitRef.behind}
            </Text>
          )}
          <Text size="9px" c="dimmed" truncate title={gitRef.subject}>
            {gitRef.subject}
          </Text>
          {gitRef.date > 0 && (
            <Text size="9px" c="dimmed" style={{ flex: '0 0 auto' }}>
              {formatRelative(gitRef.date, locale)}
            </Text>
          )}
        </Group>
      </div>
      <Group gap={1} wrap="nowrap" className="dd-row-actions">
        {gitRef.kind !== 'tag' && !current && !isBare && (
          <Tooltip
            label={t(
              gitRef.kind === 'remote' ? messages.tooltipCheckoutLocal : messages.tooltipCheckout,
            )}
          >
            <ActionIcon
              size={21}
              aria-label={t(messages.ariaCheckout, { name: gitRef.name })}
              disabled={busy}
              onClick={onCheckout}
            >
              <IconArrowRight size={12} />
            </ActionIcon>
          </Tooltip>
        )}
        {!current && gitRef.kind !== 'remote' && (
          <Tooltip
            label={t(
              gitRef.kind === 'tag' ? messages.tooltipDeleteTag : messages.tooltipDeleteBranch,
            )}
          >
            <ActionIcon
              size={21}
              color="red"
              aria-label={t(messages.ariaDelete, { name: gitRef.name })}
              disabled={busy}
              onClick={onDelete}
            >
              <IconTrash size={11} />
            </ActionIcon>
          </Tooltip>
        )}
      </Group>
    </div>
  );
}

function Section({
  label,
  count,
  children,
}: {
  label: string;
  count: number;
  children: ReactNode;
}) {
  if (count === 0) return null;
  return (
    <div className="dd-ref-section">
      <div className="dd-ref-section-head">
        <Text size="9.5px" fw={650} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.5 }}>
          {label}
        </Text>
        <Text size="9.5px" c="dimmed">
          {count}
        </Text>
      </div>
      {children}
    </div>
  );
}

export function BranchesTab({ repo, isBare = false }: { repo: string; isBare?: boolean }) {
  const { t } = useI18n();
  const [search, setSearch] = useState('');
  const [branchModal, setBranchModal] = useState(false);
  const [branchName, setBranchName] = useState('');
  const [branchStart, setBranchStart] = useState('');
  const [branchCheckout, setBranchCheckout] = useState(!isBare);
  const [tagModal, setTagModal] = useState(false);
  const [tagName, setTagName] = useState('');
  const [tagTarget, setTagTarget] = useState('');
  const [tagMessage, setTagMessage] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<GitRef | null>(null);
  const [forceDelete, setForceDelete] = useState(false);

  const refsQuery = useQuery({
    queryKey: ['git', repo, 'refs'],
    queryFn: () => ipc.getGitRefs(repo),
    staleTime: 3000,
    refetchOnWindowFocus: false,
  });

  const operation = useGitOperation({
    onSuccess: (result) => {
      if (!result.ok) return;
      if (
        result.kind === 'create_branch' ||
        result.kind === 'create_tag' ||
        result.kind === 'switch_branch'
      ) {
        setBranchModal(false);
        setTagModal(false);
        if (result.kind === 'switch_branch') setDeleteTarget(null);
      }
      if (result.kind === 'delete_branch' || result.kind === 'delete_tag') {
        setDeleteTarget(null);
      }
    },
  });

  const run = (next: GitOperation) => operation.mutate(next);
  const busy = operation.isPending;
  const refs = refsQuery.data;

  const query = search.trim().toLowerCase();

  const local = useMemo(() => filterRefs(refs?.local ?? [], query), [refs?.local, query]);
  const remote = useMemo(() => filterRefs(refs?.remote ?? [], query), [refs?.remote, query]);
  const tags = useMemo(() => filterRefs(refs?.tags ?? [], query), [refs?.tags, query]);

  const submitBranch = () => {
    if (!branchName.trim()) return;
    run({
      kind: 'create_branch',
      payload: {
        repo,
        name: branchName.trim(),
        startPoint: branchStart.trim() || null,
        checkout: branchCheckout,
      },
    });
  };

  const submitTag = () => {
    if (!tagName.trim()) return;
    run({
      kind: 'create_tag',
      payload: {
        repo,
        name: tagName.trim(),
        target: tagTarget.trim() || null,
        message: tagMessage.trim() || null,
      },
    });
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const gitRef = deleteTarget;
    if (gitRef.kind === 'tag') {
      run({ kind: 'delete_tag', payload: { repo, name: gitRef.name } });
    } else if (gitRef.kind === 'local') {
      run({ kind: 'delete_branch', payload: { repo, name: gitRef.name, force: forceDelete } });
    } else {
      run({ kind: 'delete_branch', payload: { repo, name: gitRef.name, force: true } });
    }
  };

  return (
    <div className="dd-refs">
      <div className="dd-refs-toolbar">
        <TextInput
          size="xs"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          placeholder={t(messages.placeholderFilter)}
          leftSection={<IconSearch size={12} />}
          style={{ flex: 1, maxWidth: 280 }}
          styles={{ input: { minHeight: 24, height: 24, fontSize: 11.5 } }}
        />
        <Group gap={2} wrap="nowrap">
          <Tooltip label={t(messages.tooltipFetchAll)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.ariaFetchAll)}
              disabled={busy}
              onClick={() => run({ kind: 'fetch', payload: { repo, all: true } })}
            >
              <IconCloudDownload size={13} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.tooltipRefresh)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.ariaRefreshRefs)}
              onClick={() => void refsQuery.refetch()}
            >
              <IconRefresh size={13} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.tooltipNewBranch)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.ariaNewBranch)}
              onClick={() => setBranchModal(true)}
            >
              <IconPlus size={13} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.tooltipNewTag)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.ariaNewTag)}
              onClick={() => setTagModal(true)}
            >
              <IconTag size={13} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      {refsQuery.isLoading ? (
        <div className="dd-git-empty">
          <Loader size="sm" color="indigo" />
        </div>
      ) : refsQuery.isError ? (
        <Box p="sm">
          <Alert
            color="red"
            variant="light"
            title={t(messages.errorLoadRefs)}
            icon={<IconAlertCircle size={15} />}
          >
            <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {errorMessage(refsQuery.error)}
            </Text>
          </Alert>
        </Box>
      ) : (
        <ScrollArea className="dd-refs-scroll" type="auto">
          <Stack gap={8} p={8}>
            <Section label={t(messages.sectionLocal)} count={local.length}>
              {local.map((gitRef) => (
                <BranchRow
                  key={gitRef.fullName}
                  gitRef={gitRef}
                  current={gitRef.current}
                  busy={busy}
                  isBare={isBare}
                  onCheckout={() =>
                    run({ kind: 'switch_branch', payload: { repo, name: gitRef.name } })
                  }
                  onDelete={() => {
                    setForceDelete(false);
                    setDeleteTarget(gitRef);
                  }}
                />
              ))}
            </Section>
            <Section label={t(messages.sectionRemote)} count={remote.length}>
              {remote.map((gitRef) => (
                <BranchRow
                  key={gitRef.fullName}
                  gitRef={gitRef}
                  current={false}
                  busy={busy}
                  isBare={isBare}
                  onCheckout={() =>
                    run({ kind: 'switch_branch', payload: { repo, name: gitRef.name } })
                  }
                  onDelete={() => undefined}
                />
              ))}
            </Section>
            <Section label={t(messages.sectionTags)} count={tags.length}>
              {tags.map((gitRef) => (
                <BranchRow
                  key={gitRef.fullName}
                  gitRef={gitRef}
                  current={false}
                  busy={busy}
                  isBare={isBare}
                  onCheckout={() => undefined}
                  onDelete={() => {
                    setForceDelete(false);
                    setDeleteTarget(gitRef);
                  }}
                />
              ))}
            </Section>
            {local.length + remote.length + tags.length === 0 && (
              <Box p="md">
                <Text size="xs" c="dimmed" ta="center">
                  {t(messages.emptyNoMatches)}
                </Text>
              </Box>
            )}
          </Stack>
        </ScrollArea>
      )}

      <Modal
        closeButtonProps={{ 'aria-label': t('common.close') }}
        opened={branchModal}
        onClose={() => setBranchModal(false)}
        title={t(messages.modalNewBranch)}
        centered
        size="sm"
      >
        <Stack gap="sm">
          <TextInput
            label={t(messages.labelBranchName)}
            size="xs"
            value={branchName}
            onChange={(event) => setBranchName(event.currentTarget.value)}
            placeholder="feature/my-change"
            data-autofocus
            onKeyDown={(event) => {
              if (event.key === 'Enter') submitBranch();
            }}
          />
          <TextInput
            label={t(messages.labelStartPoint)}
            description={t(messages.descStartPoint)}
            size="xs"
            value={branchStart}
            onChange={(event) => setBranchStart(event.currentTarget.value)}
            placeholder="main"
          />
          {!isBare && (
            <Switch
              size="xs"
              label={t(messages.switchCheckoutAfter)}
              checked={branchCheckout}
              onChange={(event) => setBranchCheckout(event.currentTarget.checked)}
            />
          )}
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setBranchModal(false)}>
              {t(messages.cancel)}
            </Button>
            <Button size="xs" onClick={submitBranch} loading={busy} disabled={!branchName.trim()}>
              {t(messages.buttonCreateBranch)}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        closeButtonProps={{ 'aria-label': t('common.close') }}
        opened={tagModal}
        onClose={() => setTagModal(false)}
        title={t(messages.modalNewTag)}
        centered
        size="sm"
      >
        <Stack gap="sm">
          <TextInput
            label={t(messages.labelTagName)}
            size="xs"
            value={tagName}
            onChange={(event) => setTagName(event.currentTarget.value)}
            placeholder="v1.2.3"
            data-autofocus
          />
          <TextInput
            label={t(messages.labelTarget)}
            description={t(messages.descTarget)}
            size="xs"
            value={tagTarget}
            onChange={(event) => setTagTarget(event.currentTarget.value)}
            placeholder="HEAD"
          />
          <TextInput
            label={t(messages.labelTagMessage)}
            description={t(messages.descTagMessage)}
            size="xs"
            value={tagMessage}
            onChange={(event) => setTagMessage(event.currentTarget.value)}
          />
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setTagModal(false)}>
              {t(messages.cancel)}
            </Button>
            <Button size="xs" onClick={submitTag} loading={busy} disabled={!tagName.trim()}>
              {t(messages.buttonCreateTag)}
            </Button>
          </Group>
        </Stack>
      </Modal>

      <Modal
        closeButtonProps={{ 'aria-label': t('common.close') }}
        opened={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title={t(
          deleteTarget?.kind === 'tag' ? messages.titleDeleteTag : messages.titleDeleteBranch,
        )}
        centered
        size="sm"
      >
        <Stack gap="sm">
          <Text size="sm">
            <Trans
              id={messages.deletePrompt}
              values={{ name: <strong>{deleteTarget?.name}</strong> }}
            />
          </Text>
          {deleteTarget?.kind === 'local' && (
            <Checkbox
              size="xs"
              label={t(messages.forceDelete)}
              checked={forceDelete}
              onChange={(event) => setForceDelete(event.currentTarget.checked)}
            />
          )}
          <Group justify="flex-end" gap="xs">
            <Button size="xs" variant="default" onClick={() => setDeleteTarget(null)}>
              {t(messages.cancel)}
            </Button>
            <Button size="xs" color="red" onClick={confirmDelete} loading={busy}>
              {t(messages.buttonDelete)}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </div>
  );
}
