import { CenteredState } from '@/features/shared/CenteredState';
import { FieldMessage } from '@/components/ui/field-feedback';
import { ImageRegion } from './ImageRegion';
import { useRef, useLayoutEffect, useState } from 'react';
import { ZoomOut, ZoomIn } from 'lucide-react';
import { ZoomableImage } from '@/features/chat/parts/ZoomableImage';
import { ViewerShell } from './ViewerShell';
import { TabChoice, TabTool } from '@/features/workspace-tab/TabButtons';
import { usePointing } from '@/features/workspace-tab/use-pointing';
import { checkerStyle } from './viewer-checker';
import { pictureFacts } from './viewer-status';

interface ImageViewerProps {
  src: string | null;
  alt?: string;
  path: string;
  extra?: React.ReactNode;
  /** Known before the picture loads, for one that is drawn from text. */
  facts?: { w?: number; h?: number; bytes: number };
}

interface ImgMeta {
  w: number;
  h: number;
  bytes: number;
}

type FitMode = 'fit' | 'actual';

const MIN_ZOOM = 0.25;
const MAX_ZOOM = 4;
const ZOOM_STEP = 0.25;

function base64ByteLength(src: string): number {
  const commaIdx = src.indexOf(',');
  if (commaIdx === -1) return 0;
  const b64 = src.slice(commaIdx + 1);
  const padding = b64.endsWith('==') ? 2 : b64.endsWith('=') ? 1 : 0;
  return Math.floor((b64.length * 3) / 4) - padding;
}

export function ImageViewer({ src, alt = '', path, extra, facts }: ImageViewerProps) {
  const [meta, setMeta] = useState<ImgMeta | null>(null);
  const [fitMode, setFitMode] = useState<FitMode>('fit');
  const [zoom, setZoom] = useState(1);

  const frame = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const pointing = usePointing();
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const node = frame.current;
    if (!node || !meta) return;
    const measure = () =>
      setFit(Math.max(0.001, Math.min(1, (node.clientWidth - 32) / meta.w, (node.clientHeight - 32) / meta.h)));
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    measure();
    return () => observer.disconnect();
  }, [meta]);
  const isFit = fitMode === 'fit';

  const scale = isFit ? fit : zoom;

  function handleLoad(e: React.SyntheticEvent<HTMLImageElement>) {
    const img = e.currentTarget;
    const bytes = src ? base64ByteLength(src) : 0;
    setMeta({ w: img.naturalWidth, h: img.naturalHeight, bytes });
  }

  function zoomBy(step: number) {
    setFitMode('actual');
    setZoom(Math.max(Math.min(fit, MIN_ZOOM), Math.min(MAX_ZOOM, scale + step)));
  }
  function handleFitToggle(mode: FitMode) {
    setFitMode(mode);
    if (mode === 'actual') setZoom(1);
  }

  const off = failed ? 'This picture can’t be shown' : meta ? undefined : 'The picture is still loading';
  const tools = (
    <>
      {extra}
      <TabTool
        icon={ZoomOut}
        label="Zoom out"
        testId="viewer-image-zoom-out"
        disabledReason={off}
        onClick={() => zoomBy(-ZOOM_STEP)}
      />
      <TabTool
        icon={ZoomIn}
        label="Zoom in"
        testId="viewer-image-zoom-in"
        disabledReason={off}
        onClick={() => zoomBy(ZOOM_STEP)}
      />
      <TabChoice
        label="Size"
        value={fitMode}
        onChange={handleFitToggle}
        options={[
          { id: 'fit', label: 'Fit', testId: 'viewer-image-fit-toggle' },
          { id: 'actual', label: '100%', testId: 'viewer-image-actual-toggle' },
        ]}
      />
    </>
  );

  return (
    <ViewerShell
      path={path}
      tools={tools}
      pointing={pointing}
      comment={{ off, hint: 'Comment on this picture' }}
      capture={{ off, hint: 'Capture a part of this picture' }}
      facts={pictureFacts(facts ?? meta ?? { bytes: 0 })}
      end={meta && !failed ? `${Math.round(scale * 100)}%` : undefined}
    >
      <div ref={frame} data-testid="viewer-image" className="relative flex min-h-0 flex-1 overflow-auto bg-muted p-4">
        {failed ? (
          <span className="m-auto max-w-full">
            <FieldMessage error="Couldn’t show this picture. The file may be damaged." />
          </span>
        ) : !src ? (
          <CenteredState state="loading" message="Loading the picture…" onRetry={null} />
        ) : (
          <div
            className="relative m-auto shrink-0 self-start shadow-md [&_button[data-slot=image-zoom-trigger]]:w-full"
            style={{ ...checkerStyle, width: meta ? meta.w * scale : undefined }}
          >
            <ZoomableImage
              src={src}
              alt={alt}
              className="block h-auto w-full"
              onLoad={handleLoad}
              onError={() => setFailed(true)}
            />
            {pointing.mode && <ImageRegion key={pointing.mode} mode={pointing.mode} close={pointing.stop} />}
          </div>
        )}
      </div>
    </ViewerShell>
  );
}
