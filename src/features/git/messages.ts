import type { LocalizedMessage } from '@/lib/i18n';

/**
 * User-facing strings of the git log and diff area, in English and
 * Simplified Chinese. Interpolation uses `{name}` placeholders.
 */
export const messages = {
  // Log tab
  logTitle: { en: 'Log', 'zh-CN': '日志' },
  allBranches: { en: 'All branches', 'zh-CN': '全部分支' },
  refreshLog: { en: 'Refresh log', 'zh-CN': '刷新日志' },
  readingCommits: { en: 'Reading commits…', 'zh-CN': '正在读取提交…' },
  couldNotLoadLog: { en: 'Could not load log', 'zh-CN': '无法加载日志' },
  retry: { en: 'Retry', 'zh-CN': '重试' },
  noCommitsYet: { en: 'No commits yet', 'zh-CN': '尚无提交' },
  loadMoreCommits: { en: 'Load more commits', 'zh-CN': '加载更多提交' },
  noSubject: { en: '(no subject)', 'zh-CN': '（无提交说明）' },
  viewCommitDetails: { en: 'View commit details', 'zh-CN': '查看提交详情' },
  copyHash: { en: 'Copy hash', 'zh-CN': '复制哈希' },
  copySubject: { en: 'Copy subject', 'zh-CN': '复制提交说明' },
  commitHashCopied: { en: 'Commit hash copied', 'zh-CN': '提交哈希已复制' },
  commitSubjectCopied: { en: 'Commit subject copied', 'zh-CN': '提交说明已复制' },

  // Diff viewer
  loadingDiff: { en: 'Loading diff…', 'zh-CN': '正在加载差异…' },
  binaryNoDiff: {
    en: 'Binary file — no textual diff is available.',
    'zh-CN': '二进制文件 — 没有可用的文本差异。',
  },
  workingTree: { en: 'Working tree', 'zh-CN': '工作区' },
  truncatedBadge: { en: 'truncated', 'zh-CN': '已截断' },
  fileCount: { en: '{count} files', 'zh-CN': '{count} 个文件' },
  unifiedView: { en: 'Unified', 'zh-CN': '统一' },
  sideBySideView: { en: 'Side by side', 'zh-CN': '并排' },
  diffTruncatedNotice: {
    en: 'This diff was truncated to keep the viewer responsive.',
    'zh-CN': '为保证查看器响应速度，此差异已截断。',
  },
  clippedLines: {
    en: 'Showing the first {shown} of {total} lines.',
    'zh-CN': '仅显示前 {shown} 行，共 {total} 行。',
  },
  noDifferences: { en: 'No differences', 'zh-CN': '没有差异' },

  // Toolbar operations
  fetchAllRemotes: { en: 'Fetch all remotes', 'zh-CN': '从所有远程仓库获取' },
  fetchAction: { en: 'Fetch', 'zh-CN': '获取' },
  pullAction: { en: 'Pull', 'zh-CN': '拉取' },
  pullFromUpstream: {
    en: 'Pull from {upstream} (fast-forward only)',
    'zh-CN': '从 {upstream} 拉取（仅快进）',
  },
  pullFastForwardOnly: { en: 'Pull (fast-forward only)', 'zh-CN': '拉取（仅快进）' },
  pushAction: { en: 'Push', 'zh-CN': '推送' },
  pushBranchToUpstream: {
    en: 'Push {branch} to {upstream}',
    'zh-CN': '将 {branch} 推送到 {upstream}',
  },
  pushBranchSetUpstream: {
    en: 'Push {branch} and set upstream',
    'zh-CN': '推送 {branch} 并设置上游分支',
  },
  currentBranch: { en: 'current branch', 'zh-CN': '当前分支' },

  // Commit detail panel
  commitTitle: { en: 'Commit {hash}', 'zh-CN': '提交 {hash}' },
  closeCommitColumn: { en: 'Close the commit column', 'zh-CN': '关闭提交详情栏' },
  couldNotLoadCommit: { en: 'Could not load commit', 'zh-CN': '无法加载提交' },
  copyFullHash: { en: 'Copy full hash', 'zh-CN': '复制完整哈希' },
  copyCommitHash: { en: 'Copy commit hash', 'zh-CN': '复制提交哈希' },
  mergeFirstParentDiff: { en: 'merge · first parent diff', 'zh-CN': '合并 · 第一父差异' },
  filesHeading: { en: 'Files', 'zh-CN': '文件' },
  noFileChanges: { en: 'No file changes.', 'zh-CN': '没有文件变更。' },
  couldNotLoadDiff: { en: 'Could not load diff', 'zh-CN': '无法加载差异' },
  noDiffForFile: { en: 'No diff for this file', 'zh-CN': '此文件没有差异' },
  selectAFile: { en: 'Select a file', 'zh-CN': '选择一个文件' },

  // Operation notifications
  stagedChanges: { en: 'Staged changes', 'zh-CN': '暂存更改' },
  unstagedChanges: { en: 'Unstaged changes', 'zh-CN': '取消暂存' },
  discardedChanges: { en: 'Discarded changes', 'zh-CN': '丢弃更改' },
  committed: { en: 'Committed', 'zh-CN': '提交' },
  fetched: { en: 'Fetched', 'zh-CN': '获取' },
  pulled: { en: 'Pulled', 'zh-CN': '拉取' },
  pushed: { en: 'Pushed', 'zh-CN': '推送' },
  branchCreated: { en: 'Branch created', 'zh-CN': '创建分支' },
  branchSwitched: { en: 'Switched branch', 'zh-CN': '切换分支' },
  branchDeleted: { en: 'Branch deleted', 'zh-CN': '删除分支' },
  tagCreated: { en: 'Tag created', 'zh-CN': '创建标签' },
  tagDeleted: { en: 'Tag deleted', 'zh-CN': '删除标签' },
  changesStashed: { en: 'Changes stashed', 'zh-CN': '贮藏更改' },
  stashApplied: { en: 'Stash applied', 'zh-CN': '应用贮藏' },
  stashDropped: { en: 'Stash dropped', 'zh-CN': '删除贮藏' },
  worktreeCreated: { en: 'Worktree created', 'zh-CN': '创建工作树' },
  worktreeRemoved: { en: 'Worktree removed', 'zh-CN': '移除工作树' },
  worktreeLocked: { en: 'Worktree locked', 'zh-CN': '锁定工作树' },
  worktreeUnlocked: { en: 'Worktree unlocked', 'zh-CN': '解锁工作树' },
  worktreesPruned: { en: 'Worktrees pruned', 'zh-CN': '清理工作树' },
  worktreesRepaired: { en: 'Worktrees repaired', 'zh-CN': '修复工作树' },
  operationFailed: { en: '{label} failed', 'zh-CN': '{label}失败' },
  gitOperationFailed: { en: 'Git operation failed', 'zh-CN': 'Git 操作失败' },
} satisfies Record<string, LocalizedMessage>;
