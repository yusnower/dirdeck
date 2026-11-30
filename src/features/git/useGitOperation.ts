import { useMutation, useQueryClient } from '@tanstack/react-query';
import { notifications } from '@mantine/notifications';
import { errorMessage, ipc } from '@/lib/ipc';
import { t, type LocalizedMessage } from '@/lib/i18n';
import { useAppStore } from '@/stores/app-store';
import type { GitOperation, OperationResult } from '@/lib/types';
import { messages } from './messages';

const LABELS: Record<string, LocalizedMessage> = {
  stage: messages.stagedChanges,
  unstage: messages.unstagedChanges,
  discard: messages.discardedChanges,
  commit: messages.committed,
  fetch: messages.fetched,
  pull: messages.pulled,
  push: messages.pushed,
  create_branch: messages.branchCreated,
  switch_branch: messages.branchSwitched,
  delete_branch: messages.branchDeleted,
  create_tag: messages.tagCreated,
  delete_tag: messages.tagDeleted,
  stash_push: messages.changesStashed,
  stash_apply: messages.stashApplied,
  stash_drop: messages.stashDropped,
  create_worktree: messages.worktreeCreated,
  remove_worktree: messages.worktreeRemoved,
  lock_worktree: messages.worktreeLocked,
  unlock_worktree: messages.worktreeUnlocked,
  prune_worktrees: messages.worktreesPruned,
  repair_worktrees: messages.worktreesRepaired,
};

const TOPOLOGY = new Set([
  'create_worktree',
  'remove_worktree',
  'lock_worktree',
  'unlock_worktree',
  'prune_worktrees',
  'repair_worktrees',
  'create_branch',
  'switch_branch',
  'delete_branch',
]);

export function useGitOperation(options?: {
  onSuccess?: (result: OperationResult) => void;
  refreshTopology?: boolean;
  inPlaceFor?: string[];
}) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (operation: GitOperation) => ipc.runGitOperation(operation),
    onSuccess: async (result, operation) => {
      const labelMessage = LABELS[result.kind];
      const label = labelMessage ? t(labelMessage) : result.kind;
      if (result.ok) {
        notifications.show({
          title: label,
          message: result.message,
          color: 'teal',
          autoClose: 3000,
        });
      } else {
        notifications.show({
          title: t(messages.operationFailed, { label }),
          message: result.message || result.stderr || t(messages.gitOperationFailed),
          color: 'red',
          autoClose: 9000,
        });
      }

      await queryClient.invalidateQueries({ queryKey: ['git'] });
      await queryClient.invalidateQueries({ queryKey: ['gitCommit'] });
      await queryClient.invalidateQueries({ queryKey: ['gitDiff'] });
      await queryClient.invalidateQueries({ queryKey: ['preview'] });
      await queryClient.invalidateQueries({ queryKey: ['repoDetail'] });
      await queryClient.invalidateQueries({ queryKey: ['operations'] });
      await queryClient.invalidateQueries({ queryKey: ['worktreePreflight'] });

      const state = useAppStore.getState();
      void state.refreshStatuses();

      // Let the caller update visible state first (for example, remove a
      // deleted worktree node immediately), then refresh topology in the
      // background. Topology scans can take seconds on large roots.
      options?.onSuccess?.(result);

      if (
        result.ok &&
        (TOPOLOGY.has(operation.kind) ||
          options?.refreshTopology ||
          operation.kind === 'create_worktree' ||
          operation.kind === 'remove_worktree')
      ) {
        if (options?.inPlaceFor?.includes(operation.kind)) {
          await state.scanMetadataInPlace();
        } else {
          await state.scanActive();
        }
      }
    },
    onError: (error) => {
      notifications.show({
        title: t(messages.gitOperationFailed),
        message: errorMessage(error),
        color: 'red',
        autoClose: 9000,
      });
    },
  });
}

export function gitOperationError(result: OperationResult): string {
  return result.message || result.stderr || t(messages.gitOperationFailed);
}
