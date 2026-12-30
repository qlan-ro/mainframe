import { CenteredState } from '@/features/shared/CenteredState';
import { useEffect, useState } from 'react';
import { ViewerShell } from './ViewerShell';
import { EDITOR_COMMENT, EditorFind } from '@/features/editor/EditorFind';
import { ViewChoice } from '@/features/workspace-tab/TabButtons';
import { ImageViewer } from './ImageViewer';
import { pictureFacts } from './viewer-status';
import { CmEditorWithComments } from '@/features/editor/inline-comments/CmEditorWithComments';
import { useFileTabNotes } from '@/features/editor/inline-comments/use-file-notes';
import { inferLanguage } from '@/lib/editor/file-types';

interface SvgViewerProps {
  content: string | null;
  path: string;
}

type SvgMode = 'preview' | 'source';

interface SvgSize {
  w?: number;
  h?: number;
}

/** The size an SVG gives itself; a relative one ("100%") is no size. */
function parseSvgSize(svg: string): SvgSize {
  const tag = /<svg\b[^>]*>/i.exec(svg)?.[0] ?? '';
  const attribute = (name: string) => new RegExp(`\\s${name}\\s*=\\s*["']([^"']*)["']`).exec(tag)?.[1]?.trim();
  const box = attribute('viewBox')?.split(/[\s,]+/) ?? [];
  const size = (name: string, fallback?: string) => {
    const own = attribute(name);
    const value = parseInt(own && !own.endsWith('%') ? own : (fallback ?? ''), 10);
    return Number.isNaN(value) ? undefined : value;
  };
  return { w: size('width', box[2]), h: size('height', box[3]) };
}

export function SvgViewer({ content, path }: SvgViewerProps) {
  const [mode, setMode] = useState<SvgMode>('preview');
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const { model } = useFileTabNotes({ filePath: path, source: content ?? '' });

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

  const facts = content === null ? null : { ...parseSvgSize(content), bytes: new TextEncoder().encode(content).length };

  const view = <ViewChoice value={mode} onChange={setMode} testId="viewer-svg" />;

  if (mode === 'preview' && facts)
    return (
      <div data-testid="viewer-svg" className="flex h-full min-h-0 min-w-0 flex-1">
        <ImageViewer src={objectUrl} path={path} alt="SVG preview" extra={view} facts={facts} />
      </div>
    );
  return (
    <ViewerShell
      path={path}
      tools={
        <>
          {view}
          <EditorFind />
        </>
      }
      comment={EDITOR_COMMENT}
      facts={facts ? pictureFacts(facts) : []}
    >
      <div data-testid="viewer-svg" className="flex h-full flex-col">
        {content === null ? (
          <CenteredState state="loading" message="Loading the picture…" onRetry={null} />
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
