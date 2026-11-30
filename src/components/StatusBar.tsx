import { Box, Group, Loader, Stack, Text, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconGitBranch, IconTerminal2 } from '@tabler/icons-react';
import { useAppStore } from '@/stores/app-store';
import { formatDuration } from '@/lib/format';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';
import type { ScanIssue } from '@/lib/types';

const messages = {
  scanning: { en: 'Scanning…', 'zh-CN': '正在扫描…' },
  scanSummary: {
    en: '{dirs} dirs · {repos} repos · {worktrees} linked worktrees',
    'zh-CN': '{dirs} 个目录 · {repos} 个仓库 · {worktrees} 个 linked worktree',
  },
  scanSummaryWithSubmodules: {
    en: '{dirs} dirs · {repos} repos · {worktrees} linked worktrees · {submodules} {submoduleLabel}',
    'zh-CN':
      '{dirs} 个目录 · {repos} 个仓库 · {worktrees} 个 linked worktree · {submodules} 个子模块',
  },
  submoduleSingular: { en: 'submodule', 'zh-CN': '子模块' },
  submodulePlural: { en: 'submodules', 'zh-CN': '子模块' },
  notScanned: { en: 'Not scanned yet', 'zh-CN': '尚未扫描' },
  moreIssues: { en: '+{count} more issues', 'zh-CN': '还有 {count} 个问题' },
  issueSingular: { en: '{count} issue', 'zh-CN': '{count} 个问题' },
  issuePlural: { en: '{count} issues', 'zh-CN': '{count} 个问题' },
  noRootSelected: { en: 'No root selected', 'zh-CN': '未选择根目录' },
  watcherActive: { en: 'File system watcher is active', 'zh-CN': '文件系统监听已启用' },
  watcherStarting: {
    en: 'Watcher is starting or unavailable',
    'zh-CN': '监听正在启动或不可用',
  },
  watcherDisabled: {
    en: 'Watching is disabled in settings',
    'zh-CN': '已在设置中禁用监听',
  },
  watching: { en: 'Watching', 'zh-CN': '监听中' },
  manual: { en: 'Manual', 'zh-CN': '手动' },
  gitVersion: { en: 'Git {version}', 'zh-CN': 'Git {version}' },
  gitNotFound: { en: 'not found', 'zh-CN': '未找到' },
  terminalTooltip: {
    en: 'An integrated terminal is running in the bottom panel',
    'zh-CN': '内置终端正在底部面板中运行',
  },
  terminalLabel: { en: 'Terminal', 'zh-CN': '终端' },
} satisfies Record<string, LocalizedMessage>;

export function StatusBar() {
  const scan = useAppStore((state) => state.scan);
  const scanning = useAppStore((state) => state.scanning);
  const runtime = useAppStore((state) => state.runtime);
  const prefs = useAppStore((state) => state.prefs);
  const roots = useAppStore((state) => state.roots);
  const activeRootId = useAppStore((state) => state.activeRootId);
  const activeRoot = roots.find((root) => root.id === activeRootId);
  const terminalOpen = useAppStore((state) => state.terminalOpen);
  const { t } = useI18n();

  const issues: ScanIssue[] = scan?.issues ?? [];
  const watching = Boolean(prefs?.watchEnabled && scan?.watchActive);

  const scanSummary = scan
    ? t(scan.submodules ? messages.scanSummaryWithSubmodules : messages.scanSummary, {
        dirs: scan.scanned.toLocaleString(),
        repos: scan.repos,
        worktrees: scan.worktrees,
        submodules: scan.submodules,
        submoduleLabel: t(
          scan.submodules === 1 ? messages.submoduleSingular : messages.submodulePlural,
        ),
      })
    : t(messages.notScanned);

  return (
    <div className="dd-footer">
      <Group gap={7} wrap="nowrap" style={{ minWidth: 0 }}>
        {scanning ? (
          <Loader size={10} color="indigo" />
        ) : (
          <IconGitBranch size={11} stroke={1.8} color="var(--mantine-color-dimmed)" />
        )}
        <Text span size="10.5px" style={{ whiteSpace: 'nowrap' }}>
          {scanning ? t(messages.scanning) : scanSummary}
        </Text>
        {scan && !scanning && (
          <Text span size="10.5px" c="dimmed" style={{ whiteSpace: 'nowrap' }}>
            · {formatDuration(scan.durationMs)}
          </Text>
        )}
        {issues.length > 0 && (
          <Tooltip
            multiline
            maw={440}
            label={
              <Stack gap={3}>
                {issues.slice(0, 8).map((issue, index) => (
                  <Text key={`${issue.path}-${index}`} size="10.5px">
                    <strong>{issue.code}</strong> · {issue.path} — {issue.message}
                  </Text>
                ))}
                {issues.length > 8 && (
                  <Text size="10.5px" c="dimmed">
                    {t(messages.moreIssues, { count: issues.length - 8 })}
                  </Text>
                )}
              </Stack>
            }
          >
            <Group gap={3} wrap="nowrap" style={{ cursor: 'help' }}>
              <IconAlertTriangle size={11} color="var(--mantine-color-yellow-6)" />
              <Text span size="10.5px" c="yellow.6">
                {t(issues.length === 1 ? messages.issueSingular : messages.issuePlural, {
                  count: issues.length,
                })}
              </Text>
            </Group>
          </Tooltip>
        )}
      </Group>

      <Box style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden' }}>
        <Text className="dd-path" ta="center" title={activeRoot?.path}>
          {activeRoot?.path ?? t(messages.noRootSelected)}
        </Text>
      </Box>

      <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
        <Tooltip
          label={
            watching
              ? t(messages.watcherActive)
              : prefs?.watchEnabled
                ? t(messages.watcherStarting)
                : t(messages.watcherDisabled)
          }
        >
          <Group gap={5} wrap="nowrap">
            <span
              className="dd-status-dot"
              data-active={watching ? 'true' : 'false'}
              aria-hidden="true"
            />
            <Text span size="10.5px">
              {watching ? t(messages.watching) : t(messages.manual)}
            </Text>
          </Group>
        </Tooltip>
        <span className="dd-footer-divider" aria-hidden="true" />
        <Text span size="10.5px" c="dimmed">
          {t(messages.gitVersion, { version: runtime?.gitVersion ?? t(messages.gitNotFound) })}
        </Text>
        {terminalOpen && activeRootId && (
          <>
            <span className="dd-footer-divider" aria-hidden="true" />
            <Tooltip label={t(messages.terminalTooltip)}>
              <Group gap={3} wrap="nowrap">
                <IconTerminal2 size={10} />
                <Text span size="10.5px">
                  {t(messages.terminalLabel)}
                </Text>
              </Group>
            </Tooltip>
          </>
        )}
      </Group>
    </div>
  );
}
