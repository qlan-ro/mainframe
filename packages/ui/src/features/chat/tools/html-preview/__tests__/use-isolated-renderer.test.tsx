import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { placementOf, useIsolatedRenderer } from '../use-isolated-renderer';

const native = vi.hoisted(() => ({
  htmlPreviewOpen: vi.fn(),
  htmlPreviewPlace: vi.fn(),
  htmlPreviewClose: vi.fn(),
}));
const zoom = vi.hoisted(() => ({ getUiZoom: vi.fn(() => 1) }));
vi.mock('@/lib/tauri/html-preview', () => native);
vi.mock('@/lib/tauri/bridge', () => zoom);

function rect(left: number, top: number, width: number, height: number): DOMRect {
  return { left, top, width, height, right: left + width, bottom: top + height, x: left, y: top } as DOMRect;
}

/** A transcript that scrolls (`overflow: auto`) holding a 320 px slot with a 1 px border. */
function mountTranscript(slotTop: number) {
  const transcript = document.createElement('div');
  transcript.style.overflowY = 'auto';
  const slot = document.createElement('div');
  transcript.appendChild(slot);
  document.body.appendChild(transcript);
  transcript.getBoundingClientRect = () => rect(0, 50, 800, 600);
  slot.getBoundingClientRect = () => rect(20, slotTop, 402, 322);
  Object.defineProperties(slot, {
    clientLeft: { value: 1 },
    clientTop: { value: 1 },
    clientWidth: { value: 400 },
    clientHeight: { value: 320 },
  });
  return { transcript, slot };
}

afterEach(() => {
  document.body.innerHTML = '';
  zoom.getUiZoom.mockReturnValue(1);
});

describe('placementOf', () => {
  it('places the page inside the slot’s border and clips it to the scrolling transcript', () => {
    const { slot } = mountTranscript(-40);
    expect(placementOf(slot)).toEqual({
      frame: { x: 21, y: -39, w: 400, h: 320 },
      clip: { x: 0, y: 50, w: 800, h: 600 },
    });
  });

  it('clips at the sticky footer and follows composer or gate growth', () => {
    const { slot, transcript } = mountTranscript(250);
    transcript.setAttribute('data-mf-chat-thread', '');
    const footer = document.createElement('div');
    footer.setAttribute('data-preview-clip-footer', '');
    transcript.appendChild(footer);
    let footerTop = 530;
    footer.getBoundingClientRect = () => rect(0, footerTop, 800, 650 - footerTop);
    expect(placementOf(slot)?.clip).toEqual({ x: 0, y: 50, w: 800, h: 480 });
    footerTop = 400;
    expect(placementOf(slot)?.clip).toEqual({ x: 0, y: 50, w: 800, h: 350 });
  });

  it.each(['data-preview-overlay', 'data-sonner-toast', 'data-radix-popper-content-wrapper'])(
    'hides the page for a visible overlapping %s',
    (attribute) => {
      const { slot } = mountTranscript(250);
      const overlay = document.createElement('div');
      overlay.setAttribute(attribute, '');
      document.body.appendChild(overlay);
      let overlayTop = 572;
      overlay.getBoundingClientRect = () => rect(100, overlayTop, 80, 40);
      expect(placementOf(slot)).not.toBeNull();
      overlayTop = 400;
      expect(placementOf(slot)).toBeNull();
      overlay.style.visibility = 'hidden';
      expect(placementOf(slot)).not.toBeNull();
    },
  );

  it('scales to window pixels under UI zoom', () => {
    zoom.getUiZoom.mockReturnValue(2);
    const { slot } = mountTranscript(100);
    expect(placementOf(slot)?.frame).toEqual({ x: 42, y: 202, w: 800, h: 640 });
    expect(placementOf(slot)?.clip).toEqual({ x: 0, y: 100, w: 1600, h: 1200 });
  });

  it('places nothing for a slot that is detached or has no size', () => {
    const { slot } = mountTranscript(100);
    slot.remove();
    expect(placementOf(slot)).toBeNull();
    const empty = document.createElement('div');
    document.body.appendChild(empty);
    expect(placementOf(empty)).toBeNull();
  });
});

describe('useIsolatedRenderer', () => {
  /** Where the slot is (border box). Tests move it by reassigning; nothing fires an event. */
  let slotBox = rect(20, 100, 402, 322);
  /** Animation frames the hook asked for, run by `nextFrame`. */
  let frames: FrameRequestCallback[] = [];

  async function nextFrame() {
    const due = frames;
    frames = [];
    await act(async () => due.forEach((callback) => callback(0)));
  }

  beforeEach(() => {
    for (const call of Object.values(native)) {
      call.mockReset();
      call.mockResolvedValue(undefined);
    }
    slotBox = rect(20, 100, 402, 322);
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => frames.push(callback));
    vi.stubGlobal('cancelAnimationFrame', () => {
      frames = [];
    });
    // The slot has a 1 px border around a 400 x 320 page; jsdom's window (1024 x 768) is the only clip.
    const isSlot = (node: Element) => node instanceof HTMLElement && node.dataset.slot !== undefined;
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return isSlot(this) ? slotBox : rect(0, 0, 0, 0);
    });
    vi.spyOn(Element.prototype, 'clientLeft', 'get').mockImplementation(function (this: Element) {
      return isSlot(this) ? 1 : 0;
    });
    vi.spyOn(Element.prototype, 'clientTop', 'get').mockImplementation(function (this: Element) {
      return isSlot(this) ? 1 : 0;
    });
    vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
      return isSlot(this) ? 400 : 0;
    });
    vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) {
      return isSlot(this) ? 320 : 0;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  const onOpenFailed = vi.fn();
  const WINDOW = { x: 0, y: 0, w: 1024, h: 768 };

  function Slot({ document, visible = true }: { document: string; visible?: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    useIsolatedRenderer(ref, document, { visible, onOpenFailed });
    return <div ref={ref} data-slot="" />;
  }

  it('follows the slot when content above it moves it, with no scroll, resize or slot resize', async () => {
    render(<Slot document="<p>page</p>" />);
    await act(async () => {});
    expect(native.htmlPreviewOpen).toHaveBeenCalledWith(expect.any(String), '<p>page</p>', {
      frame: { x: 21, y: 101, w: 400, h: 320 },
      clip: WINDOW,
    });
    // Let whatever the mount itself scheduled settle, so only the move below can send a placement.
    await nextFrame();
    native.htmlPreviewPlace.mockClear();
    // A row above grows by 160 px: the slot moves, its size and every scroll position stay put.
    slotBox = rect(20, 260, 402, 322);
    await nextFrame();
    expect(native.htmlPreviewPlace).toHaveBeenCalledTimes(1);
    expect(native.htmlPreviewPlace).toHaveBeenCalledWith(expect.any(String), {
      frame: { x: 21, y: 261, w: 400, h: 320 },
      clip: WINDOW,
    });
    // Frames where nothing moved send nothing.
    await nextFrame();
    await nextFrame();
    expect(native.htmlPreviewPlace).toHaveBeenCalledTimes(1);
  });

  it('opens only once the slot shows a positive area, rechecked right before opening', async () => {
    // The slot's top edge sits exactly on the window's bottom edge: it touches the clip but shows nothing.
    slotBox = rect(20, 767, 402, 322);
    render(<Slot document="<p>page</p>" />);
    await act(async () => {});
    await nextFrame();
    expect(native.htmlPreviewOpen).not.toHaveBeenCalled();
    slotBox = rect(20, 500, 402, 322);
    await nextFrame();
    expect(native.htmlPreviewOpen).toHaveBeenCalledTimes(1);
    expect(native.htmlPreviewOpen).toHaveBeenCalledWith(expect.any(String), '<p>page</p>', {
      frame: { x: 21, y: 501, w: 400, h: 320 },
      clip: WINDOW,
    });
  });

  it('opens nothing until the slot is on screen', async () => {
    const view = render(<Slot document="<p>page</p>" visible={false} />);
    await act(async () => {});
    expect(native.htmlPreviewOpen).not.toHaveBeenCalled();
    view.rerender(<Slot document="<p>page</p>" visible />);
    await act(async () => {});
    expect(native.htmlPreviewOpen).toHaveBeenCalledTimes(1);
  });

  it('reports an open the host refused, and still closes last', async () => {
    onOpenFailed.mockReset();
    native.htmlPreviewOpen.mockRejectedValue('html previews open only after the isolation check passes');
    const view = render(<Slot document="<p>page</p>" />);
    await act(async () => {});
    expect(onOpenFailed).toHaveBeenCalledWith('html previews open only after the isolation check passes');
    view.unmount();
    await act(async () => {});
    expect(native.htmlPreviewClose).toHaveBeenCalledTimes(1);
  });

  it('opens one renderer with the document, and closes the same one last', async () => {
    const view = render(<Slot document="<p>page</p>" />);
    await act(async () => {});
    expect(native.htmlPreviewOpen).toHaveBeenCalledTimes(1);
    const [id, document] = native.htmlPreviewOpen.mock.calls[0]!;
    expect(document).toBe('<p>page</p>');
    view.unmount();
    await act(async () => {});
    expect(native.htmlPreviewClose).toHaveBeenCalledWith(id);
    const opened = native.htmlPreviewOpen.mock.invocationCallOrder[0]!;
    expect(native.htmlPreviewClose.mock.invocationCallOrder[0]!).toBeGreaterThan(opened);
  });

  it('waits for the open before closing, even when the open is slow', async () => {
    let finishOpen = () => {};
    native.htmlPreviewOpen.mockImplementation(() => new Promise<void>((done) => (finishOpen = done)));
    const view = render(<Slot document="<p>page</p>" />);
    await act(async () => {});
    view.unmount();
    await act(async () => {});
    expect(native.htmlPreviewClose).not.toHaveBeenCalled();
    await act(async () => finishOpen());
    expect(native.htmlPreviewClose).toHaveBeenCalledTimes(1);
  });
});
