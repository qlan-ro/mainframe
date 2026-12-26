/** What the permission card shows of a request, and what each of its answers sends. */
import { expect, it, onTestFinished } from 'vitest';
import { screen } from '@testing-library/react';
import type { PermissionOptionKind } from '@qlan-ro/mainframe-types';
import { asker, click, gate, offered, option, OPTIONS, press, reply, rule, show, slot } from './gate-fixture';

const textOf = (testId: string) => screen.getByTestId(testId).textContent;

it('shows what a request of the session itself asks to run, with its details closed', () => {
  show(gate({ command: 'ls -la' }));

  expect(textOf('gate-head-eyebrow')).toBe('Permission required');
  expect(textOf('gate-head-title')).toBe('Run a command');
  expect(screen.getByText('Bash')).toBeInTheDocument();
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

it('says what a Codex edit does to each file, and keeps the diffs in its details', () => {
  const change = (path: string, kind: object) => ({ path, kind, diff: '@@ -1 +1 @@\n-old\n+new\n' });
  const input = {
    changes: [
      change('/repo/a.ts', { type: 'update', move_path: null }),
      change('/repo/b.ts', { type: 'add' }),
      change('/repo/c.ts', { type: 'delete' }),
      change('/repo/d.ts', { type: 'update', move_path: '/repo/e.ts' }),
    ],
  };
  show(gate(input, { toolName: 'file_change' }));
  const row = 'Edit: /repo/a.ts, Create: /repo/b.ts, Delete: /repo/c.ts, Move: /repo/d.ts → /repo/e.ts';
  expect(screen.getByText(row)).toBeInTheDocument();
  expect(textOf('chat-permission-preview')).toContain('/repo/a.ts\n@@ -1 +1 @@\n-old\n+new');

  click('chat-permission-details-toggle');

  expect(JSON.parse(textOf('chat-permission-details-pre')!)).toEqual(input);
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
  const line = '\u05E4\u05E8⟨U+202E⟩⟨U+000A⟩x  y';
  const block = '\u05E4\u05E8⟨U+202E⟩\nx  y';
  show(
    gate(
      { command: words },
      { toolName: words, suggestions: [rule(words), { type: words }], from: asker(words, words) },
    ),
    1,
  );
  click('chat-permission-details-toggle');

  const shown = (selector: string) => [...slot().querySelectorAll(selector)].map((element) => element.textContent);
  const wrapped = [
    block,
    `{\n  "command": "\u05E4\u05E8⟨U+202E⟩\\nx  y"\n}`,
    `Bash(${line})`,
    `a kind of change this version does not know (“${line}”)`,
  ];
  expect(shown('.stored-order[dir=ltr]')).toEqual([
    `Permission required · ${line} · 1 more waiting`,
    line,
    line,
    ...wrapped,
    `Bash(${line})`,
  ]);
  expect(shown('.whitespace-pre-wrap')).toEqual(wrapped);
  expect(shown('.whitespace-pre')).toEqual([`Bash(${line})`]);
  expect(textOf('chat-permission-command-lines')).toBe('2 lines');
});

it('names the file a sub-agent wants to change without opening Details, and marks the agent’s own reason', () => {
  const input = { file_path: '/repo/a.ts', old_string: 'x', new_string: 'y', description: 'Fix the typo' };
  show(gate(input, { toolName: 'Edit', from: asker('reviewer', 'Review the diff') }));
  expect(screen.getByTestId('chat-permission-gate')).toHaveTextContent('Edit: /repo/a.ts');
  expect(screen.getByTestId('chat-permission-note')).toHaveTextContent('Agent’s note: Fix the typo');
});
