'use client';

/**
 * PdfViewer.tsx
 *
 * Renders a PDF file via <embed> using an object URL built from base64 bytes.
 *
 * The <embed> element uses a blob: URL (createObjectURL) built from base64
 * bytes returned by the daemon. The Tauri CSP must allow blob: in object-src;
 * this is set in src-tauri/tauri.conf.json (object-src blob:).
 *
 * Props:
 *   base64   — base64-encoded PDF bytes; null while loading.
 *   mimeType — MIME type string, typically "application/pdf".
 *   path     — original file path, used for breadcrumb + "open externally" label.
 *
 * data-testid="viewer-pdf" on the root.
 * data-testid="viewer-pdf-fallback" on the open-externally button.
 */
import { CenteredState } from '@/features/shared/CenteredState';
import { useContext, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { TabTool } from '@/features/workspace-tab/TabButtons';
import { ViewerShell } from './ViewerShell';
import { formatBytes } from '@qlan-ro/mainframe-client-core/format-bytes';
import { KeptFile } from './kept-file';
import { useNativeFileAction } from './viewer-file-path';

const NOT_IN_A_PDF = 'The system draws PDFs, and Mainframe can’t see into them';

interface PdfViewerProps {
  base64: string | null;
  mimeType: string;
  path: string;
}

function base64ByteLength(b64: string): number {
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

function base64ToArrayBuffer(b64: string): ArrayBuffer {
  const binary = atob(b64);
  const buf = new ArrayBuffer(binary.length);
  const view = new Uint8Array(buf);
  for (let i = 0; i < binary.length; i++) {
    view[i] = binary.charCodeAt(i);
  }
  return buf;
}

export function PdfViewer({ base64, mimeType, path }: PdfViewerProps) {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const openFile = useNativeFileAction(useContext(KeptFile) ?? path, 'open');

  useEffect(() => {
    if (base64 === null) {
      setObjectUrl(null);
      return;
    }

    const buf = base64ToArrayBuffer(base64);
    const blob = new Blob([buf], { type: mimeType });
    const url = URL.createObjectURL(blob);
    setObjectUrl(url);

    return () => {
      URL.revokeObjectURL(url);
    };
  }, [base64, mimeType]);

  const bytes = base64 ? base64ByteLength(base64) : 0;

  const tools = (
    <TabTool
      worded
      icon={ExternalLink}
      label="Open externally"
      testId="viewer-pdf-fallback"
      onClick={() => void openFile.run()}
      disabledReason={openFile.disabledReason ?? undefined}
    />
  );

  return (
    <ViewerShell
      path={path}
      tools={tools}
      comment={{ off: NOT_IN_A_PDF }}
      capture={{ off: NOT_IN_A_PDF }}
      facts={base64 ? [formatBytes(bytes)] : []}
    >
      <div data-testid="viewer-pdf" className="flex h-full flex-col bg-mf-viewer-matte">
        {base64 === null ? (
          <CenteredState state="loading" message="Loading the PDF…" onRetry={null} />
        ) : objectUrl ? (
          // aria-label, not title: `title` names the embed AND renders a native tooltip.
          <embed src={objectUrl} type={mimeType} className="w-full flex-1" aria-label="PDF viewer" />
        ) : (
          <CenteredState state="loading" message="Loading the PDF…" onRetry={null} />
        )}
      </div>
    </ViewerShell>
  );
}
