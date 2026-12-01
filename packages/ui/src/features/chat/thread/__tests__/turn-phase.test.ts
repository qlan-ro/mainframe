import { describe, expect, it } from 'vitest';
import type { ThreadMessage } from '@assistant-ui/react';
import { runningTasksLabel, statusAnchorId, turnPhase, waitingLabel } from '../turn-phase';

function message(role: string, content: unknown[] = [], extra: Record<string, unknown> = {}): ThreadMessage {
  return {
    id: `${role}-${content.length}`,
    role,
    content,
    status: { type: 'running' },
    metadata: { custom: {} },
    ...extra,
  } as unknown as ThreadMessage;
}
const idle = { stopping: false, compacting: false, awaitingInput: false, reconnecting: null };
const call = (toolCallId: string, toolName: string, args: object, result?: string) => ({
  type: 'tool-call',
  toolCallId,
  toolName,
  args,
  argsText: JSON.stringify(args),
  result,
});
const read = (result?: string) => call('r', 'Read', { file_path: '/src/app.ts' }, result);
const agent = (id: string) => call(id, 'Task', { description: 'Review the diff', subagent_type: 'reviewer' });
const command = (id: string) => call(id, 'Bash', { command: `sleep ${id}` });
const words = (phase: ReturnType<typeof turnPhase>) => (phase.kind === 'label' ? phase.text : phase.kind);

describe('turnPhase', () => {
  const sent = message('user', [{ type: 'text', text: 'Go' }], { id: 'u' });
  const reply = (content: unknown[]) => [sent, message('assistant', content, { id: 'a' })];

  it('says Thinking at once after the send, before anything comes back', () => {
    expect(turnPhase(idle, [sent], new Set())).toEqual({ kind: 'label', identity: 'Thinking', text: 'Thinking' });
    expect(words(turnPhase(idle, reply([]), new Set()))).toBe('Thinking');
  });

  it('is quiet once something came back and nothing shows activity: Thinking waits its second', () => {
    expect(turnPhase(idle, reply([read('done')]), new Set())).toEqual({ kind: 'quiet' });
    expect(turnPhase(idle, reply([{ type: 'reasoning', text: 'hm' }]), new Set())).toEqual({ kind: 'quiet' });
  });

  it('hides while the text streams, and never says Writing', () => {
    expect(turnPhase(idle, reply([{ type: 'text', text: 'Hi' }]), new Set())).toEqual({ kind: 'hidden' });
  });

  it('hides while any row runs, never repeating its words', () => {
    expect(turnPhase(idle, reply([read()]), new Set())).toEqual({ kind: 'hidden' });
    expect(turnPhase(idle, reply([{ type: 'text', text: 'Hi' }, command('5')]), new Set())).toEqual({ kind: 'hidden' });
    expect(turnPhase(idle, reply([agent('a1')]), new Set())).toEqual({ kind: 'hidden' });
    // A row of the turn's earlier message that still runs counts too.
    const earlier = message('assistant', [command('9')], { id: 'a0' });
    expect(turnPhase(idle, [sent, earlier, message('assistant', [read('done')], { id: 'a' })], new Set())).toEqual({
      kind: 'hidden',
    });
  });

  it('hides while a returned call’s row shows its work going on: a background command, a live agent', () => {
    const rows = { has: (id: string) => id === 'r' };
    expect(turnPhase({ ...idle, runningRows: rows }, reply([read('done')]), new Set())).toEqual({ kind: 'hidden' });
  });

  it('counts waited-on work no loaded row shows, never naming it', () => {
    const unseen = { agents: 1, commands: 2 };
    expect(words(turnPhase({ ...idle, unseen }, reply([read('done')]), new Set()))).toBe(
      'Waiting on 1 agent, 2 commands',
    );
    expect(waitingLabel(0, 1)).toBe('Waiting on 1 command');
  });

  it('treats a step waiting for approval as not running', () => {
    expect(turnPhase(idle, reply([read()]), new Set(['r']))).toEqual({ kind: 'quiet' });
  });

  it('ranks stopping, then a request for the viewer, then compaction, then a reconnect above the stream', () => {
    const working = reply([read()]);
    const all = { stopping: true, compacting: true, awaitingInput: true, reconnecting: 'Reconnecting (2/5)…' };
    expect(words(turnPhase(all, working, new Set()))).toBe('Stopping');
    expect(turnPhase({ ...all, stopping: false }, working, new Set())).toEqual({ kind: 'needs-you' });
    expect(words(turnPhase({ ...all, stopping: false, awaitingInput: false }, working, new Set()))).toBe('Compacting');
    expect(turnPhase({ ...all, stopping: false, awaitingInput: false, compacting: false }, working, new Set())).toEqual(
      { kind: 'label', identity: 'Reconnecting', text: 'Reconnecting (2/5)…' },
    );
  });

  it('ignores queued prompts when reading the phase', () => {
    const queued = message('user', [], { id: 'q', metadata: { custom: { mainframe: { queued: true } } } });
    expect(turnPhase(idle, [...reply([{ type: 'text', text: 'Hi' }]), queued], new Set())).toEqual({ kind: 'hidden' });
  });
});

it('anchors on the newest message that is not a queued prompt', () => {
  const queued = (id: string) => message('user', [], { id, metadata: { custom: { mainframe: { queued: true } } } });
  expect(statusAnchorId([message('user', [], { id: 'u' }), queued('q1'), queued('q2')])).toBe('u');
  expect(statusAnchorId([queued('q1')])).toBeNull();
  expect(statusAnchorId([])).toBeNull();
});

it('pluralises the running-task count', () => {
  expect(runningTasksLabel(1)).toBe('1 running task');
  expect(runningTasksLabel(3)).toBe('3 running tasks');
});
