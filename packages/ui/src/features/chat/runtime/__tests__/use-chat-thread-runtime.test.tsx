/**
 * `useChatThreadRuntime` over a fake controller, the real reducer and registry,
 * and a composer that holds what it is given: when the chat is live, what a
 * send does, and where an unsent draft goes.
 */
import { StrictMode, useLayoutEffect } from 'react';
import { act, renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { AppendMessage } from '@assistant-ui/react';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { AcpChatController } from '../../controller/acp-chat-controller';

const f = vi.hoisted(() => {
  const composer = {
    text: '',
    files: [] as (File | undefined)[],
    setText: (text: string) => void (composer.text = text),
    addAttachment: vi.fn(async (file: File) => void composer.files.push(file)),
    clearAttachments: async () => void (composer.files = []),
    getState: () => ({ text: composer.text, attachments: composer.files.map((file) => ({ file })) }),
  };
  const store = {} as { isRunning: boolean; onNew: (message: AppendMessage) => Promise<void> };
  return { composer, store, createForLocal: vi.fn(), order: [] as string[] };
});
vi.mock('@assistant-ui/react', async (original) => ({
  ...(await original<typeof import('@assistant-ui/react')>()),
  useExternalStoreRuntime: (options: typeof f.store) => {
    Object.assign(f.store, options);
    return { thread: { composer: f.composer } };
  },
}));
vi.mock('../../../sessions/runtime/new-thread-coordinator', () => ({ createForLocal: f.createForLocal }));

import {
  draftItemsOf,
  holdSentCaptures,
  restoreSentCapture,
  type DraftCapture,
} from '../../composer/draft-content/draft-content-store';
import { handoffDraft, markForStash, takeStash } from '../draft-stash';
import { useChatThreadRuntime } from '../use-chat-thread-runtime';

const PORT = 9999;
const { composer, order } = f;

beforeEach(() => {
  vi.clearAllMocks();
  Object.assign(composer, { text: '', files: [] });
  order.length = 0;
  f.createForLocal.mockReset().mockImplementation(async () => {
    order.push('create');
    return { remoteId: 'chat-77' };
  });
});

function makeController(id: string, { remote = true, send = async () => {} } = {}) {
  let state = createChatThreadState(id);
  const listeners = new Set<() => void>();
  const log = (step: string) => order.push(`${id}: ${step}`);
  return {
    listeners,
    dispatch(event: ChatStateEvent) {
      state = reduceChatThreadState(state, event);
      listeners.forEach((listener) => listener());
    },
    subscribeState: vi.fn((listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }),
    subscribeLive: () => {
      log('subscribe');
      return () => log('unsubscribe');
    },
    setActive: (active: boolean) => log(active ? 'activate' : 'deactivate'),
    getState: () => state,
    getThreadId: () => id,
    hasRemoteId: () => remote,
    setRemoteId: (remoteId: string) => order.push(`adopt ${remoteId}`),
    load: vi.fn(async () => {}),
    sendMessage: vi.fn(async () => {
      order.push('send');
      await send();
    }),
    markAttachmentsRestoredForFailure: vi.fn(),
  };
}
type Fake = ReturnType<typeof makeController>;
type Options = Parameters<typeof useChatThreadRuntime>[2];
const mount = (controller: Fake, opts?: Options) =>
  renderHook(
    (props: { controller: Fake; opts?: Options }) =>
      useChatThreadRuntime(props.controller as unknown as AcpChatController, PORT, props.opts),
    { initialProps: { controller, opts } },
  );

it('activates before paint and balances StrictMode subscriptions across a controller switch', () => {
  const first = makeController('first');
  const second = makeController('second');
  const { rerender, unmount } = renderHook(
    ({ controller }) => {
      useChatThreadRuntime(controller as unknown as AcpChatController, PORT, { active: true });
      useLayoutEffect(() => {
        expect(order[order.length - 1]).toBe(`${controller.getThreadId()}: activate`);
      }, [controller]);
    },
    { initialProps: { controller: first }, wrapper: StrictMode },
  );
  expect(order).toEqual([
    'first: subscribe',
    'first: activate',
    'first: unsubscribe',
    'first: deactivate',
    'first: subscribe',
    'first: activate',
  ]);
  rerender({ controller: second });
  unmount();
  expect(order.slice(6)).toEqual([
    'first: unsubscribe',
    'first: deactivate',
    'second: subscribe',
    'second: activate',
    'second: unsubscribe',
    'second: deactivate',
  ]);
});

it('follows its controller’s state while dormant, over one subscription, and goes live only when active', () => {
  const first = makeController('first');
  const second = makeController('second');
  const { rerender } = mount(first);
  rerender({ controller: first, opts: { active: false } });
  expect(f.store.isRunning).toBe(false);
  act(() => first.dispatch({ type: 'run.started' }));
  expect(f.store.isRunning).toBe(true);
  expect(order).not.toContain('first: subscribe');

  rerender({ controller: first, opts: { active: true } });
  expect(order.filter((step) => step === 'first: subscribe')).toHaveLength(1);
  expect(first.subscribeState).toHaveBeenCalledTimes(1);
  expect(first.load).toHaveBeenCalledTimes(1);

  rerender({ controller: second, opts: { active: true } });
  expect(f.store.isRunning).toBe(false);
  expect([first.listeners.size, second.listeners.size]).toEqual([0, 1]);
});

const fileNamed = (name: string) => new File(['x'], name, { type: 'image/png' });
const [A, B] = [fileNamed('a.png'), fileNamed('b.png')];
const messageWith = (...files: File[]) =>
  ({
    role: 'user',
    content: [{ type: 'text', text: 'hi' }],
    attachments: files.map((file, i) => ({ id: `att-${i}`, type: 'image', name: file.name, content: [], file })),
    parentId: null,
  }) as unknown as AppendMessage;

it.each([
  ['a new chat, once it was created and adopted', '__LOCALID_new', false, ['create', 'adopt chat-77', 'send']],
  ['an existing chat as it is', 'chat-existing', true, ['send']],
])('sends to %s', async (_what, id, remote, steps) => {
  const controller = makeController(id, { remote });
  mount(controller);
  order.length = 0;
  const message = messageWith(A);
  await act(() => f.store.onNew(message));
  expect(order).toEqual(steps);
  expect(f.createForLocal.mock.calls).toEqual(remote ? [] : [[id, PORT]]);
  expect(controller.sendMessage.mock.calls).toEqual([[message]]);
  expect(composer.files).toEqual([]);
});

const REFUSED = Object.assign(new Error('Unauthorized'), { status: 401 });
it.each<[string, { create?: Error; files: File[]; lost?: boolean; back: File[]; marked: boolean }]>([
  ['a refused send', { files: [A, B], back: [A, B], marked: true }],
  ['a chat that could not be created', { create: REFUSED, files: [A], back: [A], marked: true }],
  ['a refused send without attachments', { files: [], back: [], marked: false }],
  ['a refused send, all but the one it cannot add again', { files: [A, B], lost: true, back: [B], marked: false }],
])('gives the attachments back after %s, and the failure to the caller', async (_what, { create, files, ...then }) => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  if (create) f.createForLocal.mockRejectedValue(create);
  if (then.lost) composer.addAttachment.mockRejectedValueOnce(new Error('add failed'));
  const controller = makeController('chat', { remote: !create, send: () => Promise.reject(REFUSED) });
  mount(controller);
  await act(() => expect(f.store.onNew(messageWith(...files))).rejects.toBe(REFUSED));
  expect(controller.sendMessage).toHaveBeenCalledTimes(create ? 0 : 1);
  expect(composer.files).toEqual(then.back);
  // Marked only when every attachment is back, so the failed bubble does not offer them too.
  expect(controller.markAttachmentsRestoredForFailure.mock.calls).toEqual(then.marked ? [[REFUSED]] : []);
});

it('gives a capture back as its tile, not as a file', async () => {
  const capture: DraftCapture = {
    id: 'att-0',
    kind: 'capture',
    type: 'screenshot',
    imageDataUrl: 'data:image/png;base64,AA',
    note: 'wide',
  };
  holdSentCaptures('t1', [capture]);
  f.createForLocal.mockRejectedValue(REFUSED);
  const controller = makeController('__LOCALID_capture', { remote: false });
  mount(controller);
  await act(() => expect(f.store.onNew(messageWith(A))).rejects.toBe(REFUSED));
  expect(draftItemsOf('t1')).toEqual([capture]);
  expect(composer.files).toEqual([]);
  expect(controller.markAttachmentsRestoredForFailure).toHaveBeenCalled();
  // Settled: a later failure of something else does not bring it back again.
  expect(restoreSentCapture('att-0')).toBe(false);
});

it('keeps the draft of a released chat for its next mount, once, and no other chat’s', () => {
  const controller = makeController('released');
  const before = mount(controller);
  // An attachment that was already sent has no file.
  Object.assign(composer, { text: 'unsent', files: [A, undefined] });
  markForStash('released');
  markForStash('released');
  before.unmount();

  Object.assign(composer, { text: 'elsewhere', files: [] });
  mount(makeController('other')).unmount();
  expect(composer.text).toBe('elsewhere');
  expect(takeStash('other')).toBeUndefined();
  composer.text = ''; // the next mount has its own
  const after = mount(controller);
  expect([composer.text, composer.files]).toEqual(['unsent', [A]]);
  expect(takeStash('released')).toBeUndefined();
  // Deleted or archived this time, not released: nobody would read it.
  after.unmount();
  expect(takeStash('released')).toBeUndefined();
});

// A chat created in this app session has two thread items, the `__LOCALID_*` draft and the canonical one,
// over one controller whose thread id stays the local one (#178).
it('keeps each alias’s draft under its own item id, not the shared controller’s', () => {
  const shared = makeController('__LOCALID_alias');
  const drafts = { __LOCALID_alias: '', 'chat-canonical': 'typed in the canonical one' };
  Object.keys(drafts).forEach(markForStash);
  for (const [chatId, text] of Object.entries(drafts)) {
    composer.text = text;
    mount(shared, { chatId }).unmount();
  }
  for (const [chatId, text] of Object.entries(drafts)) expect(takeStash(chatId)).toEqual({ text, attachments: [] });
});

it('hands what its composer holds to the workspace tab the chat opens in, and keeps no copy', () => {
  handoffDraft('tabbed', { text: 'original', attachments: [] });
  const controller = makeController('tabbed');
  const { rerender } = mount(controller, { shownInTab: false });
  const showInTab = (shownInTab: boolean) => rerender({ controller, opts: { shownInTab } });
  expect(composer.text).toBe('original');

  Object.assign(composer, { text: 'edited', files: [A] });
  showInTab(true);
  expect(takeStash('tabbed')).toEqual({ text: 'edited', attachments: [A] });
  expect([composer.text, composer.files]).toEqual(['', []]);

  // It holds nothing now, and took nothing since.
  showInTab(false);
  showInTab(true);
  expect(takeStash('tabbed')).toBeUndefined();

  showInTab(false);
  composer.text = 'typed here';
  showInTab(true);
  expect(takeStash('tabbed')).toEqual({ text: 'typed here', attachments: [] });
});

it.each([
  ['an emptied composer does not replace', '', 'handed over'],
  ['a newer draft replaces', 'typed since', 'typed since'],
])('on release, %s the draft it handed over', (_how, text, kept) => {
  const controller = makeController('raced');
  const { rerender, unmount } = mount(controller);
  composer.text = 'handed over';
  rerender({ controller, opts: { shownInTab: true } });
  markForStash('raced');
  composer.text = text;
  unmount();
  expect(takeStash('raced')).toEqual({ text: kept, attachments: [] });
});

// Another session on screen used to stash and clear the draft, and the release then captured the cleared composer.
it('leaves the draft in place while another chat is on screen', () => {
  const controller = makeController('behind');
  const { rerender, unmount } = mount(controller, { ownsComposer: true });
  composer.text = 'drafted before the switch';
  rerender({ controller, opts: { ownsComposer: false } });
  expect(composer.text).toBe('drafted before the switch');
  expect(takeStash('behind')).toBeUndefined();
  markForStash('behind');
  unmount();
  expect(takeStash('behind')).toEqual({ text: 'drafted before the switch', attachments: [] });
});
