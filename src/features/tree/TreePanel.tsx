import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
} from 'react';
import { ActionIcon, Alert, Button, Group, Loader, Menu, Text, Tooltip } from '@mantine/core';
import {
  IconAlertTriangle,
  IconApps,
  IconChevronDown,
  IconChevronRight,
  IconChevronUp,
  IconCopy,
  IconFolderOpen,
  IconFolderPlus,
  IconPencil,
  IconRefresh,
  IconSearch,
  IconTerminal2,
  IconTrash,
} from '@tabler/icons-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { useQuery } from '@tanstack/react-query';
import { useAppStore } from '@/stores/app-store';
import { ipc } from '@/lib/ipc';
import type { DirEntry, GitStatus } from '@/lib/types';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';
import { dirname } from '@/lib/paths';
import { uiScaleFromSize } from '@/lib/fonts';
import { copyPath, copyText, openFile, openWithApp, revealPath } from '@/lib/actions';
import { OpenWithIcon } from '@/components/OpenWithIcon';
import { EmptyState } from '@/components/EmptyState';
import { KindIcon } from '@/components/KindIcon';
import { RootMenu } from '@/features/roots/RootMenu';
import { TreeRow, type TreeRowProps } from './TreeRow';
import { buildTreeRows, type TreeRowModel as Row } from './tree-rows';
import { DeleteEntryDialog } from './DeleteEntryDialog';
import { BatchDeleteDialog } from './BatchDeleteDialog';
import { ForceDeleteDialog } from './ForceDeleteDialog';
import { PathActionDialog, type PathAction } from './PathActionDialog';

const messages = {
  collapse: { en: 'Collapse', 'zh-CN': '折叠' },
  expand: { en: 'Expand', 'zh-CN': '展开' },
  refresh: { en: 'Refresh', 'zh-CN': '刷新' },
  itemsSelected: { en: '{count} items selected', 'zh-CN': '已选择 {count} 项' },
  revealInFileManager: { en: 'Reveal in file manager', 'zh-CN': '在文件管理器中显示' },
  copiedPaths: { en: 'Copied paths', 'zh-CN': '已复制路径' },
  copyPath: { en: 'Copy path', 'zh-CN': '复制路径' },
  copyPaths: { en: 'Copy paths', 'zh-CN': '复制所选路径' },
  rename: { en: 'Rename…', 'zh-CN': '重命名…' },
  duplicate: { en: 'Duplicate / Copy…', 'zh-CN': '创建副本 / 复制…' },
  newFolder: { en: 'New folder…', 'zh-CN': '新建文件夹…' },
  openTerminalParent: {
    en: 'Open Terminal in Parent Folder',
    'zh-CN': '在父文件夹中打开终端',
  },
  openTerminalHere: { en: 'Open Terminal Here', 'zh-CN': '在此处打开终端' },
  openWith: { en: 'Open with', 'zh-CN': '打开方式' },
  removeSelected: { en: 'Remove {count} selected…', 'zh-CN': '移除所选的 {count} 项…' },
  forceDeleteSelected: {
    en: 'Force delete {count} selected…',
    'zh-CN': '强制删除所选的 {count} 项…',
  },
  removeWorktree: { en: 'Remove worktree…', 'zh-CN': '移除工作树…' },
  moveToTrash: { en: 'Move to Trash…', 'zh-CN': '移到废纸篓…' },
  forceDelete: { en: 'Force delete…', 'zh-CN': '强制删除…' },
  scanningRoot: { en: 'Scanning the root directory…', 'zh-CN': '正在扫描根目录…' },
  scanFailed: { en: 'Scan failed', 'zh-CN': '扫描失败' },
  retry: { en: 'Retry', 'zh-CN': '重试' },
  noMatchingPaths: { en: 'No matching paths', 'zh-CN': '没有匹配的路径' },
  noMatchingPathsHint: {
    en: 'Try a different search term or clear the active filter.',
    'zh-CN': '试试其他搜索词，或清除当前筛选。',
  },
  clearSearchAndFilter: { en: 'Clear search and filter', 'zh-CN': '清除搜索和筛选' },
  readingRoot: { en: 'Reading the root directory…', 'zh-CN': '正在读取根目录…' },
  noSubdirectories: { en: 'No subdirectories', 'zh-CN': '没有子目录' },
  noSubdirectoriesHint: {
    en: 'This directory contains no visible folders. Ignored folders such as node_modules and target are hidden.',
    'zh-CN': '此目录没有可见的文件夹。被忽略的文件夹（如 node_modules 和 target）已隐藏。',
  },
  selectRootToBegin: { en: 'Select a root directory to begin.', 'zh-CN': '请先选择一个根目录。' },
  directoryTree: { en: 'Directory tree', 'zh-CN': '目录树' },
  selectedBadge: { en: '{count} selected', 'zh-CN': '已选 {count} 项' },
  matchedBadge: { en: '{count} matched', 'zh-CN': '匹配 {count} 项' },
  rowsBadge: { en: '{count} rows', 'zh-CN': '{count} 行' },
  collapseAll: { en: 'Collapse all', 'zh-CN': '全部折叠' },
} satisfies Record<string, LocalizedMessage>;

/** Stable identity so non-dirty filters never re-render on a status poll. */
const EMPTY_STATUSES: Record<string, GitStatus> = {};

interface ContextMenuState {
  x: number;
  y: number;
  path: string;
}

const ConnectedTreeRow = memo(function ConnectedTreeRow(props: TreeRowProps) {
  const status = useAppStore((state) => state.statuses[props.node.path]);
  return <TreeRow {...props} status={status} />;
});

export function TreePanel() {
  const { t } = useI18n();
  const nodes = useAppStore((state) => state.nodes);
  const children = useAppStore((state) => state.children);
  const expanded = useAppStore((state) => state.expanded);
  const selectedPath = useAppStore((state) => state.selectedPath);
  const selectedPaths = useAppStore((state) => state.selectedPaths);
  const selectionAnchor = useAppStore((state) => state.selectionAnchor);
  // Only the "dirty" filter needs the status map to build rows. Subscribing
  // to a stable empty object otherwise keeps a status poll from rebuilding
  // the whole row list, which would invalidate every row callback.
  const filterStatuses = useAppStore((state) =>
    state.filter === 'dirty' ? state.statuses : EMPTY_STATUSES,
  );
  const rawSearch = useAppStore((state) => state.search);
  const search = useDeferredValue(rawSearch);
  const filter = useAppStore((state) => state.filter);
  const scan = useAppStore((state) => state.scan);
  const scanning = useAppStore((state) => state.scanning);
  const scanError = useAppStore((state) => state.scanError);
  const prefs = useAppStore((state) => state.prefs);
  const toggle = useAppStore((state) => state.toggle);
  const setExpanded = useAppStore((state) => state.setExpanded);
  const selectPath = useAppStore((state) => state.selectPath);
  const setSelection = useAppStore((state) => state.setSelection);
  const toggleSelected = useAppStore((state) => state.toggleSelected);
  const collapseAll = useAppStore((state) => state.collapseAll);
  const setSearch = useAppStore((state) => state.setSearch);
  const setFilter = useAppStore((state) => state.setFilter);
  const scanActive = useAppStore((state) => state.scanActive);
  const loadDir = useAppStore((state) => state.loadDir);
  const refreshStatuses = useAppStore((state) => state.refreshStatuses);
  const openTerminalAt = useAppStore((state) => state.openTerminalAt);
  const loading = useAppStore((state) => state.loading);

  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [deleteNode, setDeleteNode] = useState<DirEntry | null>(null);
  const [batchDeleteNodes, setBatchDeleteNodes] = useState<DirEntry[] | null>(null);
  const [forceDeleteNodes, setForceDeleteNodes] = useState<DirEntry[] | null>(null);
  const [pathAction, setPathAction] = useState<{ mode: PathAction; node: DirEntry } | null>(null);
  const [appsMenuOpen, setAppsMenuOpen] = useState(false);
  const openWithRef = useRef<HTMLButtonElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  // The programs that can open the path the menu is on.
  const openWithQuery = useQuery({
    queryKey: ['open-with', contextMenu?.path],
    queryFn: () => ipc.listOpenWithApps(contextMenu?.path ?? ''),
    enabled: Boolean(contextMenu?.path),
    staleTime: 0,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const rootPath = scan?.root.path;
  const rootNode = rootPath ? nodes[rootPath] : undefined;
  const rowHeight = prefs?.density === 'comfortable' ? 26 : 22;
  const hasActiveFilter = filter !== 'all' || search.trim().length > 0;

  const rows = useMemo(
    () =>
      buildTreeRows({
        rootPath,
        nodes,
        children,
        expanded,
        search,
        filter,
        statuses: filterStatuses,
      }),
    [rootPath, nodes, children, expanded, search, filter, filterStatuses],
  );

  // The tree is a single focusable widget, so the active row has to be
  // announced explicitly. Only point at a row that is actually rendered.
  const activeRowId = useMemo(() => {
    if (!selectedPath) return undefined;
    const index = rows.findIndex((row) => row.path === selectedPath);
    return index >= 0 ? `tree-row-${index}` : undefined;
  }, [rows, selectedPath]);

  const selectedSet = useMemo(() => new Set(selectedPaths), [selectedPaths]);
  const selectedNodes = useMemo(
    () =>
      selectedPaths.map((path) => nodes[path]).filter((node): node is DirEntry => Boolean(node)),
    [nodes, selectedPaths],
  );
  const batchTargets = selectedNodes.filter((node) => node.path !== rootPath);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 16,
    getItemKey: (index) => rows[index]?.path ?? index,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [rowHeight, virtualizer]);

  const scrollToRow = useCallback(
    (index: number) => {
      if (index < 0 || index >= rows.length) return;
      virtualizer.scrollToIndex(index, { align: 'auto' });
    },
    [rows.length, virtualizer],
  );

  const extendRange = useCallback(
    (target: Row, additive: boolean) => {
      const anchorPath = selectionAnchor ?? selectedPath ?? target.path;
      const anchorIndex = rows.findIndex((row) => row.path === anchorPath);
      const targetIndex = rows.findIndex((row) => row.path === target.path);
      if (anchorIndex < 0 || targetIndex < 0) {
        selectPath(target.path);
        return;
      }
      const [start, end] =
        anchorIndex <= targetIndex ? [anchorIndex, targetIndex] : [targetIndex, anchorIndex];
      const range = rows.slice(start, end + 1).map((row) => row.path);
      setSelection(
        additive ? Array.from(new Set([...selectedPaths, ...range])) : range,
        target.path,
        anchorPath,
      );
      scrollToRow(targetIndex);
    },
    [rows, selectedPath, selectedPaths, selectionAnchor, selectPath, setSelection, scrollToRow],
  );

  useEffect(() => {
    if (!selectedPath) return;
    const index = rows.findIndex((row) => row.path === selectedPath);
    if (index >= 0) scrollToRow(index);
    // `rows` changes identity on every tree mutation. Scrolling on that would
    // fight the user's own scrolling, so only selection and filter changes
    // re-anchor the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedPath, filter, search]);

  const selectRow = useCallback(
    (row: Row | undefined) => {
      if (!row) return;
      selectPath(row.path);
      const index = rows.indexOf(row);
      scrollToRow(index);
    },
    [rows, scrollToRow, selectPath],
  );

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const index = rows.findIndex((row) => row.path === selectedPath);
    const current = index >= 0 ? rows[index] : undefined;

    switch (event.key) {
      case 'ArrowDown': {
        event.preventDefault();
        const next = rows[Math.min(rows.length - 1, index + 1)] ?? rows[0];
        if (event.shiftKey && next) extendRange(next, event.metaKey || event.ctrlKey);
        else selectRow(next);
        break;
      }
      case 'ArrowUp': {
        event.preventDefault();
        const next = rows[Math.max(0, index - 1)] ?? rows[0];
        if (event.shiftKey && next) extendRange(next, event.metaKey || event.ctrlKey);
        else selectRow(next);
        break;
      }
      case 'ArrowRight': {
        event.preventDefault();
        if (!current) {
          selectRow(rows[0]);
        } else if (current.node.hasChildren && !expanded[current.path]) {
          void toggle(current.path);
        } else if (index + 1 < rows.length && rows[index + 1].depth > current.depth) {
          selectRow(rows[index + 1]);
        }
        break;
      }
      case 'ArrowLeft': {
        event.preventDefault();
        if (!current) return;
        if (expanded[current.path]) {
          void setExpanded(current.path, false);
        } else {
          for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
            if (rows[cursor].depth < current.depth) {
              selectRow(rows[cursor]);
              break;
            }
          }
        }
        break;
      }
      case ' ':
      case 'Spacebar': {
        event.preventDefault();
        if (current?.node.hasChildren) void toggle(current.path);
        break;
      }
      case 'Enter': {
        if (!current) {
          selectRow(rows[0]);
        } else if (current.node.kind === 'file') {
          // Keyboard users had no way to open a file: the double-click action
          // was mouse-only.
          void openFile(current.path);
        } else {
          selectPath(current.path);
        }
        break;
      }
      case 'Home': {
        event.preventDefault();
        selectRow(rows[0]);
        break;
      }
      case 'End': {
        event.preventDefault();
        selectRow(rows[rows.length - 1]);
        break;
      }
      case 'c':
      case 'C': {
        if ((event.metaKey || event.ctrlKey) && current) {
          event.preventDefault();
          if (selectedPaths.length > 1) {
            void copyText(selectedPaths.join('\n'), t(messages.copiedPaths));
          } else {
            void copyPath(current.path);
          }
        }
        break;
      }
      case 'a':
      case 'A': {
        if ((event.metaKey || event.ctrlKey) && rows.length > 0) {
          event.preventDefault();
          setSelection(
            rows.map((row) => row.path),
            selectedPath && rows.some((row) => row.path === selectedPath)
              ? selectedPath
              : rows[rows.length - 1].path,
            rows[0].path,
          );
        }
        break;
      }
      case 'Escape': {
        event.preventDefault();
        selectPath(null);
        break;
      }
      default:
        break;
    }
  };

  const onSelect = useCallback(
    (node: DirEntry, event: React.MouseEvent) => {
      const row = rows.find((candidate) => candidate.path === node.path);
      if (!row) return;
      if (event.shiftKey) {
        extendRange(row, event.metaKey || event.ctrlKey);
      } else if (event.metaKey || event.ctrlKey) {
        toggleSelected(node.path);
      } else {
        selectPath(node.path);
      }
      scrollRef.current?.focus();
    },
    [extendRange, rows, selectPath, toggleSelected],
  );

  const onToggle = useCallback(
    (node: DirEntry) => {
      void toggle(node.path);
    },
    [toggle],
  );

  const onOpenFile = useCallback((node: DirEntry) => {
    void openFile(node.path);
  }, []);

  const onContextMenu = useCallback(
    (event: MouseEvent, node: DirEntry) => {
      event.preventDefault();
      if (!selectedSet.has(node.path)) {
        selectPath(node.path);
      }
      setAppsMenuOpen(false);
      const scale = uiScaleFromSize(prefs?.uiFontSize);
      setContextMenu({
        x: Math.round(event.clientX / scale),
        y: Math.round(event.clientY / scale),
        path: node.path,
      });
      scrollRef.current?.focus();
    },
    [prefs?.uiFontSize, selectPath, selectedSet],
  );

  const renderContextMenu = () => {
    const node = contextMenu ? nodes[contextMenu.path] : undefined;
    const isExpanded = contextMenu ? Boolean(expanded[contextMenu.path]) : false;
    const apps = openWithQuery.data ?? [];
    return (
      <Menu
        opened={Boolean(contextMenu) && Boolean(node)}
        onClose={() => {
          setAppsMenuOpen(false);
          setContextMenu(null);
        }}
        position="bottom-start"
        offset={2}
        middlewares={{ flip: { padding: 8 }, shift: { padding: 8, crossAxis: true } }}
        preventPositionChangeWhenVisible={false}
        withinPortal
        width="min(244px, calc(100dvw / var(--dd-ui-scale, 1) - 16px))"
      >
        <Menu.Target>
          <div
            aria-hidden
            style={{
              position: 'fixed',
              left: contextMenu
                ? `clamp(8px, ${contextMenu.x}px, calc(100dvw / var(--dd-ui-scale, 1) - 8px))`
                : -100,
              top: contextMenu
                ? `clamp(8px, ${contextMenu.y}px, calc(100dvh / var(--dd-ui-scale, 1) - 8px))`
                : -100,
              width: 1,
              height: 1,
              pointerEvents: 'none',
            }}
          />
        </Menu.Target>
        <Menu.Dropdown className="dd-context-menu-dropdown">
          <div className="dd-context-menu-actions">
            <div className="dd-menu-quick">
              <button
                type="button"
                className="dd-menu-quick-action"
                disabled={!node?.hasChildren}
                onClick={() => {
                  if (!contextMenu) return;
                  void setExpanded(contextMenu.path, !isExpanded);
                }}
              >
                {isExpanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                <span>{isExpanded ? t(messages.collapse) : t(messages.expand)}</span>
              </button>
              <button
                type="button"
                className="dd-menu-quick-action"
                onClick={() => {
                  if (!contextMenu) return;
                  void loadDir(contextMenu.path, true);
                  void refreshStatuses();
                }}
              >
                <IconRefresh size={13} />
                <span>{t(messages.refresh)}</span>
              </button>
            </div>
            {selectedPaths.length > 1 && (
              <Menu.Label>{t(messages.itemsSelected, { count: selectedPaths.length })}</Menu.Label>
            )}
            <Menu.Divider />
            <Menu.Item
              leftSection={<IconFolderOpen size={13} />}
              onClick={() => {
                if (contextMenu) void revealPath(contextMenu.path);
              }}
            >
              {t(messages.revealInFileManager)}
            </Menu.Item>
            <Menu.Item
              leftSection={<IconCopy size={13} />}
              onClick={() => {
                if (!contextMenu) return;
                if (selectedPaths.length > 1) {
                  void copyText(selectedPaths.join('\n'), t(messages.copiedPaths));
                  return;
                }
                void copyPath(contextMenu.path);
              }}
            >
              {selectedPaths.length > 1 ? t(messages.copyPaths) : t(messages.copyPath)}
            </Menu.Item>
            {selectedPaths.length <= 1 && node && rootPath !== contextMenu?.path && (
              <>
                <Menu.Item
                  leftSection={<IconPencil size={13} />}
                  onClick={() => setPathAction({ mode: 'rename', node })}
                >
                  {t(messages.rename)}
                </Menu.Item>
                <Menu.Item
                  leftSection={<IconCopy size={13} />}
                  onClick={() => setPathAction({ mode: 'duplicate', node })}
                >
                  {t(messages.duplicate)}
                </Menu.Item>
                {node.kind === 'directory' && (
                  <Menu.Item
                    leftSection={<IconFolderPlus size={13} />}
                    onClick={() => setPathAction({ mode: 'create', node })}
                  >
                    {t(messages.newFolder)}
                  </Menu.Item>
                )}
              </>
            )}
            <Menu.Divider />
            <Menu.Item
              leftSection={<IconTerminal2 size={13} />}
              onClick={() => {
                if (!contextMenu) return;
                openTerminalAt(
                  node?.kind === 'file' ? dirname(contextMenu.path) : contextMenu.path,
                );
              }}
            >
              {node?.kind === 'file'
                ? t(messages.openTerminalParent)
                : t(messages.openTerminalHere)}
            </Menu.Item>
            {apps.length > 0 && (
              <Menu.Sub
                opened={appsMenuOpen}
                onChange={setAppsMenuOpen}
                position="right-start"
                offset={10}
                openDelay={160}
                closeDelay={180}
                safeAreaPolygon={false}
                middlewares={{ flip: { padding: 8, crossAxis: false }, shift: { padding: 8 } }}
                preventPositionChangeWhenVisible={false}
                width="min(244px, calc((100dvw / var(--dd-ui-scale, 1) - 244px) / 2 - 18px))"
              >
                <Menu.Sub.Target>
                  <Menu.Sub.Item
                    ref={openWithRef}
                    leftSection={<IconApps size={14} />}
                    rightSection={<IconChevronRight size={13} />}
                    onClick={() => setAppsMenuOpen(true)}
                  >
                    {t(messages.openWith)}
                  </Menu.Sub.Item>
                </Menu.Sub.Target>
                <Menu.Sub.Dropdown
                  className="dd-open-with-menu"
                  onKeyDown={(event) => {
                    if (event.key !== 'ArrowLeft') return;
                    event.preventDefault();
                    event.stopPropagation();
                    openWithRef.current?.focus();
                    setAppsMenuOpen(false);
                  }}
                >
                  {apps.map((app) => (
                    <Menu.Item
                      key={app.id}
                      className="dd-open-with-menu-item"
                      leftSection={<OpenWithIcon icon={app.icon} />}
                      title={app.name}
                      onClick={() => {
                        if (contextMenu) {
                          void openWithApp(contextMenu.path, app.id, app.name);
                        }
                      }}
                    >
                      {app.name}
                    </Menu.Item>
                  ))}
                </Menu.Sub.Dropdown>
              </Menu.Sub>
            )}
            {selectedPaths.length > 1 && batchTargets.length > 0 && (
              <>
                <Menu.Divider />
                <Menu.Item
                  color="red"
                  leftSection={<IconTrash size={13} />}
                  onClick={() => setBatchDeleteNodes(batchTargets)}
                >
                  {t(messages.removeSelected, { count: batchTargets.length })}
                </Menu.Item>
                <Menu.Item
                  color="red"
                  leftSection={<IconAlertTriangle size={13} />}
                  onClick={() => setForceDeleteNodes(batchTargets)}
                >
                  {t(messages.forceDeleteSelected, { count: batchTargets.length })}
                </Menu.Item>
              </>
            )}
            {selectedPaths.length <= 1 && node && rootPath !== contextMenu?.path && (
              <>
                <Menu.Divider />
                {node.kind !== 'file' && (
                  <Menu.Item
                    color="red"
                    leftSection={<IconTrash size={13} />}
                    onClick={() => {
                      if (node) setDeleteNode(node);
                    }}
                  >
                    {node.kind === 'worktree'
                      ? t(messages.removeWorktree)
                      : t(messages.moveToTrash)}
                  </Menu.Item>
                )}
                <Menu.Item
                  color="red"
                  leftSection={<IconAlertTriangle size={13} />}
                  onClick={() => {
                    if (node) setForceDeleteNodes([node]);
                  }}
                >
                  {t(messages.forceDelete)}
                </Menu.Item>
              </>
            )}
          </div>
        </Menu.Dropdown>
      </Menu>
    );
  };

  const content = (() => {
    if (!scan && scanning) {
      return (
        <div className="dd-empty">
          <Loader size="sm" color="indigo" />
          <Text size="xs" c="dimmed">
            {t(messages.scanningRoot)}
          </Text>
        </div>
      );
    }

    if (!scan && scanError) {
      return (
        <div style={{ padding: 12 }}>
          <Alert color="red" title={t(messages.scanFailed)} icon={<IconAlertTriangle size={15} />}>
            <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {scanError}
            </Text>
            <Button size="xs" mt="xs" variant="light" onClick={() => void scanActive()}>
              {t(messages.retry)}
            </Button>
          </Alert>
        </div>
      );
    }

    if (rows.length === 0) {
      if (hasActiveFilter) {
        return (
          <EmptyState
            icon={<IconSearch size={24} />}
            title={t(messages.noMatchingPaths)}
            description={t(messages.noMatchingPathsHint)}
            action={{
              label: t(messages.clearSearchAndFilter),
              onClick: () => {
                setSearch('');
                setFilter('all');
              },
            }}
          />
        );
      }
      if (rootPath && loading[rootPath]) {
        return (
          <div className="dd-empty">
            <Loader size="sm" color="indigo" />
            <Text size="xs" c="dimmed">
              {t(messages.readingRoot)}
            </Text>
          </div>
        );
      }
      if (scan) {
        return (
          <EmptyState
            icon={<IconFolderOpen size={24} />}
            title={t(messages.noSubdirectories)}
            description={t(messages.noSubdirectoriesHint)}
          />
        );
      }
      return (
        <div className="dd-empty">
          <Text size="xs" c="dimmed">
            {t(messages.selectRootToBegin)}
          </Text>
        </div>
      );
    }

    return null;
  })();

  return (
    <div className="dd-panel dd-tree-panel">
      <div className="dd-panel-head">
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0, flex: 1 }}>
          {rootPath ? (
            <RootMenu
              icon={rootNode ? <KindIcon node={rootNode} size={13} expanded /> : undefined}
              selected={selectedPath === rootPath}
              onSelectActiveRoot={() => selectPath(rootPath)}
              onContextMenu={(event) => {
                if (rootNode) onContextMenu(event, rootNode);
              }}
            />
          ) : (
            <Text size="10.5px" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.6 }}>
              {t(messages.directoryTree)}
            </Text>
          )}
          <span className="dd-scan-badge">
            {selectedPaths.length > 1
              ? t(messages.selectedBadge, { count: selectedPaths.length })
              : hasActiveFilter
                ? t(messages.matchedBadge, { count: rows.length })
                : t(messages.rowsBadge, { count: rows.length })}
          </span>
        </Group>
        <Group gap={2} wrap="nowrap">
          <Tooltip label={t(messages.collapseAll)}>
            <ActionIcon
              size={22}
              aria-label={t(messages.collapseAll)}
              onClick={collapseAll}
              disabled={rows.length === 0}
            >
              <IconChevronUp size={13} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      {content ?? (
        <div
          ref={scrollRef}
          className="dd-tree-scroll"
          tabIndex={0}
          role="tree"
          aria-label={t(messages.directoryTree)}
          aria-multiselectable="true"
          aria-activedescendant={activeRowId}
          onKeyDown={handleKeyDown}
        >
          <div className="dd-tree-inner" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const row = rows[virtualRow.index];
              if (!row) return null;
              return (
                <div
                  key={virtualRow.key}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: virtualRow.size,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  <ConnectedTreeRow
                    node={row.node}
                    depth={row.depth}
                    expanded={Boolean(expanded[row.path])}
                    selected={selectedSet.has(row.path)}
                    contextOnly={row.contextOnly}
                    loading={Boolean(loading[row.path])}
                    rowId={`tree-row-${virtualRow.index}`}
                    onSelect={onSelect}
                    onToggle={onToggle}
                    onOpenFile={onOpenFile}
                    onContextMenu={onContextMenu}
                  />
                </div>
              );
            })}
          </div>
        </div>
      )}

      {renderContextMenu()}
      <DeleteEntryDialog node={deleteNode} onClose={() => setDeleteNode(null)} />
      <BatchDeleteDialog nodes={batchDeleteNodes} onClose={() => setBatchDeleteNodes(null)} />
      <ForceDeleteDialog nodes={forceDeleteNodes} onClose={() => setForceDeleteNodes(null)} />
      {pathAction && (
        <PathActionDialog
          mode={pathAction.mode}
          node={pathAction.node}
          onClose={() => setPathAction(null)}
        />
      )}
    </div>
  );
}
