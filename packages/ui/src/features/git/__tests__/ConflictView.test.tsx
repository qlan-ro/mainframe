/** What replaces the branch menu while a merge or rebase is unfinished. */
import { act, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { BRANCHES, click, confirm, get, git, popover, query, raised } from './branch-popover-fixture';
// After the fixture, whose mocks it needs.
import { ConflictView } from '../ConflictView';

it('names both branches of a rebase that stopped, and the one a file was deleted in', async () => {
  const operationBranches = { from: 'fix/quota', into: 'main' };
  git.getGitStatus.mockResolvedValue([
    { path: 'a.ts', status: 'UU' },
    { path: 'b.ts', status: 'DU' },
    { path: 'c.ts', status: 'UD' },
  ]);
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, activeOperation: 'rebase', operationBranches });
  render(popover());
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent('Rebasing fix/quota onto main');
  expect(['a', 'b', 'c'].map((name) => get(`conflict-file-${name}.ts`).textContent)).toEqual([
    'a.ts',
    'b.tsdeleted in main',
    'c.tsdeleted in fix/quota',
  ]);
});

it.each([
  ['Merge / rebase conflicts', undefined, ['src/a.ts', 'src/b.ts']],
  ['Merge conflicts', 'merge', ['src/a.ts']],
  ['Rebase conflicts', 'rebase', ['src/a.ts']],
  ['Merge in progress', 'merge', []],
  ['Rebase in progress', 'rebase', []],
] as const)('swaps the menu for "%s", and closes it after an abort', async (header, activeOperation, files) => {
  const status = ['UU', 'AA'].map((code, index) => ({ path: files[index]!, status: code })).filter(({ path }) => path);
  git.getGitStatus.mockResolvedValueOnce([...status, { path: 'src/edited.ts', status: 'M' }]);
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
  const onOpenChange = vi.fn();
  render(popover({ onOpenChange }));
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent(header);
  expect(
    screen.queryAllByTestId(/^git-conflict-file-/).map((file) => file.querySelector('[title]')?.getAttribute('title')),
  ).toEqual(files);
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);

  expect(get('conflict-abort')).not.toHaveFocus();
  expect(get('conflict-abort')).toHaveTextContent(activeOperation ? `Abort ${activeOperation}` : 'Abort');

  confirm.mockResolvedValueOnce(false);
  click('conflict-abort');
  await act(async () => {});
  expect(confirm).toHaveBeenCalledTimes(1);
  expect(git.gitAbort).not.toHaveBeenCalled();
  expect(get('conflict-view')).toBeInTheDocument();

  click('conflict-abort');
  await waitFor(() => expect(query('conflict-view')).not.toBeInTheDocument());
  expect(git.gitAbort).toHaveBeenCalledExactlyOnceWith(1, 'project', 'chat');
  expect(raised).toEqual(['success: Aborted']);
});

it.each([
  ['git refuses to abort', new Error('index.lock exists'), 'error: index.lock exists', true],
  ['nothing was left to abort', { aborted: false }, 'info: No merge or rebase in progress', false],
])('does not claim an abort when %s', async (_name, reply, toast, stays) => {
  if (reply instanceof Error) git.gitAbort.mockRejectedValue(reply);
  else git.gitAbort.mockResolvedValue(reply);
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation: 'merge' });
  render(popover());
  await screen.findByTestId('git-conflict-view');
  click('conflict-abort');
  await waitFor(() => expect(raised).toEqual([toast]));
  await waitFor(() => expect(Boolean(query('conflict-view'))).toBe(stays));
});

it.each([
  [undefined, 'Resolve the conflicts in these files:', 'then stage the files'],
  ['merge', 'Resolve the merge conflicts in these files:', 'then complete the merge'],
  ['rebase', 'Resolve the rebase conflicts in these files:', 'then continue the rebase'],
] as const)(
  'hands the files of a %s conflict to the agent’s composer, and closes',
  async (activeOperation, asks, ends) => {
    git.getGitStatus.mockResolvedValueOnce([
      { path: 'src/a.ts', status: 'UU' },
      { path: 'src/edited.ts', status: 'M' },
      { path: 'src/b.ts', status: 'AA' },
    ]);
    git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
    const agentComposer = { put: vi.fn(), focus: vi.fn() };
    render(popover({ agentComposer }));
    await screen.findByTestId('git-conflict-view');
    const buttons = within(get('conflict-view')).getAllByRole('button');
    expect(
      buttons
        .filter((button) => !button.dataset.testid?.startsWith('git-conflict-file-'))
        .map((button) => [button.textContent, button.dataset.variant]),
    ).toEqual([
      [activeOperation ? `Abort ${activeOperation}` : 'Abort', 'outline'],
      ['Ask agent to resolve', 'default'],
    ]);

    click('conflict-ask-agent');
    await waitFor(() => expect(query('conflict-view')).not.toBeInTheDocument());
    const [message] = agentComposer.put.mock.calls[0]!;
    expect(message).toContain(`${asks}\n\n- \`src/a.ts\`\n- \`src/b.ts\`\n\n`);
    expect(message).toContain(ends);
    await waitFor(() => expect(agentComposer.focus).toHaveBeenCalledTimes(1));
    expect(git.gitAbort).not.toHaveBeenCalled();
  },
);

it.each([
  ['merge', 'Finish it in Review'],
  ['rebase', 'Continue it in Review'],
] as const)('points at Review to end a %s with no conflicts left', async (activeOperation, way) => {
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
  render(popover());
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent(way);
});

it.each([
  ['merge', 'mark them with git add and commit.'],
  ['rebase', 'mark them with git add and continue the rebase.'],
] as const)('says how to end a %s when no open session works in the folder', async (activeOperation, way) => {
  git.getGitStatus.mockResolvedValueOnce([{ path: 'src/a.ts', status: 'UU' }]);
  git.getGitBranches.mockResolvedValueOnce({ ...BRANCHES, activeOperation });
  render(popover());
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent('No session is open in this folder.');
  expect(get('conflict-view')).toHaveTextContent(way);
  expect(query('conflict-ask-agent')).not.toBeInTheDocument();
  expect(get('conflict-abort')).toBeEnabled();
});

it('refuses a second abort while one is running', () => {
  render(<ConflictView conflictFiles={[]} activeOperation="merge" onAbort={vi.fn()} aborting />);
  click('conflict-abort');
  expect(confirm).not.toHaveBeenCalled();
  expect(get('conflict-abort')).toHaveTextContent('Aborting…');
});
