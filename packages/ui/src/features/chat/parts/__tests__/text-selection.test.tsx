/**
 * A selection in the transcript survives whatever renders after it: the part it sits in holds its
 * text (`selection-hold.ts`) until the selection goes, then catches up.
 */
import { expect, it, vi } from 'vitest';
import { act } from '@testing-library/react';
import {
  flush,
  item,
  mount,
  mountState,
  shown,
  textParts,
  threadState,
  tick,
  installRevealClock,
} from './transcript-harness';

const live = (text: string, id = 'm1') => item(text, { id, streaming: true });
const replayed = (text: string, id = 'm1', meta?: Record<string, unknown>) =>
  item(text, { id, meta, origin: 'replay' });

async function settle(ms: number) {
  tick(ms);
  await flush();
}

/** jsdom does not report a programmatic selection by itself in time, so this says so as a browser does. */
async function changeSelection(range?: Range) {
  const selection = window.getSelection()!;
  act(() => {
    selection.removeAllRanges();
    if (range) selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));
  });
  await flush();
}

async function select(needle: string) {
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const node = walker.currentNode as Text;
    const at = node.data.indexOf(needle);
    if (at < 0) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + needle.length);
    return changeSelection(range);
  }
  throw new Error(`"${needle}" is not shown`);
}

function expectSelected(text: string) {
  const range = window.getSelection()!.getRangeAt(0);
  expect(range.toString()).toBe(text);
  expect(document.contains(range.startContainer) && document.contains(range.endContainer)).toBe(true);
}

installRevealClock();

const OLDER = 'The quick brown fox jumps.';
const PARAGRAPH = 'Then brown fox rests.\n\n';
it.each([
  {
    change: 'a later message streams',
    before: [replayed(OLDER), live('Starting up', 'm2')],
    after: [replayed(OLDER), live('Starting up and continuing further along', 'm2')],
  },
  {
    change: 'a second replay rebuilds every item',
    running: false,
    before: [replayed(OLDER), replayed('First reply.', 'm2')],
    after: [replayed(OLDER), replayed('First reply, now longer.', 'm2')],
  },
  {
    change: 'its own message gains a turn duration',
    running: false,
    before: [replayed(OLDER), replayed('First reply.', 'm2')],
    after: [replayed(OLDER, 'm1', { messageMeta: { turnDurationMs: 4200 } }), replayed('First reply.', 'm2')],
  },
  {
    change: 'a later paragraph of its message grows',
    before: [live(`${PARAGRAPH}Paragraph two is sti`)],
    after: [live(`${PARAGRAPH}Paragraph two is still growing longer now`)],
  },
])('survives when $change', async ({ before, after, running }) => {
  const view = mount(before, running);
  await settle(1000);
  await select('brown fox');
  await view.update(after, running);
  await settle(500);
  expectSelected('brown fox');
});

it('holds only the part it sits in, through the end of the reply, then that part catches up', async () => {
  const view = mount([live('Hello wonderful world'), live('Elsewhere growing', 'm2')]);
  await settle(1000);
  await select('wonderful');

  await view.update([live('Hello wonderful world and more'), live('Elsewhere growing longer', 'm2')]);
  await settle(500);
  expect([shown(0), shown(1)]).toEqual(['Hello wonderful world', 'Elsewhere growing longer']);
  expectSelected('wonderful');

  const done = [item('Hello wonderful world and more, the end.'), item('Elsewhere growing longer', { id: 'm2' })];
  await view.update(done, false);
  await settle(1000);
  expect(shown(0)).toBe('Hello wonderful world');
  expectSelected('wonderful');

  await changeSelection();
  await settle(1000);
  expect(shown(0)).toBe('Hello wonderful world and more, the end.');
});

it('holds a half-revealed text exactly as far as it got, and reveals on from there after', async () => {
  const grown = 'Hello wonderful world and even more text keeps going for a good while longer now';
  const view = mount([live('Hello wonderful world')]);
  await settle(1000);
  await view.update([live(grown)]);
  await settle(20);
  await select('wonderful');
  const held = shown();
  expect(held.length).toBeLessThan(grown.length);

  await settle(500);
  expect(shown()).toBe(held);
  expectSelected('wonderful');

  await changeSelection();
  await settle(2000);
  expect(shown()).toBe(grown);
});

it('survives a reveal frame that had run but not rendered when it was made', async () => {
  const view = mount([live('Hello wonderful world')]);
  await settle(1000);
  await view.update([live('Hello wonderful world and even more text keeps going for a while')]);
  await settle(20);
  const before = shown();
  // Outside act, as in a browser: React renders the frame's text in a later task.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  vi.advanceTimersByTime(20);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  expect(shown()).toBe(before);
  await select('wonderful');
  await settle(500);
  expect(shown()).toBe(before);
  expectSelected('wonderful');

  await changeSelection();
  await settle(2000);
  expect(shown()).toBe('Hello wonderful world and even more text keeps going for a while');
});

it('never shows its held text for another part that takes over its element', async () => {
  const other = item('Totally unrelated content', { id: 'm1-1', containerId: 'm1' });
  const running = threadState([live('Hello wonderful world'), other]);
  const settled = threadState([item('Hello wonderful world'), other], { running: false });
  const view = mountState(running);
  await view.update(running, { index: 0 });
  await settle(1000);
  await select('wonderful');
  const element = textParts()[0];
  await view.update(settled, { index: 1 });
  expect(textParts()[0]).toBe(element);
  expect(shown()).toBe('Totally unrelated content');
  await settle(500);
  expect(shown()).toBe('Totally unrelated content');
});

it('lets go on the next text when the selection went without an event, as WebKit allows', async () => {
  const view = mount([live('Hello wonderful world')]);
  await settle(1000);
  await select('wonderful');
  const swallow = (event: Event) => event.stopImmediatePropagation();
  window.addEventListener('selectionchange', swallow, true);
  try {
    window.getSelection()!.removeAllRanges();
    await view.update([live('Hello wonderful world and more')]);
    await settle(1000);
    expect(shown()).toBe('Hello wonderful world and more');
  } finally {
    window.removeEventListener('selectionchange', swallow, true);
  }
});

it('checks only the part being mounted against a selection elsewhere', async () => {
  const elsewhere = document.body.appendChild(document.createElement('p'));
  elsewhere.textContent = 'unrelated text';
  await select('unrelated');
  const intersects = vi.spyOn(Range.prototype, 'intersectsNode');
  mount(Array.from({ length: 20 }, (_, i) => replayed(`part ${i}`, `m${i}`)));
  expect(textParts()).toHaveLength(20);
  expect(intersects.mock.calls.length).toBeLessThanOrEqual(20);
  elsewhere.remove();
});
