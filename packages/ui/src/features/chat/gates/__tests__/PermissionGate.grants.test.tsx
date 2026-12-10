/** The permission gate lists, in full, everything "Always allow" saves, and sends exactly that (G2). */
import { expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { ControlUpdate } from '@qlan-ro/mainframe-types';
import { gate, offered, option, press, reply, rule, show } from './gate-fixture';

const CARGO = rule('cargo test *') as Extract<ControlUpdate, { type: 'addRules' }>;
const mode = (name: unknown) => ({ type: 'setMode', mode: name, destination: 'session' });

const items = (testId: string) =>
  within(screen.getByTestId(testId))
    .getAllByRole('listitem')
    .map((item) => item.textContent);
const listed = () => items('chat-permission-grants');
const omitted = () => items('chat-permission-omitted');
function saved() {
  press(option('allow-always'));
  return reply.mock.calls[0]![0].updatedPermissions;
}

it('lists each change and sends them all', () => {
  const rules = [{ toolName: 'Bash', ruleContent: 'rm *' }];
  const changes: [ControlUpdate, string[]][] = [
    [
      { ...CARGO, rules: [...CARGO.rules, { toolName: 'Re\u200Bad' }] },
      [
        'Allow Bash(cargo test *) in this project’s local settings',
        'Allow Re⟨U+200B⟩ad in this project’s local settings',
      ],
    ],
    [
      { type: 'addRules', rules, behavior: 'deny', destination: 'userSettings' },
      ['Deny Bash(rm *) in your settings, for every project'],
    ],
    [
      { type: 'addRules', rules, behavior: 'ask', destination: 'projectSettings' },
      ['Ask before Bash(rm *) in this project’s shared settings'],
    ],
    [
      { type: 'replaceRules', rules: [...rules, { toolName: 'Edit' }], behavior: 'deny', destination: 'session' },
      ['Replace every “deny” rule with Bash(rm *) for this session', 'and with Edit for this session'],
    ],
    [
      { type: 'replaceRules', rules: [], behavior: 'deny', destination: 'session' },
      ['Remove every “deny” rule for this session'],
    ],
    [
      { type: 'removeRules', rules, behavior: 'allow', destination: 'localSettings' },
      ['Remove the “allow” rule Bash(rm *) in this project’s local settings'],
    ],
    // The daemon keeps a suggested mode to the session, whatever destination it names.
    [
      { type: 'setMode', mode: 'acceptEdits', destination: 'userSettings' },
      ['Switch permissions to Auto-Edits for this session'],
    ],
    [
      { type: 'addDirectories', directories: ['/a', '/b\u202Ec'], destination: 'session' },
      ['Work in /a for this session', 'Work in /b⟨U+202E⟩c for this session'],
    ],
    [
      { type: 'removeDirectories', directories: ['/d\u200Be'], destination: 'cliArg' },
      ['Stop working in /d⟨U+200B⟩e for this session'],
    ],
  ];
  show(gate({}, { suggestions: changes.map(([change]) => change) }));

  expect(listed()).toEqual(changes.flatMap(([, lines]) => lines));
  expect(screen.queryByTestId('chat-permission-omitted')).toBeNull();
  expect(offered()).toEqual(['Allow once', 'Always allow12 changes', 'Reject']);
  expect(saved()).toEqual(changes.map(([change]) => change));
});

it('does not send a field it does not know', () => {
  const odd = { ...CARGO, everywhere: true, rules: [{ ...CARGO.rules[0], scope: '*' }] };
  show(gate({}, { suggestions: [odd] }));

  expect(saved()).toEqual([CARGO]);
});

const unread = (type: string) => `a change that could not be read (“${type}”)`;
it.each<[string, unknown, string]>([
  ['the CLI’s approve-all mode', mode('bypassPermissions'), 'switching permissions to Unattended'],
  ['our name for it', mode('yolo'), 'switching permissions to Unattended'],
  ['the mode where the agent decides', mode('auto'), 'switching permissions to Auto'],
  ['a mode it does not know', mode('dontAsk'), 'switching permissions to “dontAsk”'],
  ['a mode that is not text', mode(1), unread('setMode')],
  [
    'an unknown type',
    { type: 'x\u202Ey', destination: 'session' },
    'a kind of change this version does not know (“x⟨U+202E⟩y”)',
  ],
  [
    'a very long type',
    { type: 'a'.repeat(61), destination: 'session' },
    `a kind of change this version does not know (“${'a'.repeat(60)}…”)`,
  ],
  ['no type', { rules: [] }, 'a change that could not be read'],
  ['a null', null, 'a change that could not be read'],
  ['a string', 'allow all', 'a change that could not be read'],
  ['rules that are not a list', { ...CARGO, rules: 'Bash' }, unread('addRules')],
  ['a rule without a tool', { ...CARGO, rules: [{ ruleContent: 'ls' }] }, unread('addRules')],
  ['one bad rule among good ones', { ...CARGO, rules: [{ toolName: 'Bash' }, null] }, unread('addRules')],
  ['rule text that is not text', { ...CARGO, rules: [{ toolName: 'Bash', ruleContent: 7 }] }, unread('addRules')],
  ['an unknown behaviour', { ...CARGO, behavior: 'allowForever' }, unread('addRules')],
  ['an unknown destination', { ...CARGO, destination: 'enterprise' }, unread('addRules')],
  ['a destination off the prototype', { ...CARGO, destination: 'constructor' }, unread('addRules')],
  ['no rules at all', { ...CARGO, rules: [] }, unread('addRules')],
  [
    'directories that are not text',
    { type: 'addDirectories', directories: [{}], destination: 'session' },
    unread('addDirectories'),
  ],
])('leaves out %s, and says so', (_what, suggestion, line) => {
  show(gate({}, { suggestions: [suggestion, CARGO] }));

  expect(listed()).toEqual(['Allow Bash(cargo test *) in this project’s local settings']);
  expect(omitted()).toEqual([line]);
  expect(screen.getByTestId('chat-permission-omitted')).toHaveTextContent(/^Left out of Always allow/);
  expect(offered()).toEqual(['Allow once', 'Always allowBash(cargo test *)', 'Reject']);
  expect(saved()).toEqual([CARGO]);
});

it('does not offer an "Always allow" that would save nothing', () => {
  // Not a list either: whatever arrives is read as suggestions.
  show(gate({}, { suggestions: mode('bypassPermissions') }));

  expect(offered()).toEqual(['Allow once', 'Reject']);
  expect(screen.queryByTestId('chat-permission-grants')).toBeNull();
  expect(screen.getByTestId('chat-permission-omitted')).toHaveTextContent(/^Always allow is not offered/);
  expect(omitted()).toEqual(['switching permissions to Unattended']);
});

it.each([[[]], [undefined], [null]])('keeps an adapter’s own "always" when it suggests %o', (suggestions) => {
  const front = gate({});
  front.entry.request.suggestions = suggestions as never;
  show(front);

  expect(offered()).toEqual(['Allow once', 'Always allow', 'Reject']);
  expect(screen.queryByTestId('chat-permission-grants')).toBeNull();
  expect(screen.queryByTestId('chat-permission-omitted')).toBeNull();
});
