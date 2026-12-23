/** What happens to the instructions and notes a project already has when its owner first shares it. */
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { InviteDialog } from '../InviteDialog';
import { createMockCloudApi, ownerProject } from './fixtures';

function open(setup: { instructions?: string; notes?: number; share?: () => Promise<void> } = {}) {
  const steps: string[] = [];
  const share = vi.fn(setup.share ?? (async () => undefined));
  const api = createMockCloudApi({
    promote: vi.fn(async () => (steps.push('promote'), ownerProject)),
    invite: vi.fn(async () => {
      steps.push('invite');
      return { id: 'i', link: 'https://example.test/i', expiresAt: '2026-12-30T12:00:00Z' } as never;
    }),
  });
  const shared = async (...args: unknown[]) => {
    steps.push('share');
    return (share as (...a: unknown[]) => Promise<void>)(...args);
  };
  render(
    <InviteDialog
      open
      onOpenChange={vi.fn()}
      api={api}
      local={{ id: 'local', name: 'Northwind' }}
      project={null}
      setup={{ instructions: 'Write in British English.', notes: 0, ...setup, share: shared }}
      onPromoted={vi.fn()}
      onCreated={vi.fn()}
    />,
  );
  return { user: userEvent.setup(), share, steps };
}
const create = () => screen.getByTestId('cloud-team-invite-create');

it('shows the instructions everyone will follow, and shares them before anyone can join', async () => {
  const { user, share, steps } = open({ notes: 2 });
  expect(screen.getByTestId('cloud-team-setup')).toHaveTextContent('Write in British English.');
  expect(screen.getByTestId('cloud-team-share-instructions')).toBeChecked();
  expect(screen.getByTestId('cloud-team-setup')).toHaveTextContent('Every member can read them');
  expect(screen.getByTestId('cloud-team-private-notes')).toHaveTextContent(
    'Your 2 notes in Project knowledge stay private.',
  );
  await user.click(create());
  expect(await screen.findByTestId('cloud-team-invite-link')).toBeVisible();
  expect(share).toHaveBeenCalledWith(ownerProject, 'Write in British English.');
  expect(steps).toEqual(['promote', 'share', 'invite']);
});

it('leaves them out when the owner says so', async () => {
  const { user, steps } = open();
  await user.click(screen.getByTestId('cloud-team-share-instructions'));
  expect(screen.getByTestId('cloud-team-setup')).toHaveTextContent('They stay private, and bots stop following them.');
  await user.click(create());
  await screen.findByTestId('cloud-team-invite-link');
  expect(steps).toEqual(['promote', 'invite']);
});

it('makes no link until they are shared, and tries that again', async () => {
  let down = true;
  const { user, steps } = open({
    share: async () => {
      if (down) throw new Error('offline');
    },
  });
  await user.click(create());
  expect(await screen.findByTestId('cloud-team-invite-error')).toBeVisible();
  expect(steps).toEqual(['promote', 'share']);
  down = false;
  await user.click(create());
  await waitFor(() => expect(steps).toEqual(['promote', 'share', 'share', 'invite']));
});

it('keeps instructions private that are too long to share, and says so', async () => {
  const { user, steps } = open({ instructions: 'a'.repeat(8001) });
  expect(screen.getByTestId('cloud-team-share-instructions')).toBeDisabled();
  expect(screen.getByTestId('cloud-team-setup')).toHaveTextContent('They are too long to share');
  await user.click(create());
  await screen.findByTestId('cloud-team-invite-link');
  expect(steps).toEqual(['promote', 'invite']);
});
