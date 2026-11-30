import { ActionIcon, Group, Tooltip } from '@mantine/core';
import { IconArrowDown, IconArrowUp, IconCloudDownload } from '@tabler/icons-react';
import { useI18n } from '@/lib/i18n';
import { useGitOperation } from './useGitOperation';
import { messages } from './messages';

export function GitToolbar({
  repo,
  branch,
  upstream,
  canPull = true,
}: {
  repo: string;
  branch?: string | null;
  upstream?: string | null;
  canPull?: boolean;
}) {
  const { t } = useI18n();
  const operation = useGitOperation();
  const busy = operation.isPending;

  return (
    <Group gap={1} wrap="nowrap">
      <Tooltip label={t(messages.fetchAllRemotes)}>
        <ActionIcon
          size={24}
          aria-label={t(messages.fetchAction)}
          disabled={busy}
          onClick={() => operation.mutate({ kind: 'fetch', payload: { repo, all: true } })}
        >
          <IconCloudDownload size={13} />
        </ActionIcon>
      </Tooltip>
      <Tooltip
        label={
          upstream ? t(messages.pullFromUpstream, { upstream }) : t(messages.pullFastForwardOnly)
        }
      >
        <ActionIcon
          size={24}
          aria-label={t(messages.pullAction)}
          disabled={busy || !canPull}
          onClick={() => operation.mutate({ kind: 'pull', payload: { repo, ffOnly: true } })}
        >
          <IconArrowDown size={13} />
        </ActionIcon>
      </Tooltip>
      <Tooltip
        label={
          upstream
            ? t(messages.pushBranchToUpstream, {
                branch: branch ?? t(messages.currentBranch),
                upstream,
              })
            : branch
              ? t(messages.pushBranchSetUpstream, { branch })
              : t(messages.pushAction)
        }
      >
        <ActionIcon
          size={24}
          aria-label={t(messages.pushAction)}
          disabled={busy}
          onClick={() =>
            operation.mutate({
              kind: 'push',
              payload: upstream
                ? { repo, remote: null, branch: null, setUpstream: false }
                : { repo, remote: 'origin', branch: branch ?? null, setUpstream: true },
            })
          }
        >
          <IconArrowUp size={13} />
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}
