import { ActionIcon, Button, Group, Select, TextInput, Tooltip } from '@mantine/core';
import { open } from '@tauri-apps/plugin-dialog';
import { IconFolderOpen, IconPlus, IconTrash, IconX } from '@tabler/icons-react';
import { OpenWithIcon } from '@/components/OpenWithIcon';
import { useI18n, type MessageId } from '@/lib/i18n';
import { ipc } from '@/lib/ipc';
import { reportError } from '@/lib/notify';
import type { OpenWithApp } from '@/lib/types';

const M = {
  title: 'openWithSettings.title',
  add: 'openWithSettings.add',
  choose: 'openWithSettings.choose',
  application: 'openWithSettings.application',
  icon: 'openWithSettings.icon',
  clearIcon: 'openWithSettings.clearIcon',
  name: 'openWithSettings.name',
  replace: 'openWithSettings.replace',
  remove: 'openWithSettings.remove',
  command: 'openWithSettings.command',
  formats: 'openWithSettings.formats',
  targets: 'openWithSettings.targets',
  both: 'openWithSettings.both',
  files: 'openWithSettings.files',
  folders: 'openWithSettings.folders',
  empty: 'openWithSettings.empty',
  error: 'openWithSettings.error',
} satisfies Record<string, MessageId>;

export function OpenWithSettings({
  apps,
  platform,
  onChange,
}: {
  apps: OpenWithApp[];
  platform: string;
  onChange: (update: (apps: OpenWithApp[]) => OpenWithApp[]) => void;
}) {
  const { t } = useI18n();

  const edit = (id: string, changes: Partial<OpenWithApp>) => {
    onChange((list) => list.map((app) => (app.id === id ? { ...app, ...changes } : app)));
  };

  const chooseApplication = async (replace?: OpenWithApp) => {
    try {
      const extension = platform === 'windows' ? 'exe' : platform === 'macos' ? 'app' : null;
      const selected = await open({
        directory: false,
        multiple: false,
        title: t(M.choose),
        defaultPath: platform === 'macos' ? '/Applications' : undefined,
        filters: extension ? [{ name: t(M.application), extensions: [extension] }] : undefined,
      });
      if (typeof selected !== 'string') return;
      const app = await ipc.prepareOpenWithApplication(selected);
      if (replace) {
        edit(replace.id, { path: app.path, icon: replace.icon ?? app.icon });
      } else {
        onChange((list) => [...list, app]);
      }
    } catch (error) {
      reportError(t(M.error), error);
    }
  };

  const chooseIcon = async (app: OpenWithApp) => {
    try {
      const selected = await open({
        multiple: false,
        title: t(M.icon, { name: app.name }),
        filters: [{ name: 'PNG', extensions: ['png'] }],
      });
      if (typeof selected === 'string') {
        edit(app.id, { icon: await ipc.prepareOpenWithIcon(selected) });
      }
    } catch (error) {
      reportError(t(M.error), error);
    }
  };

  return (
    <section className="dd-settings-section" aria-labelledby="open-with">
      <div className="dd-settings-section-head">
        <span id="open-with" className="dd-settings-section-title">
          {t(M.title)}
        </span>
        <Button
          size="compact-xs"
          variant="light"
          leftSection={<IconPlus size={12} />}
          onClick={() => void chooseApplication()}
        >
          {t(M.add)}
        </Button>
      </div>
      <div className="dd-settings-group">
        {apps.length === 0 && <div className="dd-settings-empty-row">{t(M.empty)}</div>}
        {apps.map((app) => (
          <div className="dd-open-with-item" key={app.id}>
            <Group gap={6} wrap="nowrap">
              <Tooltip label={t(M.icon, { name: app.name })}>
                <ActionIcon
                  className="dd-open-with-icon"
                  variant="default"
                  aria-label={t(M.icon, { name: app.name })}
                  onClick={() => void chooseIcon(app)}
                >
                  <OpenWithIcon icon={app.icon} size={17} />
                </ActionIcon>
              </Tooltip>
              <TextInput
                size="xs"
                flex={1}
                className="dd-settings-input"
                aria-label={t(M.name, { name: app.name })}
                value={app.name}
                onChange={(event) => edit(app.id, { name: event.currentTarget.value })}
              />
              {app.icon && (
                <Tooltip label={t(M.clearIcon, { name: app.name })}>
                  <ActionIcon
                    aria-label={t(M.clearIcon, { name: app.name })}
                    size="sm"
                    variant="subtle"
                    onClick={() => edit(app.id, { icon: null })}
                  >
                    <IconX size={13} />
                  </ActionIcon>
                </Tooltip>
              )}
              <Tooltip label={t(M.remove, { name: app.name })}>
                <ActionIcon
                  className="dd-icon-danger"
                  size="sm"
                  variant="subtle"
                  aria-label={t(M.remove, { name: app.name })}
                  onClick={() => onChange((list) => list.filter((entry) => entry.id !== app.id))}
                >
                  <IconTrash size={13} />
                </ActionIcon>
              </Tooltip>
            </Group>
            <div className="dd-open-with-fields">
              {app.path != null && (
                <Group gap={6} wrap="nowrap">
                  <TextInput
                    size="xs"
                    flex={1}
                    readOnly
                    value={app.path}
                    className="dd-settings-mono-input"
                    aria-label={t(M.application)}
                  />
                  <Tooltip label={t(M.replace, { name: app.name })}>
                    <ActionIcon
                      aria-label={t(M.replace, { name: app.name })}
                      variant="subtle"
                      onClick={() => void chooseApplication(app)}
                    >
                      <IconFolderOpen size={15} />
                    </ActionIcon>
                  </Tooltip>
                </Group>
              )}
              <TextInput
                size="xs"
                className="dd-settings-mono-input"
                aria-label={t(M.command, { name: app.name })}
                value={app.command}
                placeholder={'"{executable}" "{path}"'}
                onChange={(event) => edit(app.id, { command: event.currentTarget.value })}
              />
              <Group gap={6} wrap="nowrap">
                <Select
                  size="xs"
                  w={155}
                  className="dd-settings-input"
                  allowDeselect={false}
                  aria-label={t(M.targets, { name: app.name })}
                  data={[
                    { value: 'both', label: t(M.both) },
                    { value: 'files', label: t(M.files) },
                    { value: 'folders', label: t(M.folders) },
                  ]}
                  value={app.supportsFiles ? (app.supportsFolders ? 'both' : 'files') : 'folders'}
                  onChange={(value) =>
                    edit(app.id, {
                      supportsFiles: value !== 'folders',
                      supportsFolders: value !== 'files',
                    })
                  }
                />
                {app.supportsFiles && (
                  <TextInput
                    size="xs"
                    flex={1}
                    className="dd-settings-mono-input"
                    aria-label={t(M.formats, { name: app.name })}
                    placeholder="txt, md, json"
                    defaultValue={app.extensions.join(', ')}
                    onChange={(event) =>
                      edit(app.id, {
                        extensions: event.currentTarget.value.split(/[,\s]+/).filter(Boolean),
                      })
                    }
                  />
                )}
              </Group>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
