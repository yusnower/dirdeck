import { useState, type MouseEvent, type ReactNode } from 'react';
import { Button, Group, Menu, Modal, Stack, Text, TextInput, Tooltip } from '@mantine/core';
import { modals } from '@mantine/modals';
import {
  IconCheck,
  IconChevronDown,
  IconFolder,
  IconPencil,
  IconPlus,
  IconSettings,
  IconTrash,
} from '@tabler/icons-react';
import { useAppStore } from '@/stores/app-store';
import { pickAndAddRoot } from '@/lib/actions';
import { Trans, useI18n, type MessageId } from '@/lib/i18n';

const messages = {
  addRoot: 'rootMenu.addRoot',
  roots: 'rootMenu.roots',
  addRootDirectory: 'rootMenu.addRootDirectory',
  renameCurrentRoot: 'rootMenu.renameCurrentRoot',
  settings: 'rootMenu.settings',
  removeCurrentRoot: 'rootMenu.removeCurrentRoot',
  removeRootTitle: 'rootMenu.removeRootTitle',
  removeRootPrompt: 'rootMenu.removeRootPrompt',
  removeRootHint: 'rootMenu.removeRootHint',
  removeRoot: 'rootMenu.removeRoot',
  cancel: 'rootMenu.cancel',
  renameRoot: 'rootMenu.renameRoot',
  displayName: 'rootMenu.displayName',
  save: 'rootMenu.save',
} satisfies Record<string, MessageId>;

export interface RootMenuProps {
  icon?: ReactNode;
  selected?: boolean;
  onContextMenu?: (event: MouseEvent<HTMLButtonElement>) => void;
  onSelectActiveRoot?: () => void;
}

export function RootMenu({
  icon,
  selected,
  onContextMenu,
  onSelectActiveRoot,
}: RootMenuProps = {}) {
  const { t } = useI18n();
  const roots = useAppStore((state) => state.roots);
  const activeRootId = useAppStore((state) => state.activeRootId);
  const selectRoot = useAppStore((state) => state.selectRoot);
  const renameRoot = useAppStore((state) => state.renameRoot);
  const removeRoot = useAppStore((state) => state.removeRoot);
  const openSettings = useAppStore((state) => state.openSettings);

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');

  const activeRoot = roots.find((root) => root.id === activeRootId);

  const startRename = () => {
    if (!activeRoot) return;
    setRenameValue(activeRoot.name);
    setRenameOpen(true);
  };

  const submitRename = async () => {
    if (!activeRoot) return;
    const name = renameValue.trim();
    if (!name) return;
    await renameRoot(activeRoot.id, name);
    setRenameOpen(false);
  };

  const confirmRemove = () => {
    if (!activeRoot) return;
    modals.openConfirmModal({
      title: t(messages.removeRootTitle),
      centered: true,
      children: (
        <Stack gap="xs">
          <Text size="sm">
            <Trans
              id={messages.removeRootPrompt}
              values={{ root: <strong>{activeRoot.name}</strong> }}
            />
          </Text>
          <Text size="xs" c="dimmed">
            {t(messages.removeRootHint)}
          </Text>
        </Stack>
      ),
      labels: { confirm: t(messages.removeRoot), cancel: t(messages.cancel) },
      confirmProps: { color: 'red' },
      onConfirm: () => removeRoot(activeRoot.id),
    });
  };

  if (!activeRoot) {
    return (
      <Button
        size="xs"
        h={26}
        variant="default"
        leftSection={<IconPlus size={13} />}
        onClick={pickAndAddRoot}
      >
        {t(messages.addRoot)}
      </Button>
    );
  }

  return (
    <>
      <Menu width={260} position="bottom-start" withinPortal>
        <Menu.Target>
          <button
            type="button"
            className="dd-tree-root-trigger"
            data-selected={selected || undefined}
            onContextMenu={onContextMenu}
          >
            {icon ?? <IconFolder size={13} className="dd-tree-root-icon" />}
            <Tooltip label={activeRoot.path} position="bottom-start" openDelay={700}>
              <span className="dd-tree-root-name">{activeRoot.name}</span>
            </Tooltip>
            <IconChevronDown size={11} className="dd-tree-root-chevron" />
          </button>
        </Menu.Target>

        <Menu.Dropdown>
          <Menu.Label>{t(messages.roots)}</Menu.Label>
          {roots.map((root) => (
            <Menu.Item
              key={root.id}
              onClick={() => {
                if (root.id === activeRootId) {
                  onSelectActiveRoot?.();
                } else {
                  void selectRoot(root.id);
                }
              }}
              leftSection={
                root.id === activeRootId ? (
                  <IconCheck size={14} color="var(--mantine-primary-color-filled)" />
                ) : (
                  <IconFolder size={14} opacity={0.55} />
                )
              }
            >
              <Stack gap={0} style={{ minWidth: 0 }}>
                <Text size="xs" fw={root.id === activeRootId ? 600 : 450} truncate>
                  {root.name}
                </Text>
                <Text size="10px" c="dimmed" truncate>
                  {root.path}
                </Text>
              </Stack>
            </Menu.Item>
          ))}
          <Menu.Divider />
          <Menu.Item leftSection={<IconPlus size={14} />} onClick={pickAndAddRoot}>
            {t(messages.addRootDirectory)}
          </Menu.Item>
          <Menu.Item leftSection={<IconPencil size={14} />} onClick={startRename}>
            {t(messages.renameCurrentRoot)}
          </Menu.Item>
          <Menu.Item leftSection={<IconSettings size={14} />} onClick={openSettings}>
            {t(messages.settings)}
          </Menu.Item>
          <Menu.Divider />
          <Menu.Item color="red" leftSection={<IconTrash size={14} />} onClick={confirmRemove}>
            {t(messages.removeCurrentRoot)}
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>

      <Modal
        closeButtonProps={{ 'aria-label': t('common.close') }}
        opened={renameOpen}
        onClose={() => setRenameOpen(false)}
        title={t(messages.renameRoot)}
        centered
        size="sm"
      >
        <Stack gap="sm">
          <TextInput
            label={t(messages.displayName)}
            value={renameValue}
            onChange={(event) => setRenameValue(event.currentTarget.value)}
            data-autofocus
            onKeyDown={(event) => {
              if (event.key === 'Enter') submitRename();
            }}
          />
          <Text size="xs" c="dimmed">
            {activeRoot.path}
          </Text>
          <Group justify="flex-end" gap="xs">
            <Button variant="default" size="xs" onClick={() => setRenameOpen(false)}>
              {t(messages.cancel)}
            </Button>
            <Button size="xs" onClick={submitRename} disabled={!renameValue.trim()}>
              {t(messages.save)}
            </Button>
          </Group>
        </Stack>
      </Modal>
    </>
  );
}
