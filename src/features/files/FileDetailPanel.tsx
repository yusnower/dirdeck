import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react';
import { Badge, Group, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import type { DirEntry } from '@/lib/types';
import { useI18n, type MessageId } from '@/lib/i18n';
import { errorMessage, ipc } from '@/lib/ipc';
import { previewKindForPath, hasSourceView } from '@/lib/preview';
import { LazyFallback } from '@/components/LazyFallback';
import { armFileDrag, continueFileDrag, disarmFileDrag } from '@/features/tree/file-drag';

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
  fileBadge: 'fileDetailPanel.fileBadge',
  symlinkBadge: 'fileDetailPanel.symlinkBadge',
  loadingPreview: 'fileDetailPanel.loadingPreview',
} satisfies Record<string, MessageId>;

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
      <div
        className="dd-file-head"
        onPointerDown={(event) => armFileDrag(event, node.path)}
        onPointerMove={(event) => continueFileDrag(event, node.path)}
        onPointerUp={(event) => disarmFileDrag(event, node.path)}
        onPointerCancel={(event) => disarmFileDrag(event, node.path)}
      >
        <Group gap={6} wrap="nowrap" style={{ width: '100%', minWidth: 0 }}>
          <Text className="dd-path" title={node.path} style={{ flex: '1 1 0', minWidth: 0 }}>
            {node.path}
          </Text>
          {node.isSymlink && (
            <Badge
              size="xs"
              variant="outline"
              color="gray"
              radius="xs"
              styles={{ root: { flex: '0 0 auto' }, label: { textTransform: 'none', fontSize: 9 } }}
            >
              {t(messages.symlinkBadge)}
            </Badge>
          )}
          <Badge
            size="xs"
            variant="light"
            color="gray"
            radius="xs"
            styles={{ root: { flex: '0 0 auto' }, label: { textTransform: 'none', fontSize: 9.5 } }}
          >
            {t(messages.fileBadge)}
          </Badge>
        </Group>
      </div>

      <Suspense fallback={<LazyFallback label={t(messages.loadingPreview)} />}>{viewer}</Suspense>
    </div>
  );
}
