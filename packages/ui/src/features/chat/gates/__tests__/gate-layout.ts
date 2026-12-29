/**
 * jsdom lays nothing out, so a gate under test is given a layout: a slot of at
 * most `cap` px that scrolls, the head, one block per allowed part, and answers
 * that stay pinned to the slot's bottom edge, with the "Show the rest" button above them.
 * A part that scrolls by itself holds `inside` px behind the height it takes.
 */
import { vi } from 'vitest';

export interface GateLayout {
  cap: number;
  head: number;
  /** Px per part id; a part the test leaves out is one line tall. */
  parts: Record<string, number>;
  /** Px of text per part id that scrolls inside its part. */
  inside: Record<string, number>;
  answers: number;
  button: number;
}

const LINE = 20;
const selectNodeContents = Range.prototype.selectNodeContents;

/** A layout every gate fits in, unless told otherwise. Restored by `vi.restoreAllMocks`. */
export function installGateLayout(overrides: Partial<GateLayout> = {}): GateLayout {
  const layout: GateLayout = { cap: 1000, head: 50, parts: {}, inside: {}, answers: 44, button: 40, ...overrides };
  const box = (top: number, height: number) => new DOMRect(0, top, 600, height);
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const slot = this.closest('[data-chat-gate]');
    if (!slot) return box(0, 0);
    const parts = [...slot.querySelectorAll<HTMLElement>('[data-allowed-part]')];
    const heights = parts.map((part) => layout.parts[part.dataset.allowedPart!] ?? LINE);
    const answers = layout.answers + (slot.querySelector('[data-gate-show-rest]') ? layout.button : 0);
    const content = layout.head + heights.reduce((sum, height) => sum + height, 0);
    const slotHeight = Math.min(layout.cap, content + answers);
    const scrolled = Math.max(0, Math.min(slot.scrollTop, content + answers - slotHeight));
    if (this === slot) return box(0, slotHeight);
    if (this.hasAttribute('data-gate-answers')) return box(Math.min(content - scrolled, slotHeight - answers), answers);
    const index = parts.indexOf(this as HTMLElement);
    if (index < 0) return box(0, 0);
    const above = heights.slice(0, index).reduce((sum, height) => sum + height, layout.head);
    return box(above - scrolled, heights[index]!);
  });
  vi.spyOn(Range.prototype, 'selectNodeContents').mockImplementation(function (this: Range, node: Node) {
    selectNodeContents.call(this, node);
    Object.assign(this, {
      getClientRects: () => {
        const part = node as HTMLElement;
        const rect = part.getBoundingClientRect();
        const inside = layout.inside[part.dataset.allowedPart!] ?? rect.height;
        const last = box(rect.top + inside - Math.min(part.scrollTop, inside - rect.height) - 12, 12);
        return rect.height > LINE ? [box(rect.top, 12), last] : [last];
      },
    });
  });
  return layout;
}
