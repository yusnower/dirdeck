import { useState } from 'react';
import { ActionIcon, Badge, Button, Group, Stack, Text, Tooltip } from '@mantine/core';
import { IconAlertTriangle, IconCopy, IconTrash, IconX } from '@tabler/icons-react';
import { useAppStore } from '@/stores/app-store';
import { useI18n } from '@/lib/i18n';
import { copyText } from '@/lib/actions';
import { KindIcon } from '@/components/KindIcon';
import type { DirEntry } from '@/lib/types';
import { BatchDeleteDialog } from '@/features/tree/BatchDeleteDialog';
import { ForceDeleteDialog } from '@/features/tree/ForceDeleteDialog';

const messages = {
  selection: { en: 'Selection', 'zh-CN': '选择' },
  copySelectedPaths: { en: 'Copy selected paths', 'zh-CN': '复制所选路径' },
  copiedPaths: { en: 'Copied paths', 'zh-CN': '已复制路径' },
  clearSelection: { en: 'Clear selection', 'zh-CN': '清除选择' },
  itemsSelected: { en: '{count} items selected', 'zh-CN': '已选择 {count} 项' },
  selectionHint: {
    en: 'Shift-click selects a range. ⌘/Ctrl-click toggles individual items.',
    'zh-CN': 'Shift+单击选择一段范围，⌘/Ctrl+单击切换单个条目。',
  },
  copyPaths: { en: 'Copy paths', 'zh-CN': '复制路径' },
  removeSelected: { en: 'Remove selected…', 'zh-CN': '移除所选…' },
  forceDelete: { en: 'Force delete…', 'zh-CN': '强制删除…' },
  showingFirst: {
    en: 'Showing the first 200 of {count} items.',
    'zh-CN': '仅显示前 200 项，共 {count} 项。',
  },
};

export function MultiSelectionPanel({ paths }: { paths: string[] }) {
  const nodes = useAppStore((state) => state.nodes);
  const selectPath = useAppStore((state) => state.selectPath);
  const [batchOpen, setBatchOpen] = useState(false);
  const [forceOpen, setForceOpen] = useState(false);
  const [batchTargets, setBatchTargets] = useState<DirEntry[] | null>(null);
  const [forceTargets, setForceTargets] = useState<DirEntry[] | null>(null);
  const { t } = useI18n();
  const items = paths.map((path) => nodes[path]).filter((node) => Boolean(node));

  return (
    <div className="dd-panel">
      <div className="dd-panel-head">
        <Group gap={6} wrap="nowrap">
          <Text size="10.5px" fw={700} tt="uppercase" c="dimmed" style={{ letterSpacing: 0.6 }}>
            {t(messages.selection)}
          </Text>
          <Badge size="xs" variant="light" color="indigo" radius="sm">
            {paths.length}
          </Badge>
        </Group>
        <Group gap={2} wrap="nowrap">
          <Tooltip label={t(messages.copySelectedPaths)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.copySelectedPaths)}
              onClick={() => void copyText(paths.join('\n'), t(messages.copiedPaths))}
            >
              <IconCopy size={13} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.clearSelection)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.clearSelection)}
              onClick={() => selectPath(null)}
            >
              <IconX size={13} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>
      <div className="dd-detail-scroll">
        <Stack gap="sm">
          <div>
            <Text size="sm" fw={600}>
              {t(messages.itemsSelected, { count: paths.length })}
            </Text>
            <Text size="xs" c="dimmed" mt={2}>
              {t(messages.selectionHint)}
            </Text>
          </div>
          <Group gap="xs">
            <Button
              size="xs"
              variant="light"
              leftSection={<IconCopy size={12} />}
              onClick={() => void copyText(paths.join('\n'), t(messages.copiedPaths))}
            >
              {t(messages.copyPaths)}
            </Button>
            <Button
              size="xs"
              color="red"
              variant="light"
              leftSection={<IconTrash size={12} />}
              onClick={() => {
                setBatchTargets(items);
                setBatchOpen(true);
              }}
            >
              {t(messages.removeSelected)}
            </Button>
            <Button
              size="xs"
              color="red"
              variant="outline"
              leftSection={<IconAlertTriangle size={12} />}
              onClick={() => {
                setForceTargets(items);
                setForceOpen(true);
              }}
            >
              {t(messages.forceDelete)}
            </Button>
          </Group>
          <div className="dd-multi-list">
            {items.slice(0, 200).map((node) => (
              <div className="dd-multi-item" key={node.path}>
                <KindIcon node={node} size={14} />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <Text size="xs" fw={550} truncate>
                    {node.name}
                  </Text>
                  <Text className="dd-path" title={node.path}>
                    {node.path}
                  </Text>
                </div>
              </div>
            ))}
          </div>
          {paths.length > 200 && (
            <Text size="xs" c="dimmed">
              {t(messages.showingFirst, { count: paths.length })}
            </Text>
          )}
        </Stack>
      </div>
      <BatchDeleteDialog
        nodes={batchOpen ? batchTargets : null}
        onClose={() => setBatchOpen(false)}
      />
      <ForceDeleteDialog
        nodes={forceOpen ? forceTargets : null}
        onClose={() => setForceOpen(false)}
      />
    </div>
  );
}
