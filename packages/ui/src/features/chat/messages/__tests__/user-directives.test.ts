import { expect, it } from 'vitest';
import type { Unstable_DirectiveSegment } from '@assistant-ui/react';
import { mainframeUserFormatter, mainframeUserInlineFormatter } from '../user-directives';

const token =
  (type: string) =>
  (label: string, id: string): Unstable_DirectiveSegment => ({ kind: 'mention', type, label, id });
const command = token('command');
const mention = token('mention');
const session = token('session');
const key = token('credential');

/** Segments, with plain text as a string. */
type Segments = (string | Unstable_DirectiveSegment)[];
function expectSegments(formatter: typeof mainframeUserFormatter, input: string, expected: Segments) {
  const segments = formatter.parse(input);
  expect(segments.map((segment) => (segment.kind === 'text' ? segment.text : segment))).toEqual(expected);
  // The composer overlay draws the segments over the textarea: their characters must be the input's.
  expect(segments.map((segment) => (segment.kind === 'text' ? segment.text : segment.label)).join('')).toBe(input);
}

it.each<[string, Segments]>([
  ['just plain text here', ['just plain text here']],
  ['', ['']],
  ['see @Layout.tsx here', ['see ', mention('@Layout.tsx', 'Layout.tsx'), ' here']],
  [
    '@src/ui/Button.tsx and @b.ts',
    [mention('@src/ui/Button.tsx', 'src/ui/Button.tsx'), ' and ', mention('@b.ts', 'b.ts')],
  ],
  ['fix @"src/my file.ts" now', ['fix ', mention('@"src/my file.ts"', 'src/my file.ts'), ' now']],
  ['/debug run this', [command('/debug', 'debug'), ' run this']],
  ['/plugin:skill do x', [command('/plugin:skill', 'plugin:skill'), ' do x']],
  ['/foo/bar.baz rest', [command('/foo/bar.baz', 'foo/bar.baz'), ' rest']],
  ['use /word here', ['use /word here']],
  ['look at @session[Foo] please', ['look at ', session('@session[Foo]', 'Foo'), ' please']],
  ['see @session now', ['see ', mention('@session', 'session'), ' now']],
  ['use @key:Postbox.', ['use ', key('@key:Postbox', 'Postbox'), '.']],
  ['@key:"Staging API" too', [key('@key:"Staging API"', 'Staging API'), ' too']],
  ['@session[]', [session('@session[]', '')]],
  ['email@session[x]', ['email@session[x]']],
  [
    '/review @a.ts with @session[Foo Bar]',
    [command('/review', 'review'), ' ', mention('@a.ts', 'a.ts'), ' with ', session('@session[Foo Bar]', 'Foo Bar')],
  ],
])('parses “%s”', (input, expected) => expectSegments(mainframeUserFormatter, input, expected));

it.each<[string, Segments]>([
  ['/review the diff', ['/review the diff']],
  ['@a.ts and @session[Foo]', [mention('@a.ts', 'a.ts'), ' and ', session('@session[Foo]', 'Foo')]],
])('parses “%s” inside a message, where no command can lead', (input, expected) =>
  expectSegments(mainframeUserInlineFormatter, input, expected),
);
