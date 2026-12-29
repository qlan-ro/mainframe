import { useEffect, useRef, useState, type RefObject } from 'react';
import type { PreviewHandle, Region } from '@qlan-ro/mainframe-types';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import { pickTarget, regionPlace, type PickTarget } from '@/features/chat/composer/draft-content/PickedNote';
import { getUiZoom } from '@/lib/tauri/bridge';
import { mfToast } from '@/lib/toast';
import { PagePick, type PickOnPage } from './PagePick';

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

interface Pick {
  /** What was picked, in the page's own pixels. Without it, the whole page. */
  at?: Region;
  selector?: string;
  /** The size of the page's window. */
  view: { w: number; h: number };
}

const WHOLE = { x: 0, y: 0, w: 1, h: 1 };

async function takePicture(handle: PreviewHandle, { at, selector, view }: Pick, target: PickTarget) {
  const part = at && selector ? padded(at, view.w, view.h) : at;
  const imageDataUrl = bytesToDataUrl(await handle.capture(part));
  const page = part ? handle.compositesAboveDom && bytesToDataUrl(await handle.capture()) : imageDataUrl;
  const item = selector
    ? { type: 'element' as const, selector }
    : { type: 'screenshot' as const, region: part && { w: part.w, h: part.h } };
  return {
    target,
    item: { kind: 'capture' as const, note: '', imageDataUrl, ...item },
    still: (handle.compositesAboveDom && page) || undefined,
    place: selector ?? (part ? regionPlace(part) : 'Whole page'),
    at: at ? { x: at.x / view.w, y: at.y / view.h, w: at.w / view.w, h: at.h / view.h } : WHOLE,
  };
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

interface Picker {
  end: () => void;
  /** Takes the next pick, once the last one has its note. */
  next: () => void;
}

function startPicking(
  thread: string | undefined,
  handle: PreviewHandle,
  page: () => Pick['view'],
  picked: (pick: PickOnPage) => void,
  stop: () => void,
): Picker {
  let alive = true;
  let busy = false;
  function fail() {
    if (!alive) return;
    stop();
    mfToast.error('Couldn’t capture the page', { description: 'Try again.' });
  }
  const gate = createPickGate(() => void handle.startInspect().catch(fail));
  async function take(pick: Pick) {
    if (busy) return;
    busy = true;
    gate.close();
    try {
      const target = pickTarget(thread);
      const pictured = await takePicture(handle, pick, target);
      if (!alive) return;
      if (target.generation !== pickTarget(thread).generation) {
        mfToast.warning('The session changed during the capture', { description: 'Capture the page again.' });
        return stop();
      }
      picked(pictured);
    } catch {
      fail();
    } finally {
      busy = false;
    }
  }
  const inspect = handle.onInspect(({ selector, rect, viewport }) => {
    if (!selector || !rect || !viewport) stop();
    else if (gate.admits()) void take({ at: rect, selector, view: viewport });
  });
  const region = handle.onRegionSelect(({ region }) => {
    if (!region) stop();
    else if (gate.admits()) void take({ at: region, view: page() });
  });
  const unlisten = listenForKeys(stop, () => take({ view: page() }));
  gate.arm();
  function end() {
    alive = false;
    gate.close();
    inspect();
    region();
    unlisten();
    void handle.cancelInspect?.().catch(() => undefined);
  }
  return { end, next: gate.arm };
}

function sizeOf(page: HTMLElement | null): Pick['view'] {
  const zoom = getUiZoom();
  return { w: (page?.clientWidth || 1) * zoom, h: (page?.clientHeight || 1) * zoom };
}

/** `page`: the element the page is drawn over. Each pick gets the box for its note there, in `note`. */
export function usePreviewCapture(handle: PreviewHandle | null, visible: boolean, page: RefObject<HTMLElement | null>) {
  const thread = useActiveThreadId();
  const [owner, setOwner] = useState<{ thread?: string } | null>(null);
  const [pick, setPick] = useState<PickOnPage | null>(null);
  const picker = useRef<Picker | null>(null);
  const active = owner !== null && owner.thread === thread;
  const setActive = (value: boolean) => setOwner(value ? { thread } : null);
  useEffect(() => {
    if (!handle || !visible || !active) return setOwner(null);
    const started = startPicking(
      thread,
      handle,
      () => sizeOf(page.current),
      setPick,
      () => setOwner(null),
    );
    picker.current = started;
    return () => {
      picker.current = null;
      started.end();
      setPick(null);
    };
  }, [handle, visible, active, thread, page]);
  function close() {
    setPick(null);
    picker.current?.next();
  }
  const note = pick && handle && visible && page.current && (
    <PagePick page={page.current} picked={pick} close={close} />
  );
  return { inspectActive: active, onInspectClick: () => setActive(!active), note };
}
