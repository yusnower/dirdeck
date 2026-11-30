import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Badge, Group, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import type { DirEntry } from '@/lib/types';
import { useI18n, type LocalizedMessage } from '@/lib/i18n';
import { errorMessage, ipc } from '@/lib/ipc';
import { fileExtension, formatBytes, formatTimestamp } from '@/lib/format';
import { previewKindForPath, hasSourceView } from '@/lib/preview';
import { KindIcon } from '@/components/KindIcon';
import { LazyFallback } from '@/components/LazyFallback';

// The previews pull in the syntax highlighting grammars, the Markdown
// renderer and PDF.js, which are only needed once a file is actually opened.
const FileViewer = lazy(() =>
  import('./FileViewer').then((module) => ({ default: module.FileViewer })),
);
const ImageViewer = lazy(() =>
  import('./ImageViewer').then((module) => ({ default: module.ImageViewer })),
);
const MarkdownViewer = lazy(() =>
  import('./MarkdownViewer').then((module) => ({ default: module.MarkdownViewer })),
);
const HtmlViewer = lazy(() =>
  import('./HtmlViewer').then((module) => ({ default: module.HtmlViewer })),
);
const PdfViewer = lazy(() =>
  import('./PdfViewer').then((module) => ({ default: module.PdfViewer })),
);

const messages = {
  fileBadge: { en: 'File', 'zh-CN': '文件' },
  symlinkBadge: { en: 'symlink', 'zh-CN': '符号链接' },
  sizeLabel: { en: 'Size', 'zh-CN': '大小' },
  modifiedLabel: { en: 'Modified', 'zh-CN': '修改时间' },
  extensionLabel: { en: 'Extension', 'zh-CN': '扩展名' },
  typeLabel: { en: 'Type', 'zh-CN': '类型' },
  readOnlyValue: { en: 'Read-only', 'zh-CN': '只读' },
  loadingPreview: { en: 'Loading the file preview', 'zh-CN': '正在加载文件预览' },
} satisfies Record<string, LocalizedMessage>;

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="dd-file-meta-item">
      <span className="dd-file-meta-label">{label}</span>
      <span className="dd-file-meta-value">{value}</span>
    </div>
  );
}

export function FileDetailPanel({ node }: { node: DirEntry }) {
  const { t } = useI18n();
  const kind = useMemo(() => previewKindForPath(node.path), [node.path]);
  // A new file starts in its rendered view; the source toggle is a per-file
  // choice rather than a global preference. Keeping the path with the state
  // avoids a frame of the previous file's source view.
  const [documentView, setDocumentView] = useState<{ path: string; view: 'rendered' | 'source' }>({
    path: node.path,
    view: 'rendered',
  });
  const view = documentView.path === node.path ? documentView.view : 'rendered';

  // Images and PDFs have their own commands; the text preview would only
  // report them as binary.
  const textPreview = useQuery({
    queryKey: ['preview', 'file', node.path],
    queryFn: () => ipc.readFilePreview(node.path),
    enabled: kind === 'text' || kind === 'markdown' || kind === 'html',
    staleTime: 5000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const imagePreview = useQuery({
    queryKey: ['preview', 'image', node.path],
    queryFn: () => ipc.readImagePreview(node.path),
    enabled: kind === 'image',
    staleTime: 5000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const pdfPreview = useQuery({
    queryKey: ['preview', 'pdf', node.path],
    queryFn: () => ipc.readPdfPreview(node.path),
    enabled: kind === 'pdf',
    staleTime: 5000,
    // A PDF can hold tens of megabytes once decoded; do not keep it around
    // after the selection moves on.
    gcTime: 30_000,
    retry: false,
    refetchOnWindowFocus: false,
  });

  const extension = fileExtension(node.name);
  const showSource = hasSourceView(kind) && view === 'source';

  let viewer: ReactNode = null;
  if (kind === 'image') {
    viewer = (
      <ImageViewer
        preview={imagePreview.data}
        loading={imagePreview.isLoading}
        error={imagePreview.isError ? errorMessage(imagePreview.error) : null}
      />
    );
  } else if (kind === 'pdf') {
    viewer = (
      <PdfViewer
        preview={pdfPreview.data}
        loading={pdfPreview.isLoading}
        error={pdfPreview.isError ? errorMessage(pdfPreview.error) : null}
      />
    );
  } else if (kind === 'markdown' && !showSource) {
    viewer = (
      <MarkdownViewer
        preview={textPreview.data}
        loading={textPreview.isLoading}
        error={textPreview.isError ? errorMessage(textPreview.error) : null}
        onViewSource={() => setDocumentView({ path: node.path, view: 'source' })}
      />
    );
  } else if (kind === 'html' && !showSource) {
    viewer = (
      <HtmlViewer
        preview={textPreview.data}
        loading={textPreview.isLoading}
        error={textPreview.isError ? errorMessage(textPreview.error) : null}
        onViewSource={() => setDocumentView({ path: node.path, view: 'source' })}
        onReload={() => {
          void textPreview.refetch();
        }}
      />
    );
  } else {
    viewer = (
      <FileViewer
        preview={textPreview.data}
        loading={textPreview.isLoading}
        error={textPreview.isError ? errorMessage(textPreview.error) : null}
        onRender={
          hasSourceView(kind)
            ? () => setDocumentView({ path: node.path, view: 'rendered' })
            : undefined
        }
      />
    );
  }

  return (
    <div className="dd-panel-content">
      <div className="dd-file-head">
        <Group gap={8} wrap="nowrap" style={{ minWidth: 0 }}>
          <KindIcon node={node} size={18} />
          <div style={{ minWidth: 0, flex: 1 }}>
            <Group gap={6} wrap="nowrap">
              <Text size="sm" fw={650} truncate>
                {node.name}
              </Text>
              <Badge
                size="xs"
                variant="light"
                color="gray"
                radius="xs"
                styles={{ label: { textTransform: 'none', fontSize: 9.5 } }}
              >
                {t(messages.fileBadge)}
              </Badge>
              {node.isSymlink && (
                <Badge
                  size="xs"
                  variant="outline"
                  color="gray"
                  radius="xs"
                  styles={{ label: { textTransform: 'none', fontSize: 9 } }}
                >
                  {t(messages.symlinkBadge)}
                </Badge>
              )}
            </Group>
            <Text className="dd-path" title={node.path}>
              {node.path}
            </Text>
          </div>
        </Group>
        <div className="dd-file-meta-strip">
          <Meta
            label={t(messages.sizeLabel)}
            value={node.isSymlink ? t(messages.symlinkBadge) : formatBytes(node.sizeBytes)}
          />
          <Meta label={t(messages.modifiedLabel)} value={formatTimestamp(node.mtimeMs / 1000)} />
          <Meta label={t(messages.extensionLabel)} value={extension ? `.${extension}` : '—'} />
          <Meta label={t(messages.typeLabel)} value={t(messages.readOnlyValue)} />
        </div>
      </div>

      <Suspense fallback={<LazyFallback label={t(messages.loadingPreview)} />}>{viewer}</Suspense>
    </div>
  );
}
