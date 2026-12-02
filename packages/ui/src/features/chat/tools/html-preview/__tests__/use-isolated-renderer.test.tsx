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
  beforeEach(() => {
    for (const call of Object.values(native)) {
      call.mockReset();
      call.mockResolvedValue(undefined);
    }
  });

  function Slot({ document }: { document: string }) {
    const ref = useRef<HTMLDivElement>(null);
    useIsolatedRenderer(ref, document);
    return <div ref={ref} />;
  }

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
