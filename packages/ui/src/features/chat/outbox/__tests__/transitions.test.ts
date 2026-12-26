// @vitest-environment jsdom
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { deferred } from '../../controller/__tests__/acp-plane-kit';
import type { OutboxState } from '../record';
import { CHAT, loadWindow, useSharedLocks } from './two-windows-kit';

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
type WindowFactory = Awaited<ReturnType<typeof loadWindow>>;
type App = Awaited<ReturnType<WindowFactory>>;
const windows: WindowFactory[] = [];
let index = 0;
const openWindow = () => windows[index++]!();
beforeAll(async () => {
  useSharedLocks();
  for (let i = 0; i < 3; i++) windows.push(await loadWindow());
}, 60_000);

beforeEach(() => {
  index = 0;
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
  const { submitBox } = app;
  const sent = submitBox(CHAT, { draft: draft(text), message: { text } });
  expect(sent).toBe(id);
  expect(app.record()?.key === 'original').toBe(!changed);
  const { makeMsg } = app;
  await app.send({ ...makeMsg(text), metadata: app.outbox.outboxMetadata(id) } as ReturnType<typeof makeMsg>);
  expect(app.rig.prompts().map(([body]) => body)).toEqual([text]);
  await app.rig.settle(0, { kind: 'inserted', messageId: 'sent' });
  app.clear();
}

async function reconnect(app: App) {
  const { startReconciling } = app;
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
      const { saw } = app;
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

type Outcome = Parameters<App['rig']['settle']>[1];
const error = new Error('offline');
const answers: [string, Outcome, 'sent' | 'visible' | 'removed'][] = [
  ['inserted', { kind: 'inserted', messageId: 'message' }, 'sent'],
  ['Stop', { kind: 'withdrawn', reason: 'session_cancel', error }, 'visible'],
  ['closed', { kind: 'withdrawn', reason: 'closed', error }, 'visible'],
  ['unknown withdrawal', { kind: 'withdrawn', reason: 'unknown', error }, 'visible'],
  ['removed', { kind: 'withdrawn', reason: 'removed', error }, 'removed'],
  ['request cancelled', { kind: 'withdrawn', reason: 'request_cancel', error }, 'removed'],
  ['refused', { kind: 'refused', error: { code: -32602 } }, 'visible'],
  ['connection lost', { kind: 'uncertain', error }, 'visible'],
];

async function sentRow(app: App) {
  await app.send(app.makeMsg(words));
  return app.ref(await app.keyedMessageId(CHAT, app.rig.keys()[0]!), 1, { content: words });
}

async function between(app: App, action: string, outcome: Outcome) {
  const row = await sentRow(app);
  if (action === 'pencil') {
    daemon.status.mockResolvedValue({ state: 'not_found' });
    app.takeQueued.mockImplementationOnce(async () => {
      await app.rig.settle(0, outcome);
      return { outcome: 'not_found' };
    });
    return app.pencil(row);
  }
  app.takeQueued.mockResolvedValueOnce({ outcome: 'unknown' });
  daemon.status.mockResolvedValue({ state: 'unknown' });
  await app.pencil(row);
  const { id, worker } = app.record()!;
  const from = { workerId: worker, chatId: CHAT };
  if (action === 'move') {
    app.holdMove('move', from);
    await app.rig.settle(0, outcome);
    return app.moveOutboxRecords(from, { workerId: 'other', chatId: 'to' }, vi.fn(), 'move');
  }
  const load = deferred<void>();
  app.rig.host.load = () => load.promise;
  const act =
    action === 'Edit' ? app.edit(id) : action === 'retry' ? app.retry(id) : app.sendHeldMessages(app.rig.host, id);
  await app.rig.settle(0, outcome);
  load.resolve();
  await act;
}

describe.each(['pencil', 'Edit', 'Send now', 'retry', 'move'])('during %s', (action) => {
  it.each(answers.map(([label, outcome, expected]) => ({ label, outcome, expected })))(
    '$label leaves the message $expected',
    async ({ outcome, expected }) => {
      const app = await openWindow();
      await between(app, action, outcome);
      const rows = app.outbox.useOutbox.getState().records;
      expect(rows.some((r) => r.token)).toBe(false);
      expect(app.rig.keys()).toHaveLength(1);
      const notices = rows.filter(
        (r) => ['failed', 'returned', 'uncertain'].includes(r.state) && r.message?.text === words,
      );
      expect(notices.length + Number(app.box().text === words)).toBe(Number(expected === 'visible'));
      if (expected !== 'visible') expect(rows).toEqual([]);
      expect(app.rig.host.sendInserted).toHaveBeenCalledTimes(Number(expected === 'sent'));
    },
  );
});

it('waits for the prompt after two missing replies, then honors removal', async () => {
  const app = await openWindow();
  const row = await sentRow(app);
  app.takeQueued.mockResolvedValue({ outcome: 'not_found' });
  daemon.status.mockResolvedValue({ state: 'not_found' });
  const taking = app.pencil(row);
  await vi.waitFor(() => expect(daemon.status).toHaveBeenCalled());
  expect(app.record()?.state).toBe('asking');
  await app.rig.settle(0, { kind: 'withdrawn', reason: 'removed', error });
  await taking;
  expect(app.box().text).toBe('');
  expect(app.record()).toBeUndefined();
});

it('ends the wait for a silent prompt and returns an editable copy', async () => {
  const app = await openWindow();
  const row = await sentRow(app);
  app.takeQueued.mockResolvedValue({ outcome: 'not_found' });
  daemon.status.mockResolvedValue({ state: 'not_found' });
  await app.pencil(row);
  expect(app.box().text).toBe(words);
  expect(app.record()?.token).toBeUndefined();
});

it('keeps the message the pencil actually took out when the prompt reports removal', async () => {
  const app = await openWindow();
  const row = await sentRow(app);
  app.takeQueued.mockImplementationOnce(async () => {
    await app.rig.settle(0, { kind: 'withdrawn', reason: 'removed', error });
    return { outcome: 'cancelled', message: { ...row, content: 'latest' } };
  });
  await app.pencil(row);
  expect(app.box().text).toBe('latest');
  expect(app.record()?.token).toBeUndefined();
});

it('cancels the retry when the first prompt is inserted during session catch-up', async () => {
  const app = await openWindow();
  const row = await sentRow(app);
  app.takeQueued.mockResolvedValue({ outcome: 'unknown' });
  daemon.status.mockResolvedValue({ state: 'unknown' });
  await app.pencil(row);
  const write = app.rig.host.sendPrompt;
  app.rig.host.sendPrompt = async (text, meta, key, live) => {
    await app.rig.settle(0, { kind: 'inserted', messageId: row.messageId });
    if (!live?.()) throw error;
    return write(text, meta, key, live);
  };
  await app.retry(app.record()!.id);
  expect(app.rig.keys()).toHaveLength(1);
  expect(app.record()).toBeUndefined();
});

it.each(['session_cancel', 'removed'])('recovers %s on quit before the pencil reply', async (reason) => {
  const app = await openWindow();
  const row = await sentRow(app);
  const taken = deferred<void>();
  app.takeQueued.mockImplementationOnce(async () => {
    const draft = reason === 'session_cancel' ? { ...row, content: 'latest' } : undefined;
    await app.rig.settle(0, { kind: 'withdrawn', reason, error, draft });
    taken.resolve();
    return new Promise<never>(() => {});
  });
  void app.pencil(row);
  await taken.promise;
  app.die();
  const next = await openWindow();
  next.takeQueued.mockResolvedValue({ outcome: 'not_found' });
  daemon.status.mockResolvedValue({ state: 'not_found' });
  await next.collect();
  expect(next.box().text).toBe(reason === 'removed' ? words : 'latest');
  expect(next.record()?.state).toBe('placed');
});
