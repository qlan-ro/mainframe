import { useEffect, useState } from 'react';
import { ViewerShell } from './ViewerShell';
import { Segmented } from '@/components/ui/segmented';
import { ImageViewer } from './ImageViewer';
import { splitSvgStatus } from './viewer-status';
import { CmEditorWithComments } from '@/features/editor/inline-comments/CmEditorWithComments';
import { useFileTabNotes } from '@/features/editor/inline-comments/use-file-notes';
import { inferLanguage } from '@/lib/editor/file-types';

interface SvgViewerProps {
  content: string | null;
  path: string;
}

type SvgMode = 'preview' | 'source';

interface SvgMeta {
  viewBox?: string;
  w?: number;
  h?: number;
}

/** The size an SVG gives itself; a relative one ("100%") is no size. */
function parseSvgMeta(svg: string): SvgMeta {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '';
  const attribute = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]?.trim();
  const viewBox = attribute('viewBox') || undefined;
  const box = viewBox?.split(/[\s,]+/) ?? [];
  const size = (name: string, fallback?: string) => {
    const own = attribute(name);
    const value = parseInt(own && !own.endsWith('%') ? own : (fallback ?? ''), 10);
    return Number.isNaN(value) ? undefined : value;
  };
  return { viewBox, w: size('width', box[2]), h: size('height', box[3]) };
}

export function SvgViewer({ content, path }: SvgViewerProps) {
  const [mode, setMode] = useState<SvgMode>('preview');
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const { model, commentsBar } = useFileTabNotes({ filePath: path, source: content ?? '' });

  // Create an object URL whenever the SVG content changes.
  // Revoke the previous one via effect cleanup to avoid memory leaks.
  useEffect(() => {
    if (content === null) {
      setObjectUrl(null);
      return;
    }
    const blob = new Blob([content], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [content]);

  const { left: statusLeft, right: statusRight } =
    content === null
      ? { left: 'SVG · Loading…', right: '' }
      : splitSvgStatus({ ...parseSvgMeta(content), bytes: new TextEncoder().encode(content).length });

  // Preview/Source segmented toggle — lives in the ViewerShell breadcrumb header.
  const seg = (
    <Segmented
      size="sm"
      value={mode}
      onChange={setMode}
      options={[
        { id: 'preview', label: 'Preview', testId: 'viewer-svg-preview-toggle' },
        { id: 'source', label: 'Source', testId: 'viewer-svg-source-toggle' },
      ]}
    />
  );

  if (mode === 'preview' && content !== null)
    return (
      <div data-testid="viewer-svg" className="flex min-h-0 flex-1">
        <ImageViewer
          src={objectUrl}
          path={path}
          alt="SVG preview"
          extra={seg}
          status={{ left: statusLeft, right: statusRight }}
        >
          {commentsBar}
        </ImageViewer>
      </div>
    );
  return (
    <ViewerShell path={path} status={statusLeft} statusRight={statusRight || undefined} actions={seg}>
      <div data-testid="viewer-svg" className="flex h-full flex-col">
        {commentsBar}
        {content === null ? (
          <div className="flex flex-1 items-center justify-center overflow-auto">
            <span className="text-sm text-muted-foreground">Loading…</span>
          </div>
        ) : (
          <div data-testid="viewer-svg-source" className="mf-editor-selectable flex min-h-0 flex-1 flex-col">
            <CmEditorWithComments
              value={content}
              language={inferLanguage(path)}
              readOnly
              onChange={() => undefined}
              path={path}
              filePath={path}
              model={model}
            />
          </div>
        )}
      </div>
    </ViewerShell>
  );
}
