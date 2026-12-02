import type { MessageId, MessageValues } from '@/lib/i18n';
import type { WorktreeNotice } from '@/lib/types';

export function worktreeNoticeText(
  notice: WorktreeNotice,
  t: (id: MessageId, values?: MessageValues) => string,
): string {
  switch (notice.kind) {
    case 'uncommitted':
      return t('worktreeNotice.uncommitted', {
        staged: notice.staged,
        unstaged: notice.unstaged,
        untracked: notice.untracked,
        conflicts: notice.conflicts,
      });
    case 'unpushed':
      return t('worktreeNotice.unpushed', { count: notice.count });
    default:
      return t(`worktreeNotice.${notice.kind}`);
  }
}
