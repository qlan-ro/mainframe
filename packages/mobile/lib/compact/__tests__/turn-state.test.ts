import { describe, expect, it } from 'vitest';
import { automaticallyFolded, turnIsOpen } from '../turn-state';
import type { TurnDisclosure } from '../turn-types';

const turn = (key: string, patch: Partial<TurnDisclosure> = {}): TurnDisclosure => ({
  key,
  workKeys: ['w'],
  innerKeys: ['inner'],
  firstWorkKey: 'w',
  available: true,
  unsafe: false,
  invalid: false,
  activeAgent: false,
  running: false,
  ...patch,
});
const input = (turns: TurnDisclosure[], patch: Partial<Parameters<typeof automaticallyFolded>[1]> = {}) => ({
  turns: new Map(turns.map((entry) => [entry.key, entry])),
  choices: {},
  invalid: {},
  innerOpen: () => false,
  backgroundAgent: false,
  ...patch,
});
const fold = (turns: TurnDisclosure[], patch = {}, previous: string[] = []) => [
  ...automaticallyFolded(new Set(previous), input(turns, patch)),
];

describe('which turns fold on their own', () => {
  it('folds an available, safe turn and leaves the rest', () => {
    expect(fold([turn('a'), turn('b', { available: false }), turn('c', { unsafe: true })])).toEqual(['a']);
  });

  it('does not fold under a running subagent, or while the reader has a step of the turn open', () => {
    expect(fold([turn('a', { activeAgent: true })])).toEqual([]);
    expect(fold([turn('a')], { innerOpen: () => true })).toEqual([]);
  });

  it('unfolds a turn the reader opens a step in, and refolds it when that step closes', () => {
    expect(fold([turn('a')], { innerOpen: () => true }, ['a'])).toEqual([]);
    expect(fold([turn('a')], {}, [])).toEqual(['a']);
  });

  it('leaves a turn with an explicit choice alone', () => {
    expect(fold([turn('a')], { choices: { a: 'open' } })).toEqual([]);
    expect(fold([turn('a')], { choices: { a: 'closed' } }, ['a'])).toEqual(['a']);
  });

  it('with a background agent running, keeps an open turn open but a folded one folded', () => {
    expect(fold([turn('a')], { backgroundAgent: true })).toEqual([]);
    expect(fold([turn('a')], { backgroundAgent: true }, ['a'])).toEqual(['a']);
  });

  it('never folds a turn whose metadata proved unreliable', () => {
    expect(fold([turn('a')], { invalid: { a: true } })).toEqual([]);
  });

  it('forgets turns that are no longer in the transcript, and returns the same set when nothing changed', () => {
    expect(fold([], {}, ['gone'])).toEqual([]);
    const previous = new Set(['a']);
    expect(automaticallyFolded(previous, input([turn('a')]))).toBe(previous);
  });
});

describe('whether a turn shows its work', () => {
  const open = (key: string, turns: TurnDisclosure[], choices = {}, folded: string[] = [], invalid = {}) =>
    turnIsOpen(key, new Map(turns.map((entry) => [entry.key, entry])), choices, invalid, new Set(folded));

  it('shows it unless the turn folded, and an explicit choice overrides the fold', () => {
    expect(open('a', [turn('a')])).toBe(true);
    expect(open('a', [turn('a')], {}, ['a'])).toBe(false);
    expect(open('a', [turn('a')], { a: 'open' }, ['a'])).toBe(true);
    expect(open('a', [turn('a')], { a: 'closed' })).toBe(false);
  });

  it('always shows work that cannot fold: unknown, unavailable, unsafe or unreliable turns', () => {
    expect(open('x', [])).toBe(true);
    expect(open('a', [turn('a', { available: false })], { a: 'closed' })).toBe(true);
    expect(open('a', [turn('a', { unsafe: true })], { a: 'closed' }, ['a'])).toBe(true);
    expect(open('a', [turn('a')], { a: 'closed' }, ['a'], { a: true })).toBe(true);
  });
});
