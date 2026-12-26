import { expect, it } from 'vitest';
import type { AutomationStep } from '../../contract';
import { readResult } from '../run-result';

const read = (output: unknown, patch = {}, step: AutomationStep | null = null) =>
  readResult({
    type: 'step',
    ref: 's',
    step,
    entry: {
      stepRef: 's',
      stepId: 's',
      kind: 'run_action',
      status: 'succeeded',
      outputPreview: typeof output === 'string' ? output : JSON.stringify(output),
      ...patch,
    },
  });
const ASK: AutomationStep = {
  id: 's',
  kind: 'ask_me',
  title: 'Q',
  fields: [{ key: 'adoId', label: 'ADO item', type: 'text' }],
};

it.each<[string, ReturnType<typeof read>, string[]]>([
  [
    'a command, its text and how it ended',
    read({ output: 'built\nin 2s', exitCode: 0 }),
    ['built\nin 2s', 'Exit code 0'],
  ],
  ['a command that prints a list', read({ output: ['a.ts', 'b.ts'], exitCode: 0 }), ['a.ts', 'b.ts', 'Exit code 0']],
  ['a silent command', read({ output: '', exitCode: 0 }), ['Exit code 0']],
  ['a list of named items', read({ prs: [{ number: 7, title: 'Fix login' }] }), ['#7 Fix login']],
  ['an empty list', read({ prs: [] }), ['No items']],
  [
    'an agent, with what it was asked to report',
    read({ result: 'Ready', chatId: 'c', isSafe: true }),
    ['Ready', 'Is safe: true'],
  ],
  ['an answer, by its field', read({ adoId: '42' }, {}, ASK), ['ADO item: 42']],
  ['plain text', read('done'), ['done']],
])('reads %s, with nothing left for a second look', (_name, result, lines) => {
  expect(result.lines).toEqual(lines);
  if (!/list/.test(_name)) expect(result.raw).toBeUndefined();
});

it('keeps the recorded output within reach when the lines leave parts of it out', () => {
  const output = { prs: [{ number: 7, title: 'Fix login', url: 'https://x' }] };
  expect(read(output).raw).toBe(JSON.stringify(output));
});

it.each([
  ['an agent', { chatId: 'c' }, 'This result is too long to show here. Open the session to read it.'],
  ['a command', {}, 'This result is too long to show here.'],
])('says that an output of %s was cut', (_name, patch, line) => {
  expect(read('[truncated — 40970 bytes]', patch)).toEqual({ lines: [line] });
});
