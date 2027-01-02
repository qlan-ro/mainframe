import { describe, expect, it } from 'vitest';
import { CloudError } from '../../src/api/cloud';
import type { SessionState } from '../../src/api/shared-bot-poller';
import type { BotMessage, BotRow } from '../../src/api/shared-bot-types';
import { VoiceNotAllowed, type TargetEvent, type VoiceReply } from '../../src/voice/ports';
import { SharedBotVoiceTarget } from '../../src/voice/shared-bot-target';

const repliesOf = (events: TargetEvent[]): VoiceReply[] =>
  events.flatMap((event) => (event.type === 'reply' ? [event.reply] : []));

const row = (id: number, role: BotRow['role'], value: string, complete = true): BotRow => ({
  id: String(id),
  role,
  text: value,
  complete,
});

function bot(rows: BotRow[] | null) {
  const ready = (list: BotRow[], extra = {}): SessionState => ({
    status: 'ready',
    session: {
      id: 's1',
      membershipId: 'm1',
      kind: 'direct',
      updatedAt: '',
      running: false,
      waiting: false,
      revision: '',
      rows: list,
      ...extra,
    },
  });
  const world = {
    revision: 3,
    allowed: true,
    cloud: true,
    state: rows ? ready(rows) : ({ status: 'loading' } as SessionState),
  };
  const sent: BotMessage[] = [];
  const control = { error: null as unknown, onSend: () => {} };
  let events: TargetEvent[] = [];
  const target = new SharedBotVoiceTarget({
    botId: 'b1',
    link: {
      send: async (message) => {
        sent.push(message);
        control.onSend();
        if (control.error) throw control.error;
        return { id: 's1' };
      },
      stop: async () => {},
    },
    getState: () => world.state,
    subscribe: () => () => {},
    refresh: () => {},
    audience: async () => {
      if (!world.cloud) throw new Error('offline');
      return { revision: world.revision, readers: 'Everyone' };
    },
    allowed: async () => world.allowed,
  });
  const show = (list: BotRow[], extra = {}) => {
    world.state = ready(list, extra);
    events = [];
    target.follow((event) => events.push(event));
    return events;
  };
  return { target, world, sent, control, show };
}

describe('the shared bot target', () => {
  it('sends under the audience that was reported', async () => {
    const { target, sent } = bot([]);
    await target.audience();
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'sent' });
    expect(sent).toEqual([{ kind: 'direct', audienceRevision: 3, requestId: 'k1', question: 'hi' }]);
  });

  it('sends nothing once the audience changed, or before anyone was told of it', async () => {
    const { target, world, sent } = bot([]);
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'returned' });
    await target.audience();
    world.revision = 4;
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'audience-changed' });
    expect(sent).toEqual([]);
  });

  it.each([
    [new CloudError(409, 'x', 'busy'), 'returned'],
    [new CloudError(403, 'x', 'no'), 'returned'],
    [new CloudError(502, 'x', 'down'), 'uncertain'],
    [new Error('network'), 'uncertain'],
  ])('maps a failure', async (error, kind) => {
    const { target, control } = bot([]);
    await target.audience();
    control.error = error;
    expect((await target.send('hi', 'k1')).kind).toBe(kind);
  });

  it('tells a changed audience from a bot that is still busy', async () => {
    const { target, control, world } = bot([]);
    await target.audience();
    control.error = new CloudError(409, 'x', 'changed');
    control.onSend = () => (world.revision = 4);
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'audience-changed' });
  });

  it('refuses to begin, and to go on, without the project’s permission', async () => {
    const { target, world, sent } = bot([]);
    world.allowed = false;
    await expect(target.audience()).rejects.toBeInstanceOf(VoiceNotAllowed);
    world.allowed = true;
    await target.audience();
    world.allowed = false;
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'not-allowed' });
    expect(sent).toEqual([]);
  });

  it('answers the new question, not an earlier one with the same words', async () => {
    const old = [row(0, 'user', 'status?'), row(1, 'assistant', 'Old.')];
    const { target, show } = bot(old);
    await target.audience();
    await target.send('status?', 'k1');
    expect(repliesOf(show(old))).toEqual([]);
    const events = show(
      [...old, row(2, 'user', 'status?'), row(3, 'tool', 'Read'), row(4, 'assistant', 'New.', false)],
      { running: true, permission: { id: 'p', toolName: 'Bash' } },
    );
    expect(repliesOf(events)).toEqual([{ id: '4', sentKey: 'k1', text: 'New.', done: false }]);
    expect(events.slice(-2)).toEqual([
      { type: 'activity', running: true, steps: 1 },
      { type: 'attention', waiting: true },
    ]);
  });

  it('leaves the answer to a typed message unread', async () => {
    const { target, show } = bot([]);
    await target.audience();
    await target.send('hi', 'k1');
    await target.send('status?', 'k2');
    const events = show([
      row(0, 'user', 'hi'),
      row(1, 'assistant', 'Hello.'),
      row(2, 'user', 'typed'),
      row(3, 'tool', 'Read'),
      row(4, 'assistant', 'Typed answer.'),
    ]);
    expect(repliesOf(events).map(({ text: said }) => said)).toEqual(['Hello.']);
    expect(events).toContainEqual({ type: 'activity', running: false, steps: 0 });
    const later = show([row(0, 'user', 'typed'), row(1, 'user', 'status?'), row(2, 'assistant', 'Fine.')]);
    expect(repliesOf(later)).toEqual([{ id: '2', sentKey: 'k2', text: 'Fine.', done: true }]);
  });

  it('does not send before the conversation is known', async () => {
    const { target, sent } = bot(null);
    await target.audience();
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'returned' });
    expect(sent).toEqual([]);
  });

  it('gives new words back while the worker is offline, but tries again those that may have arrived', async () => {
    const { target, world, sent, control } = bot([]);
    await target.audience();
    control.error = new Error('network');
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'uncertain' });
    world.state = { status: 'offline' };
    expect(await target.send('and this', 'k2')).toEqual({ kind: 'returned' });
    control.error = null;
    expect(await target.send('hi', 'k1')).toEqual({ kind: 'sent' });
    expect(sent.map(({ requestId }) => requestId)).toEqual(['k1', 'k1']);
  });

  it.each<[string, (on: ReturnType<typeof bot>) => unknown]>([
    ['Cloud cannot be reached', ({ world }) => (world.cloud = false)],
    ['the audience changed', ({ world }) => (world.revision = 4)],
    ['voice was turned off', ({ world }) => (world.allowed = false)],
    ['the bot is busy', ({ control }) => (control.error = new CloudError(409, 'x', 'busy'))],
  ])('never gives back words that may have arrived when %s on the second try', async (_, happen) => {
    const on = bot([]);
    await on.target.audience();
    on.control.error = new Error('network');
    expect(await on.target.send('hi', 'k1')).toEqual({ kind: 'uncertain' });
    on.control.error = null;
    happen(on);
    expect(await on.target.send('hi', 'k1')).toEqual({ kind: 'uncertain' });
  });

  it('reports lost access', () => {
    const { target, world } = bot([]);
    world.state = { status: 'lost', message: 'gone' };
    const events: TargetEvent[] = [];
    target.follow((event) => events.push(event));
    expect(events).toEqual([{ type: 'access-lost' }]);
  });
});
