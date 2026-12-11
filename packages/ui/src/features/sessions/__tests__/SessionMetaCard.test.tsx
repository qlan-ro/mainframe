// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { SessionMetaCard } from '../SessionMetaCard';

type Props = Partial<Parameters<typeof SessionMetaCard>[0]>;

/** The lines a plain chat's card leaves out. */
const LINES = ['temporary', 'forked-from', 'delegated-by', 'started-by', 'fork-count'];
const linked = (title: string) => ({ kind: 'linked' as const, title });

it.each<[string, Props, Record<string, string>]>([
  ['a plain chat', {}, {}],
  ['a chat whose forks are gone', { forkCount: 0 }, {}],
  ['a parent', { forkCount: 2 }, { 'fork-count': 'Forked2x' }],
  [
    'a fork that has a fork',
    { parentState: linked('Root'), forkCount: 1 },
    { 'forked-from': 'Forked from"Root"', 'fork-count': 'Forked1x' },
  ],
  [
    'a delegated child',
    {
      parentState: linked('Release prep'),
      delegation: { taskId: 'task_1', role: 'review', status: 'waiting' },
    },
    { 'delegated-by': 'Delegated by"Release prep" · review · waiting' },
  ],
  ['a chat an agent started', { startedBy: '"Release prep"' }, { 'started-by': 'Started by"Release prep"' }],
  ['a temporary session', { temporary: true }, { temporary: 'TypeTemporary, deleted when closed' }],
])('says on the card of %s what its row leaves out', (_chat, props, lines) => {
  render(
    <SessionMetaCard
      title="My Chat"
      adapterId="codex"
      worktreeMissing={false}
      transcriptMissing={false}
      detectedPrs={[]}
      tags={[]}
      {...props}
    />,
  );
  const shown = LINES.flatMap((line) => {
    const text = screen.queryByTestId(`sessions-meta-card-${line}`)?.textContent;
    return text == null ? [] : [[line, text]];
  });
  expect(Object.fromEntries(shown)).toEqual(lines);
  expect(screen.getByTestId('sessions-meta-card-provider')).toHaveAttribute('data-provider-id', 'openai');
});
