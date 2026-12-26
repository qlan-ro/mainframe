import { screen } from '@testing-library/react';
import { it, expect } from 'vitest';
import { BRANCHES, click, git, openFlyout, raised, renderPopover } from './branch-popover-fixture';

it('shows a rebase that stopped without a conflict as in progress, though its request failed', async () => {
  git.gitRebase.mockRejectedValue(new Error('The rebase stopped.'));
  await renderPopover();
  git.getGitBranches.mockResolvedValue({ ...BRANCHES, activeOperation: 'rebase' });
  openFlyout('feat/login');
  click('submenu-rebase');
  expect(await screen.findByTestId('git-conflict-view')).toHaveTextContent('Rebase in progress');
  expect(raised).toEqual(['error: Couldn’t rebase onto feat/login']);
});
