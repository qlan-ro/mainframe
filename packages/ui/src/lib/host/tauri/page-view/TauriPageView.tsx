/** WebKit draws a page as a native view above the whole DOM. Everything that follows from that is in this folder. */
import { useEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import type { PreviewHandle, WebPage } from '@qlan-ro/mainframe-types';
import type { PageViewProps } from '../../page-view-props';
import { cn } from '@/lib/utils';
import { getUiZoom } from '../bridge';
import { usePreviewGeometry } from './use-preview-geometry';
import { usePreviewOcclusion } from './use-preview-occlusion';
import { usePreviewVisibility } from './use-preview-visibility';
import { useWebviewMount } from './use-webview-mount';

function bytesToDataUrl(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return 'data:image/png;base64,' + btoa(binary);
}

function pageOf(
  handle: PreviewHandle,
  anchor: () => HTMLElement | null,
  keepStill: (picture: string) => void,
): WebPage {
  return {
    ...handle,
    async capture(region) {
      const picture = bytesToDataUrl(await handle.capture(region));
      keepStill(region ? bytesToDataUrl(await handle.capture()) : picture);
      return picture;
    },
    size() {
      const zoom = getUiZoom();
      return { w: (anchor()?.clientWidth || 1) * zoom, h: (anchor()?.clientHeight || 1) * zoom };
    },
  };
}

export function TauriPageView({ url, projectId, device, visible, onPage, children }: PageViewProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const anchorRef = useRef<HTMLDivElement>(null);
  const [still, setStill] = useState<string>();
  const handle = useWebviewMount({ url, anchorRef, containerRef, projectId, device });
  usePreviewGeometry({ handle, anchorRef, containerRef, active: visible });
  const occluded = usePreviewOcclusion(anchorRef, handle !== null);
  usePreviewVisibility(handle, visible, occluded);

  useEffect(() => {
    if (!handle) return;
    onPage(pageOf(handle, () => anchorRef.current, setStill));
    return () => onPage(null);
  }, [handle, onPage]);

  const covered = !!children;
  useEffect(() => {
    if (covered) return () => setStill(undefined);
  }, [covered]);

  return (
    <div ref={containerRef} className="absolute inset-0">
      <Frame device={device} anchorRef={anchorRef}>
        {covered && <Cover still={still}>{children}</Cover>}
      </Frame>
    </div>
  );
}

/** The element the native view lies over. Both views nest alike, so a switch keeps what lies on the page. */
function Frame({
  device,
  anchorRef,
  children,
}: Pick<PageViewProps, 'device' | 'children'> & { anchorRef: Ref<HTMLDivElement> }) {
  const phone = device === 'mobile';
  return (
    <div className={cn('h-full', phone && 'flex items-center justify-center bg-muted')}>
      <div
        className={cn(
          'relative h-full w-full',
          phone && 'max-w-[392px] overflow-hidden border-x border-border bg-background',
        )}
      >
        <div ref={anchorRef} className="size-full">
          {children}
        </div>
      </div>
    </div>
  );
}

/** Hides the native view, which would cover it, and shows the page as it was instead. */
function Cover({ still, children }: { still?: string; children: ReactNode }) {
  return (
    <div data-page-cover className="absolute inset-0 overflow-hidden">
      {still && <img src={still} alt="" className="size-full" />}
      {children}
    </div>
  );
}
