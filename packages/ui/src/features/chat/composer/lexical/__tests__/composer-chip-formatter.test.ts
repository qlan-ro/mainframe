import { expect, it } from 'vitest';
import { createComposerChipFormatter } from '../composer-chip-formatter';

const command = (name: string) => ({ kind: 'mention', type: 'command', label: `/${name}`, id: name });
const mention = (id: string, label = `@${id}`) => ({ kind: 'mention', type: 'mention', label, id });
const SESSION = { kind: 'mention', type: 'session', label: '@Fix login bug', id: 'Fix login bug' };
const text = (value: string) => ({ kind: 'text', text: value });

it.each([
  [
    '/review look at @src/app.ts and @"my dir/a b.ts"',
    [
      command('review'),
      text(' look at '),
      mention('src/app.ts'),
      text(' and '),
      mention('my dir/a b.ts', '@"my dir/a b.ts"'),
    ],
  ],
  [
    '  /review @a.ts\nsee @b.ts',
    [text('  '), command('review'), text(' '), mention('a.ts'), text('\nsee '), mention('b.ts')],
  ],
  // A recorded session label keeps its spaces, and nothing after it opens a command.
  ['see @Fix login bug now', [text('see '), SESSION, text(' now')]],
  ['@Fix login bug /review', [SESSION, text(' /review')]],
  ['mail@x.com and @y.ts', [text('mail@x.com and '), mention('y.ts')]],
  ['plain words', [text('plain words')]],
])('reads %j by the message grammar, and back to the same text', (message, segments) => {
  const formatter = createComposerChipFormatter(['Fix login bug']);
  const parsed = formatter.parse(message);
  expect(parsed).toEqual(segments);
  expect(parsed.map((part) => (part.kind === 'text' ? part.text : formatter.serialize(part))).join('')).toBe(message);
});
