import { expect, it } from 'vitest';
import { detectTrigger } from '../detect';

/** `|` marks the cursor; the trigger is `@` unless the last column says otherwise. */
const CASES: [string, string, { query: string; offset: number } | null, string?][] = [
  ['after whitespace', 'hello @src|', { query: 'src', offset: 6 }],
  ['after a newline', 'hello\n@src|', { query: 'src', offset: 6 }],
  ['in the middle of a word', 'foo@bar|', null],
  ['open-quoted, across spaces', 'see @"My Drive/sp|', { query: '"My Drive/sp', offset: 4 }],
  ['after a closing quote', 'see @"my notes.md" and|', null],
  ['quoted in the middle of a word', 'foo@"bar baz|', null],
  ['with the cursor before it', 'hi| @src', null],
  ['absent', 'plain text|', null],
  ['behind whitespace', '@src more|', null],
  ['word-initial behind a mid-word one', '@a@b|', { query: 'a@b', offset: 0 }],
  ['the nearest of several', '@one @two|', { query: 'two', offset: 5 }],
  ['with slashes (directory drill-down)', '@src/lib/|', { query: 'src/lib/', offset: 0 }],
  ['with text after the cursor', '@src| trailing', { query: 'src', offset: 0 }],
  ['"/" inside an "@" token', '@x/foo|', null, '/'],
];

it('detects the word-initial trigger whose token ends at the cursor', () => {
  const detected = CASES.map(([name, marked, , char = '@']) => [
    name,
    detectTrigger(marked.replace('|', ''), char, marked.indexOf('|')),
  ]);
  expect(detected).toEqual(CASES.map(([name, , expected]) => [name, expected]));
});
