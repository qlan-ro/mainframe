'use client';

/**
 * viewer-router.tsx
 *
 * Given a file path, picks the correct viewer component:
 *   image  → ImageViewer   (.png / .jpg / .jpeg / .gif / .webp)
 *   svg    → SvgViewer     (.svg)
 *   csv    → CsvViewer     (.csv)
 *   pdf    → PdfViewer     (.pdf)
 *   code   → CmEditor      (everything else; caller must wire Phase 7)
 *
 * File loading is daemon-only (worktree-aware): project files are fetched via
 * the daemon REST API, which owns the filesystem. There is no local-disk
 * fallback — a path with no active project context resolves to an error, so the
 * viewer works unchanged against a remote daemon.
 */
import { CenteredState } from '@/features/shared/CenteredState';
import { type ReactNode, useEffect, useState } from 'react';
import { folderScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { getExternalFile, getFileForView, type ViewFileResult } from '@/lib/api/files';
import { useFileLoadRetry } from '@/lib/files/use-file-load-retry';
import { dismissFileLoadError, reportFileLoadError } from '@/lib/files/file-load-error';
import { useDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { editorBufferKey } from '@/store/editor';
import { ImageViewer } from './ImageViewer';
import { SvgViewer } from './SvgViewer';
import { CsvViewer } from './CsvViewer';
import { PdfViewer } from './PdfViewer';
import { UnsupportedViewer } from './UnsupportedViewer';
import { type ViewerKind, pickViewerKind } from './viewer-kind';
import { KeptFile } from './kept-file';

// ── Mime type helper ─────────────────────────────────────────────────────────

function imageDataUrl(ext: string, base64: string): string {
  const mime: Record<string, string> = {
    png: 'image/png',
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    gif: 'image/gif',
    webp: 'image/webp',
  };
  return `data:${mime[ext] ?? 'application/octet-stream'};base64,${base64}`;
}

// ── ViewerRouter component ───────────────────────────────────────────────────

interface ViewerRouterProps {
  /** Absolute or repo-relative file path to display. */
  path: string;
  openRequest?: number;
  /**
   * Render prop called when the path resolves to a `"code"` kind.
   * Phase 7 wires this to `<CmEditor>` via the workspace surface.
   * If omitted, a plain pre-formatted fallback is rendered.
   */
  renderCode?: (path: string) => ReactNode;
}

type LoadState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; kind: ViewerKind; content: string | null; keptAt?: string }
  | { status: 'error'; message: string };

export function ViewerRouter({ path, openRequest, renderCode }: ViewerRouterProps) {
  const [state, setState] = useState<LoadState>({ status: 'idle' });
  const [again, setAgain] = useState(0);
  const loadAgain = () => setAgain((count) => count + 1);
  const retry = useFileLoadRetry(openRequest, state.status === 'error');
  const port = useDaemonPort();
  const identity = useActiveIdentity();
  const { projectId, chatId, draftFolder, noProject } = identity;
  const fileKey = editorBufferKey(path, identity);

  useEffect(() => {
    if (!path) return;

    let cancelled = false;
    setState({ status: 'loading' });

    const kind = pickViewerKind(path);

    async function load() {
      try {
        if (kind === 'code') {
          // Code files are handled by the renderCode prop; no file read needed.
          if (!cancelled) setState({ status: 'ready', kind, content: null });
          return;
        }

        // File reads are daemon-only (worktree-aware): there is no local-disk
        // fallback. Under a remote daemon the file lives on the server, so a
        // path with no active project context cannot be read here.
        if (!projectId && !noProject) {
          setState(reportFileLoadError(fileKey, path, 'No project context for this file'));
          return;
        }

        // Binary kinds (image, pdf) need base64; text kinds need UTF-8.
        // Absolute paths outside the project (e.g. a chat tool-card pointing
        // at /tmp) fall back to the daemon's read-only external endpoint —
        // viewers are inherently read-only, so nothing else changes.
        const isBinary = kind === 'image' || kind === 'pdf';

        const place = folderScope(chatId, draftFolder);
        const { content: raw, keptAt }: Pick<ViewFileResult, 'content' | 'keptAt'> = projectId
          ? await getFileForView(port, projectId, path, place, { base64: isBinary })
          : { content: await getExternalFile(port, path, isBinary ? 'base64' : undefined, chatId) };

        if (cancelled) return;

        if (raw == null) {
          setState(reportFileLoadError(fileKey, path));
          return;
        }

        dismissFileLoadError(fileKey);
        const content = raw;

        if (kind === 'image') {
          const ext = (path.split('.').pop() ?? '').toLowerCase();
          setState({ status: 'ready', kind, content: imageDataUrl(ext, content), keptAt });
        } else {
          setState({ status: 'ready', kind, content, keptAt });
        }
      } catch (err) {
        if (!cancelled) {
          const message = err instanceof Error ? err.message : String(err);
          console.warn('[ViewerRouter] failed to load file', path, message);
          setState(reportFileLoadError(fileKey, path, message));
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [fileKey, path, port, projectId, chatId, draftFolder, noProject, retry, again]);

  if (state.status === 'idle' || state.status === 'loading') {
    return <CenteredState state="loading" message="Loading the file…" onRetry={loadAgain} testId="viewer-retry" />;
  }

  if (state.status === 'error') {
    return (
      <CenteredState
        state="failed"
        message="Couldn’t open this file"
        reason={state.message}
        onRetry={loadAgain}
        testId="viewer-retry"
      />
    );
  }

  const { kind, content, keptAt } = state;

  if (kind === 'code') {
    return renderCode ? <>{renderCode(path)}</> : <UnsupportedViewer path={path} />;
  }
  return (
    <KeptFile value={keptAt}>
      <ContentViewer kind={kind} content={content} path={path} />
    </KeptFile>
  );
}

function ContentViewer({ kind, content, path }: { kind: ViewerKind; content: string | null; path: string }) {
  if (kind === 'image') {
    return <ImageViewer src={content} path={path} />;
  }

  if (kind === 'svg') {
    return <SvgViewer content={content} path={path} />;
  }

  if (kind === 'csv') {
    return <CsvViewer content={content} path={path} />;
  }

  // kind === 'pdf'
  const ext = (path.split('.').pop() ?? '').toLowerCase();
  const mime = ext === 'pdf' ? 'application/pdf' : 'application/octet-stream';
  return <PdfViewer base64={content} mimeType={mime} path={path} />;
}
