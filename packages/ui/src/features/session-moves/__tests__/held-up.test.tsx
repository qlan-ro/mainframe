/** What the recipient of an accepted chat reads while its sender's worker can't send it. Only the network is fake. */
import { act, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { HandoffReadiness } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { fakeCloud } from './fake-cloud';
import { offerOf } from './hand-off-fixtures';
import { show, signIn } from './hand-off-harness';

const fake = vi.hoisted(() => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));
vi.mock('@/lib/toast', () => ({ mfToast: fake.toast }));
vi.mock('../../daemon/active-daemon-context', () => ({ useDaemonSwitch: () => vi.fn() }));
vi.mock('../../project-workers/use-workspaces', () => ({ useGranted: () => undefined }));
vi.mock('../../daemon/use-daemon-registry', () => ({
  useRemoteDaemons: () => [],
  remoteDaemonsLoaded: () => true,
  peekRemoteDaemons: () => [],
  daemonTarget: async () => undefined,
}));

const { TakeOverDialog } = await import('../TakeOverDialog');
const { OfferSync } = await import('../OfferSync');
const inbound = (status: 'pending' | 'accepted' | 'withdrawn') =>
  offerOf({ ownerId: 'm-olivia', recipientId: 'm-ana', status, decidedAt: 'then' });

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it.each<[HandoffReadiness, RegExp]>([
  ['busy', /The agent is still working in Olivia’s session\. It comes over when that’s done/],
  ['review', /Something new came up in the session\. Olivia has to check it/],
  ['files', /a changed file that can’t be sent\. Olivia has to sort that out/],
  ['size', /too large to send\. Olivia has to push them first/],
  ['git', /Olivia’s Git repository isn’t in a state that can be sent/],
  ['other', /can’t be sent as it is\. Olivia has to sort that out/],
])('says what holds the chat up: %s', async (source, text) => {
  const cloud = fakeCloud([inbound('accepted')]);
  cloud.state.source = source;
  await signIn(cloud);
  show(<TakeOverDialog offer={inbound('accepted')} close={vi.fn()} />);
  expect(await screen.findByText(text)).toBeVisible();
  expect(screen.getByRole('button', { name: 'Decline' })).toBeEnabled();
});

it('tells the recipient that an offer was withdrawn, also without the dialog', async () => {
  vi.useFakeTimers();
  const cloud = fakeCloud([inbound('pending')]);
  await signIn(cloud);
  show(<OfferSync />);
  await act(async () => void (await vi.advanceTimersByTimeAsync(0)));
  cloud.state.offers = [inbound('withdrawn')];
  await act(async () => void (await vi.advanceTimersByTimeAsync(31_000)));
  expect(fake.toast.info.mock.calls).toEqual([['Olivia withdrew the offer of “Fix the checkout total”']]);
});
