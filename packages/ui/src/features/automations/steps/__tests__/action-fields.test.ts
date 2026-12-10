/** action-fields — narrowing a catalog entry the daemon (or an MCP tool) sent into field schemas. */
import { expect, it } from 'vitest';
import { asActionParamsSchema, singlePart } from '../action-fields';

const SCRIPT = { key: 'script', label: 'Script', control: 'code' };

it.each<[string, unknown, ReturnType<typeof asActionParamsSchema>]>([
  [
    'keeps well-formed fields and drops malformed ones',
    {
      fields: [
        SCRIPT,
        { label: 'L', control: 'text' },
        { key: 'k', control: 'text' },
        { key: 'k', label: 'L' },
        'x',
        null,
      ],
    },
    { fields: [SCRIPT], hasOutputAs: false } as ReturnType<typeof asActionParamsSchema>,
  ],
  ['keeps hasOutputAs', { fields: [], hasOutputAs: true }, { fields: [], hasOutputAs: true }],
  ['reads no fields from an entry without any', {}, { fields: [] }],
  ['reads no fields from a non-list', { fields: 'nope' }, { fields: [] }],
  ['reads no fields from null', null, { fields: [] }],
  ['reads no fields from a string', 'nope', { fields: [] }],
])('%s', (_name, entry, expected) => {
  expect(asActionParamsSchema(entry)).toEqual(expected);
});

it('singlePart reads an empty value or a leading token as no text', () => {
  expect(singlePart([])).toBe('');
  expect(singlePart([{ token: { stepId: 'a', output: 'x' } }])).toBe('');
});
