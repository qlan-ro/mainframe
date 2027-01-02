import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Region, WebPage } from '@qlan-ro/mainframe-types';
import { useActiveThreadId } from '@/features/chat/runtime/use-active-thread-id';
import {
  PickedNote,
  pickTarget,
  regionPlace,
  type Picked,
  type PickTarget,
} from '@/features/chat/composer/draft-content/PickedNote';
import { usePointing, type Pointing } from '@/features/workspace-tab/use-pointing';
import { mfToast } from '@/lib/toast';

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

async function takePicture(page: WebPage, { at, selector, view }: Pick, target: PickTarget) {
  const part = at && selector ? padded(at, view.w, view.h) : at;
  const imageDataUrl = await page.capture(part);
  const item = selector
    ? { type: 'element' as const, selector }
    : { type: 'screenshot' as const, region: part && { w: part.w, h: part.h } };
  return {
    target,
    item: { kind: 'capture' as const, note: '', imageDataUrl, ...item },
    place: selector ?? (part ? regionPlace(part) : 'Whole page'),
    at: at ? { x: at.x / view.w, y: at.y / view.h, w: at.w / view.w, h: at.h / view.h } : WHOLE,
  };
}

interface Picker {
  end: () => void;
  /** Takes the next pick, once the last one has its note. */
  next: () => void;
  /** Takes the whole page. */
  whole: () => void;
}

function startPicking(
  thread: string | undefined,
  page: WebPage,
  picked: (pick: Picked) => void,
  stop: () => void,
): Picker {
  let alive = true;
  let busy = false;
  function fail() {
    if (!alive) return;
    stop();
    mfToast.error('Couldn’t capture the page', { description: 'Try again.' });
  }
  const gate = createPickGate(() => void page.startInspect().catch(fail));
  async function take(pick: Pick) {
    if (busy) return;
    busy = true;
    gate.close();
    try {
      const target = pickTarget(thread);
      const pictured = await takePicture(page, pick, target);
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
  const inspect = page.onInspect(({ selector, rect, viewport }) => {
    if (!selector || !rect || !viewport) stop();
    else if (gate.admits()) void take({ at: rect, selector, view: viewport });
  });
  const region = page.onRegionSelect(({ region }) => {
    if (!region) stop();
    else if (gate.admits()) void take({ at: region, view: page.size() });
  });
  gate.arm();
  function end() {
    alive = false;
    gate.close();
    inspect();
    region();
    void page.cancelInspect?.().catch(() => undefined);
  }
  return { end, next: gate.arm, whole: () => void take({ view: page.size() }) };
}

/**
 * The page's own picker reports a click on an element and a drag alike, so both buttons start it.
 * Each pick gets the box for its note in `note`, to lay over the page.
 */
export function usePreviewCapture(page: WebPage | null, visible: boolean) {
  const thread = useActiveThreadId();
  const { mode, toggle, stop } = usePointing();
  const [pick, setPick] = useState<Picked | null>(null);
  const picker = useRef<Picker | null>(null);
  const picking = mode !== null;
  useEffect(() => {
    if (!picking) return undefined;
    if (!page || !visible) return stop();
    const started = startPicking(thread, page, setPick, stop);
    picker.current = started;
    return () => {
      picker.current = null;
      started.end();
      setPick(null);
    };
  }, [page, visible, picking, thread, stop]);
  useEffect(() => stop, [thread, stop]);
  const whole = useCallback(() => picker.current?.whole(), []);
  const pointing: Pointing = useMemo(() => ({ mode, toggle, stop, whole }), [mode, toggle, stop, whole]);
  function close() {
    setPick(null);
    picker.current?.next();
  }
  const note = pick && page && visible && <PickedNote picked={pick} close={close} />;
  return { pointing, note };
}
