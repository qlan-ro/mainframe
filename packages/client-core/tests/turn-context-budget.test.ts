import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { TURN_CONTEXT_LIMITS, TURN_CONTEXT_MAX_BYTES } from '@qlan-ro/mainframe-types';
import { fitTurnContext, turnContextBytes } from '../src/turn-context-budget';

const LIMITS = TURN_CONTEXT_LIMITS;

it('fits every text that could be saved, and Cloud enforces the same limits', () => {
  expect(Object.values(LIMITS).reduce<number>((a, b) => a + b, 0)).toBeLessThanOrEqual(TURN_CONTEXT_MAX_BYTES);
  const cloud = readFileSync(
    new URL('../../core-rs/crates/mainframe-cloud/src/knowledge.rs', import.meta.url),
    'utf8',
  ).replaceAll('_', '');
  expect(cloud).toContain(`INSTRUCTIONSMAX: usize = ${LIMITS.projectInstructions};`);
  expect(cloud).toContain(`ENTRIESBUDGET: i64 = ${LIMITS.projectKnowledge};`);
});

it('leaves a context that fits as it is, a part over its own limit included', () => {
  const context = { globalMemory: 'm'.repeat(20_000), projectKnowledge: ['a'] };
  expect(fitTurnContext(context)).toEqual({ context, shortened: [] });
  expect(fitTurnContext(context).context).toBe(context);
});

it('shortens the least important part first and never one within its limit', () => {
  const context = {
    projectInstructions: 'i'.repeat(20_000),
    projectKnowledge: ['k'.repeat(4000)],
    projectMemory: 'p'.repeat(4000),
    globalMemory: 'word '.repeat(4000),
  };
  const { context: fitted, shortened } = fitTurnContext(context);
  expect(shortened).toEqual(['globalMemory']);
  expect(turnContextBytes(fitted)).toBeLessThanOrEqual(TURN_CONTEXT_MAX_BYTES);
  expect(fitted.globalMemory).toMatch(/^(word )+word$/);
  expect(fitted.globalMemory!.length).toBeGreaterThan(LIMITS.globalMemory);
  expect(fitted).toMatchObject({ ...context, globalMemory: fitted.globalMemory });
});

it('keeps the newest knowledge and never splits a character', () => {
  const entries = Array.from({ length: 40 }, (_, n) => `${n}${'字'.repeat(400)}`);
  const { context, shortened } = fitTurnContext({ projectKnowledge: entries, globalMemory: '🚀'.repeat(5000) });
  expect(shortened).toEqual(['projectKnowledge', 'globalMemory']);
  expect(turnContextBytes(context)).toBeLessThanOrEqual(TURN_CONTEXT_MAX_BYTES);
  expect(context.projectKnowledge).toEqual(entries.slice(-context.projectKnowledge!.length));
  expect(context.globalMemory).toMatch(/^(🚀)+$/u);
});
