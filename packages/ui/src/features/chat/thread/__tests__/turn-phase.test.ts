import { expect, it } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { statusAnchorId, turnPhase, type TurnPhaseInputs } from '../turn-phase';

const message = (id: string, role: string, content: unknown[] = [], mainframe?: object) =>
  ({ id, role, content, status: { type: 'running' }, metadata: { custom: { mainframe } } }) as unknown as ThreadMessage;
const sent = message('u', 'user', [{ type: 'text', text: 'Go' }]);
const reply = (...content: unknown[]) => message('a', 'assistant', content);
const queued = message('q', 'user', [], { queued: true });
const call = (toolCallId: string, toolName: string, args: object, result?: string) => ({
  type: 'tool-call',
  toolCallId,
  toolName,
  args,
  argsText: JSON.stringify(args),
  result,
});
const read = (result?: string) => call('r', 'Read', { file_path: '/src/app.ts' }, result);
const command = call('c', 'Bash', { command: 'sleep 5' });
const agent = call('t', 'Task', { description: 'Review the diff', subagent_type: 'reviewer' });
const text = { type: 'text', text: 'Hi' };

const IDLE = { stopping: false, compacting: false, awaitingInput: false, reconnecting: null };
const HIDDEN = { kind: 'hidden' };
/** Thinking, once the second it waits has passed. */
const QUIET = { kind: 'quiet' };
const label = (text: string, identity = text) => ({ kind: 'label', identity, text });
const reconnecting = 'Reconnecting (2/5)…';

it.each<[string, Partial<TurnPhaseInputs>, ThreadMessage[], object]>([
  ['after the send', {}, [sent], label('Thinking')],
  ['with an empty reply', {}, [sent, reply()], label('Thinking')],
  ['between steps', {}, [sent, reply(read('done'))], QUIET],
  ['after reasoning', {}, [sent, reply({ type: 'reasoning', text: 'hm' })], QUIET],
  ['while a step runs', {}, [sent, reply(read())], HIDDEN],
  ['while a command runs under text', {}, [sent, reply(text, command)], HIDDEN],
  ['while an agent runs', {}, [sent, reply(agent)], HIDDEN],
  [
    'while an earlier message’s row still runs',
    {},
    [sent, message('a0', 'assistant', [command]), reply(read('done'))],
    HIDDEN,
  ],
  ['while a returned call’s work goes on', { runningRows: new Set(['r']) }, [sent, reply(read('done'))], HIDDEN],
  ['while text streams above a queued prompt', {}, [sent, reply(text), queued], HIDDEN],
  [
    'while it waits on work no row shows',
    { unseen: { agents: 1, commands: 2 } },
    [sent, reply(read('done'))],
    label('Waiting on 1 agent, 2 commands'),
  ],
  ['while it waits on one command', { unseen: { agents: 0, commands: 1 } }, [sent], label('Waiting on 1 command')],
  ['while the provider retries', { reconnecting }, [sent, reply(read())], label(reconnecting, 'Reconnecting')],
  ['compacting over a retry', { compacting: true, reconnecting }, [sent], label('Compacting')],
  ['a request over compaction', { awaitingInput: true, compacting: true }, [sent], { kind: 'needs-you' }],
  ['stopping over everything', { stopping: true, awaitingInput: true, compacting: true }, [sent], label('Stopping')],
])('reads the phase of a running turn %s', (_, inputs, messages, expected) => {
  expect(turnPhase({ ...IDLE, ...inputs }, messages, new Set())).toEqual(expected);
});

it('treats a step waiting for approval as not running', () => {
  expect(turnPhase(IDLE, [sent, reply(read())], new Set(['r']))).toEqual(QUIET);
});

it('has no message to follow while every prompt is queued', () => {
  expect(statusAnchorId([queued])).toBeNull();
});
