import { useEffect, useState } from 'react';
import type { PreviewHandle, Region } from '@qlan-ro/mainframe-types';
import { useAddToDraft } from '@/features/chat/composer/draft-content/use-add-to-draft';
import { emitSurfaceIntent } from '@/store/surface-intents';
import { mfToast } from '@/lib/toast';

function bytesToDataUrl(bytes: Uint8Array) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]!);
  return 'data:image/png;base64,' + btoa(binary);
}

function padded(rect: Region, w: number, h: number) {
  const x = Math.max(0, rect.x - 20),
    y = Math.max(0, rect.y - 20);
  return { x, y, w: Math.min(w, rect.x + rect.w + 20) - x, h: Math.min(h, rect.y + rect.h + 20) - y };
}

export function usePreviewCapture(handle: PreviewHandle | null, visible: boolean) {
  const add = useAddToDraft();
  const [owner, setOwner] = useState<typeof add | null>(null);
  const active = owner === add;
  const setActive = (value: boolean) => setOwner(value ? () => add : null);
  useEffect(() => {
    if (!handle || !visible || !active) {
      setOwner(null);
      return;
    }

    let alive = true;
    let busy = false;
    function fail() {
      if (alive) {
        setOwner(null);
        mfToast.error('Could not capture the page. Try again.');
      }
    }
    function arm() {
      if (alive) void handle?.startInspect().catch(fail);
    }
    async function take(region?: Region, selector?: string) {
      if (!alive || busy || !handle) return;
      busy = true;
      try {
        const bytes = await handle.capture(region);
        if (!alive) return;
        const imageDataUrl = bytesToDataUrl(bytes);
        const item = selector
          ? { type: 'element' as const, selector }
          : { type: 'screenshot' as const, region: region && { w: region.w, h: region.h } };
        if (!add([{ kind: 'capture', note: '', imageDataUrl, ...item }])) {
          setOwner(null);
          return;
        }
        emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' });
        arm();
      } catch {
        fail();
      } finally {
        busy = false;
      }
    }
    const inspect = handle.onInspect(({ selector, rect, viewport }) => {
      if (!selector || !rect || !viewport) {
        setOwner(null);
        return;
      }
      void take(padded(rect, viewport.w, viewport.h), selector);
    });
    const region = handle.onRegionSelect(({ region }) => (region ? void take(region) : setOwner(null)));
    function key(event: KeyboardEvent) {
      if (event.key === 'Escape') setOwner(null);
      if (
        event.key === 'Enter' &&
        event.target instanceof HTMLElement &&
        event.target.closest('[data-testid="preview-toolbar-inspect"]')
      ) {
        event.preventDefault();
        void take();
      }
    }
    window.addEventListener('keydown', key);
    arm();
    return () => {
      alive = false;
      inspect();
      region();
      window.removeEventListener('keydown', key);
      void handle.cancelInspect?.().catch(() => undefined);
    };
  }, [handle, visible, active, add]);
  return { inspectActive: active, onInspectClick: () => setActive(!active) };
}
