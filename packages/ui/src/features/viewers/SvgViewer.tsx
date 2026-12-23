'use client';

/**
 * SvgViewer.tsx
 *
 * Renders SVG files safely in two modes:
 *   Preview — renders via <img src={objectURL}> (avoids dangerouslySetInnerHTML
 *              on untrusted SVG; object URLs sandbox script execution). No
 *              annotation affordance — an image is not line-addressable.
 *   Source  — the read-only comment-gutter editor over the raw SVG markup, so
 *              the file can be annotated line by line like a code file.
 *
 * A Preview ⇄ Source toggle appears in the viewer header. The file tab owns
 * one agent-notes set (survives the toggle) with one NotesSubmitBar shown in
 * both modes.
 *
 * Props:
 *   content — raw SVG text string; null while loading.
 *   path    — file path used by ViewerShell for breadcrumb + reveal, and as
 *             the review-send target.
 *
 * data-testid="viewer-svg" on the root; toggle buttons carry their own testids;
 * Source mode's editor host carries data-testid="viewer-svg-source".
 */
import { useEffect, useState } from 'react';
import { ViewerShell } from './ViewerShell';
import { Segmented } from '@/components/ui/segmented';
import { checkerStyle } from './viewer-checker';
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
  const { model, submitBar } = useFileTabNotes({ filePath: path });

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

  return (
    <ViewerShell path={path} status={statusLeft} statusRight={statusRight || undefined} actions={seg}>
      <div data-testid="viewer-svg" className="flex h-full flex-col">
        {submitBar}
        {content === null ? (
          <div className="flex flex-1 items-center justify-center overflow-auto">
            <span className="text-sm text-muted-foreground">Loading…</span>
          </div>
        ) : mode === 'preview' ? (
          <div className="flex flex-1 items-center justify-center overflow-auto p-8" style={checkerStyle}>
            <div className="rounded-lg bg-background p-9 shadow-md">
              {objectUrl && <img src={objectUrl} alt="SVG preview" className="max-h-full max-w-full object-contain" />}
            </div>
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
