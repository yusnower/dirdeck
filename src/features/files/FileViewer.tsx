import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActionIcon,
  Alert,
  Badge,
  Button,
  Group,
  Loader,
  Switch,
  Text,
  Tooltip,
} from '@mantine/core';
import {
  IconAlertCircle,
  IconCopy,
  IconExternalLink,
  IconEye,
  IconFileCode,
} from '@tabler/icons-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { FilePreview } from '@/lib/types';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';
import { copyText, openFile } from '@/lib/actions';
import { formatBytes } from '@/lib/format';
import {
  escapeHtml,
  highlightLines,
  highlightSkipped,
  languageForPath,
  useHighlightReady,
} from '@/lib/highlight';
import { codeViewerScope } from '@/lib/viewer-theme';
import { codeLineHeight } from '@/lib/fonts';
import { useAppStore } from '@/stores/app-store';
import { useCodeTheme } from '@/themes';

const messages = {
  readingFile: { en: 'Reading file…', 'zh-CN': '正在读取文件…' },
  couldNotReadFile: { en: 'Could not read file', 'zh-CN': '无法读取文件' },
  lineStats: { en: '{lines} lines · {size}', 'zh-CN': '{lines} 行 · {size}' },
  truncatedBadge: { en: 'truncated', 'zh-CN': '已截断' },
  highlightSkippedBadge: { en: 'highlight skipped', 'zh-CN': '已跳过高亮' },
  showRenderedTooltip: { en: 'Show the rendered preview', 'zh-CN': '显示渲染后的预览' },
  previewButton: { en: 'Preview', 'zh-CN': '预览' },
  showRenderedAria: { en: 'Show rendered preview', 'zh-CN': '显示渲染预览' },
  wrapLabel: { en: 'Wrap', 'zh-CN': '自动换行' },
  copyContentsTooltip: { en: 'Copy file contents', 'zh-CN': '复制文件内容' },
  fileCopied: { en: 'File copied', 'zh-CN': '文件已复制' },
  openWithTooltip: { en: 'Open with default application', 'zh-CN': '使用默认应用打开' },
  openFileAria: { en: 'Open file', 'zh-CN': '打开文件' },
  binaryUnavailable: {
    en: 'Binary file — text preview is not available.',
    'zh-CN': '二进制文件 — 无法提供文本预览。',
  },
  wrapLimit: {
    en: 'Wrapped view is limited to the first {max} lines.',
    'zh-CN': '换行视图仅显示前 {max} 行。',
  },
  previewTruncated: {
    en: 'Preview truncated to {size}; the file is larger on disk.',
    'zh-CN': '预览已截断至 {size}；文件在磁盘上更大。',
  },
} satisfies Record<string, LocalizedMessage>;

const MAX_WRAP_LINES = 8000;

/**
 * The room below the last line.
 *
 * The last line of a file is a line like any other, and it should be read
 * like one: flush against the edge of the panel it looks cut off.
 */
const CODE_BOTTOM_PADDING = 16;

export function FileViewer({
  preview,
  loading,
  error,
  onRender,
}: {
  preview?: FilePreview;
  loading?: boolean;
  error?: string | null;
  /** Present for documents that also have a rendered view. */
  onRender?: () => void;
}) {
  const { t } = useI18n();
  const [wrap, setWrap] = useState(false);
  const codeTheme = useCodeTheme();
  const codeFontSize = useAppStore((state) => state.prefs?.codeFontSize);
  const uiFontSize = useAppStore((state) => state.prefs?.uiFontSize);
  // The height of a line follows the size of the code, so the rows of the
  // virtual list stay the size the code is drawn at.
  const lineHeight = useMemo(
    () => codeLineHeight(codeFontSize, uiFontSize),
    [codeFontSize, uiFontSize],
  );
  const scrollRef = useRef<HTMLDivElement>(null);
  const language = useMemo(() => languageForPath(preview?.path ?? ''), [preview?.path]);
  const content = preview?.content ?? '';
  const displayContent = useMemo(() => content.replace(/\r\n?/g, '\n'), [content]);
  // The grammar is loaded in the background; until it is there the file is
  // shown as plain text and is re-rendered with the colours afterwards.
  const highlightReady = useHighlightReady(language.id);
  const rawLines = useMemo(() => displayContent.split('\n'), [displayContent]);
  const lines = useMemo(() => {
    if (!highlightReady || highlightSkipped(displayContent)) {
      return rawLines.map((line) => escapeHtml(line));
    }
    return highlightLines(rawLines, language.id, codeTheme);
  }, [rawLines, displayContent, language.id, codeTheme, highlightReady]);
  const maxLineLength = useMemo(
    () => rawLines.reduce((max, line) => Math.max(max, line.length), 0),
    [rawLines],
  );
  const skippedHighlight = highlightSkipped(displayContent);
  const clampedLines = wrap ? lines.slice(0, MAX_WRAP_LINES) : lines;

  const virtualizer = useVirtualizer({
    count: wrap ? 0 : lines.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => lineHeight,
    // The height of the content follows the number of lines, and the height
    // of the panel follows the window; nothing has to be measured to keep
    // the two in step.
    //
    // The rows are one line of code tall, and the list is told that instead
    // of measuring them. A measured row can be a little taller than the line
    // it draws, the height of the content changes under the reader, and the
    // browser pulls the scroll back: the last lines of the file end up below
    // the edge of the panel, and the file looks cut off.
    useCachedMeasurements: true,
    overscan: 30,
  });

  // A new file starts at its first line.
  //
  // The offset of the virtual list is its own state, and it is not reset by
  // the scroll position of the element: a list that still remembers where it
  // was draws the wrong lines, and the lines at the end of the file are not
  // drawn at all. The list is told where to be, not only where the element
  // is.
  useEffect(() => {
    if (!scrollRef.current) return;
    scrollRef.current.scrollTop = 0;
    virtualizer.scrollToOffset(0);
  }, [preview?.path, wrap, virtualizer]);

  useEffect(() => {
    virtualizer.measure();
  }, [lines.length, wrap, lineHeight, virtualizer]);

  if (loading) {
    return (
      <div className="dd-code-viewer">
        <div className="dd-code-empty">
          <Loader size="sm" color="indigo" />
          <Text size="xs" c="dimmed">
            {t(messages.readingFile)}
          </Text>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="dd-code-viewer">
        <div className="dd-code-empty">
          <Alert
            color="red"
            variant="light"
            title={t(messages.couldNotReadFile)}
            icon={<IconAlertCircle size={15} />}
          >
            <Text size="xs" style={{ whiteSpace: 'pre-wrap' }}>
              {error}
            </Text>
          </Alert>
        </div>
      </div>
    );
  }

  if (!preview) return null;

  const innerWidth = wrap ? undefined : Math.min(14000, Math.max(660, maxLineLength * 6.8 + 80));

  return (
    <div className="dd-code-viewer">
      <div className="dd-viewer-toolbar">
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <IconFileCode size={13} color="var(--mantine-color-dimmed)" />
          <Badge
            size="xs"
            radius="sm"
            variant="light"
            color="indigo"
            styles={{ label: { textTransform: 'none', fontSize: 9 } }}
          >
            {language.label}
          </Badge>
          <Text size="9.5px" c="dimmed">
            {t(messages.lineStats, {
              lines: lines.length.toLocaleString(),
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
          {skippedHighlight && (
            <Badge
              size="xs"
              radius="sm"
              variant="light"
              color="gray"
              styles={{ label: { textTransform: 'none', fontSize: 9 } }}
            >
              {t(messages.highlightSkippedBadge)}
            </Badge>
          )}
        </Group>
        <Group gap={2} wrap="nowrap">
          {onRender && (
            <Tooltip label={t(messages.showRenderedTooltip)}>
              <Button
                size="compact-xs"
                variant="light"
                color="gray"
                leftSection={<IconEye size={11} />}
                aria-label={t(messages.showRenderedAria)}
                onClick={onRender}
                styles={{ root: { height: 22, padding: '0 7px' }, label: { fontSize: 9.5 } }}
              >
                {t(messages.previewButton)}
              </Button>
            </Tooltip>
          )}
          <Switch
            size="xs"
            checked={wrap}
            onChange={(event) => setWrap(event.currentTarget.checked)}
            label={t(messages.wrapLabel)}
            styles={{ label: { fontSize: 9.5, paddingLeft: 5 } }}
          />
          <Tooltip label={t(messages.copyContentsTooltip)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.copyContentsTooltip)}
              onClick={() => void copyText(content, t(messages.fileCopied))}
            >
              <IconCopy size={12} />
            </ActionIcon>
          </Tooltip>
          <Tooltip label={t(messages.openWithTooltip)}>
            <ActionIcon
              size={24}
              aria-label={t(messages.openFileAria)}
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
        <div
          ref={scrollRef}
          className={`dd-code-scroll${wrap ? ' dd-code-wrap' : ''}`}
          data-dd-viewer={codeViewerScope()}
        >
          {wrap ? (
            <div className="dd-code-inner dd-code-inner-wrap">
              {clampedLines.map((line, index) => (
                <CodeLine key={index} index={index} html={line} wrapped />
              ))}
            </div>
          ) : (
            <div
              className="dd-code-inner"
              style={{
                height: virtualizer.getTotalSize() + CODE_BOTTOM_PADDING,
                width: innerWidth,
                minWidth: '100%',
              }}
            >
              {virtualizer.getVirtualItems().map((virtualRow) => {
                const html = lines[virtualRow.index] ?? '';
                return (
                  <div
                    key={virtualRow.key}
                    className="dd-code-line-wrap"
                    style={{
                      position: 'absolute',
                      top: 0,
                      left: 0,
                      width: '100%',
                      height: virtualRow.size,
                      transform: `translateY(${virtualRow.start}px)`,
                    }}
                  >
                    <CodeLine index={virtualRow.index} html={html} />
                  </div>
                );
              })}
            </div>
          )}
          {wrap && lines.length > MAX_WRAP_LINES && (
            <div className="dd-code-truncated">
              {t(messages.wrapLimit, { max: MAX_WRAP_LINES.toLocaleString() })}
            </div>
          )}
          {preview.truncated && (
            <div className="dd-code-truncated">
              {t(messages.previewTruncated, { size: formatBytes(512 * 1024) })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function CodeLine({
  index,
  html,
  wrapped = false,
}: {
  index: number;
  html: string;
  wrapped?: boolean;
}) {
  return (
    <div className={`dd-code-line${wrapped ? ' dd-code-line-wrapped' : ''}`}>
      <span className="dd-code-line-no">{index + 1}</span>
      <span className="dd-code-line-code" dangerouslySetInnerHTML={{ __html: html || '&nbsp;' }} />
    </div>
  );
}
