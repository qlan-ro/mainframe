// @vitest-environment jsdom
/** What was never sent to a chat goes on with it: from its message box, its rows and the outbox, once each. */
import { handOff, quit, start as launch, TARGETS, wait, workers } from './move-app';
import { renderHook } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { Refusal } from './hand-off-fixtures';

type App = Awaited<ReturnType<typeof launch>>;
/** The app once it runs: what it stored before is read. */
async function start() {
  const app = await launch();
  await app.outboxOpened();
  return app;
}
const STUDIO_TARGET = TARGETS.find(({ id }) => id === 'studio')!;
const FROM = { workerId: 'local', chatId: 'c1' };
const TO = { worker: 'studio', chat: 'dest-chat' };
const draftOf = (text: string, items: object[] = []) => ({ text, items, attachments: [], references: {} }) as never;
const hold = (app: App, state: 'failed' | 'uncertain' | 'returned' | 'placed' | 'sending', text: string, over = {}) =>
  app.outbox.add({ chat: 'c1', state, temporary: false, draft: draftOf(text), message: { text }, ...over });
const records = (app: App) => app.outbox.useOutbox.getState().records;
const typeIn = (app: App, text: string) =>
  renderHook(() =>
    app.useOpenComposer(
      'c1',
      () => ({ text, attachments: [] }),
      () => {},
    ),
  );

beforeEach(() => void vi.spyOn(console, 'warn').mockImplementation(() => {}));

it('takes the rows and what the box holds along, and leaves what is on its way', async () => {
  const app = await start();
  for (const [at, state] of (['failed', 'uncertain', 'returned', 'placed', 'sending'] as const).entries())
    hold(app, state, state, { at: Date.now() + at });
  await handOff(app);
  await wait();
  expect(records(app).map(({ worker, chat, state }) => ({ worker, chat, state }))).toEqual([
    ...['failed', 'uncertain', 'returned', 'placed'].map((state) => ({ ...TO, state })),
    { worker: 'local', chat: 'c1', state: 'sending' },
  ]);
});

it('keeps everything where it is when the chat stays', async () => {
  const app = await start();
  hold(app, 'failed', 'water the ferns');
  workers.fail('stage', 'unreached');
  await handOff(app);
  await wait();
  expect(records(app)).toMatchObject([{ worker: 'local', chat: 'c1', state: 'failed' }]);
});

it('sends comments on the old checkout along as the text they were sent as', async () => {
  const app = await start();
  const note = { kind: 'code', id: 'n', filePath: 'a.ts', startLine: 2, endLine: 2, lineContent: 'x', note: 'use let' };
  hold(app, 'failed', '', { draft: draftOf('', [note]), message: { text: 'At line 2: use let' } });
  await handOff(app);
  await wait();
  expect(records(app)).toMatchObject([{ ...TO, draft: undefined, message: { text: 'At line 2: use let' } }]);
});

/** The old worker still has the file of a message whose own copy a restart lost. */
function serveUpload(answer: () => Response) {
  vi.stubGlobal('fetch', (url: string, init: RequestInit) =>
    url === 'http://mac/api/chats/c1/attachments/up-1' ? Promise.resolve(answer()) : workers.fetch(url, init),
  );
}
const uploaded = { message: { text: 'see the plan', attachmentIds: ['up-1'] } };
const PLAN = { name: 'plan.txt', mediaType: 'text/plain', data: 'YQ==' };

it('fetches the files that only the old worker has, to be uploaded again on the new one', async () => {
  const app = await start();
  hold(app, 'failed', 'see the plan', uploaded);
  serveUpload(() => Response.json({ success: true, data: PLAN }));
  await handOff(app);
  await wait();
  const [record] = records(app);
  expect(record).toMatchObject({ ...TO, state: 'failed', message: { text: 'see the plan', attachments: [PLAN] } });
  expect(record!.message!.attachmentIds).toBeUndefined();
});

it('says so in the row when those files cannot be had, and the chat still opens', async () => {
  const app = await start();
  hold(app, 'returned', 'see the plan', uploaded);
  serveUpload(() => Response.json({ success: false, error: 'gone' }, { status: new Refusal(404, 'gone').status }));
  await handOff(app);
  await wait();
  expect(app.shown()).toBeUndefined();
  expect(records(app)).toMatchObject([
    { ...TO, state: 'failed', reason: 'Its files could not be taken along from the other worker.' },
  ]);
});

it.each([
  ['stage', 'local', 'c1'],
  ['activate', 'studio', 'dest-chat'],
])('brings words back once when the app quits at %s with a message put back in the box', async (step, worker, chat) => {
  const app = await start();
  hold(app, 'placed', 'water the ferns');
  const composer = typeIn(app, 'water the ferns\n\nand the moss');
  const held = workers.hold(step);
  await handOff(app);
  await held.reached;
  quit();
  composer.unmount();

  const next = await launch();
  void next.settleSavedMoves();
  void next.outboxOpened();
  await wait();
  expect(records(next)).toMatchObject([{ worker, chat, state: 'returned', draft: { text: 'water the ferns' } }]);
  next.setActiveDaemon(TARGETS.find(({ id }) => id === worker)!);
  expect(next.takeStash(chat)?.text).toBe('and the moss');
});

it('takes along a send that failed only after the chat had moved', async () => {
  const app = await start();
  const id = hold(app, 'sending', 'water the ferns');
  await handOff(app);
  await wait();
  app.outbox.change(id, ['sending'], () => ({ state: 'failed' }));
  app.setActiveDaemon(STUDIO_TARGET);
  await wait(0);
  expect(records(app)).toMatchObject([{ ...TO, state: 'failed' }]);
  expect(app.outbox.recordsOf(FROM.chatId)).toEqual([]);
});
