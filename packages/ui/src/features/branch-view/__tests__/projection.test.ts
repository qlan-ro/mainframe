import { it, expect } from 'vitest';
import { visibleRows } from '../projection';

it('excludes system instructions, private tool inputs and reasoning from a shared answer', () => {
  const rows = visibleRows(
    [
      { role: 'system', content: 'hidden rules' },
      { role: 'user', content: 'Review this' },
      {
        role: 'assistant',
        content: [
          { type: 'reasoning', text: 'private thought' },
          {
            type: 'tool-call',
            toolName: 'Read',
            toolCallId: 'private-id',
            args: { path: 'hidden.txt' },
            result: 'public result',
          },
          { type: 'text', text: 'Ready' },
        ],
      },
      { role: 'user', content: 'Next question' },
      { role: 'assistant', content: 'first words' },
    ],
    true,
  );
  expect(rows).toEqual([
    { role: 'user', text: 'Review this', id: '0', complete: true },
    { role: 'tool', text: 'Read\npublic result', id: '1', complete: true },
    { role: 'assistant', text: 'Ready', id: '2', complete: true },
    { role: 'user', text: 'Next question', id: '3', complete: false },
    { role: 'assistant', text: 'first words', id: '4', complete: false },
  ]);
});
