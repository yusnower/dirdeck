import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ActionIcon,
  Badge,
  Button,
  Group,
  Modal,
  NumberInput,
  SegmentedControl,
  Select,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Tooltip,
} from '@mantine/core';
import { modals } from '@mantine/modals';
import { open } from '@tauri-apps/plugin-dialog';
import { notifications } from '@mantine/notifications';
import {
  IconActivity,
  IconApps,
  IconCopy,
  IconFolder,
  IconFolders,
  IconHistory,
  IconPalette,
  IconPlus,
  IconSearch,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import { useAppStore } from '@/stores/app-store';
import type { Preferences } from '@/lib/types';
import { errorMessage, ipc } from '@/lib/ipc';
import { formatRelative, isMacPlatform } from '@/lib/format';
import { copyPath, copyText, pickAndAddRoot } from '@/lib/actions';
import { useI18n, type Locale, type LocalizedMessage } from '@/lib/i18n';
import { terminalDiagnostics } from '@/features/terminal/terminal-diagnostics';
import {
  assetPathsOf,
  DEFAULT_CODE_THEME_ID,
  DEFAULT_ICON_THEME_ID,
  DEFAULT_UI_THEME_ID,
  refreshThemes,
  themeOptions,
  useIconThemes,
  useThemes,
} from '@/themes';
import { parseJsonc } from '@/themes/parse';
import {
  DEFAULT_CODE_FONT_SIZE,
  DEFAULT_MONO_FONT,
  DEFAULT_UI_FONT,
  DEFAULT_UI_FONT_SIZE,
  IS_WINDOWS,
  MAX_CODE_FONT_SIZE,
  MAX_UI_FONT_SIZE,
  MIN_CODE_FONT_SIZE,
  MIN_UI_FONT_SIZE,
  MONO_FONTS,
  UI_FONTS,
  uiScaleFromSize,
} from '@/lib/fonts';

import { OpenWithSettings } from './OpenWithSettings';

/**
 * The strings of the page, in English and Simplified Chinese.
 *
 * `t` picks the half that matches the current locale; placeholders like
 * `{name}` are filled from the values passed to it.
 */
const M = {
  settingsTitle: { en: 'Settings', 'zh-CN': '设置' },
  closeSettings: { en: 'Close settings', 'zh-CN': '关闭设置' },
  settingsSections: { en: 'Settings sections', 'zh-CN': '设置分区' },
  loadingPreferences: { en: 'Loading preferences…', 'zh-CN': '正在加载偏好设置…' },

  sectionRoots: { en: 'Root directories', 'zh-CN': '根目录' },
  sectionAppearance: { en: 'Appearance', 'zh-CN': '外观' },
  sectionScanning: { en: 'Scanning & watching', 'zh-CN': '扫描与监听' },
  sectionOpenWith: { en: 'Open with', 'zh-CN': '打开方式' },
  sectionDiagnostics: { en: 'Diagnostics', 'zh-CN': '诊断' },
  sectionOperations: { en: 'Recent operations', 'zh-CN': '最近操作' },

  noRoots: { en: 'No roots registered.', 'zh-CN': '尚未注册根目录。' },
  activeRootBadge: { en: 'active', 'zh-CN': '当前' },
  copyRootPath: { en: 'Copy path', 'zh-CN': '复制路径' },
  copyRootPathAria: { en: 'Copy root path', 'zh-CN': '复制根目录路径' },
  removeRootTooltip: { en: 'Remove root', 'zh-CN': '移除根目录' },
  addRootDirectory: { en: 'Add root directory', 'zh-CN': '添加根目录' },
  removeRootTitle: { en: 'Remove root?', 'zh-CN': '移除根目录？' },
  removeRootPrompt: { en: 'Remove {name}?', 'zh-CN': '移除 {name}？' },
  removeRootNote: {
    en: 'The folder on disk is not deleted.',
    'zh-CN': '磁盘上的文件夹不会被删除。',
  },
  remove: { en: 'Remove', 'zh-CN': '移除' },
  cancel: { en: 'Cancel', 'zh-CN': '取消' },

  language: { en: 'Language', 'zh-CN': '语言' },
  languageEnglish: { en: 'English', 'zh-CN': 'English' },
  languageChinese: { en: '简体中文', 'zh-CN': '简体中文' },
  interfaceTheme: { en: 'Interface theme', 'zh-CN': '界面主题' },
  interfaceThemeDesc: {
    en: 'The colours of the window: the panels, the tree and the text. Taken from the VS Code themes.',
    'zh-CN': '窗口的颜色：面板、目录树和文字。取自 VS Code 主题。',
  },
  codeTheme: { en: 'Code theme', 'zh-CN': '代码主题' },
  codeThemeDesc: {
    en: 'The source view, the diff viewer and the terminal, with the syntax colours of the theme. Independent of the interface theme.',
    'zh-CN': '源代码视图、差异查看器和终端使用该主题的语法高亮颜色，与界面主题相互独立。',
  },
  iconTheme: { en: 'Icon theme', 'zh-CN': '图标主题' },
  iconThemeDesc: {
    en: 'The icons of the files and the folders. A theme of VS Code brings its own images or its own font; everything it does not name keeps the icon of the app.',
    'zh-CN': '文件和文件夹的图标。VS Code 主题可以自带图片或字体；未涵盖的条目保留应用自带图标。',
  },
  themes: { en: 'Themes', 'zh-CN': '主题' },
  themesDesc: {
    en: 'Any VS Code colour theme can be added. The file is copied into the themes folder of the app, so it stays there.',
    'zh-CN': '可以添加任何 VS Code 配色主题。文件会被复制到应用的主题文件夹中，以便长期保留。',
  },
  addTheme: { en: 'Add theme', 'zh-CN': '添加主题' },
  themesFolder: { en: 'Themes folder: {folder}', 'zh-CN': '主题文件夹：{folder}' },
  defaultIcons: { en: 'The icons of DirDeck', 'zh-CN': 'DirDeck 默认图标' },
  removeTheme: { en: 'Remove this theme', 'zh-CN': '移除此主题' },
  interfaceFont: { en: 'Interface font', 'zh-CN': '界面字体' },
  interfaceFontDesc: {
    en: 'The font of the interface and the tree. Sans-serif, like an editor sidebar.',
    'zh-CN': '界面和目录树使用的字体。无衬线，如同编辑器的侧边栏。',
  },
  codeFont: { en: 'Code font', 'zh-CN': '代码字体' },
  codeFontDesc: {
    en: 'The font of the source view, the paths and the diff.',
    'zh-CN': '源代码视图、路径和差异视图使用的字体。',
  },
  codeSize: { en: 'Code size', 'zh-CN': '代码字号' },
  codeSizeDesc: {
    en: 'The size of the text in the source view, the diff viewer and the terminal. The code is read for hours, so it does not follow the size of the interface.',
    'zh-CN':
      '源代码视图、差异查看器和终端中的文字大小。代码往往需要长时间阅读，因此不跟随界面大小。',
  },
  interfaceSize: { en: 'Interface size', 'zh-CN': '界面字号' },
  interfaceSizeDesc: {
    en: 'The size of the interface text. The tree and the panels scale with it; the code has a size of its own.',
    'zh-CN': '界面文字的大小。目录树和面板会随之缩放；代码有独立的字号。',
  },
  rowDensity: { en: 'Row density', 'zh-CN': '行密度' },
  densityCompact: { en: 'Compact', 'zh-CN': '紧凑' },
  densityComfortable: { en: 'Comfortable', 'zh-CN': '宽松' },

  watchRoots: { en: 'Watch expanded roots', 'zh-CN': '监听已展开的根目录' },
  watchRootsDesc: {
    en: 'Debounced filesystem events keep dirty state and branches fresh.',
    'zh-CN': '经防抖处理的文件系统事件，让未提交状态和分支保持最新。',
  },
  scanDepth: { en: 'Topology scan depth', 'zh-CN': '拓扑扫描深度' },
  scanDepthDesc: {
    en: '0 = root only, 1 = one level below root. Deeper folders load lazily.',
    'zh-CN': '0 = 仅根目录，1 = 根目录下一层。更深的文件夹按需加载。',
  },
  refreshInterval: { en: 'Status refresh interval', 'zh-CN': '状态刷新间隔' },
  refreshIntervalDesc: {
    en: 'How often visible repositories are polled, in seconds.',
    'zh-CN': '可见仓库的轮询频率（秒）。',
  },
  ignoredNames: { en: 'Ignored folder names', 'zh-CN': '忽略的文件夹名称' },
  ignoredNamesDesc: {
    en: 'One per line. These folders are never scanned.',
    'zh-CN': '每行一个。这些文件夹不会被扫描。',
  },
  ignoredGlobs: { en: 'Ignored globs', 'zh-CN': '忽略的 glob 规则' },
  ignoredGlobsDesc: {
    en: 'One glob per line, matched against folder names or paths.',
    'zh-CN': '每行一条 glob，与文件夹名称或路径匹配。',
  },
  gitExecutable: { en: 'Git executable', 'zh-CN': 'Git 可执行文件' },
  gitExecutableDesc: {
    en: 'Leave empty to use `git` from PATH.',
    'zh-CN': '留空则使用 PATH 中的 `git`。',
  },

  chooseThemeTitle: { en: 'Choose a VS Code theme', 'zh-CN': '选择 VS Code 主题' },
  themeFileFilter: { en: 'Theme', 'zh-CN': '主题' },
  themeAdded: { en: 'The theme was added', 'zh-CN': '主题已添加' },

  version: { en: 'Version', 'zh-CN': '版本' },
  git: { en: 'Git', 'zh-CN': 'Git' },
  platform: { en: 'Platform', 'zh-CN': '平台' },
  dataDir: { en: 'Data dir', 'zh-CN': '数据目录' },
  notFound: { en: 'not found', 'zh-CN': '未找到' },
  copyDataDirectory: { en: 'Copy data directory', 'zh-CN': '复制数据目录' },

  terminalDiagnostics: { en: 'Terminal input logging', 'zh-CN': '终端输入日志' },
  terminalDiagnosticsDesc: {
    en: 'Records the raw keystrokes of the terminal so a typing problem can be reproduced and reported. Off by default.',
    'zh-CN': '记录终端的原始按键内容，用于复现并反馈输入问题。默认关闭。',
  },
  terminalDiagnosticsWarning: {
    en: 'The log holds the raw keystrokes of the terminal and can contain passwords or other sensitive text. Check the report before sharing it.',
    'zh-CN': '日志包含终端的原始按键内容，可能含有密码等敏感文本。分享报告前请先检查。',
  },
  terminalDiagnosticsNotes: {
    en: 'The log stays in memory until the app restarts. The standard report includes event timing and stages. Copy a raw report only when the original input is needed.',
    'zh-CN':
      '日志保存在内存中，应用重启后清空。标准报告包含事件时间和阶段。需要原始输入时，可以单独复制原始报告。',
  },
  copyDiagnosticReport: { en: 'Copy diagnostic report', 'zh-CN': '复制诊断报告' },
  copyRawDiagnosticReport: { en: 'Copy raw report', 'zh-CN': '复制原始报告' },
  clearDiagnosticLog: { en: 'Clear', 'zh-CN': '清空' },
  diagnosticReportCopied: { en: 'Diagnostic report copied', 'zh-CN': '诊断报告已复制' },
  terminalDiagnosticsUpdateFailed: {
    en: 'Could not update terminal input logging',
    'zh-CN': '无法更新终端输入日志',
  },
  terminalDiagnosticsCopyFailed: {
    en: 'Could not build the diagnostic report',
    'zh-CN': '无法生成诊断报告',
  },
  terminalDiagnosticsClearFailed: {
    en: 'Could not clear the diagnostic log',
    'zh-CN': '无法清空诊断日志',
  },

  noOperations: { en: 'No Git operations yet.', 'zh-CN': '尚无 Git 操作。' },
  showAll: { en: 'Show all {count}', 'zh-CN': '显示全部 {count} 条' },

  unsavedChanges: {
    en: 'There are changes that are not saved yet.',
    'zh-CN': '有尚未保存的更改。',
  },
  everythingSaved: { en: 'Everything is saved.', 'zh-CN': '所有更改均已保存。' },
  save: { en: 'Save', 'zh-CN': '保存' },
} satisfies Record<string, LocalizedMessage>;

/**
 * The files a theme needs: the images and the fonts of an icon theme.
 *
 * They are relative to the theme file and may be in a folder of their own,
 * so they are resolved against the folder of the theme.
 */
function themeAssets(content: string, themePath: string): string[] {
  let parsed: unknown;
  try {
    parsed = parseJsonc(content);
  } catch {
    return [];
  }
  const folder = themePath.slice(0, themePath.lastIndexOf('/'));
  return assetPathsOf(parsed).map((path) => joinPath(folder, path));
}

/** Join a path to a folder, walking out of it when the path says so. */
function joinPath(folder: string, relative: string): string {
  const parts = folder.split('/');
  for (const segment of relative.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      parts.pop();
      continue;
    }
    parts.push(segment);
  }
  return parts.join('/');
}

/** The sections of the page, in the order they appear. */
const SECTIONS: {
  id: string;
  label: LocalizedMessage;
  icon: typeof IconFolders;
}[] = [
  { id: 'roots', label: M.sectionRoots, icon: IconFolders },
  { id: 'appearance', label: M.sectionAppearance, icon: IconPalette },
  { id: 'scanning', label: M.sectionScanning, icon: IconSearch },
  { id: 'open-with', label: M.sectionOpenWith, icon: IconApps },
  { id: 'diagnostics', label: M.sectionDiagnostics, icon: IconActivity },
  { id: 'operations', label: M.sectionOperations, icon: IconHistory },
];

/** How many operations the history shows before it is expanded. */
const VISIBLE_OPERATIONS = 5;

function SettingRow({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="dd-settings-row">
      <div className="dd-settings-row-info">
        <div className="dd-settings-row-title">{title}</div>
        {description && <div className="dd-settings-row-desc">{description}</div>}
      </div>
      <div className="dd-settings-row-control">{children}</div>
    </div>
  );
}

/** The button that removes a theme the user brought along. */
function RemoveThemeButton({ onClick }: { onClick: () => void }) {
  const { t } = useI18n();
  return (
    <Tooltip label={t(M.removeTheme)}>
      <ActionIcon
        size={24}
        variant="subtle"
        color="gray"
        aria-label={t(M.removeTheme)}
        onClick={onClick}
      >
        <IconTrash size={12} />
      </ActionIcon>
    </Tooltip>
  );
}

export function SettingsPage() {
  const opened = useAppStore((state) => state.settingsOpen);
  const closeSettings = useAppStore((state) => state.closeSettings);
  const prefs = useAppStore((state) => state.prefs);
  const savePreferences = useAppStore((state) => state.savePreferences);
  const roots = useAppStore((state) => state.roots);
  const activeRootId = useAppStore((state) => state.activeRootId);
  const removeRoot = useAppStore((state) => state.removeRoot);
  const runtime = useAppStore((state) => state.runtime);
  const platform =
    runtime?.platform ?? (IS_WINDOWS ? 'windows' : isMacPlatform() ? 'macos' : 'linux');
  const { t, locale, setLocale } = useI18n();

  const [form, setForm] = useState<Preferences | null>(null);
  const [ignoreNamesText, setIgnoreNamesText] = useState('');
  const [ignoreGlobsText, setIgnoreGlobsText] = useState('');
  const [saving, setSaving] = useState(false);
  const [activeSection, setActiveSection] = useState(SECTIONS[0].id);
  const [showAllOperations, setShowAllOperations] = useState(false);
  const [themesFolder, setThemesFolder] = useState('');
  const [terminalLogging, setTerminalLogging] = useState(() => terminalDiagnostics.enabled());
  const themes = useThemes();
  const iconThemes = useIconThemes();

  /** The density choices of the rows; the values stay what is saved. */
  const densityOptions = [
    { value: 'compact', label: t(M.densityCompact) },
    { value: 'comfortable', label: t(M.densityComfortable) },
  ];

  /** Whether a theme is one the user brought along. */
  const isUserTheme = (id: string | undefined) =>
    Boolean(id) &&
    [...themes, ...iconThemes].some((theme) => theme.id === id && theme.kind === 'user');
  const bodyRef = useRef<HTMLDivElement>(null);

  const operationsQuery = useQuery({
    queryKey: ['operations'],
    queryFn: () => ipc.listOperations(20),
    enabled: opened,
    staleTime: 3000,
    refetchOnWindowFocus: false,
  });

  // The history is long; only the newest entries are shown until it is
  // expanded.
  const records = operationsQuery.data ?? [];
  const visibleOperations = showAllOperations ? records : records.slice(0, VISIBLE_OPERATIONS);

  /** Scroll the page to a section and mark it as the current one. */
  const scrollToSection = (id: string) => {
    const body = bodyRef.current;
    const target = document.getElementById(id);
    if (!body || !target) return;
    const bodyTop = body.getBoundingClientRect().top;
    const targetTop = target.getBoundingClientRect().top;
    body.scrollTo({ top: body.scrollTop + (targetTop - bodyTop) - 14, behavior: 'smooth' });
    setActiveSection(id);
  };

  /** Keep the navigation in step with the section that is on screen. */
  const handleScroll = () => {
    const body = bodyRef.current;
    if (!body) return;
    const bodyTop = body.getBoundingClientRect().top;
    let current = SECTIONS[0].id;
    for (const section of SECTIONS) {
      const element = document.getElementById(section.id);
      if (!element) continue;
      if (element.getBoundingClientRect().top - bodyTop <= 24) current = section.id;
    }
    setActiveSection(current);
  };

  // The scale is a view setting, so it is previewed while it is being
  // adjusted. The fonts are part of the saved preferences and take effect
  // with them.
  useEffect(() => {
    const size = opened ? form?.uiFontSize : prefs?.uiFontSize;
    document.documentElement.style.setProperty('--dd-ui-scale', String(uiScaleFromSize(size)));
  }, [opened, form?.uiFontSize, prefs?.uiFontSize]);

  useEffect(() => {
    if (!opened) return;
    void ipc
      .themesDirectory()
      .then(setThemesFolder)
      .catch(() => setThemesFolder(''));
  }, [opened]);

  useEffect(() => {
    if (!opened || !prefs) return;
    setForm({
      ...prefs,
      uiTheme: prefs.uiTheme ?? DEFAULT_UI_THEME_ID,
      codeTheme: prefs.codeTheme ?? DEFAULT_CODE_THEME_ID,
      codeFontSize: prefs.codeFontSize ?? DEFAULT_CODE_FONT_SIZE,
      ignoreNames: [...prefs.ignoreNames],
      ignoreGlobs: [...prefs.ignoreGlobs],
    });
    setIgnoreNamesText(prefs.ignoreNames.join('\n'));
    setIgnoreGlobsText(prefs.ignoreGlobs.join('\n'));
    // A fresh page starts at the top, with the short history.
    setActiveSection(SECTIONS[0].id);
    setShowAllOperations(false);
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [opened, prefs]);

  const update = <K extends keyof Preferences>(key: K, value: Preferences[K]) => {
    setForm((current) => (current ? { ...current, [key]: value } : current));
  };

  /**
   * Add a theme of the user.
   *
   * The file is a VS Code colour or icon theme; it is copied into the themes
   * folder of the app, so it stays there. The images and the fonts of an icon
   * theme are copied with it, so the theme keeps working.
   */
  const addTheme = async () => {
    try {
      const selected = await open({
        directory: false,
        multiple: false,
        title: t(M.chooseThemeTitle),
        filters: [{ name: t(M.themeFileFilter), extensions: ['json'] }],
      });
      if (typeof selected !== 'string' || selected.length === 0) return;
      const content = await ipc.readThemeSource(selected);
      const assets = themeAssets(content, selected);
      await ipc.importTheme(selected, assets);
      await refreshThemes();
      notifications.show({
        color: 'green',
        message: t(M.themeAdded),
      });
    } catch (error) {
      notifications.show({
        color: 'red',
        message: errorMessage(error),
      });
    }
  };

  /** Remove a theme of the user. */
  const removeTheme = async (file: string) => {
    try {
      await ipc.removeTheme(file);
      await refreshThemes();
    } catch (error) {
      notifications.show({
        color: 'red',
        message: errorMessage(error),
      });
    }
  };

  /**
   * The preferences the page would save.
   *
   * The lists of names and globs are edited as text, so they are put back
   * together here; the same object tells whether anything was changed.
   */
  const next: Preferences | null = useMemo(() => {
    if (!form) return null;
    return {
      ...form,
      ignoreNames: ignoreNamesText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
      ignoreGlobs: ignoreGlobsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    };
  }, [form, ignoreNamesText, ignoreGlobsText]);

  /** Whether the page holds changes that are not saved yet. */
  const dirty = useMemo(() => {
    if (!next || !prefs) return false;
    return (Object.keys(next) as (keyof Preferences)[]).some(
      (key) => JSON.stringify(next[key]) !== JSON.stringify(prefs[key]),
    );
  }, [next, prefs]);

  /**
   * Whether the scan has to run again.
   *
   * Only the settings that decide what is scanned need it; a new font size
   * does not.
   */
  const needsRescan = useMemo(() => {
    if (!next || !prefs) return false;
    return (['ignoreNames', 'ignoreGlobs', 'scanDepth', 'watchEnabled'] as const).some(
      (key) => JSON.stringify(next[key]) !== JSON.stringify(prefs[key]),
    );
  }, [next, prefs]);

  const save = async () => {
    if (!next) return;
    setSaving(true);
    try {
      await savePreferences(next, needsRescan);
      closeSettings();
    } finally {
      setSaving(false);
    }
  };

  /**
   * Turn terminal input logging on or off, in the backend and the frontend.
   *
   * The backend is asked first; only when it agreed does the in-memory ring
   * change, so the two never disagree about whether keystrokes are recorded.
   */
  const setTerminalLoggingEnabled = async (enabled: boolean) => {
    try {
      await ipc.setTerminalDiagnostics(enabled);
      terminalDiagnostics.setEnabled(enabled);
      setTerminalLogging(terminalDiagnostics.enabled());
    } catch (error) {
      notifications.show({
        color: 'red',
        title: t(M.terminalDiagnosticsUpdateFailed),
        message: errorMessage(error),
      });
    }
  };

  /**
   * Copy the diagnostic report.
   *
   * The report joins the frontend ring with the backend log in one read, so
   * nothing crosses IPC per keystroke; the clipboard is the only way any of
   * it leaves the app.
   */
  const copyTerminalReport = async (includeRaw = false) => {
    try {
      const backendEvents = await ipc.terminalDiagnosticsSnapshot();
      const frontendEvents = terminalDiagnostics.snapshot();
      const eventTiming = ({
        sequence,
        timestampMs,
        monotonicMs,
        sessionId,
        stage,
      }: (typeof backendEvents)[number]) => ({
        sequence,
        timestampMs,
        monotonicMs,
        sessionId,
        stage,
      });
      const report = {
        generatedAt: new Date().toISOString(),
        version: runtime?.appVersion ?? 'unknown',
        platform: runtime?.platform ?? 'unknown',
        arch: runtime?.arch ?? 'unknown',
        userAgent: navigator.userAgent,
        frontendEvents: includeRaw ? frontendEvents : frontendEvents.map(eventTiming),
        backendEvents: includeRaw ? backendEvents : backendEvents.map(eventTiming),
      };
      await copyText(JSON.stringify(report, null, 2), t(M.diagnosticReportCopied));
    } catch (error) {
      notifications.show({
        color: 'red',
        title: t(M.terminalDiagnosticsCopyFailed),
        message: errorMessage(error),
      });
    }
  };

  const confirmRawTerminalReport = () => {
    modals.openConfirmModal({
      title: t(M.copyRawDiagnosticReport),
      centered: true,
      children: <Text size="sm">{t(M.terminalDiagnosticsWarning)}</Text>,
      labels: { confirm: t(M.copyRawDiagnosticReport), cancel: t(M.cancel) },
      onConfirm: () => void copyTerminalReport(true),
    });
  };

  /** Clear the diagnostic log, in the frontend ring and the backend. */
  const clearTerminalLog = async () => {
    try {
      terminalDiagnostics.clear();
      await ipc.clearTerminalDiagnostics();
    } catch (error) {
      notifications.show({
        color: 'red',
        title: t(M.terminalDiagnosticsClearFailed),
        message: errorMessage(error),
      });
    }
  };

  const confirmRemoveRoot = (id: string, name: string) => {
    modals.openConfirmModal({
      title: t(M.removeRootTitle),
      centered: true,
      children: (
        <Text size="sm">
          <strong>{t(M.removeRootPrompt, { name })}</strong> {t(M.removeRootNote)}
        </Text>
      ),
      labels: { confirm: t(M.remove), cancel: t(M.cancel) },
      confirmProps: { color: 'red' },
      onConfirm: () => removeRoot(id),
    });
  };

  return (
    <Modal
      opened={opened}
      onClose={closeSettings}
      centered
      size="min(1240px, 94vw)"
      withCloseButton={false}
      padding={0}
      overlayProps={{ backgroundOpacity: 0.35, blur: 2 }}
      styles={{
        // The page has a height of its own: the navigation and the buttons
        // stay where they are, and only the content in the middle scrolls.
        content: {
          background: 'var(--mantine-color-body)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          height: 'min(780px, 86vh)',
        },
        body: { padding: 0, height: '100%', minHeight: 0, overflow: 'hidden' },
      }}
      className="dd-settings-page"
    >
      <div className="dd-settings-page-inner">
        <div className="dd-settings-page-head">
          <Text fw={650} size="sm">
            {t(M.settingsTitle)}
          </Text>
          <Tooltip label={t(M.closeSettings)}>
            <ActionIcon size={24} aria-label={t(M.closeSettings)} onClick={closeSettings}>
              <IconX size={14} />
            </ActionIcon>
          </Tooltip>
        </div>
        <div className="dd-settings-page-layout">
          <nav className="dd-settings-nav" aria-label={t(M.settingsSections)}>
            {SECTIONS.map((section) => {
              const Icon = section.icon;
              return (
                <button
                  key={section.id}
                  type="button"
                  className="dd-settings-nav-item"
                  data-active={activeSection === section.id || undefined}
                  onClick={() => scrollToSection(section.id)}
                >
                  <Icon size={13} stroke={1.8} aria-hidden="true" />
                  <span>{t(section.label)}</span>
                </button>
              );
            })}
          </nav>
          <div className="dd-settings-page-body" ref={bodyRef} onScroll={handleScroll}>
            <div className="dd-settings-page-column">
              {!form ? (
                <Text size="sm" c="dimmed">
                  {t(M.loadingPreferences)}
                </Text>
              ) : (
                <Stack gap={20}>
                  <section className="dd-settings-section" aria-labelledby="roots">
                    <div className="dd-settings-section-head">
                      <span id="roots" className="dd-settings-section-title">
                        {t(M.sectionRoots)}
                      </span>
                      <Button
                        size="compact-xs"
                        variant="light"
                        leftSection={<IconPlus size={12} />}
                        onClick={pickAndAddRoot}
                      >
                        {t(M.addRootDirectory)}
                      </Button>
                    </div>
                    <div className="dd-settings-group">
                      {roots.length === 0 ? (
                        <div className="dd-settings-empty-row">{t(M.noRoots)}</div>
                      ) : (
                        roots.map((root) => (
                          <div key={root.id} className="dd-settings-list-row">
                            <IconFolder
                              size={14}
                              color="var(--mantine-color-indigo-5)"
                              style={{ flex: '0 0 auto' }}
                            />
                            <div style={{ minWidth: 0, flex: 1 }}>
                              <Group gap={6} wrap="nowrap">
                                <Text
                                  size="12.5px"
                                  fw={root.id === activeRootId ? 600 : 500}
                                  truncate
                                >
                                  {root.name}
                                </Text>
                                {root.id === activeRootId && (
                                  <Badge
                                    size="xs"
                                    variant="light"
                                    color="indigo"
                                    radius="xs"
                                    styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                                  >
                                    {t(M.activeRootBadge)}
                                  </Badge>
                                )}
                              </Group>
                              <Text className="dd-path" title={root.path}>
                                {root.path}
                              </Text>
                            </div>
                            <div className="dd-settings-row-actions">
                              <Tooltip label={t(M.copyRootPath)}>
                                <ActionIcon
                                  size={22}
                                  aria-label={t(M.copyRootPathAria)}
                                  onClick={() => void copyPath(root.path)}
                                >
                                  <IconCopy size={12} />
                                </ActionIcon>
                              </Tooltip>
                              <Tooltip label={t(M.removeRootTooltip)}>
                                <ActionIcon
                                  size={22}
                                  className="dd-icon-danger"
                                  aria-label={t(M.removeRootTooltip)}
                                  onClick={() => confirmRemoveRoot(root.id, root.name)}
                                >
                                  <IconTrash size={12} />
                                </ActionIcon>
                              </Tooltip>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </section>

                  <section className="dd-settings-section" aria-labelledby="appearance">
                    <div className="dd-settings-section-head">
                      <span id="appearance" className="dd-settings-section-title">
                        {t(M.sectionAppearance)}
                      </span>
                    </div>
                    <div className="dd-settings-group">
                      <SettingRow title={t(M.language)}>
                        <Select
                          size="xs"
                          w={176}
                          className="dd-settings-input"
                          allowDeselect={false}
                          data={[
                            { value: 'en', label: t(M.languageEnglish) },
                            { value: 'zh-CN', label: t(M.languageChinese) },
                          ]}
                          value={locale}
                          onChange={(value) => setLocale((value ?? 'en') as Locale)}
                          aria-label={t(M.language)}
                          comboboxProps={{ withinPortal: true }}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.interfaceTheme)} description={t(M.interfaceThemeDesc)}>
                        {isUserTheme(form.uiTheme) && (
                          <RemoveThemeButton onClick={() => void removeTheme(form.uiTheme ?? '')} />
                        )}
                        <Select
                          size="xs"
                          w={176}
                          className="dd-settings-input"
                          allowDeselect={false}
                          data={themeOptions(themes)}
                          value={form.uiTheme ?? DEFAULT_UI_THEME_ID}
                          onChange={(value) => update('uiTheme', value ?? DEFAULT_UI_THEME_ID)}
                          comboboxProps={{ withinPortal: true }}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.codeTheme)} description={t(M.codeThemeDesc)}>
                        {isUserTheme(form.codeTheme) && (
                          <RemoveThemeButton
                            onClick={() => void removeTheme(form.codeTheme ?? '')}
                          />
                        )}
                        <Select
                          size="xs"
                          w={176}
                          className="dd-settings-input"
                          allowDeselect={false}
                          data={themeOptions(themes)}
                          value={form.codeTheme ?? DEFAULT_CODE_THEME_ID}
                          onChange={(value) => update('codeTheme', value ?? DEFAULT_CODE_THEME_ID)}
                          comboboxProps={{ withinPortal: true }}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.iconTheme)} description={t(M.iconThemeDesc)}>
                        {isUserTheme(form.iconTheme) && (
                          <RemoveThemeButton
                            onClick={() => void removeTheme(form.iconTheme ?? '')}
                          />
                        )}
                        <Select
                          size="xs"
                          w={176}
                          className="dd-settings-input"
                          allowDeselect={false}
                          data={[
                            { value: '', label: t(M.defaultIcons) },
                            ...iconThemes.map((theme) => ({
                              value: theme.id,
                              label: theme.name,
                            })),
                          ]}
                          value={form.iconTheme ?? DEFAULT_ICON_THEME_ID}
                          onChange={(value) => update('iconTheme', value ?? '')}
                          comboboxProps={{ withinPortal: true }}
                        />
                      </SettingRow>
                      <SettingRow
                        title={t(M.themes)}
                        description={
                          <>
                            <div>{t(M.themesDesc)}</div>
                            {themesFolder && (
                              <Text className="dd-path" size="10px" mt={2} title={themesFolder}>
                                {t(M.themesFolder, { folder: themesFolder })}
                              </Text>
                            )}
                          </>
                        }
                      >
                        <Button
                          size="compact-xs"
                          variant="default"
                          leftSection={<IconPlus size={11} />}
                          onClick={() => void addTheme()}
                        >
                          {t(M.addTheme)}
                        </Button>
                      </SettingRow>
                    </div>

                    <div className="dd-settings-group">
                      <SettingRow title={t(M.interfaceFont)} description={t(M.interfaceFontDesc)}>
                        <Select
                          size="xs"
                          w={176}
                          className="dd-settings-input"
                          allowDeselect={false}
                          data={UI_FONTS.map((font) => ({ value: font.value, label: font.label }))}
                          value={form.uiFont ?? DEFAULT_UI_FONT}
                          onChange={(value) => update('uiFont', value ?? DEFAULT_UI_FONT)}
                          comboboxProps={{ withinPortal: true }}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.codeFont)} description={t(M.codeFontDesc)}>
                        <Select
                          size="xs"
                          w={176}
                          className="dd-settings-input"
                          allowDeselect={false}
                          data={MONO_FONTS.map((font) => ({
                            value: font.value,
                            label: font.label,
                          }))}
                          value={form.monoFont ?? DEFAULT_MONO_FONT}
                          onChange={(value) => update('monoFont', value ?? DEFAULT_MONO_FONT)}
                          comboboxProps={{ withinPortal: true }}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.codeSize)} description={t(M.codeSizeDesc)}>
                        <NumberInput
                          size="xs"
                          w={96}
                          className="dd-settings-input"
                          min={MIN_CODE_FONT_SIZE}
                          max={MAX_CODE_FONT_SIZE}
                          step={1}
                          suffix=" px"
                          clampBehavior="strict"
                          value={form.codeFontSize ?? DEFAULT_CODE_FONT_SIZE}
                          onChange={(value) => {
                            // While the number is typed it is a string; only a
                            // number that can be read is taken.
                            const parsed =
                              typeof value === 'number' ? value : Number.parseInt(value, 10);
                            update(
                              'codeFontSize',
                              Number.isFinite(parsed) ? parsed : DEFAULT_CODE_FONT_SIZE,
                            );
                          }}
                          aria-label={t(M.codeSize)}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.interfaceSize)} description={t(M.interfaceSizeDesc)}>
                        <NumberInput
                          size="xs"
                          w={96}
                          className="dd-settings-input"
                          min={MIN_UI_FONT_SIZE}
                          max={MAX_UI_FONT_SIZE}
                          step={1}
                          suffix=" px"
                          clampBehavior="strict"
                          value={form.uiFontSize ?? DEFAULT_UI_FONT_SIZE}
                          onChange={(value) => {
                            const parsed =
                              typeof value === 'number' ? value : Number.parseInt(value, 10);
                            update(
                              'uiFontSize',
                              Number.isFinite(parsed) ? parsed : DEFAULT_UI_FONT_SIZE,
                            );
                          }}
                          aria-label={t(M.interfaceSize)}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.rowDensity)}>
                        <SegmentedControl
                          size="xs"
                          className="dd-settings-segmented"
                          data={densityOptions}
                          value={form.density}
                          onChange={(value) => update('density', value)}
                        />
                      </SettingRow>
                    </div>
                  </section>

                  <section className="dd-settings-section" aria-labelledby="scanning">
                    <div className="dd-settings-section-head">
                      <span id="scanning" className="dd-settings-section-title">
                        {t(M.sectionScanning)}
                      </span>
                    </div>
                    <div className="dd-settings-group">
                      <SettingRow title={t(M.watchRoots)} description={t(M.watchRootsDesc)}>
                        <Switch
                          size="sm"
                          checked={form.watchEnabled}
                          onChange={(event) => update('watchEnabled', event.currentTarget.checked)}
                        />
                      </SettingRow>
                      <SettingRow title={t(M.scanDepth)} description={t(M.scanDepthDesc)}>
                        <NumberInput
                          size="xs"
                          w={96}
                          className="dd-settings-input"
                          min={0}
                          max={32}
                          value={form.scanDepth}
                          onChange={(value) =>
                            update('scanDepth', typeof value === 'number' ? value : 1)
                          }
                        />
                      </SettingRow>
                      <SettingRow
                        title={t(M.refreshInterval)}
                        description={t(M.refreshIntervalDesc)}
                      >
                        <NumberInput
                          size="xs"
                          w={96}
                          className="dd-settings-input"
                          min={5}
                          max={600}
                          value={form.refreshIntervalSec}
                          onChange={(value) =>
                            update('refreshIntervalSec', typeof value === 'number' ? value : 20)
                          }
                        />
                      </SettingRow>
                    </div>

                    <div className="dd-settings-group">
                      <div className="dd-settings-row-stack">
                        <div>
                          <div className="dd-settings-row-title">{t(M.ignoredNames)}</div>
                          <div className="dd-settings-row-desc">{t(M.ignoredNamesDesc)}</div>
                        </div>
                        <Textarea
                          aria-label={t(M.ignoredNames)}
                          size="xs"
                          className="dd-settings-mono-input"
                          autosize
                          minRows={3}
                          maxRows={7}
                          value={ignoreNamesText}
                          onChange={(event) => setIgnoreNamesText(event.currentTarget.value)}
                        />
                      </div>
                      <div className="dd-settings-row-stack">
                        <div>
                          <div className="dd-settings-row-title">{t(M.ignoredGlobs)}</div>
                          <div className="dd-settings-row-desc">{t(M.ignoredGlobsDesc)}</div>
                        </div>
                        <Textarea
                          aria-label={t(M.ignoredGlobs)}
                          size="xs"
                          className="dd-settings-mono-input"
                          autosize
                          minRows={2}
                          maxRows={5}
                          placeholder="**/generated/**"
                          value={ignoreGlobsText}
                          onChange={(event) => setIgnoreGlobsText(event.currentTarget.value)}
                        />
                      </div>
                      <div className="dd-settings-row-stack">
                        <div>
                          <div className="dd-settings-row-title">{t(M.gitExecutable)}</div>
                          <div className="dd-settings-row-desc">{t(M.gitExecutableDesc)}</div>
                        </div>
                        <TextInput
                          aria-label={t(M.gitExecutable)}
                          size="xs"
                          className="dd-settings-mono-input"
                          placeholder="/usr/bin/git"
                          value={form.gitPath ?? ''}
                          onChange={(event) => update('gitPath', event.currentTarget.value || null)}
                        />
                      </div>
                    </div>
                  </section>

                  <OpenWithSettings
                    apps={form.openWithApps ?? []}
                    platform={platform}
                    onChange={(edit) =>
                      setForm(
                        (current) =>
                          current && {
                            ...current,
                            openWithApps: edit(current.openWithApps ?? []),
                          },
                      )
                    }
                  />

                  <section className="dd-settings-section" aria-labelledby="diagnostics">
                    <div className="dd-settings-section-head">
                      <span id="diagnostics" className="dd-settings-section-title">
                        {t(M.sectionDiagnostics)}
                      </span>
                    </div>
                    <div className="dd-settings-group">
                      <SettingRow
                        title={t(M.terminalDiagnostics)}
                        description={t(M.terminalDiagnosticsDesc)}
                      >
                        <Switch
                          size="sm"
                          checked={terminalLogging}
                          onChange={(event) =>
                            void setTerminalLoggingEnabled(event.currentTarget.checked)
                          }
                          aria-label={t(M.terminalDiagnostics)}
                        />
                      </SettingRow>
                      <div className="dd-settings-row-stack">
                        {terminalLogging && (
                          <Text size="10.5px" c="orange.5">
                            {t(M.terminalDiagnosticsWarning)}
                          </Text>
                        )}
                        <Group gap={6}>
                          <Button
                            size="compact-xs"
                            variant="default"
                            leftSection={<IconCopy size={11} />}
                            onClick={() => void copyTerminalReport()}
                          >
                            {t(M.copyDiagnosticReport)}
                          </Button>
                          <Button
                            size="compact-xs"
                            variant="subtle"
                            onClick={confirmRawTerminalReport}
                          >
                            {t(M.copyRawDiagnosticReport)}
                          </Button>
                          <Button
                            size="compact-xs"
                            variant="subtle"
                            color="gray"
                            leftSection={<IconTrash size={11} />}
                            onClick={() => void clearTerminalLog()}
                          >
                            {t(M.clearDiagnosticLog)}
                          </Button>
                        </Group>
                        <Text size="10px" c="dimmed">
                          {t(M.terminalDiagnosticsNotes)}
                        </Text>
                      </div>
                    </div>

                    <div className="dd-settings-group">
                      <div className="dd-settings-kv-row">
                        <Text size="12px" c="dimmed">
                          {t(M.version)}
                        </Text>
                        <Text size="12px">{runtime?.appVersion ?? '0.1.0'}</Text>
                      </div>
                      <div className="dd-settings-kv-row">
                        <Text size="12px" c="dimmed">
                          {t(M.git)}
                        </Text>
                        <Text size="12px">{runtime?.gitVersion ?? t(M.notFound)}</Text>
                      </div>
                      <div className="dd-settings-kv-row">
                        <Text size="12px" c="dimmed">
                          {t(M.platform)}
                        </Text>
                        <Text size="12px">
                          {runtime?.platform ?? '—'} / {runtime?.arch ?? '—'}
                        </Text>
                      </div>
                      <div className="dd-settings-kv-row">
                        <Text size="12px" c="dimmed" style={{ flex: '0 0 auto' }}>
                          {t(M.dataDir)}
                        </Text>
                        <Group gap={4} wrap="nowrap" style={{ minWidth: 0 }}>
                          <Text
                            className="dd-path"
                            title={runtime?.dataDir}
                            style={{ maxWidth: 320 }}
                          >
                            {runtime?.dataDir ?? '—'}
                          </Text>
                          {runtime?.dataDir && (
                            <ActionIcon
                              size={20}
                              aria-label={t(M.copyDataDirectory)}
                              onClick={() => void copyPath(runtime.dataDir)}
                            >
                              <IconCopy size={11} />
                            </ActionIcon>
                          )}
                        </Group>
                      </div>
                    </div>
                  </section>

                  <section className="dd-settings-section" aria-labelledby="operations">
                    <div className="dd-settings-section-head">
                      <Group gap={6} wrap="nowrap">
                        <span id="operations" className="dd-settings-section-title">
                          {t(M.sectionOperations)}
                        </span>
                        <span className="dd-scan-badge">{operationsQuery.data?.length ?? 0}</span>
                      </Group>
                    </div>
                    <div className="dd-settings-group">
                      {(operationsQuery.data?.length ?? 0) === 0 ? (
                        <div className="dd-settings-empty-row">{t(M.noOperations)}</div>
                      ) : (
                        <>
                          {visibleOperations.map((record) => (
                            <div key={record.id} className="dd-settings-op-row">
                              <Badge
                                size="xs"
                                radius="xs"
                                variant="light"
                                color={record.status === 'ok' ? 'teal' : 'red'}
                                styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
                              >
                                {record.status}
                              </Badge>
                              <div style={{ minWidth: 0, flex: 1 }}>
                                <Text size="11.5px" fw={550} truncate>
                                  {record.kind.replaceAll('_', ' ')}
                                </Text>
                                <Text className="dd-path" title={record.targetPath ?? undefined}>
                                  {record.targetPath ?? '—'}
                                </Text>
                              </div>
                              <Text size="10px" c="dimmed" style={{ flex: '0 0 auto' }}>
                                {formatRelative(record.createdAt / 1000)}
                              </Text>
                            </div>
                          ))}
                          {records.length > VISIBLE_OPERATIONS && !showAllOperations && (
                            <button
                              type="button"
                              className="dd-settings-more-btn"
                              onClick={() => setShowAllOperations(true)}
                            >
                              {t(M.showAll, { count: records.length })}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </section>
                </Stack>
              )}
            </div>
          </div>
        </div>
        <div className="dd-settings-page-foot">
          <Group gap={6} wrap="nowrap" style={{ marginRight: 'auto' }}>
            {dirty && <span className="dd-settings-dirty-dot" aria-hidden="true" />}
            <Text size="11px" c="dimmed">
              {dirty ? t(M.unsavedChanges) : t(M.everythingSaved)}
            </Text>
          </Group>
          <Button size="xs" variant="default" onClick={closeSettings}>
            {t(M.cancel)}
          </Button>
          <Button
            size="xs"
            variant={dirty ? 'filled' : 'light'}
            onClick={save}
            loading={saving}
            disabled={!dirty}
          >
            {t(M.save)}
          </Button>
        </div>
      </div>
    </Modal>
  );
}
