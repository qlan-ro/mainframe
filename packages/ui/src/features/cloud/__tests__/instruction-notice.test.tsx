/** What the project page says about instructions the person hasn't read. */
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import type { CloudKnowledge } from '@qlan-ro/mainframe-client-core/api/cloud-knowledge';
import { createMockCloudApi, jamesMember, oliviaMember, ownerProject } from '../../cloud-team/__tests__/fixtures';
import type { Account } from '../account';
import { InstructionNotice } from '../InstructionNotice';

const history = [
  { revision: 2, instructions: 'Use titles and dates' },
  { revision: 1, instructions: 'Use titles' },
];
const account: Account = {
  api: createMockCloudApi({ members: async () => [jamesMember, oliviaMember] }),
  profile: oliviaMember,
  signal: new AbortController().signal,
  transport: async () => ({ status: 200, body: { data: history } }),
};
const mine = { ...ownerProject, role: 'member' as const, membershipId: oliviaMember.membershipId };

function show(revision: number, authorId: string = jamesMember.membershipId) {
  cleanup();
  const { instructions } = history.find((h) => h.revision === revision)!;
  const value = { revision, instructions, authorId, entries: [] } as unknown as CloudKnowledge;
  render(<InstructionNotice access={{ account, project: mine, value }} />);
}
const notice = () => screen.queryByTestId('instruction-notice');

afterEach(() => localStorage.clear());

it('offers the instructions a person meets for the first time, then each later edit by name', async () => {
  const user = userEvent.setup();
  show(1);
  expect(notice()).toHaveTextContent('This project has instructions for its bots. Read them');
  await user.click(screen.getByRole('button', { name: 'Read them' }));
  expect(screen.getByRole('dialog')).toHaveTextContent('Use titles');
  await user.keyboard('{Escape}');
  expect(notice()).toBeNull();
  show(2);
  expect(await screen.findByText(/^James updated the project instructions/)).toBeVisible();
  await user.click(screen.getByRole('button', { name: 'View changes' }));
  expect(await screen.findByText('Use titles and dates')).toBeVisible();
  expect(screen.getByText('Use titles')).toBeVisible();
});

it('stays away once dismissed, until the next edit', async () => {
  show(1);
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(notice()).toBeNull();
  show(1);
  expect(notice()).toBeNull();
  show(2);
  expect(notice()).toBeVisible();
});

it('says nothing to the person who wrote them, also about the version someone else edits next', () => {
  show(1, mine.membershipId);
  expect(notice()).toBeNull();
  show(2);
  expect(notice()).toHaveTextContent('updated the project instructions');
});

it('is still shown and dismissed when the storage is full', async () => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new DOMException('The quota has been exceeded.', 'QuotaExceededError');
  });
  onTestFinished(() => void vi.restoreAllMocks());
  show(1);
  await userEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(notice()).toBeNull();
});
