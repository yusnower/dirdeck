import { invoke } from '@tauri-apps/api/core';
import { t, type MessageId } from './i18n';
import type {
  ChangesSummary,
  CommitDetail,
  DiffResult,
  DirEntry,
  EditorInfo,
  FilePreview,
  ImagePreview,
  GitCommit,
  GitOperation,
  GitRefs,
  GitStatus,
  OperationRecord,
  OperationResult,
  OpenWithApp,
  PdfPreview,
  Preferences,
  RepoDetail,
  RepoFamily,
  Root,
  RuntimeInfo,
  ScanSummary,
  StashEntry,
  TerminalDiagnosticEvent,
  ThemeAsset,
  ThemeEntry,
  WorktreePreflight,
} from './types';

export const ipc = {
  setTrayLabels: (show: string, quit: string) => invoke<void>('set_tray_labels', { show, quit }),
  listRoots: () => invoke<Root[]>('list_roots'),
  addRoot: (path: string) => invoke<Root>('add_root', { path }),
  removeRoot: (id: string) => invoke<void>('remove_root', { id }),
  renameRoot: (id: string, name: string) => invoke<Root>('rename_root', { id, name }),
  touchRoot: (id: string) => invoke<void>('touch_root', { id }),

  scanRoot: (rootId: string) => invoke<ScanSummary>('scan_root', { rootId }),
  listDir: (path: string) => invoke<DirEntry[]>('list_dir', { path }),
  refreshPath: (path: string) => invoke<DirEntry[]>('refresh_path', { path }),

  getGitStatuses: (paths: string[]) => invoke<GitStatus[]>('get_git_statuses', { paths }),
  getGitStatus: (path: string) => invoke<GitStatus>('get_git_status', { path }),
  getRepoDetail: (path: string, refreshStatus = false) =>
    invoke<RepoDetail>('get_repo_detail', { path, refreshStatus }),
  getRepoFamily: (commonDir: string) => invoke<RepoFamily>('get_repo_family', { commonDir }),

  watchRoot: (rootId: string) => invoke<boolean>('watch_root', { rootId }),
  unwatchRoot: (rootId: string) => invoke<void>('unwatch_root', { rootId }),

  listThemes: () => invoke<ThemeEntry[]>('list_themes'),
  readThemeFile: (name: string) => invoke<string | null>('read_theme_file', { name }),
  readThemeAsset: (file: string, path: string) =>
    invoke<ThemeAsset | null>('read_theme_asset', { file, path }),
  readThemeSource: (path: string) => invoke<string>('read_theme_source', { path }),
  themesDirectory: () => invoke<string>('themes_directory'),
  importTheme: (path: string, assets: string[]) =>
    invoke<ThemeEntry>('import_theme', { path, assets }),
  removeTheme: (name: string) => invoke<void>('remove_theme', { name }),

  getPreferences: () => invoke<Preferences>('get_preferences'),
  setPreferences: (preferences: Preferences) =>
    invoke<Preferences>('set_preferences', { preferences }),
  getRuntimeInfo: () => invoke<RuntimeInfo>('get_runtime_info'),

  revealPath: (path: string) => invoke<void>('reveal_path', { path }),
  openInTerminal: (path: string) => invoke<void>('open_in_terminal', { path }),
  openTerminal: (id: string, cwd: string, cols: number, rows: number) =>
    invoke<void>('terminal_open', { id, cwd, cols, rows }),
  writeTerminal: (id: string, data: string) => invoke<void>('terminal_write', { id, data }),
  resizeTerminal: (id: string, cols: number, rows: number) =>
    invoke<void>('terminal_resize', { id, cols, rows }),
  ackTerminal: (id: string, bytes: number) => invoke<void>('terminal_ack', { id, bytes }),
  closeTerminal: (id: string) => invoke<void>('terminal_close', { id }),
  setTerminalDiagnostics: (enabled: boolean) =>
    invoke<void>('terminal_diagnostics_set', { enabled }),
  terminalDiagnosticsSnapshot: () =>
    invoke<TerminalDiagnosticEvent[]>('terminal_diagnostics_snapshot'),
  clearTerminalDiagnostics: () => invoke<void>('terminal_diagnostics_clear'),
  openFile: (path: string) => invoke<void>('open_file', { path }),
  trashPath: (path: string) => invoke<'trashed' | 'deleted'>('trash_path', { path }),
  readFilePreview: (path: string) => invoke<FilePreview>('read_file_preview', { path }),
  readImagePreview: (path: string) => invoke<ImagePreview>('read_image_preview', { path }),
  readPdfPreview: (path: string) => invoke<PdfPreview>('read_pdf_preview', { path }),
  openUrl: (url: string) => invoke<void>('open_url', { url }),
  listEditors: () => invoke<EditorInfo[]>('list_editors'),
  openInEditor: (path: string, editorId: string) =>
    invoke<void>('open_in_editor', { path, editorId }),
  listOpenWithApps: (path: string) => invoke<OpenWithApp[]>('list_open_with_apps', { path }),
  prepareOpenWithIcon: (path: string) => invoke<string>('prepare_open_with_icon', { path }),
  fileManagerIcon: () => invoke<string | null>('file_manager_icon'),
  prepareOpenWithApplication: (path: string) =>
    invoke<OpenWithApp>('prepare_open_with_application', { path }),
  openWithApp: (path: string, appId: string) => invoke<void>('open_with_app', { path, appId }),
  createDirectory: (parent: string, name: string) =>
    invoke<string>('create_directory', { parent, name }),
  renamePath: (path: string, newName: string) => invoke<string>('rename_path', { path, newName }),
  movePath: (path: string, destination: string, expectedId?: string) =>
    invoke<{ path: string; id: string | null }>('move_path', { path, destination, expectedId }),
  fileDragViewportOrigin: () => invoke<[number, number]>('file_drag_viewport_origin'),
  startFileDrag: (path: string, preview: string, sessionId: number) =>
    invoke<void>('start_file_drag', { path, preview, sessionId }),
  duplicatePath: (path: string, newName: string) =>
    invoke<string>('duplicate_path', { path, newName }),
  forceDeletePath: (path: string) => invoke<void>('force_delete_path', { path }),

  getGitChanges: (path: string, refreshStatus = false) =>
    invoke<ChangesSummary>('get_git_changes', { path, refreshStatus }),
  getGitLog: (path: string, limit: number, skip: number, all: boolean) =>
    invoke<GitCommit[]>('get_git_log', { path, limit, skip, all }),
  getGitCommit: (path: string, hash: string) =>
    invoke<CommitDetail>('get_git_commit', { path, hash }),
  getGitDiff: (path: string, scope: string, target?: string | null, file?: string | null) =>
    invoke<DiffResult>('get_git_diff', { path, scope, target: target ?? null, file: file ?? null }),
  getGitRefs: (path: string) => invoke<GitRefs>('get_git_refs', { path }),
  getGitFileHistory: (path: string, file: string, limit: number) =>
    invoke<GitCommit[]>('get_git_file_history', { path, file, limit }),
  getGitStashes: (path: string) => invoke<StashEntry[]>('get_git_stashes', { path }),
  preflightWorktreeRemove: (path: string) =>
    invoke<WorktreePreflight>('preflight_worktree_remove', { path }),
  runGitOperation: (operation: GitOperation) =>
    invoke<OperationResult>('run_git_operation', { operation }),
  listOperations: (limit: number) => invoke<OperationRecord[]>('list_operations', { limit }),
};

export interface NormalizedError {
  code: string;
  message: string;
  detail?: string;
}

/**
 * Human-readable explanation for the backend error codes that need more
 * context than the raw message carries.
 */
const CODE_HINTS: Partial<Record<string, MessageId>> = {
  git_timeout: 'ipc.gitTimeout',
  git_output_too_large: 'ipc.gitOutputTooLarge',
  git_not_found: 'ipc.gitNotFound',
  path_not_found: 'ipc.pathNotFound',
  not_a_repository: 'ipc.notARepository',
};

export function normalizeError(error: unknown): NormalizedError {
  if (typeof error === 'string') {
    return { code: 'error', message: error };
  }
  if (error && typeof error === 'object') {
    const record = error as Record<string, unknown>;
    const code = typeof record.code === 'string' ? record.code : 'error';
    const message =
      typeof record.message === 'string'
        ? record.message
        : error instanceof Error
          ? error.message
          : JSON.stringify(error);
    const detail = typeof record.detail === 'string' ? record.detail : undefined;
    return { code, message, detail };
  }
  return { code: 'error', message: String(error) };
}

export function errorMessage(error: unknown): string {
  const normalized = normalizeError(error);
  const body = normalized.detail
    ? `${normalized.message}\n${normalized.detail}`
    : normalized.message;
  const hint = CODE_HINTS[normalized.code];
  return hint && Object.hasOwn(CODE_HINTS, normalized.code) ? `${body}\n${t(hint)}` : body;
}
