import { useEffect, useState } from 'react';
import type { PreviewHandle, Region } from '@qlan-ro/mainframe-types';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { draftGeneration } from '@/features/sessions/new-thread/draft-generation';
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

/** Nobody points at a page this soon after picking starts, but its scripts can answer at once. */
const SOONEST_PICK_MS = 400;

/** Lets one result through each time picking is armed. The page itself reports the picks, so it could send any number. */
function createPickGate(install: () => void) {
  let armedAt: number | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function arm() {
    armedAt = Date.now();
    install();
  }
  function admits(): boolean {
    if (armedAt === null) return false;
    const soon = Date.now() - armedAt < SOONEST_PICK_MS;
    armedAt = null;
    if (soon) timer = setTimeout(arm, SOONEST_PICK_MS);
    return !soon;
  }
  function close() {
    armedAt = null;
    clearTimeout(timer);
  }
  return { arm, admits, close };
}

async function captureItem(handle: PreviewHandle, region?: Region, selector?: string) {
  const imageDataUrl = bytesToDataUrl(await handle.capture(region));
  const item = selector
    ? { type: 'element' as const, selector }
    : { type: 'screenshot' as const, region: region && { w: region.w, h: region.h } };
  return { kind: 'capture' as const, note: '', imageDataUrl, ...item };
}

const isOnPickButton = ({ target }: KeyboardEvent) =>
  target instanceof HTMLElement && target.closest('[data-testid="preview-toolbar-inspect"]') !== null;

function listenForKeys(stop: () => void, take: () => Promise<void>) {
  function key(event: KeyboardEvent) {
    if (event.key === 'Escape') stop();
    if (event.key !== 'Enter' || !isOnPickButton(event)) return;
    event.preventDefault();
    void take();
  }
  window.addEventListener('keydown', key);
  return () => window.removeEventListener('keydown', key);
}

function startPicking(
  thread: string | undefined,
  handle: PreviewHandle,
  add: ReturnType<typeof useAddToDraft>,
  stop: () => void,
): () => void {
  let alive = true;
  let busy = false;
  function fail() {
    if (!alive) return;
    stop();
    mfToast.error('Couldn’t capture the page', { description: 'Try again.' });
  }
  const gate = createPickGate(() => void handle.startInspect().catch(fail));
  async function take(region?: Region, selector?: string) {
    if (busy) return;
    busy = true;
    gate.close();
    try {
      const generation = draftGeneration(thread ?? '');
      const item = await captureItem(handle, region, selector);
      if (!alive) return;
      if (generation !== draftGeneration(thread ?? '')) {
        mfToast.warning('The session changed during the capture', { description: 'Capture the page again.' });
        return stop();
      }
      if (!add([item])) return stop();
      emitSurfaceIntent({ type: 'activate-surface', surface: 'chat' });
      gate.arm();
    } catch {
      fail();
    } finally {
      busy = false;
    }
  }
  const inspect = handle.onInspect(({ selector, rect, viewport }) => {
    if (!selector || !rect || !viewport) stop();
    else if (gate.admits()) void take(padded(rect, viewport.w, viewport.h), selector);
  });
  const region = handle.onRegionSelect(({ region }) => {
    if (!region) stop();
    else if (gate.admits()) void take(region);
  });
  const unlisten = listenForKeys(stop, take);
  gate.arm();
  return () => {
    alive = false;
    gate.close();
    inspect();
    region();
    unlisten();
    void handle.cancelInspect?.().catch(() => undefined);
  };
}

export function usePreviewCapture(handle: PreviewHandle | null, visible: boolean) {
  const thread = useActiveThreadId();
  const add = useAddToDraft();
  const [owner, setOwner] = useState<typeof add | null>(null);
  const active = owner === add;
  const setActive = (value: boolean) => setOwner(value ? () => add : null);
  useEffect(() => {
    if (handle && visible && active) return startPicking(thread, handle, add, () => setOwner(null));
    setOwner(null);
  }, [handle, visible, active, add, thread]);
  return { inspectActive: active, onInspectClick: () => setActive(!active) };
}
