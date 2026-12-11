/** The typing reveal (`use-smooth-text.ts`) as the two parts that use it show it. */
import { describe, expect, it, vi } from 'vitest';
import type { AccumulatedItem } from '@qlan-ro/mainframe-client-core/transcript/view-model/acp-item-accumulator';
import {
  reduceChatThreadState,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import {
  MainThread,
  SplitThread,
  item,
  mount,
  mountState,
  shown,
  textParts,
  threadState,
  tick,
  installRevealClock,
} from './transcript-harness';

const LONG = 'A'.repeat(80);
const MORE = 'B'.repeat(80);
const TAIL = 'C'.repeat(80);

/** Some of `full` shows, from its start, and not all of it. */
function partOf(full: string, index = 0): string {
  const text = shown(index);
  expect(text).not.toBe('');
  expect(text).not.toBe(full);
  expect(full.startsWith(text)).toBe(true);
  return text;
}

installRevealClock();

describe.each(['text', 'reasoning'] as const)('a %s part', (kind) => {
  const live = (text: string, id = 'm1') => item(text, { kind, id, containerId: 'm1', streaming: true });
  const settled = (text: string, origin: 'live' | 'replay' = 'live') => item(text, { kind, origin });

  it('starts empty and reveals gradually, while the part before its tool stays whole', () => {
    const tool: AccumulatedItem = {
      kind: 'tool-call',
      id: 't1',
      title: 'Read',
      status: 'completed',
      content: [],
      rawInput: {},
      meta: { '_mainframe.dev': { containerId: 'm1' } },
    };
    mount([settled('before the tool'), tool, live(LONG, 'm1-1')]);
    expect([shown(0), shown(1)]).toEqual(['before the tool', '']);
    tick(100);
    expect(shown(0)).toBe('before the tool');
    partOf(LONG, 1);
    tick(500);
    expect([shown(0), shown(1)]).toEqual(['before the tool', LONG]);
  });

  it('shows a replayed tail whole, though its thread runs', () => {
    mount([settled(LONG, 'replay')]);
    expect(shown()).toBe(LONG);
  });

  it('never retypes what it showed: not on a resume replay (#382), nor when its last snippet lands', async () => {
    const view = mount([live(LONG)]);
    tick(500);
    await view.update([item(LONG, { kind, streaming: true, origin: 'replay' })]);
    expect(shown()).toBe(LONG);
    await view.update([item(LONG + MORE, { kind, streaming: true, origin: 'replay' })]);
    expect(partOf(LONG + MORE).startsWith(LONG)).toBe(true);
    tick(500);
    expect(shown()).toBe(LONG + MORE);
    await view.update([settled(LONG + MORE + TAIL)]);
    expect(partOf(LONG + MORE + TAIL).startsWith(LONG + MORE)).toBe(true);
    tick(500);
    expect(shown()).toBe(LONG + MORE + TAIL);
  });

  it('drains the rest of a stream that ends mid-reveal, without a jump', async () => {
    const view = mount([live(LONG)]);
    tick(80);
    const prefix = partOf(LONG);
    await view.update([settled(LONG + MORE)], false);
    expect(shown()).toBe(prefix);
    tick(1000);
    expect(shown()).toBe(LONG + MORE);
  });

  it('starts over for replaced text, and for another part in its place', async () => {
    const replaced = mount([live(LONG)]);
    tick(500);
    await replaced.update([live(MORE)]);
    expect(shown()).toBe('');
    tick(500);
    expect(shown()).toBe(MORE);
    replaced.unmount();

    const state = threadState([live(LONG), live(LONG + MORE, 'm1-1')]);
    const swapped = mountState(state);
    await swapped.update(state, { index: 0 });
    tick(500);
    expect(shown()).toBe(LONG);
    await swapped.update(state, { index: 1 });
    expect(shown()).toBe('');
    tick(1000);
    expect(shown()).toBe(LONG + MORE);
  });
});

it('shows reasoning as written, at once when it settles before any of it showed', async () => {
  const text = '\n **plain**\n\tline\n  ';
  const view = mount([item('', { kind: 'reasoning', streaming: true })]);
  expect(shown()).toBe('');
  await view.update([item(text, { kind: 'reasoning' })], false);
  expect(shown()).toBe(text);
  expect(document.querySelector('strong')).toBeNull();
});

it('shows running text whole under reduced motion', () => {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query === '(prefers-reduced-motion: reduce)',
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
  mount([item(LONG, { streaming: true })]);
  expect(shown()).toBe(LONG);
});

it('asks for no more frames once unmounted', () => {
  const view = mount([item(LONG, { streaming: true })]);
  tick(50);
  view.unmount();
  const request = vi.spyOn(window, 'requestAnimationFrame');
  tick(1000);
  expect(request).not.toHaveBeenCalled();
});

describe.each([
  ['main', MainThread],
  ['split', SplitThread],
])('a daemon that says which items stream, in the %s thread', (_name, Thread) => {
  const stateOf = (items: AccumulatedItem[], running = true) => threadState(items, { running, authoritative: true });
  const acknowledged = (state: ChatThreadState) =>
    reduceChatThreadState(state, {
      type: 'transcript.updated',
      messages: [...state.messages, { id: 'ack', role: 'user', content: [{ type: 'text', text: 'next prompt' }] }],
    });
  const pending = (state: ChatThreadState) =>
    reduceChatThreadState(state, {
      type: 'local.message.queued',
      pending: { clientId: 'next', chatId: 'chat', text: 'next prompt', createdAt: 1, status: 'pending' },
    });
  const cancelling = (state: ChatThreadState) => reduceChatThreadState(pending(state), { type: 'run.cancelling' });

  it.each([
    ['pending', pending],
    ['acknowledged', acknowledged],
    ['cancelling', cancelling],
  ])('keeps a finished answer whole when it remounts during a %s turn', async (_turn, nextTurn) => {
    const view = mountState(stateOf([item(LONG, { streaming: true })]), Thread);
    tick(100);
    partOf(LONG);
    const done = stateOf([item(LONG)], false);
    await view.update(done);
    tick(1000);
    expect(shown()).toBe(LONG);

    const active = nextTurn(reduceChatThreadState(done, { type: 'run.started' }));
    await view.update(active);
    const before = textParts()[0];
    const remounted = view.update(active, { epoch: 1 });
    expect(textParts()[0]).not.toBe(before);
    expect(shown()).toBe(LONG);
    await remounted;
    for (const elapsed of [16, 500]) {
      tick(elapsed);
      expect(shown()).toBe(LONG);
    }
  });

  it('reveals a new answer behind an acknowledgment beside the old one, and cuts nothing off when it settles', async () => {
    const old = item(LONG, { id: 'old' });
    const view = mountState(stateOf([old], false), Thread);
    await view.update(acknowledged(stateOf([old, item(MORE, { id: 'new', streaming: true })])));
    expect(shown(0)).toBe(LONG);
    tick(100);
    const prefix = partOf(MORE, 1);
    await view.update(acknowledged(stateOf([old, item(MORE + TAIL, { id: 'new' })])));
    expect(shown(1).startsWith(prefix)).toBe(true);
    tick(1000);
    expect([shown(0), shown(1)]).toEqual([LONG, MORE + TAIL]);
  });
});
