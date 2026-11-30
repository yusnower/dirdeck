import { useMemo, useState } from 'react';
import { ActionIcon, Alert, Badge, Button, Group, Loader, Text, Tooltip } from '@mantine/core';
import {
  IconAlertCircle,
  IconCode,
  IconCopy,
  IconExternalLink,
  IconRefresh,
  IconWorld,
} from '@tabler/icons-react';
import type { FilePreview } from '@/lib/types';
import type { LocalizedMessage } from '@/lib/i18n';
import { useI18n } from '@/lib/i18n';
import { copyText, openFile } from '@/lib/actions';
import { formatBytes } from '@/lib/format';
import { basename } from '@/lib/paths';
import { APP_VIEWER_SCOPE } from '@/lib/viewer-theme';

const messages = {
  readingDocument: {
    en: 'Reading document…',
    'zh-CN': '正在读取文档…',
  },
  readErrorTitle: {
    en: 'Could not read the document',
    'zh-CN': '无法读取该文档',
  },
  tryAgain: {
    en: 'Try again',
    'zh-CN': '重试',
  },
  sandboxNotice: {
    en: 'Scripts, forms, popups and remote resources are disabled',
    'zh-CN': '脚本、表单、弹出窗口和远程资源均已禁用',
  },
  sandboxBadge: {
    en: 'sandboxed',
    'zh-CN': '沙箱',
  },
  truncatedBadge: {
    en: 'truncated',
    'zh-CN': '已截断',
  },
  lineCount: {
    en: '{count} lines · {size}',
    'zh-CN': '{count} 行 · {size}',
  },
  reloadTooltip: {
    en: 'Reload the rendered page',
    'zh-CN': '重新加载渲染后的页面',
  },
  reloadAria: {
    en: 'Reload HTML preview',
    'zh-CN': '重新加载 HTML 预览',
  },
  viewSourceTooltip: {
    en: 'Show the raw HTML',
    'zh-CN': '显示原始 HTML',
  },
  viewSourceAria: {
    en: 'View HTML source',
    'zh-CN': '查看 HTML 源代码',
  },
  raw: {
    en: 'Raw',
    'zh-CN': '原始',
  },
  copyHtml: {
    en: 'Copy HTML source',
    'zh-CN': '复制 HTML 源代码',
  },
  copiedNotice: {
    en: 'HTML copied',
    'zh-CN': '已复制 HTML',
  },
  openTooltip: {
    en: 'Open with default application',
    'zh-CN': '使用默认应用程序打开',
  },
  openAria: {
    en: 'Open file',
    'zh-CN': '打开文件',
  },
  binaryUnavailable: {
    en: 'Binary file — HTML preview is not available.',
    'zh-CN': '二进制文件 — 无法提供 HTML 预览。',
  },
  previewTitle: {
    en: 'HTML preview of {name}',
    'zh-CN': '{name} 的 HTML 预览',
  },
  truncatedNotice: {
    en: 'Preview truncated to {size}; the file is larger on disk.',
    'zh-CN': '预览已截断至 {size}；磁盘上的文件更大。',
  },
} satisfies Record<string, LocalizedMessage>;

/**
 * Remove the two tags that can still cause a network request or an automatic
 * navigation inside the sandbox: a meta refresh and a base URL override.
 * Everything else is contained by the iframe sandbox and the app's CSP.
 */
function sandboxedHtml(content: string): string {
  return content
    .replace(/<meta\b[^>]*\bhttp-equiv\s*=\s*(?:"refresh"|'refresh'|refresh)[^>]*>/gi, '')
    .replace(/<base\b[^>]*>/gi, '');
}

/**
 * Rendered HTML.
 *
 * The document goes into a sandboxed iframe with an empty `sandbox`
 * attribute: scripts, forms, popups, downloads and top-level navigation are
 * all disabled, and the frame has an opaque origin. That is what makes it
 * safe to render an arbitrary HTML file from a repository.
 *
 * Relative assets are not rewritten. The app's CSP only allows its own
 * origin, inline styles and `data:` images, so a document that depends on a
 * neighbouring stylesheet or an `https:` image renders without it. Inline
 * `<style>` blocks, inline styles and `data:` images still work.
 */
export function HtmlViewer({
  preview,
  loading,
  error,
  onViewSource,
  onReload,
}: {
  preview?: FilePreview;
  loading?: boolean;
  error?: string | null;
  onViewSource?: () => void;
  /** Re-read the file from disk; the iframe is remounted either way. */
  onReload?: () => void;
}) {
  const { t } = useI18n();
  const [reloadKey, setReloadKey] = useState(0);
  const lineCount = useMemo(
    () => (preview?.content ? preview.content.split('\n').length : 0),
    [preview?.content],
  );
  const srcDoc = useMemo(() => sandboxedHtml(preview?.content ?? ''), [preview?.content]);

  if (loading) {
    return (
      <div className="dd-doc-viewer" data-dd-viewer={APP_VIEWER_SCOPE}>
        <div className="dd-code-empty">
          <Loader size="sm" color="indigo" />
          <Text size="xs" c="dimmed">
            {t(messages.readingDocument)}
          </Text>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="dd-doc-viewer" data-dd-viewer={APP_VIEWER_SCOPE}>
        <div className="dd-code-empty">
          <Alert
            color="red"
            variant="light"
            title={t(messages.readErrorTitle)}
            icon={<IconAlertCircle size={15} />}
          >
            <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {error}
            </Text>
          </Alert>
          {onReload && (
            <Button
              size="xs"
              variant="light"
              leftSection={<IconRefresh size={12} />}
              onClick={() => {
                setReloadKey((key) => key + 1);
                onReload();
              }}
            >
              {t(messages.tryAgain)}
            </Button>
          )}
        </div>
      </div>
    );
  }

  if (!preview) return null;

  return (
    <div className="dd-doc-viewer" data-dd-viewer={APP_VIEWER_SCOPE}>
      <div className="dd-viewer-toolbar">
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <IconWorld size={13} color="var(--mantine-color-dimmed)" />
          <Badge
            size="xs"
            radius="sm"
            variant="light"
            color="indigo"
            styles={{ label: { textTransform: 'none', fontSize: 9 } }}
          >
            HTML
          </Badge>
          <Tooltip label={t(messages.sandboxNotice)}>
            <Badge
              size="xs"
              radius="sm"
              variant="light"
              color="gray"
              styles={{ label: { textTransform: 'none', fontSize: 9 } }}
            >
              {t(messages.sandboxBadge)}
            </Badge>
          </Tooltip>
          <Text size="9.5px" c="dimmed">
            {t(messages.lineCount, {
              count: lineCount.toLocaleString(),
              size: formatBytes(preview.sizeBytes),
            })}
          </Text>
          {preview.truncated && (
            <Badge
              size="xs"
              radius="sm"
              variant="light"
              color="orange"
              styles={{ label: { textTransform: 'none', fontSize: 9 } }}
            >
              {t(messages.truncatedBadge)}
            </Badge>
          )}
        </Group>
        <Group gap={2} wrap="nowrap">
          <Tooltip label={t(messages.reloadTooltip)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.reloadAria)}
              onClick={() => {
                setReloadKey((key) => key + 1);
                onReload?.();
              }}
            >
              <IconRefresh size={12} />
            </ActionIcon>
          </Tooltip>
          {onViewSource && (
            <Tooltip label={t(messages.viewSourceTooltip)}>
              <Button
                size="compact-xs"
                variant="light"
                color="gray"
                leftSection={<IconCode size={11} />}
                aria-label={t(messages.viewSourceAria)}
                onClick={onViewSource}
                styles={{ root: { height: 22, padding: '0 7px' }, label: { fontSize: 9.5 } }}
              >
                {t(messages.raw)}
              </Button>
            </Tooltip>
          )}
          <Tooltip label={t(messages.copyHtml)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.copyHtml)}
              onClick={() => void copyText(preview.content, t(messages.copiedNotice))}
            >
              <IconCopy size={12} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.openTooltip)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.openAria)}
              onClick={() => void openFile(preview.path)}
            >
              <IconExternalLink size={12} />
            </ActionIcon>
          </Tooltip>
        </Group>
      </div>

      {preview.binary ? (
        <div className="dd-code-empty">
          <IconAlertCircle size={18} color="var(--mantine-color-dimmed)" />
          <Text size="xs" c="dimmed">
            {t(messages.binaryUnavailable)}
          </Text>
        </div>
      ) : (
        <div className="dd-html-stage">
          <iframe
            key={reloadKey}
            className="dd-html-frame"
            title={t(messages.previewTitle, { name: basename(preview.path) })}
            sandbox=""
            referrerPolicy="no-referrer"
            srcDoc={srcDoc}
          />
        </div>
      )}
      {preview.truncated && (
        <div className="dd-code-truncated">
          {t(messages.truncatedNotice, { size: formatBytes(512 * 1024) })}
        </div>
      )}
    </div>
  );
}
