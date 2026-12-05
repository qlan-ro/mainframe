import { describe, expect, it } from 'vitest';
import { buildTurnPresentation } from '../build-turn-presentation';
import { buildCompactRows } from '../build-compact-rows';
import { call, message, scope, source, user } from './fixtures';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';

/** What the daemon sends for a user Stop: the running call ends `failed`, the turn's metadata is `invalid`. */
const stoppedTurn = (interrupted: boolean): DisplayMessage[] => {
  const m = message('m1', [
    call('t1', 'Read', { file_path: 'a.ts' }),
    call('t2', 'Bash', { command: 'sleep 40' }, 'failed', {
      sources: [source('t2', { provider: 'claude', state: 'invalid' })],
    }),
  ]);
  return [user('u'), interrupted ? { ...m, metadata: { interrupted: true } } : m];
};
const labels = (messages: DisplayMessage[]) =>
  buildTurnPresentation(messages, scope)
    .messagesById.get('m1')!
    .units.flatMap((unit) =>
      buildCompactRows(
        (unit.activity?.members ?? [unit]).map((member) => ({ key: member.key, part: member.part })),
        new Set(),
      ).map((row) => ('label' in row ? row.label : '')),
    );

describe('a call the user stopped', () => {
  it('reads as stopped, not failed, in a turn the daemon reported cancelled', () => {
    expect(labels(stoppedTurn(true))).toEqual(['Read a.ts', 'Stopped: run sleep 40']);
  });

  it('is not part of the routine group, so no header shows success for it', () => {
    const units = buildTurnPresentation(stoppedTurn(true), scope).messagesById.get('m1')!.units;

    expect(units.map((unit) => (unit.activity ? 'group' : unit.part.type))).toEqual(['group', 'tool-call']);
    expect(units[0]!.activity!.members).toHaveLength(1);
  });

  it('is still a failure when the turn was not stopped', () => {
    expect(labels(stoppedTurn(false))).toEqual(['Read a.ts', 'Failed to run sleep 40']);
  });

  it('leaves an earlier genuine failure alone when later work succeeded', () => {
    const m = {
      ...message('m1', [
        call('t0', 'Bash', { command: 'false' }, 'failed'),
        call('t1', 'Read', { file_path: 'a.ts' }),
        call('t2', 'Bash', { command: 'sleep 40' }, 'failed'),
      ]),
      metadata: { interrupted: true },
    };

    expect(labels([user('u'), m])).toEqual(['Failed to run false', 'Read a.ts', 'Stopped: run sleep 40']);
  });

  it('also reads as stopped when a call was still in flight at the stop', () => {
    const m = {
      ...message('m1', [call('t2', 'Bash', { command: 'sleep 40' }, 'in_progress')]),
      metadata: { interrupted: true },
    };

    expect(labels([user('u'), m])).toEqual(['Stopped: run sleep 40']);
  });
});
