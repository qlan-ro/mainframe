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
  it('says Thinking from the send until a step or text comes back, and after each finished step', () => {
    expect(words(turnPhase(idle, [message('user')], new Set()))).toBe('Thinking');
    expect(words(turnPhase(idle, [message('assistant', [read('done')])], new Set()))).toBe('Thinking');
    expect(words(turnPhase(idle, [message('assistant', [{ type: 'reasoning', text: 'hm' }])], new Set()))).toBe(
      'Thinking',
    );
  });

  it('hides while the text streams, and never says Writing', () => {
    expect(turnPhase(idle, [message('assistant', [{ type: 'text', text: 'Hi' }])], new Set())).toEqual({
      kind: 'hidden',
    });
    // Text that came before a step that now runs does not hide it.
    expect(words(turnPhase(idle, [message('assistant', [{ type: 'text', text: 'Hi' }, read()])], new Set()))).toBe(
      'Reading /src/app.ts',
    );
  });

  it("names a running step by its own row's words", () => {
    expect(words(turnPhase(idle, [message('assistant', [read()])], new Set()))).toBe('Reading /src/app.ts');
    expect(words(turnPhase(idle, [message('assistant', [command('5')])], new Set()))).toBe('Running sleep 5');
  });

  it('counts what the turn waits on inside itself, never naming it', () => {
    expect(words(turnPhase(idle, [message('assistant', [agent('a1')])], new Set()))).toBe('Waiting on 1 agent');
    expect(words(turnPhase(idle, [message('assistant', [agent('a1'), agent('a2'), command('3')])], new Set()))).toBe(
      'Waiting on 2 agents, 1 command',
    );
    expect(words(turnPhase(idle, [message('assistant', [command('1'), command('2')])], new Set()))).toBe(
      'Waiting on 2 commands',
    );
    expect(waitingLabel(0, 1)).toBe('Waiting on 1 command');
  });

  it('treats a step waiting for approval as not running', () => {
    expect(words(turnPhase(idle, [message('assistant', [read()])], new Set(['r'])))).toBe('Thinking');
  });

  it('ranks stopping, then a request for the viewer, then compaction, then a reconnect above the stream', () => {
    const working = [message('assistant', [read()])];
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
    expect(turnPhase(idle, [message('assistant', [{ type: 'text', text: 'Hi' }]), queued], new Set())).toEqual({
      kind: 'hidden',
    });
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
