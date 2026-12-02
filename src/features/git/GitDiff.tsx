import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Badge, Group, Loader, SegmentedControl, Text } from '@mantine/core';
import { IconAlertCircle } from '@tabler/icons-react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { parsePatch, type SideRow } from './diff-parser';
import { escapeHtml, highlightLine, languageForPath, useHighlightReady } from '@/lib/highlight';
import { codeViewerScope } from '@/lib/viewer-theme';
import { useCodeTheme } from '@/themes';
import { useI18n } from '@/lib/i18n';
import { diffLineHeight } from '@/lib/fonts';
import { useAppStore } from '@/stores/app-store';
import { messages } from './messages';

const MAX_VISIBLE_LINES = 12000;

function cellClass(kind?: string): string {
  if (kind === 'add') return 'dd-diff-cell dd-diff-add';
  if (kind === 'del') return 'dd-diff-cell dd-diff-del';
  return 'dd-diff-cell';
}

export function GitDiff({
  patch,
  binary,
  truncated,
  loading,
  file,
  emptyLabel,
}: {
  patch?: string;
  binary?: boolean;
  truncated?: boolean;
  loading?: boolean;
  file?: string | null;
  emptyLabel?: string;
}) {
  const { locale, t } = useI18n();
  const [mode, setMode] = useState<'unified' | 'side'>('unified');
  const scrollRef = useRef<HTMLDivElement>(null);
  const codeTheme = useCodeTheme();
  const codeFontSize = useAppStore((state) => state.prefs?.codeFontSize);
  const uiFontSize = useAppStore((state) => state.prefs?.uiFontSize);
  // The height of a row follows the size of the code, so the rows of the
  // virtual list stay the size the code is drawn at.
  const rowHeight = useMemo(
    () => diffLineHeight(codeFontSize, uiFontSize),
    [codeFontSize, uiFontSize],
  );
  const parsed = useMemo(() => parsePatch(patch ?? ''), [patch]);
  const language = useMemo(() => (file ? languageForPath(file).id : null), [file]);
  // The grammar is loaded in the background; the diff is plain text until it
  // is there and is re-rendered with the colours afterwards.
  const highlightReady = useHighlightReady(language);
  const displayLines = useMemo(
    () => (file ? parsed.lines.filter((line) => line.kind !== 'file') : parsed.lines),
    [parsed, file],
  );
  const displaySideRows = useMemo(
    () => (file ? parsed.sideRows.filter((row) => row.kind !== 'file') : parsed.sideRows),
    [parsed, file],
  );
  // Until the grammar is loaded the lines are plain text; the diff is
  // re-rendered with the colours as soon as it is there.
  const highlight = useCallback(
    (text: string) =>
      highlightReady ? highlightLine(text, language, codeTheme) : escapeHtml(text),
    [highlightReady, language, codeTheme],
  );

  const lineCount = mode === 'unified' ? displayLines.length : displaySideRows.length;
  const visibleCount = Math.min(lineCount, MAX_VISIBLE_LINES);
  const clipped = lineCount > MAX_VISIBLE_LINES;

  const virtualizer = useVirtualizer({
    count: visibleCount,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => rowHeight,
    overscan: 24,
  });

  useEffect(() => {
    virtualizer.measure();
  }, [mode, lineCount, rowHeight, virtualizer]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [patch, mode]);

  const innerWidth = Math.min(7000, Math.max(620, parsed.maxChars * 6.7 + 110));

  if (loading) {
    return (
      <div className="dd-diff">
        <div className="dd-diff-empty">
          <Loader size="sm" color="indigo" />
          <Text size="xs" c="dimmed">
            {t(messages.loadingDiff)}
          </Text>
        </div>
      </div>
    );
  }

  if (binary || parsed.isBinary) {
    return (
      <div className="dd-diff">
        <div className="dd-diff-empty">
          <IconAlertCircle size={18} color="var(--mantine-color-dimmed)" />
          <Text size="xs" c="dimmed">
            {t(messages.binaryNoDiff)}
          </Text>
        </div>
      </div>
    );
  }

  const hasPatch = Boolean(patch && patch.trim().length > 0);

  return (
    <div className="dd-diff">
      <div className="dd-diff-toolbar">
        <Group gap={6} wrap="nowrap" style={{ minWidth: 0 }}>
          <Text className="dd-path" title={file ?? undefined} style={{ maxWidth: 420 }}>
            {file ?? t(messages.workingTree)}
          </Text>
          {truncated && (
            <Badge
              size="xs"
              variant="light"
              color="orange"
              radius="sm"
              styles={{ label: { textTransform: 'none', fontSize: 9 } }}
            >
              {t(messages.truncatedBadge)}
            </Badge>
          )}
          {parsed.fileCount > 1 && (
            <Badge
              size="xs"
              variant="light"
              color="gray"
              radius="sm"
              styles={{ label: { textTransform: 'none', fontSize: 9 } }}
            >
              {t(messages.fileCount, { count: parsed.fileCount })}
            </Badge>
          )}
        </Group>
        {hasPatch && (
          <SegmentedControl
            size="xs"
            value={mode}
            onChange={(value) => setMode(value as 'unified' | 'side')}
            data={[
              { value: 'unified', label: t(messages.unifiedView) },
              { value: 'side', label: t(messages.sideBySideView) },
            ]}
          />
        )}
      </div>

      {truncated && (
        <Alert
          color="orange"
          variant="light"
          py={3}
          px="sm"
          icon={<IconAlertCircle size={13} />}
          styles={{ message: { fontSize: 10 } }}
        >
          {t(messages.diffTruncatedNotice)}
        </Alert>
      )}

      {!hasPatch ? (
        <div className="dd-diff-empty">
          <Text size="xs" c="dimmed">
            {emptyLabel ?? t(messages.noDifferences)}
          </Text>
        </div>
      ) : (
        <div ref={scrollRef} className="dd-diff-scroll" data-dd-viewer={codeViewerScope()}>
          <div
            className="dd-diff-inner"
            data-side={mode === 'side' ? 'true' : undefined}
            style={{
              height: virtualizer.getTotalSize(),
              width: mode === 'side' ? innerWidth * 2 : innerWidth,
              minWidth: '100%',
            }}
          >
            {virtualizer.getVirtualItems().map((virtualRow) => {
              const row =
                mode === 'unified'
                  ? displayLines[virtualRow.index]
                  : displaySideRows[virtualRow.index];
              if (!row) return null;
              return (
                <div
                  key={virtualRow.key}
                  className="dd-diff-row-wrap"
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    height: virtualRow.size,
                    transform: `translateY(${virtualRow.start}px)`,
                  }}
                >
                  {mode === 'unified' ? (
                    <UnifiedRow line={row as (typeof displayLines)[number]} highlight={highlight} />
                  ) : (
                    <SideRowView row={row as SideRow} highlight={highlight} />
                  )}
                </div>
              );
            })}
          </div>
          {clipped && (
            <div className="dd-diff-clipped">
              {t(messages.clippedLines, {
                shown: MAX_VISIBLE_LINES.toLocaleString(locale),
                total: lineCount.toLocaleString(locale),
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function UnifiedRow({
  line,
  highlight,
}: {
  line: ReturnType<typeof parsePatch>['lines'][number];
  highlight: (text: string) => string;
}) {
  if (line.kind === 'file') {
    return (
      <div className="dd-diff-row dd-diff-file">
        <Text span size="10.5px" fw={600}>
          {line.text}
        </Text>
      </div>
    );
  }
  if (line.kind === 'hunk') {
    return (
      <div className="dd-diff-row dd-diff-hunk">
        <Text span size="10.5px" ff="monospace">
          {line.text}
        </Text>
      </div>
    );
  }
  if (line.kind === 'nonewline' || line.kind === 'meta') {
    return (
      <div className="dd-diff-row dd-diff-meta">
        <Text span size="10.5px" ff="monospace">
          {line.kind === 'nonewline' ? '\\ No newline at end of file' : line.text}
        </Text>
      </div>
    );
  }
  return (
    <div className={`dd-diff-row dd-diff-${line.kind}`}>
      <span className="dd-diff-num">
        {line.kind === 'del' ? (line.oldNo ?? '') : (line.newNo ?? '')}
      </span>
      <span className="dd-diff-sign">
        {line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}
      </span>
      <span className="dd-diff-code" dangerouslySetInnerHTML={{ __html: highlight(line.text) }} />
    </div>
  );
}

function SideRowView({ row, highlight }: { row: SideRow; highlight: (text: string) => string }) {
  if (
    row.kind === 'file' ||
    row.kind === 'hunk' ||
    row.kind === 'meta' ||
    row.kind === 'nonewline'
  ) {
    return (
      <div
        className={`dd-diff-row ${
          row.kind === 'file'
            ? 'dd-diff-file'
            : row.kind === 'hunk'
              ? 'dd-diff-hunk'
              : 'dd-diff-meta'
        }`}
      >
        <Text span size="10.5px" ff={row.kind === 'hunk' ? 'monospace' : undefined}>
          {row.kind === 'nonewline' ? '\\ No newline at end of file' : row.header}
        </Text>
      </div>
    );
  }
  return (
    <div className="dd-diff-row dd-diff-side-row">
      <div className={cellClass(row.left?.kind)}>
        <span className="dd-diff-num">{row.left?.no ?? ''}</span>
        <span
          className="dd-diff-code"
          dangerouslySetInnerHTML={{
            __html: highlight(row.left?.text ?? ''),
          }}
        />
      </div>
      <div className={cellClass(row.right?.kind)}>
        <span className="dd-diff-num">{row.right?.no ?? ''}</span>
        <span
          className="dd-diff-code"
          dangerouslySetInnerHTML={{
            __html: highlight(row.right?.text ?? ''),
          }}
        />
      </div>
    </div>
  );
}
