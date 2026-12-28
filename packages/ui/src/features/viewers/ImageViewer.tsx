import { CenteredState } from '@/features/shared/CenteredState';
import { FieldMessage } from '@/components/ui/field-feedback';
import { ImageRegion } from './ImageRegion';
import { useRef, useLayoutEffect, useState } from 'react';
import { ZoomOut, ZoomIn, Maximize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Hint } from '@/components/ui/hint';
import { ZoomableImage } from '@/features/chat/parts/ZoomableImage';
import { ViewerShell } from './ViewerShell';
import { Segmented } from '@/components/ui/segmented';
import { checkerStyle } from './viewer-checker';
import { PickButton } from '@/features/shared/PickButton';
import { pictureStatus } from './viewer-status';

interface ImageViewerProps {
  src: string | null;
  alt?: string;
  path: string;
  extra?: React.ReactNode;
  /** Known before the picture loads, for one that is drawn from text. */
  facts?: { w?: number; h?: number; bytes: number };
  children?: React.ReactNode;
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

export function ImageViewer({ src, alt = '', path, extra, facts, children }: ImageViewerProps) {
  const [meta, setMeta] = useState<ImgMeta | null>(null);
  const [fitMode, setFitMode] = useState<FitMode>('fit');
  const [zoom, setZoom] = useState(1);

  const frame = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const [select, setSelect] = useState(false);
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
  const status = meta || facts ? pictureStatus({ ...(facts ?? meta!), scale: meta ? scale : undefined }) : 'Loading…';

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
  // Header controls: zoom out, zoom in, Fit/100% segmented toggle.
  const actions = (
    <div className="flex items-center gap-1">
      <Hint label="Zoom out">
        <Button
          data-testid="viewer-image-zoom-out"
          variant="ghost"
          size="icon-xs"
          disabledReason={off}
          onClick={() => zoomBy(-ZOOM_STEP)}
        >
          <ZoomOut aria-hidden />
        </Button>
      </Hint>
      <Hint label="Zoom in">
        <Button
          data-testid="viewer-image-zoom-in"
          variant="ghost"
          size="icon-xs"
          disabledReason={off}
          onClick={() => zoomBy(ZOOM_STEP)}
        >
          <ZoomIn aria-hidden />
        </Button>
      </Hint>
      <PickButton
        hint="Drag over a part or press Enter for the whole picture. Escape to finish."
        testId="image-region"
        active={select}
        disabledReason={off}
        onClick={() => setSelect(!select)}
      />
      <Segmented
        size="sm"
        value={fitMode}
        onChange={handleFitToggle}
        options={[
          { id: 'fit', label: 'Fit', icon: <Maximize2 aria-hidden />, testId: 'viewer-image-fit-toggle' },
          { id: 'actual', label: '100%', testId: 'viewer-image-actual-toggle' },
        ]}
      />
    </div>
  );

  return (
    <ViewerShell
      path={path}
      status={failed ? 'Image unavailable' : status}
      actions={
        <>
          {actions}
          {extra}
        </>
      }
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
            {select && <ImageRegion close={() => setSelect(false)} />}
          </div>
        )}
      </div>
      {children}
    </ViewerShell>
  );
}
