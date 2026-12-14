/** What each foreground state does to the run: v2 adds `unknown`, future states and idle with any reason. */
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SessionUpdateSchema } from '@qlan-ro/mainframe-types';
import { AcpRunState } from '../../src/controller/acp-run-state';
import type { ChatStateEvent } from '../../src/controller/chat-thread-state';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function receiver() {
  const events: ChatStateEvent[] = [];
  const run = new AcpRunState({ dispatch: (event) => events.push(event) });
  const receive = (fields: object) => {
    const update = SessionUpdateSchema.parse({ sessionUpdate: 'state_update', ...fields });
    if (update.sessionUpdate !== 'state_update') throw new Error('not a state update');
    run.receive(run.capture(update, false), true);
    vi.runAllTimers();
  };
  return { events, run, receive };
}

function dispatched(fields: object): ChatStateEvent[] {
  const { events, receive } = receiver();
  receive(fields);
  return events;
}

const STARTED: ChatStateEvent = { type: 'run.started' };
const STOPPED: ChatStateEvent = { type: 'run.stopped' };

it.each<[string, object, ChatStateEvent[]]>([
  [
    'running starts the run at its daemon time',
    { state: 'running', _meta: { '_mainframe.dev': { startedAtMs: 5 } } },
    [{ type: 'run.started', startedAtMs: 5 }],
  ],
  ['a future state reads as busy', { state: 'negotiating' }, [STARTED]],
  ['idle with a null reason stops it', { state: 'idle', stopReason: null }, [STOPPED]],
  ['idle with a future reason stops it', { state: 'idle', stopReason: 'budget_exhausted' }, [STOPPED]],
  ['idle after an error stops it', { state: 'idle', stopReason: 'error', error: { code: 1, message: 'x' } }, [STOPPED]],
  ['unknown confirms nothing', { state: 'unknown' }, []],
  [
    'requires_action keeps the run going at its daemon time, waiting on the user',
    { state: 'requires_action', _meta: { '_mainframe.dev': { startedAtMs: 5 } } },
    [{ type: 'run.started', startedAtMs: 5, waiting: true }],
  ],
])('%s', (_name, fields, events) => {
  expect(dispatched(fields)).toEqual(events);
});

it('a state repeated for its background work neither restarts nor stops the run again', () => {
  const { events, run, receive } = receiver();
  const shell = [{ type: 'terminal', terminalId: 't1' }];
  receive({ state: 'running', background: [] });
  receive({ state: 'running', background: shell });
  receive({ state: 'idle', stopReason: 'end_turn', background: shell });
  receive({ state: 'idle', stopReason: 'end_turn', background: [] });
  receive({ state: 'idle', stopReason: 'end_turn' });
  expect(events).toEqual([STARTED, STOPPED]);
  run.reset();
  receive({ state: 'idle', stopReason: 'end_turn' });
  expect(events).toEqual([STARTED, STOPPED, STOPPED]);
});
