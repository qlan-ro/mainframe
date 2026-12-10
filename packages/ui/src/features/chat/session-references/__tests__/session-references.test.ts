/** Session references: the label a title gets, its spelling in the draft and on the wire, and the reference lines. */
import { describe, expect, it } from 'vitest';
import { stripReferenceLines } from '@qlan-ro/mainframe-client-core/transcript/markers/message-markers';
import { disambiguateLabels, labelSlug, sanitizeReferenceLabel } from '../reference-label';
import { prependSessionReferences } from '../reference-line';
import { expandSessionMentions, findSessionMentions } from '../session-mention';

describe('the label', () => {
  it.each([
    [`Wow, "cool"; nice! really? (yes) - ok 123`, `Wow, "cool"; nice! really? (yes) - ok 123`],
    ['Why does `useEffect` fire twice', 'Why does useEffect fire twice'],
    ['Fix *foo* handling', 'Fix foo handling'],
    ['Fix _foo_ [bar] <baz> ~~qux~~', 'Fix foo bar baz qux'],
    ['See www.example.com now', 'See www example com now'],
    ['Ping name@example.com', 'Ping name example com'],
    ['A | B # C \\ D & E', 'A B C D E'],
    ['Truncated title…', 'Truncated title…'],
    ['  a \n\t b  ', 'a b'],
    [undefined, 'Untitled session'],
    ['', 'Untitled session'],
    ['***', 'Untitled session'],
    ['🎉🎉', 'Untitled session'],
  ])('of %j is %j', (title, label) => expect(sanitizeReferenceLabel(title)).toBe(label));

  it('is numbered from the second use on, in list order, without touching the list', () => {
    const entries = ['Foo', 'Foo', 'Bar', 'Foo'].map((label, i) => Object.freeze({ chatId: `c${i + 1}`, label }));
    expect([...disambiguateLabels(Object.freeze(entries))]).toEqual([
      ['c1', 'Foo'],
      ['c2', 'Foo (2)'],
      ['c3', 'Bar'],
      ['c4', 'Foo (3)'],
    ]);
  });

  it.each([
    ['Foo Bar (2)', 'foo-bar-2'],
    ['  a!!b  ', 'a-b'],
    ['Untitled session', 'untitled-session'],
  ])('%j has the slug %j', (label, slug) => expect(labelSlug(label)).toBe(slug));
});

it.each<[string, string[], [number, number, string][], string]>([
  ['@Model Identity now', ['Model Identity'], [[0, 15, 'Model Identity']], '@session[Model Identity] now'],
  ['see @src/app.ts and @Nope', ['Foo'], [], 'see @src/app.ts and @Nope'],
  ['me@Foo', ['Foo'], [], 'me@Foo'],
  ['@Foobar', ['Foo'], [], '@Foobar'],
  ['@Foo, then', ['Foo'], [[0, 4, 'Foo']], '@session[Foo], then'],
  ['/review @Foo (2) here', ['Foo', 'Foo (2)'], [[8, 16, 'Foo (2)']], '/review @session[Foo (2)] here'],
  [
    '@Foo and @Bar and @Foo',
    ['Foo', 'Bar'],
    [
      [0, 4, 'Foo'],
      [9, 13, 'Bar'],
      [18, 22, 'Foo'],
    ],
    '@session[Foo] and @session[Bar] and @session[Foo]',
  ],
  ['@Foo', [], [], '@Foo'],
  ['see @session[Foo]', ['Foo'], [], 'see @session[Foo]'],
])('the draft %j with the labels %j goes out as its wire spelling', (draft, labels, mentions, wire) => {
  expect(findSessionMentions(draft, labels).map(({ start, end, label }) => [start, end, label])).toEqual(mentions);
  expect(expandSessionMentions(draft, labels)).toBe(wire);
});

const FOO = 'Referenced session @session[Foo]: /tmp/foo.jsonl';
const ODD = 'Nice, "quote"; ok! really? (2) - done';
it.each([
  ['one reference', 'look at @session[Foo] please', `${FOO}\n\nlook at @session[Foo] please`],
  ['a repeated one, once', '@session[Foo] and @session[Foo]', `${FOO}\n\n@session[Foo] and @session[Foo]`],
  [
    'several, in the order they appear',
    `@session[${ODD}] vs @session[Foo]`,
    `Referenced session @session[${ODD}]: /tmp/odd name.jsonl\n${FOO}\n\n@session[${ODD}] vs @session[Foo]`,
  ],
  ['one with no recorded path', 'typed @session[Nope]', 'typed @session[Nope]'],
  ['one glued to a word', 'email@session[Foo]', 'email@session[Foo]'],
  ['one under a quote', '> quoted\n\nrest @session[Foo]', `${FOO}\n\n> quoted\n\nrest @session[Foo]`],
  ['a slash command, kept on line 1 (D1)', '/review @session[Foo]', `/review @session[Foo]\n\n${FOO}`],
  [
    'a slash command with more lines (D1)',
    '/review @session[Foo]\nand this',
    `/review @session[Foo]\n\n${FOO}\nand this`,
  ],
])('adds the reference lines of %s, and stripping them restores the body', (_case, body, sent) => {
  const paths = new Map([
    ['Foo', '/tmp/foo.jsonl'],
    [ODD, '/tmp/odd name.jsonl'],
  ]);
  expect(prependSessionReferences(body, paths)).toBe(sent);
  expect(stripReferenceLines(sent)).toBe(body);
});
