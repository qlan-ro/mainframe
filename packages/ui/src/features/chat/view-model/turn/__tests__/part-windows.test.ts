/**
 * A part says the same of its end through every window on the transcript and
 * from every moment somebody subscribes: the daemon's facts ride the turn's
 * first item, and the row carries them for a window that cut it (todo #467).
 */
import { expect, it } from 'vitest';
import type { TurnEnd } from '@qlan-ro/mainframe-types';
import type {
  TranscriptMessage,
  TranscriptMessageLike,
} from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import {
  createChatThreadState,
  reduceChatThreadState,
  type ChatStateEvent,
  type ChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import type { TurnRows } from '@qlan-ro/mainframe-client-core/controller/turn-row-book';
import { TranscriptProjector } from '../../../controller/transcript-projector';
import { chatTurnScope } from '../../../messages/turn/chat-turns';
import { buildTurns, partState } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/build-turns';
import { TurnCache } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/turn-cache';
import {
  assistant,
  bash,
  prompt,
  stamp,
  stamped,
  system,
  text,
} from '@qlan-ro/mainframe-client-core/test/turn-fixtures';

const open = { result: undefined, providerMetadata: { mainframe: { acpStatus: 'in_progress' } } };
type Reply = [id: string, parts: Parameters<typeof assistant>[1], custom?: object];

/** A turn: its prompt (with the end the daemon read), what came after it, stamped with its id. */
function turn(id: string, end: TurnEnd | undefined, replies: Reply[], between: TranscriptMessage[] = []) {
  const facts = end ? { end } : undefined;
  const reply = ([reply, parts, custom]: Reply) =>
    assistant(
      reply,
      parts,
      stamped(
        parts.map(() => stamp(id, 'work')),
        custom,
      ),
    );
  return [
    prompt(id, id, facts && { facts }),
    ...replies.slice(0, 1).map(reply),
    ...between,
    ...replies.slice(1).map(reply),
  ];
}

/** Every kind of part, one under the other. */
const TRANSCRIPT: TranscriptMessage[] = [
  ...turn('u0', 'finished', [['finished', [bash('ls')]]]),
  ...turn('u1', undefined, [['nothing-said', [bash('ls'), text('Done')]]]),
  ...turn(
    'u2',
    'error',
    [
      ['erred', [bash('ls')]],
      ['e2', [text('Boom')], { errorText: 'Boom' }],
    ],
    [prompt('steer', 'u2', { part: 1 })],
  ),
  ...turn(
    'u3',
    'finished',
    [
      ['compacted-1', [bash('ls')]],
      ['compacted', [text('Done')]],
    ],
    [system('compaction', { isCompacted: true, turn: stamp('u3', 'marker') })],
  ),
  ...turn('u4', undefined, [['open', [bash('sleep', open)]]]),
  ...turn('u5', 'stopped', [['stopped', [bash('ls')]]]),
];
const EXPECTED = {
  finished: 'finished',
  'nothing-said': 'neutral',
  erred: 'error',
  compacted: 'finished',
  open: 'neutral',
  stopped: 'stopped',
} as const;

/** The row book as the daemon's rows fill it: each turn's facts. */
const ROWS = new Map(
  TRANSCRIPT.flatMap((message) => {
    const stamp = (message.metadata.custom.mainframe as { turn?: { id: string; role: string; facts?: object } })?.turn;
    return stamp?.role === 'prompt' && stamp.facts ? [[stamp.id, { facts: stamp.facts }]] : [];
  }),
) as unknown as TurnRows;

/** As the converter hands them on: only an assistant message has a status, and a system one has its text. */
const LIKES = new Map(
  TRANSCRIPT.map(({ status, content, ...rest }) => {
    const like = { ...rest, content: content.length ? content : [{ type: 'text', text: '' }] };
    return [rest.id, (rest.role === 'assistant' ? { ...like, status } : like) as TranscriptMessageLike];
  }),
);
const shows = (messages: readonly TranscriptMessage[]): ChatStateEvent => ({
  type: 'transcript.updated',
  messages: messages.map(({ id }) => LIKES.get(id)!),
  turnRows: ROWS,
});
const START: ChatStateEvent = { type: 'run.started' };
const REPLAYED: ChatStateEvent = { type: 'run.started', replayed: true };
const STOPPED: ChatStateEvent = { type: 'run.stopped' };
const loaded = (messages: readonly TranscriptMessage[]): ChatThreadState =>
  reduceChatThreadState(
    { ...createChatThreadState('chat'), authoritativeItemStreaming: true, loadState: { type: 'ready' } },
    shows(messages),
  );

/** Each part's state by its last message, as the chat's own transcript reads it. */
function statesOf(state: ChatThreadState, projector = new TranscriptProjector(), cache = new TurnCache()) {
  const { turns } = buildTurns(projector.projectMessages(state), chatTurnScope(state), cache);
  return Object.fromEntries([...turns.values()].map((part) => [part.lastMessageId, partState(part, false)]));
}
const size = TRANSCRIPT.length;
function within(from: number, to = size) {
  const ids = new Set(TRANSCRIPT.slice(from, to).map(({ id }) => id));
  return Object.fromEntries(Object.entries(EXPECTED).filter(([id]) => ids.has(id)));
}

/** How the client learns of the run it finds when it subscribes. */
const SUBSCRIBED: [string, ChatStateEvent[]][] = [
  ['sees it start', [START]],
  ['is told by a replay', [REPLAYED]],
  ['misses its start', []],
];

it('is the same through every window', () => {
  for (let from = 0; from < size; from++) {
    const state = loaded(TRANSCRIPT.slice(from));
    expect(statesOf(state), `from ${from}`).toEqual(within(from));
  }
});

it.each(SUBSCRIBED)('is the same for who subscribes at any time and %s', (_how, learns) => {
  for (let from = 0; from < size; from++)
    for (let to = from; to <= size; to++) {
      const projector = new TranscriptProjector();
      const cache = new TurnCache();
      const at = `${from}–${to}`;
      let state = learns.reduce(reduceChatThreadState, loaded(TRANSCRIPT.slice(from, to)));
      for (let end = to + 1; end <= size; end++) {
        state = reduceChatThreadState(state, shows(TRANSCRIPT.slice(from, end)));
        // While it runs a part is going, or says what it will say in the end.
        const expected = within(from, end);
        for (const [id, shown] of Object.entries(statesOf(state, projector, cache)))
          if (shown !== 'going' && id in expected && learns.length) expect([id, shown], at).toEqual([id, expected[id]]);
      }
      state = reduceChatThreadState(state, STOPPED);
      expect(statesOf(state, projector, cache), at).toEqual(within(from));
      // Paged back to the beginning, reconnected, then drawn again.
      state = reduceChatThreadState(state, shows(TRANSCRIPT));
      state = [REPLAYED, STOPPED].reduce(reduceChatThreadState, state);
      expect(statesOf(state, projector, cache), at).toEqual(within(0));
      expect(statesOf(state), at).toEqual(within(0));
    }
});
