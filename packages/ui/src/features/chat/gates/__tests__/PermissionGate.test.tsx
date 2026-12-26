/** What the permission card shows of a request, and what each of its answers sends. */
import { expect, it, onTestFinished } from 'vitest';
import { screen, within } from '@testing-library/react';
import type { PermissionOptionKind } from '@qlan-ro/mainframe-types';
import { useActiveBasesStore } from '@/store/active-bases-store';
import { asker, click, gate, offered, option, OPTIONS, press, reply, rule, show, slot } from './gate-fixture';

const textOf = (testId: string) => screen.getByTestId(testId).textContent;

it('shows what a request of the session itself asks to run, with its details closed', () => {
  show(gate({ command: 'ls -la' }));

  expect(textOf('gate-head-eyebrow')).toBe('Permission required');
  expect(textOf('gate-head-title')).toBe('Run a command');
  expect(textOf('chat-permission-command')).toBe('ls -la');
  expect(screen.queryByTestId('chat-permission-command-lines')).toBeNull();
  expect(screen.queryByTestId('chat-permission-details-pre')).toBeNull();
});

it.each([
  ['in the order the request gives', 'comfortable', [OPTIONS[2]!, OPTIONS[0]!], ['Reject', 'Allow once']],
  ['and no others', 'comfortable', [], []],
  ['with the lasting one last on a touch screen', 'touch', OPTIONS, ['Allow once', 'Reject', 'Always allow']],
])('offers the answers %s', (_how, density, options, names) => {
  document.documentElement.dataset.transcriptDensity = density;
  onTestFinished(() => void delete document.documentElement.dataset.transcriptDensity);
  show(gate({}, { options }));

  expect(offered()).toEqual(names);
});

const ALLOW = { behavior: 'allow', updatedInput: { command: 'ls' } };
it.each([
  ['allow_once', 'default', ALLOW],
  ['allow_always', 'outline', { ...ALLOW, updatedPermissions: [rule('git:*')] }],
  ['reject_once', 'destructive', { behavior: 'deny' }],
  ['reject_always', 'destructive', { behavior: 'deny' }],
  ['a_kind_from_the_future', 'secondary', { behavior: 'deny' }],
])('the kind %s alone decides what the answer does and how it looks', (kind, variant, answer) => {
  const misnamed = { optionId: 'allow-always', name: 'Reject', kind: kind as PermissionOptionKind };
  show(gate({ command: 'ls' }, { options: [misnamed], suggestions: [rule('git:*')] }));
  expect(option('allow-always')).toHaveAttribute('data-variant', variant);

  press(option('allow-always'));

  expect(reply.mock.calls).toStrictEqual([
    [{ requestId: 'r1', toolUseId: 'tu-r1', toolName: 'Bash', ...answer }, 'allow-always'],
  ]);
});

it('names what an Artifact call publishes, and keeps the CLI’s bookkeeping out of its details', () => {
  const shown = { type_url: 'https://claude.ai/artifact/V1LAdjrXoKC7jVLpHnV1D2', title: 'Coffee Pricing' };
  show(
    gate(
      { ...shown, __artifactPublishTarget: shown.type_url, __artifactRoomJoinDisclosed: false },
      { toolName: 'Artifact' },
    ),
  );
  expect(screen.getByText('Create artifact: Coffee Pricing')).toBeInTheDocument();
  expect(screen.queryByTestId('chat-permission-command')).toBeNull();

  click('chat-permission-details-toggle');

  expect(JSON.parse(textOf('chat-permission-details-pre')!)).toEqual(shown);
});

/** The drawn lines of the nth diff, each as its number, its mark and its text. */
const diffRows = (index = 0) =>
  [...screen.getAllByTestId('chat-permission-diff')[index]!.querySelectorAll<HTMLElement>('[data-diff]')].map(
    (line) => `${line.style.counterSet.replace('line ', '')} ${line.textContent}`,
  );
const update = { type: 'update', move_path: null };

it.each([
  [
    'Claude',
    'Edit',
    { file_path: '/work/atlas/src/quota.ts', old_string: 'one\ntwo\nthree', new_string: 'one\n2\n2b\nthree' },
    ['1 one', '2 Removed: two', '2 Added: 2', '3 Added: 2b', '4 three'],
  ],
  [
    'Codex',
    'file_change',
    {
      changes: [
        {
          path: '/work/atlas/src/quota.ts',
          kind: update,
          diff: '@@ -7,3 +7,4 @@ fn reset() {\n one\n-two\n+2\n+2b\n three\n',
        },
      ],
    },
    ['7 one', '8 Removed: two', '8 Added: 2', '9 Added: 2b', '10 three'],
  ],
])('names the file %s wants to edit and draws the change as the chat does', (_agent, toolName, input, rows) => {
  useActiveBasesStore.setState({ bases: { projectPath: '/work/atlas' } });
  onTestFinished(() => useActiveBasesStore.setState({ bases: {} }));
  show(gate(input, { toolName, from: asker('test-writer', 'Add a reset test') }));

  expect(textOf('gate-head-eyebrow')).toBe('Permission required · test-writer · Add a reset test');
  expect(screen.getByTestId('gate-head-title')).toHaveTextContent(/^Edit src\/quota.ts \+2 −1$/);
  expect(diffRows()).toEqual(rows);
});

it('counts the files of a Codex edit and says what happens to each', () => {
  const change = (path: string, kind: object, diff: string) => ({ path, kind, diff });
  const patch = '@@ -1 +1 @@\n-old\n+new\n';
  const input = {
    changes: [
      change('/repo/a.ts', update, patch),
      change('/repo/b.ts', { type: 'add' }, 'first\nsecond\n'),
      change('/repo/c.ts', { type: 'delete' }, 'gone\n'),
      change('/repo/d.ts', { type: 'update', move_path: '/repo/e.ts' }, `${patch}\n\nMoved to: /repo/e.ts`),
      change('/repo/f.ts', update, 'a change in no known form'),
    ],
  };
  show(gate(input, { toolName: 'file_change' }));

  expect(textOf('gate-head-title')).toBe('Change 5 files');
  expect(
    within(screen.getByTestId('chat-permission-edits'))
      .getAllByRole('heading')
      .map((h) => h.textContent),
  ).toEqual([
    'Edit /repo/a.ts +1 −1',
    'Create /repo/b.ts +2 −0',
    'Delete /repo/c.ts +0 −1',
    'Move /repo/d.ts → /repo/e.ts +1 −1',
    'Edit /repo/f.ts',
  ]);
  expect(diffRows(1)).toEqual(['1 Added: first', '2 Added: second']);
  expect(screen.getByText('a change in no known form')).toBeVisible();
});

const PATCH = { path: '/repo/a.ts', kind: update, diff: '@@ -1 +1 @@\n-old\n+new\n' };
it.each<[string, string, Record<string, unknown>, boolean]>([
  ['a command with its note', 'Bash', { command: 'ls', description: 'List the files' }, false],
  ['a command with a limit', 'Bash', { command: 'ls', timeout: 9 }, true],
  ['a command that runs unsandboxed', 'Bash', { command: 'ls', dangerouslyDisableSandbox: true }, true],
  ['a command in no form it can show', 'Bash', { command: ['ls'] }, true],
  ['a whole edit', 'Edit', { file_path: '/repo/a.ts', old_string: 'a', new_string: 'b' }, false],
  ['an edit it can’t draw', 'Edit', { file_path: '/repo/a.ts', edits: [] }, true],
  ['a file to read', 'Read', { file_path: '/repo/a.ts' }, false],
  ['an address', 'WebFetch', { url: 'https://example.com' }, true],
  ['Codex changes', 'file_change', { changes: [PATCH] }, false],
  ['Codex changes with a field of their own', 'file_change', { changes: [{ ...PATCH, mode: '755' }] }, true],
])('offers Details only for what the card leaves out: %s', (_case, toolName, input, offered) => {
  show(gate(input, { toolName }));
  expect(screen.queryAllByTestId('chat-permission-details-toggle')).toHaveLength(offered ? 1 : 0);
});

it('names no file when Codex announced none', () => {
  show(gate({ reason: 'Fix the reset' }, { toolName: 'file_change' }));

  expect(textOf('gate-head-title')).toBe('Edit files');
  expect(screen.getByText('The agent didn’t say which files.')).toBeVisible();
});

it.each([
  [true, 'Changes every match in this file.', undefined],
  [false, undefined, '+1 −1'],
])('says when an edit changes more than the lines it shows: %s', (replace_all, note, stats) => {
  const input = { file_path: '/repo/a.ts', old_string: 'one', new_string: 'two', replace_all };
  show(gate(input, { toolName: 'Edit' }));
  expect(screen.queryByText('Changes every match in this file.')?.textContent).toBe(note);
  expect(screen.queryByTestId('chat-permission-stats')?.textContent).toBe(stats);
});

it('spells out what an edit would hide in its lines', () => {
  show(gate({ file_path: '/repo/a.ts', old_string: '', new_string: 'a\u202Eb' }, { toolName: 'Edit' }));
  expect(diffRows()).toEqual(['1 Added: a⟨U+202E⟩b']);
});

it.each([
  ['file_change', { grantRoot: '/work/shared' }, true],
  ['file_change', { grantRoot: null }, false],
  ['Bash', { grantRoot: '/work/shared' }, false],
])('says when a Codex edit asks for a whole folder: %s %j', (toolName, input, said) => {
  show(gate(input, { toolName }));
  const line = screen.queryByTestId('chat-permission-folder')?.textContent;
  expect(line).toBe(
    said ? 'Accepting may also let the agent write anywhere in /work/shared for this session.' : undefined,
  );
});

it('hides, folds and reorders nothing in the words of a request', () => {
  // Right-to-left letters, a right-to-left override, a line break and two spaces.
  const words = '\u05E4\u05E8\u202E\nx  y';
  const line = '\u05E4\u05E8⟨U+202E⟩⟨U+000A⟩x⟨space⟩⟨space⟩y';
  const block = '\u05E4\u05E8⟨U+202E⟩\nx  y';
  show(
    gate(
      { command: words, timeout: 9 },
      { toolName: words, suggestions: [rule(words), { type: words }], from: asker(words, words) },
    ),
    1,
  );
  click('chat-permission-details-toggle');

  const shown = (selector: string) => [...slot().querySelectorAll(selector)].map((element) => element.textContent);
  const wrapped = [
    block,
    `{\n  "command": "\u05E4\u05E8⟨U+202E⟩\\nx  y",\n  "timeout": 9\n}`,
    `Bash(${line})`,
    `a kind of change this version does not know (“${line}”)`,
  ];
  expect(shown('.stored-order[dir=ltr]')).toEqual([
    `Permission required · ${line} · 1 more waiting`,
    'Run a command 2 lines',
    line,
    ...wrapped,
    `Bash(${line})`,
  ]);
  expect(shown('.whitespace-pre-wrap')).toEqual(wrapped);
  expect(shown('.whitespace-pre')).toEqual([`Bash(${line})`]);
  expect(textOf('chat-permission-command-lines')).toBe('2 lines');
});

it('marks the agent’s own reason', () => {
  show(gate({ command: 'pnpm test', description: 'Run the quota tests' }));
  expect(textOf('chat-permission-note')).toBe('The agent’s note: Run the quota tests');
});
