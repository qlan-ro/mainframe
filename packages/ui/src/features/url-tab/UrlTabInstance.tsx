import { AddressSuggestions, rememberAddress } from './AddressSuggestions';
import { usePageResponse } from './use-page-response';
import { StateRow } from '@/features/shared/StateRow';
/**
 * A `url` workspace tab: the same native webview the preview tab drives, pointed at an
 * arbitrary address instead of a launch config (#281). Everything process-shaped
 * — run/stop, console, launch status — is absent by construction; the tunnel
 * resolver in `useUrlTabTunnel` takes the place of the launch lifecycle.
 */
import { useEffect, useRef, useState } from 'react';
import { useWebviewMount } from '@/features/preview/use-webview-mount';
import { usePreviewGeometry } from '@/features/preview/use-preview-geometry';
import { usePreviewVisibility } from '@/features/preview/use-preview-visibility';
import { usePreviewOcclusion } from '@/features/preview/use-preview-occlusion';
import { usePreviewCapture } from '@/features/preview/use-preview-capture';
import { PageFrame } from '@/features/preview/PageFrame';
import { usePhoneWidth, type Device } from '@/features/preview/use-phone-width';
import { useLayoutStore } from '@/store/layout';
import { useActiveIdentity } from '@/features/sessions/use-active-identity';
import { useAddressFocus } from './address-focus';
import { composeTunnelUrl, isSameTunnel, type UrlTabTarget } from './resolve-url-target';
import { UrlTabBodyState } from './UrlTabBodyState';
import { UrlTabDnsNotice } from './UrlTabDnsNotice';
import { useUrlTabTunnel } from './use-url-tab-tunnel';
import { urlTabTitle } from './url-tab-id';

interface UrlTabInstanceProps {
  tabId: string;
  /** The tab's committed address — what the user typed, not what it resolves to. */
  url: string;
  visible: boolean;
  /** Accepted for call-site parity with `PreviewInstance`; a URL tab has no launch scope to read. */
  scopeKey?: string;
  projectId?: string;
}

export function UrlTabInstance({ tabId, url, visible, projectId }: UrlTabInstanceProps) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const addressRef = useAddressFocus(tabId, visible);
  const [device, setDevice] = useState<Device>('desktop');
  const identity = useActiveIdentity();
  const effectiveProjectId = projectId ?? identity.projectId;
  const setUrlTabTarget = useLayoutStore((s) => s.setUrlTabTarget);

  // A rehydrated tab must stay unmounted and tunnel-free until it is first shown
  // (spec: "rehydrate unmounted and load on first activation") — latch true on
  // first `visible` and never back, so switching away doesn't tear it down again.
  const [hasBeenVisible, setHasBeenVisible] = useState(visible);
  useEffect(() => {
    if (visible) setHasBeenVisible(true);
  }, [visible]);

  const { target, retry, reloadNonce, dns } = useUrlTabTunnel({ tabId, url, active: hasBeenVisible });
  const loadUrl = hasBeenVisible && (target.kind === 'direct' || target.kind === 'tunnelled') ? target.url : null;

  const handle = useWebviewMount({
    url: loadUrl,
    anchorRef,
    containerRef,
    projectId: effectiveProjectId,
    device,
  });
  usePreviewGeometry({ handle, anchorRef, containerRef, active: visible, mounted: loadUrl !== null });
  const occluded = usePreviewOcclusion(anchorRef, loadUrl !== null && (handle?.compositesAboveDom ?? false));
  const response = usePageResponse(handle, loadUrl, visible);
  usePreviewVisibility(handle, visible && !response.failed, occluded);
  const commit = (next: string) => {
    const saved = target.kind === 'tunnelled' && isSameTunnel(target.url, next) ? composeTunnelUrl(url, next) : next;
    rememberAddress(effectiveProjectId, saved);
    if (saved === url && handle && loadUrl) {
      void handle.navigate(loadUrl).catch(() => console.warn('[url-tab] navigation failed'));
      return;
    }
    setUrlTabTarget(tabId, saved, urlTabTitle(saved));
  };
  const phoneWidth = usePhoneWidth(containerRef, device);
  const { pointing, note } = usePreviewCapture(handle, visible && !response.failed, anchorRef);

  // The tunnel's edge DNS resolved after this tab already loaded, so what the
  // webview is showing is a 404 until it navigates again (D11).
  useEffect(() => {
    if (reloadNonce === 0 || !handle || loadUrl === null) return;
    void handle.navigate(loadUrl).catch((e: unknown) => {
      console.warn('[url-tab] DNS reload navigate failed', e);
    });
  }, [reloadNonce, handle, loadUrl]);

  return (
    <div
      data-testid={`url-tab-instance-${tabId}`}
      className="absolute inset-0 flex flex-col"
      style={{ visibility: visible ? 'visible' : 'hidden' }}
    >
      <PageFrame
        testId="url-tab-toolbar"
        // Always enabled: typing a new address is the only way out of the failed, stopped and
        // invalid states, and none of them has a webview mounted.
        address={{ seedUrl: url, enabled: true, inputRef: addressRef, onCommitUrl: commit }}
        handle={handle}
        device={device}
        onDeviceChange={setDevice}
        pointing={pointing}
        facts={pageFacts(url, target.kind)}
        end={phoneWidth}
      >
        {note}
        {dns.recheck && <UrlTabDnsNotice onRecheck={dns.recheck} checking={dns.checking} />}
        <div ref={containerRef} className="relative min-h-0 flex-1">
          <UrlTabBodyState
            target={target}
            device={device}
            anchorRef={anchorRef}
            onRetry={retry}
            suggestions={<AddressSuggestions project={effectiveProjectId} onOpen={commit} />}
          />
          {response.failed && (
            <div className="absolute inset-0 grid place-items-center bg-background">
              <div className="max-w-[90%]">
                <StateRow
                  state="failed"
                  wrap
                  message={`Nothing answers at ${urlTabTitle(url)}`}
                  reason={
                    response.reopens ? 'The page opens here as soon as the server is up' : 'It may still be starting'
                  }
                  onRetry={response.retry}
                  testId="url-retry-page"
                />
              </div>
            </div>
          )}
        </div>
      </PageFrame>
    </div>
  );
}

function pageFacts(url: string, kind: UrlTabTarget['kind']): string[] {
  if (kind === 'invalid') return ['No page yet'];
  return ['Web page', new URL(url).host, kind === 'tunnelled' ? 'through a tunnel' : ''];
}
