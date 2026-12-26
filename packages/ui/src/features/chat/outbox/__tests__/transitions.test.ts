// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OutboxState } from '../record';
import { CHAT, openWindow, useSharedLocks } from './two-windows-kit';

const daemon = vi.hoisted(() => ({ status: vi.fn(), connection: new Set<() => void>() }));
vi.mock('@/lib/api/chats', () => ({ queuedMessageStatus: daemon.status }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    subscribeConnection: (cb: () => void) => {
      daemon.connection.add(cb);
      return () => daemon.connection.delete(cb);
    },
  },
}));
const states: OutboxState[] = ['sending', 'failed', 'uncertain', 'asking', 'returned', 'placed', 'accepted'];
const actions = [
  'quit',
  'two survivors',
  'reconnect',
  'late answer',
  'remove',
  'edit unchanged',
  'edit changed',
  'storage refuses',
] as const;
const draft = (text: string) => ({ text, items: [], references: {}, attachments: [] });
const words = 'send only once';
const id = 'row';
type App = Awaited<ReturnType<typeof openWindow>>;

beforeEach(() => {
  localStorage.clear();
  useSharedLocks();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  daemon.status.mockReset().mockResolvedValue({ state: 'delivered' });
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

async function seed(state: OutboxState) {
  const app = await openWindow();
  app.outbox.add(app.outbox.scope(CHAT), {
    id,
    key: 'original',
    messageId: 'message',
    temporary: false,
    state: state === 'placed' ? 'uncertain' : state,
    ...(state === 'accepted' ? {} : { message: { text: words }, draft: draft(words) }),
    ...(state === 'uncertain' && { maybe: true }),
    ...(state === 'sending' && { written: true }),
    ...(state === 'asking' && { stopped: true, queued: true }),
  });
  if (state === 'placed') expect(await app.edit(id)).toBe(true);
  return app;
}

async function survivors(app: App, quit: boolean) {
  if (quit) {
    window.dispatchEvent(new Event('pagehide'));
    app.die();
    return [await openWindow()];
  }
  const b = await openWindow();
  const c = await openWindow();
  expect([b.record(), c.record()]).toEqual([undefined, undefined]);
  app.die();
  await Promise.all([b.outbox.adoptOrphans(), c.outbox.adoptOrphans()]);
  return [b, c];
}

async function edit(app: App, changed: boolean) {
  if (app.record()?.state !== 'placed' && !(await app.edit(id))) return;
  const text = changed ? 'new words' : words;
  const { submitBox } = await import('../keep-box');
  const sent = submitBox(CHAT, { draft: draft(text), message: { text } });
  expect(sent).toBe(id);
  expect(app.record()?.key === 'original').toBe(!changed);
  const { makeMsg } = await import('../../controller/__tests__/acp-test-kit');
  await app.send({ ...makeMsg(text), metadata: app.outbox.outboxMetadata(id) } as ReturnType<typeof makeMsg>);
  expect(app.rig.prompts().map(([body]) => body)).toEqual([text]);
  await app.rig.settle(0, { kind: 'inserted', messageId: 'sent' });
  app.clear();
}

async function reconnect(app: App) {
  const { startReconciling } = await import('../reconcile');
  const stop = startReconciling(1);
  try {
    daemon.connection.forEach((fn) => fn());
    if (app.record()?.state === 'uncertain') await vi.waitFor(() => expect(app.record()).toBeUndefined());
    else await new Promise((resolve) => setTimeout(resolve, 0));
  } finally {
    stop();
  }
}

function visible(app: App) {
  const record = app.record();
  const row = record && record.state !== 'placed' && record.state !== 'accepted' && record.message?.text === words;
  return Number(!!row) + Number(app.box().text === words);
}

describe.each(states)('%s', (state) => {
  it.each(actions)('%s leaves exactly one outcome', async (action) => {
    const app = await seed(state);
    let windows = [app];
    let sent = Number(state === 'accepted');
    let removed = false;
    if (action === 'quit' || action === 'two survivors') windows = await survivors(app, action === 'quit');
    if (action === 'reconnect') {
      await reconnect(app);
      if (state === 'uncertain') sent++;
    }
    if (action === 'late answer') {
      const { saw } = await import('../reconcile');
      const matches = state === 'sending' || state === 'uncertain' || state === 'asking';
      await saw(CHAT, new Set([matches ? 'message' : 'earlier']), 'transcript');
      if (matches && state !== 'asking') sent++;
    }
    if (action === 'remove') {
      app.remove(id);
      removed = ['failed', 'uncertain', 'asking', 'returned'].includes(state);
    }
    if (action === 'edit unchanged' || action === 'edit changed') {
      await edit(app, action === 'edit changed');
      sent += app.rig.prompts().length;
    }
    if (action === 'storage refuses') {
      const fail = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
        throw Error('full');
      });
      expect(await app.edit(id)).toBe(false);
      fail.mockRestore();
    }
    for (const win of windows) await win.collect();
    const places = windows.reduce((n, win) => n + visible(win), 0);
    expect(places + sent + Number(removed)).toBe(1);
    if (removed) expect(localStorage.getItem('mf:outbox:' + id)).toBeNull();
  });
});
