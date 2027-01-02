// @vitest-environment jsdom
/** What was typed and not sent when the app quits halfway through a move, or the chat stays: in one place, once. */
import {
  BEFORE,
  handOff,
  requestMove,
  quit,
  start as launch,
  STAYED,
  TARGETS,
  wait,
  workers,
  type App,
} from './move-app';
import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

/** The app once it runs: what it stored before is read. */
async function start() {
  const app = await launch();
  await app.outboxOpened();
  return app;
}
const HERE = { worker: 'local', chat: 'c1' };
const THERE = { worker: 'studio', chat: 'dest-chat' };
const records = (app: App) => app.outbox.useOutbox.getState().records;
const draftOf = (text: string) => ({ text, items: [], attachments: [], references: {} });
/** An earlier message that was put back in the box. */
const putBack = (app: App, text: string, message = {}) =>
  app.outbox.add(app.outbox.scope('c1'), {
    ...{ state: 'placed', temporary: false },
    ...{ draft: draftOf(text), message: { text, ...message } },
  });
const typeIn = (app: App, text: string, attachments: object[] = []) =>
  renderHook(() =>
    app.useOpenComposer(
      'c1',
      () => ({ text, attachments: attachments as never }),
      () => {},
    ),
  );
const LINE = { filePath: 'a.ts', startLine: 2, endLine: 2, lineContent: 'x' };
const addComment = (app: App) => app.useDraftContent.getState().add('c1', [{ ...LINE, kind: 'code', note: 'use let' }]);
const typeComment = (app: App) =>
  app.usePendingNotesStore.getState().put(app.noteSessionKey('c1', 'p1'), {
    ...LINE,
    ...{ id: 'typed', text: 'rename it', source: 'a\nx' },
  });

/** Quits at `step`, before or after the worker got it, and starts the app again. */
async function quitAt(app: App, step: string, when: 'before' | 'after' = 'before'): Promise<App> {
  const held = workers.hold(step);
  await handOff(app);
  await held.reached;
  if (when === 'before') workers.fail(step, 'unreached');
  quit();
  held.release();
  await wait(1000);
  const next = await launch();
  void next.settleSavedMoves();
  void next.outboxOpened();
  await wait();
  return next;
}

/** Every copy of an unsent message: in the outbox, or waiting for the message box on either worker. */
function copies(app: App) {
  const waiting = TARGETS.flatMap((target) => {
    app.setActiveDaemon(target);
    return app.stashedChats().map((chat) => ({ worker: target.id, chat, state: 'stashed' }));
  });
  app.setActiveDaemon(TARGETS[0]!);
  return [...records(app), ...waiting];
}

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

describe('quitting', () => {
  it.each([
    ...[...BEFORE, 'commit', 'activate', 'arrived'].flatMap((step) => [
      [step, 'before'],
      [step, 'after'],
    ]),
  ] as [string, 'before' | 'after'][])(
    'at %s, %s the worker got it, leaves the message with the chat that goes on, as last written',
    async (step, when) => {
      const app = await start();
      putBack(app, 'water the ferns');
      typeIn(app, 'water the moss');
      const next = await quitAt(app, step, when);
      const at = workers.standing().active[0] === 'mac' ? HERE : THERE;
      expect(copies(next)).toMatchObject([{ ...at, state: 'returned', draft: { text: 'water the moss' } }]);
    },
  );

  it('keeps a message that no message box shows, with its quotes', async () => {
    const app = await start();
    app.parkDraft('c1', { text: 'typed earlier', attachments: [] });
    app.useDraftContent.getState().add('c1', [{ kind: 'quote', quote: 'the total', note: '' }]);
    const next = await quitAt(app, 'stage');
    expect(copies(next)).toMatchObject([
      { ...HERE, draft: { text: 'typed earlier', items: [{ kind: 'quote', quote: 'the total' }] } },
    ]);
  });

  it('keeps comments on their lines while the chat stays, also one that was not added yet', async () => {
    const app = await start();
    typeIn(app, 'see these');
    addComment(app);
    typeComment(app);
    const next = await quitAt(app, 'stage');
    expect(copies(next)).toMatchObject([
      { ...HERE, draft: { text: 'see these', items: [{ ...LINE, note: 'use let' }] } },
      { ...HERE, draft: { items: [{ ...LINE, note: 'rename it', anchor: { source: 'a\nx' } }] } },
    ]);
  });
});

const PLAN = { name: 'plan.txt', mediaType: 'text/plain', data: 'YQ==' };
const asAttachment = ({ name, mediaType, data }: typeof PLAN) => ({
  ...{ id: `card of ${name}`, name, contentType: mediaType },
  content: [{ type: 'text', text: `data:${mediaType};base64,${data}` }],
});

describe('quitting before arrival', () => {
  it('takes the words of a message along without its comments once the chat moved', async () => {
    const app = await start();
    typeIn(app, 'see these');
    addComment(app);
    typeComment(app);
    const next = await quitAt(app, 'activate');
    expect(copies(next)).toMatchObject([
      { ...THERE, draft: { text: 'see these', items: [] }, message: { text: 'see these' } },
    ]);
  });

  it.each([
    ['stage', { ...HERE, message: { attachmentIds: ['up-1'] } }],
    ['activate', { ...THERE, message: { attachments: [PLAN] } }],
  ])(
    'at %s keeps the file its worker has, the name of the one it has not, and the notes on both',
    async (step, kept) => {
      const app = await start();
      putBack(app, 'see the plan', { attachmentIds: ['up-1'], attachments: [PLAN] });
      typeIn(app, 'see the plan', [asAttachment(PLAN), asAttachment({ ...PLAN, name: 'new.txt' })]);
      const notes = ['plan.txt', 'new.txt'].map((name) => ({ on: 'file' as const, id: `card of ${name}`, name }));
      for (const target of notes) app.useDraftContent.getState().noteOn('c1', target, `about ${target.name}`);
      vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
        url === 'http://mac/api/chats/c1/attachments/up-1'
          ? Promise.resolve(Response.json({ success: true, data: PLAN }))
          : workers.fetch(url, init),
      );
      expect(app.leftBehind('c1').filesAtRisk).toBe('some');
      const next = await quitAt(app, step);
      expect(copies(next)).toMatchObject([
        {
          ...kept,
          draft: {
            text: 'see the plan',
            files: ['card of plan.txt'],
            items: notes.map((target) => ({ ...target, note: `about ${target.name}` })),
          },
          lost: ['new.txt'],
        },
      ]);
    },
  );
});

it('keeps each note on its own file when a new file stands before one its worker has', async () => {
  const app = await start();
  const message = { attachmentIds: ['up-1'], attachments: [PLAN] };
  putBack(app, 'see the plan', message);
  typeIn(app, 'see the plan', [asAttachment({ ...PLAN, name: 'new.txt', data: 'Yg==' }), asAttachment(PLAN)]);
  const target = { on: 'file' as const, id: 'card of plan.txt', name: 'plan.txt' };
  app.useDraftContent.getState().noteOn('c1', target, 'the second step');
  await handOff(app);
  await wait();
  expect(copies(app)).toMatchObject([
    {
      ...THERE,
      draft: { files: ['card of new.txt', 'card of plan.txt'], items: [{ ...target, note: 'the second step' }] },
      message: { attachments: [{ name: 'new.txt' }, { name: 'plan.txt' }] },
    },
  ]);
});

describe('when the chat stays', () => {
  it.each(['cancelled', 'refused'])('after it was %s, only the message box shows what was written', async (how) => {
    const app = await start();
    typeIn(app, 'see these');
    addComment(app);
    typeComment(app);
    const held = workers.hold('stage');
    const moveId = await handOff(app);
    await held.reached;
    if (how === 'cancelled') app.cancelMove(moveId);
    else workers.fail('stage', 'unreached');
    held.release();
    await wait();
    expect(workers.standing()).toEqual(STAYED);
    // The outbox stands behind the box until it is sent or cleared, and the comment is where it was typed.
    expect(copies(app)).toMatchObject([{ ...HERE, state: 'placed', draft: { text: 'see these' } }]);
    expect(app.typedNotesOf('c1')).toMatchObject([{ text: 'rename it' }]);
    app.outbox.clearPlaced('c1');
    expect(copies(app)).toEqual([]);
  });

  it('keeps one copy when it is handed off again', async () => {
    const app = await start();
    typeIn(app, 'see these');
    workers.fail('stage', 'unreached');
    await handOff(app);
    await wait();
    await handOff(app);
    await wait();
    expect(copies(app)).toMatchObject([{ ...THERE, state: 'placed', draft: { text: 'see these' } }]);
  });
});

it.each(['cancelled', 'refused'])('recovers edits made after a %s move', async (how) => {
  const app = await start();
  let text = 'before';
  renderHook(() =>
    app.useOpenComposer(
      'c1',
      () => ({ text, attachments: [] }),
      () => {},
    ),
  );
  const held = workers.hold('stage');
  const moveId = await handOff(app);
  await held.reached;
  if (how === 'cancelled') app.cancelMove(moveId);
  else workers.fail('stage', 'unreached');
  held.release();
  await wait();
  text = 'after';
  window.dispatchEvent(new Event('pagehide'));
  quit();
  const next = await start();
  expect(records(next)).toMatchObject([{ draft: { text: 'after' } }]);
});

it('leaves no copy with the original when the window hides after the chat moved', async () => {
  const app = await start();
  typeIn(app, 'see these');
  await handOff(app);
  await wait();
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  document.dispatchEvent(new Event('visibilitychange'));
  hidden.mockRestore();
  expect(records(app)).toMatchObject([{ ...THERE, draft: { text: 'see these' } }]);
});

it.each(['mf:session-moves', 'mf:outbox:'])('does not send a move when storage refuses %s', async (prefix) => {
  const app = await start();
  putBack(app, 'before');
  typeIn(app, 'before');
  const save = localStorage.setItem.bind(localStorage);
  const fail = vi.spyOn(localStorage, 'setItem').mockImplementation((key, value) => {
    if (key.startsWith(prefix)) throw Error('full');
    save(key, value);
  });
  try {
    await requestMove(app);
    await wait();
    expect(workers.standing()).toEqual(STAYED);
    expect(app.shown()).toBeUndefined();
    expect(copies(app)).toMatchObject([{ ...HERE, draft: { text: 'before' } }]);
  } finally {
    fail.mockRestore();
  }
});
