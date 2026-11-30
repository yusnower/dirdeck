import { useEffect, useRef, type ReactNode } from 'react';
import { ActionIcon, Tooltip } from '@mantine/core';
import { IconFile, IconPin, IconPinFilled, IconX } from '@tabler/icons-react';
import { useAppStore } from '@/stores/app-store';
import { useI18n } from '@/lib/i18n';
import { previewTabPaths } from '@/stores/preview-tabs';
import { basename } from '@/lib/paths';
import { KindIcon } from '@/components/KindIcon';

const messages = {
  previewToolbar: { en: 'Preview toolbar', 'zh-CN': '预览工具栏' },
  previewTabs: { en: 'Preview tabs', 'zh-CN': '预览页签' },
  unpinTooltip: {
    en: 'Unpin — follow the selection again',
    'zh-CN': '取消固定 — 重新跟随选择',
  },
  pinTooltip: { en: 'Pin — keep this tab open', 'zh-CN': '固定 — 保持此页签打开' },
  unpinTab: { en: 'Unpin {title}', 'zh-CN': '取消固定 {title}' },
  pinTab: { en: 'Pin {title}', 'zh-CN': '固定 {title}' },
  closeTabTooltip: { en: 'Close tab', 'zh-CN': '关闭页签' },
  closeTab: { en: 'Close {title}', 'zh-CN': '关闭 {title}' },
};

/**
 * The tab strip of the right-hand panel.
 *
 * There is always a preview tab that follows the selection, plus the tabs
 * the user pinned. The preview tab is drawn in italics, the way an editor
 * marks a tab that will be replaced by the next selection.
 */
export function PreviewTabBar({ actions }: { actions?: ReactNode }) {
  const tabs = useAppStore((state) => state.previewTabs);
  const nodes = useAppStore((state) => state.nodes);
  const selectPath = useAppStore((state) => state.selectPath);
  const togglePreviewTabPin = useAppStore((state) => state.togglePreviewTabPin);
  const closePreviewTab = useAppStore((state) => state.closePreviewTab);
  const { t } = useI18n();

  const activeTabRef = useRef<HTMLDivElement>(null);
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    let frame = 0;
    let width = strip.clientWidth;
    const revealActive = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        activeTabRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      });
    };
    const observer = new ResizeObserver(() => {
      if (strip.clientWidth === width) return;
      width = strip.clientWidth;
      revealActive();
    });
    observer.observe(strip);
    revealActive();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [tabs.active]);

  const paths = previewTabPaths(tabs);
  if (paths.length === 0) return null;

  return (
    <div className="dd-preview-toolbar" role="region" aria-label={t(messages.previewToolbar)}>
      <div
        ref={stripRef}
        className="dd-preview-tabs"
        role="tablist"
        aria-label={t(messages.previewTabs)}
      >
        {paths.map((path) => {
          const active = path === tabs.active;
          const pinned = tabs.pinned.includes(path);
          const node = nodes[path];
          const title = node?.name ?? basename(path);
          return (
            <div
              key={path}
              ref={active ? activeTabRef : undefined}
              className="dd-preview-tab"
              data-active={active || undefined}
              data-pinned={pinned || undefined}
              data-preview={!pinned || undefined}
            >
              <button
                type="button"
                role="tab"
                aria-selected={active}
                className="dd-preview-tab-select"
                title={path}
                onClick={() => selectPath(path)}
              >
                {node ? (
                  <KindIcon node={node} size={12} />
                ) : (
                  <IconFile size={12} color="var(--mantine-color-dimmed)" />
                )}
                <span className="dd-preview-tab-title">{title}</span>
              </button>
              <Tooltip
                label={pinned ? t(messages.unpinTooltip) : t(messages.pinTooltip)}
                openDelay={400}
              >
                <ActionIcon
                  className="dd-preview-tab-pin"
                  size={18}
                  variant="subtle"
                  aria-label={
                    pinned ? t(messages.unpinTab, { title }) : t(messages.pinTab, { title })
                  }
                  onClick={() => togglePreviewTabPin(path)}
                >
                  {pinned ? <IconPinFilled size={10} /> : <IconPin size={10} />}
                </ActionIcon>
              </Tooltip>
              <Tooltip label={t(messages.closeTabTooltip)} openDelay={400}>
                <ActionIcon
                  className="dd-preview-tab-close"
                  size={18}
                  variant="subtle"
                  aria-label={t(messages.closeTab, { title })}
                  onClick={() => closePreviewTab(path)}
                >
                  <IconX size={10} />
                </ActionIcon>
              </Tooltip>
            </div>
          );
        })}
      </div>
      {actions && <div className="dd-preview-actions">{actions}</div>}
    </div>
  );
}
