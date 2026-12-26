/** A build made without a Cloud address offers nothing that needs one. Each case also runs with an address. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { resetHostForTesting, setHostForTesting } from '@/lib/host';
import { FakeHostBridge } from '@/lib/host/fake-adapter';
import { mfToast } from '@/lib/toast';
import { AssignedSection } from '../../my-work/AssignedSection';
import { CloudAccount } from '../../settings/panes/account/CloudAccount';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { CreateProjectDialog } from '../../projects/CreateProjectDialog';
import { DaemonPortProvider } from '../../sessions/runtime/daemon-port-context';
import { FirstRunState } from '../../sessions/new-thread/FirstRunState';
import { AccessPage } from '../../worker-setup/AccessPage';
import { newDraft } from '../../worker-setup/draft';
import { cloudConfigured, useCloudAccount } from '../account';
import { InvitationLinkHost } from '../InvitationLinkHost';
import { SavedNotice } from '../SavedNotice';
import { People } from '../SharedWork';

vi.mock('../use-visit-shared-project', () => ({ useVisitSharedProject: () => vi.fn() }));

vi.mock('@/features/side-chat/side-chat-scope', () => ({ useSideAwareThreadId: () => null }));
vi.mock('../../sessions/new-thread/use-select-draft-project', () => ({ useSelectDraftProject: () => vi.fn() }));

const nothing = () => undefined;
const assigned = { failed: false, onToday: new Set<string>(), open: nothing, add: nothing };
const draft = newDraft({ access: 'personal', membershipId: '', via: 'ssh' });
const wizard = (
  <Dialog open>
    <DialogContent>
      <AccessPage draft={draft} edit={nothing} lost={false} next={nothing} />
    </DialogContent>
  </Dialog>
);
const controls = [
  ['cloud-sign-in', <CloudAccount />],
  ['home-sign-in', <AssignedSection signIn="first" {...assigned} />],
  ['project-sign-in', <People local={{ id: 'p1', name: 'Northwind' }} />],
  ['cloud-saved-sign-in', <SavedNotice reason="expired" savedAt="2026-12-01T09:00:00Z" />],
  ['worker-setup-project', wizard],
  [
    'project-join-link',
    <DaemonPortProvider port={1}>
      <CreateProjectDialog close={nothing} />
    </DaemonPortProvider>,
  ],
  ['sessions-firstrun-join', <FirstRunState />],
] as const;

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  resetHostForTesting();
});

describe.each([
  ['with an address', 'https://cloud.example.com', true],
  ['without an address', '', false],
  ['with an address that isn’t HTTPS', 'http://cloud.example.com', false],
])('a build %s', (_, address, shown) => {
  it.each(controls)('has %s only when it can work', (testId, element) => {
    vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', address);
    expect(cloudConfigured()).toBe(shown);
    render(element);
    expect(!!screen.queryByTestId(testId)).toBe(shown);
  });
});

it('keeps the personal worker in the wizard', () => {
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', '');
  render(wizard);
  expect(screen.getByTestId('worker-setup-personal')).toBeVisible();
});

it('says an invitation can’t be opened instead of asking for a sign-in', async () => {
  vi.stubEnv('VITE_MAINFRAME_CLOUD_URL', '');
  useCloudAccount.setState({ account: null, restoring: false });
  const told = vi.spyOn(mfToast, 'error').mockImplementation(() => undefined);
  const host = new FakeHostBridge();
  const waiting = ['mainframe://invite#' + 'a'.repeat(43)];
  host.links = { take: async () => waiting.shift() ?? null, onOpened: async () => () => {} };
  setHostForTesting(host);
  render(<InvitationLinkHost />);
  await act(async () => {});
  expect(told).toHaveBeenCalledOnce();
  expect(screen.queryByRole('dialog')).toBeNull();
});
