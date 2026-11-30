import { ActionIcon, Menu, Select, Text, TextInput, Tooltip } from '@mantine/core';
import {
  IconCheck,
  IconCommand,
  IconDots,
  IconLayoutSidebarRight,
  IconMoon,
  IconRefresh,
  IconSearch,
  IconSettings,
  IconSun,
  IconTerminal2,
  IconX,
} from '@tabler/icons-react';
import { useAppStore } from '@/stores/app-store';
import { DEFAULT_UI_THEME_ID, partnerThemeId, useUiTheme } from '@/themes';
import type { FilterMode } from '@/lib/types';
import { modKeyLabel } from '@/lib/format';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';

const messages = {
  allPaths: { en: 'All paths', 'zh-CN': '全部路径' },
  repositories: { en: 'Repositories', 'zh-CN': '仓库' },
  withChanges: { en: 'With changes', 'zh-CN': '有改动' },
  needsAttention: { en: 'Needs attention', 'zh-CN': '需要关注' },
  workspaceControlsRegion: { en: 'Workspace controls', 'zh-CN': '工作区控件' },
  findPlaceholder: { en: 'Find a path or branch…', 'zh-CN': '查找路径或分支…' },
  filterTreeAria: { en: 'Filter tree', 'zh-CN': '筛选树' },
  clearFilterAria: { en: 'Clear filter', 'zh-CN': '清除筛选' },
  filterByKindAria: { en: 'Filter by kind', 'zh-CN': '按类型筛选' },
  rescanRoot: { en: 'Rescan root', 'zh-CN': '重新扫描根目录' },
  hideTerminal: { en: 'Hide terminal ({mod}J)', 'zh-CN': '隐藏终端（{mod}J）' },
  showTerminal: { en: 'Show terminal ({mod}J)', 'zh-CN': '显示终端（{mod}J）' },
  addRootForTerminal: {
    en: 'Add a root to open the terminal',
    'zh-CN': '添加根目录后可打开终端',
  },
  toggleTerminalAria: { en: 'Toggle terminal', 'zh-CN': '切换终端' },
  hideDetails: { en: 'Hide details', 'zh-CN': '隐藏详情' },
  showDetails: { en: 'Show details', 'zh-CN': '显示详情' },
  toggleDetailsAria: { en: 'Toggle details panel', 'zh-CN': '切换详情面板' },
  commandPaletteAria: { en: 'Command palette', 'zh-CN': '命令面板' },
  switchToLightTheme: { en: 'Switch to a light theme', 'zh-CN': '切换到浅色主题' },
  switchToDarkTheme: { en: 'Switch to a dark theme', 'zh-CN': '切换到深色主题' },
  switchSchemeAria: { en: 'Switch to the other scheme', 'zh-CN': '切换配色方案' },
  settings: { en: 'Settings', 'zh-CN': '设置' },
  moreActionsAria: { en: 'More workspace actions', 'zh-CN': '更多工作区操作' },
  commandPaletteItem: { en: 'Command palette · {mod}K', 'zh-CN': '命令面板 · {mod}K' },
  switchToSchemeTheme: { en: 'Switch to {scheme} theme', 'zh-CN': '切换到{scheme}主题' },
  lightScheme: { en: 'light', 'zh-CN': '浅色' },
  darkScheme: { en: 'dark', 'zh-CN': '深色' },
  filterPathsLabel: { en: 'Filter paths', 'zh-CN': '筛选路径' },
} satisfies Record<string, LocalizedMessage>;

const FILTERS: { value: FilterMode; label: LocalizedMessage }[] = [
  { value: 'all', label: messages.allPaths },
  { value: 'repositories', label: messages.repositories },
  { value: 'dirty', label: messages.withChanges },
  { value: 'broken', label: messages.needsAttention },
];

export function AppHeader({ onOpenSpotlight }: { onOpenSpotlight: () => void }) {
  const search = useAppStore((state) => state.search);
  const setSearch = useAppStore((state) => state.setSearch);
  const filter = useAppStore((state) => state.filter);
  const setFilter = useAppStore((state) => state.setFilter);
  const scanning = useAppStore((state) => state.scanning);
  const scanActive = useAppStore((state) => state.scanActive);
  const prefs = useAppStore((state) => state.prefs);
  const savePreferences = useAppStore((state) => state.savePreferences);
  const detailOpen = useAppStore((state) => state.detailOpen);
  const toggleDetail = useAppStore((state) => state.toggleDetail);
  const openSettings = useAppStore((state) => state.openSettings);
  const terminalOpen = useAppStore((state) => state.terminalOpen);
  const terminalAvailable = useAppStore((state) => state.activeRootId !== null);
  const toggleTerminal = useAppStore((state) => state.toggleTerminal);
  const uiTheme = useUiTheme();
  const { t } = useI18n();

  const toggleTheme = () => {
    if (!prefs) return;
    const next = partnerThemeId(prefs.uiTheme ?? DEFAULT_UI_THEME_ID, uiTheme.type);
    if (next !== prefs.uiTheme) void savePreferences({ ...prefs, uiTheme: next }, false);
  };

  const terminalTooltip = !terminalAvailable
    ? t(messages.addRootForTerminal)
    : terminalOpen
      ? t(messages.hideTerminal, { mod: modKeyLabel() })
      : t(messages.showTerminal, { mod: modKeyLabel() });

  return (
    <div className="dd-header">
      <div
        className="dd-header-inner"
        role="region"
        aria-label={t(messages.workspaceControlsRegion)}
      >
        <div className="dd-brand">
          <img
            src="/icon.png"
            alt=""
            width={20}
            height={20}
            className="dd-brand-mark"
            draggable={false}
          />
          <Text className="dd-brand-text">DirDeck</Text>
        </div>
        <TextInput
          size="xs"
          value={search}
          onChange={(event) => setSearch(event.currentTarget.value)}
          placeholder={t(messages.findPlaceholder)}
          aria-label={t(messages.filterTreeAria)}
          leftSection={<IconSearch size={13} />}
          rightSectionPointerEvents="all"
          rightSection={
            search ? (
              <ActionIcon
                size={18}
                aria-label={t(messages.clearFilterAria)}
                onClick={() => setSearch('')}
              >
                <IconX size={11} />
              </ActionIcon>
            ) : null
          }
          className="dd-path-search"
        />
        <Select
          size="xs"
          value={filter}
          onChange={(value) => setFilter((value as FilterMode) ?? 'all')}
          data={FILTERS.map((item) => ({ value: item.value, label: t(item.label) }))}
          allowDeselect={false}
          aria-label={t(messages.filterByKindAria)}
          comboboxProps={{ withinPortal: true }}
          className="dd-kind-filter"
        />
        <div className="dd-workspace-actions">
          <Tooltip label={t(messages.rescanRoot)} position="bottom">
            <ActionIcon
              size={26}
              variant="subtle"
              aria-label={t(messages.rescanRoot)}
              onClick={() => void scanActive()}
              disabled={scanning || !terminalAvailable}
            >
              <IconRefresh size={14} className={scanning ? 'dd-spin' : undefined} />
            </ActionIcon>
          </Tooltip>
          <span className="dd-toolbar-divider" aria-hidden="true" />
          <Tooltip label={terminalTooltip} position="bottom">
            <ActionIcon
              size={26}
              variant={terminalOpen ? 'light' : 'subtle'}
              color={terminalOpen ? undefined : 'gray'}
              aria-label={t(messages.toggleTerminalAria)}
              aria-pressed={terminalOpen}
              onClick={toggleTerminal}
              disabled={!terminalAvailable}
            >
              <IconTerminal2 size={15} />
            </ActionIcon>
          </Tooltip>
          <Tooltip
            label={t(detailOpen ? messages.hideDetails : messages.showDetails)}
            position="bottom"
          >
            <ActionIcon
              size={26}
              variant={detailOpen ? 'light' : 'subtle'}
              color={detailOpen ? undefined : 'gray'}
              aria-label={t(messages.toggleDetailsAria)}
              aria-pressed={detailOpen}
              onClick={toggleDetail}
            >
              <IconLayoutSidebarRight size={15} />
            </ActionIcon>
          </Tooltip>
        </div>
        <div className="dd-header-utilities">
          <Tooltip label={t(messages.commandPaletteItem, { mod: modKeyLabel() })} position="bottom">
            <button
              type="button"
              className="dd-command-trigger"
              onClick={onOpenSpotlight}
              aria-label={t(messages.commandPaletteAria)}
            >
              <IconCommand size={14} />
            </button>
          </Tooltip>
          <Tooltip
            position="bottom"
            label={
              uiTheme.type === 'dark'
                ? t(messages.switchToLightTheme)
                : t(messages.switchToDarkTheme)
            }
          >
            <ActionIcon
              size={26}
              variant="subtle"
              aria-label={t(messages.switchSchemeAria)}
              onClick={toggleTheme}
            >
              {uiTheme.type === 'dark' ? <IconSun size={15} /> : <IconMoon size={15} />}
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.settings)} position="bottom">
            <ActionIcon
              size={26}
              variant="subtle"
              aria-label={t(messages.settings)}
              onClick={openSettings}
            >
              <IconSettings size={15} />
            </ActionIcon>
          </Tooltip>
        </div>
        <Menu position="bottom-end" withinPortal width={228}>
          <Menu.Target>
            <ActionIcon
              className="dd-header-overflow"
              size={26}
              variant="subtle"
              aria-label={t(messages.moreActionsAria)}
            >
              <IconDots size={15} />
            </ActionIcon>
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Item leftSection={<IconCommand size={14} />} onClick={onOpenSpotlight}>
              {t(messages.commandPaletteItem, { mod: modKeyLabel() })}
            </Menu.Item>
            <Menu.Item
              leftSection={uiTheme.type === 'dark' ? <IconSun size={14} /> : <IconMoon size={14} />}
              onClick={toggleTheme}
            >
              {t(messages.switchToSchemeTheme, {
                scheme: t(uiTheme.type === 'dark' ? messages.lightScheme : messages.darkScheme),
              })}
            </Menu.Item>
            <Menu.Item leftSection={<IconSettings size={14} />} onClick={openSettings}>
              {t(messages.settings)}
            </Menu.Item>
            <Menu.Divider />
            <Menu.Label>{t(messages.filterPathsLabel)}</Menu.Label>
            {FILTERS.map((item) => (
              <Menu.Item
                key={item.value}
                leftSection={filter === item.value ? <IconCheck size={14} /> : undefined}
                onClick={() => setFilter(item.value)}
              >
                {t(item.label)}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      </div>
    </div>
  );
}
