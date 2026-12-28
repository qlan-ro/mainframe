import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Alert, Linking } from 'react-native';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { redirectSystemPath } from '../../app/+native-intent';
import CloudScreen from '../../app/cloud';
import InviteScreen from '../../app/invite';
import WelcomeScreen from '../../app/welcome';
import { CLOUD, CLOUD_LINK, fakeAuth, LINK, SECRET } from '../../lib/cloud/__tests__/fake-auth';
import { signOutOfCloud } from '../../lib/cloud/account';
import { setInvitationLink } from '../../lib/cloud/invitation';
import { cancelCloudSignIn } from '../../lib/cloud/sign-in';

const nav = vi.hoisted(() => ({ dismissTo: vi.fn(), push: vi.fn(), back: vi.fn() }));
vi.mock('expo-router', () => ({ router: nav }));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }), Uniwind: { setTheme: () => {} } }));
vi.mock('expo-blur', () => ({ BlurView: ({ children }: React.PropsWithChildren) => children }));
vi.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));
vi.mock('expo/fetch', () => ({ fetch: (...args: Parameters<typeof fetch>) => globalThis.fetch(...args) }));
vi.mock('expo-clipboard', () => ({ setStringAsync: async () => true }));
vi.mock('expo-haptics', () => ({
  notificationAsync: async () => {},
  NotificationFeedbackType: { Success: 'success' },
}));
vi.mock('expo-crypto', () => ({}));
vi.mock('../welcome/BrandMark', () => ({ BrandMark: () => null }));
vi.mock('react-native-reanimated', () => ({ default: {} }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async () => null, setItem: async () => {} },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async () => null,
  setItemAsync: async () => {},
  deleteItemAsync: async () => {},
}));

let cloud: ReturnType<typeof fakeAuth>;
beforeEach(() => {
  vi.stubEnv('EXPO_PUBLIC_MAINFRAME_CLOUD_URL', CLOUD);
  cloud = fakeAuth();
  vi.stubGlobal('fetch', cloud.fetch);
});
afterEach(async () => {
  await act(async () => {
    cancelCloudSignIn();
    setInvitationLink(null);
    await signOutOfCloud();
  });
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  nav.dismissTo.mockReset();
  nav.push.mockReset();
});

const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const signedIn = () => screen.findByText('James', undefined, { timeout: 3000 });

async function signIn() {
  const view = render(<CloudScreen />);
  click('Sign in to Mainframe Cloud');
  await signedIn();
  view.unmount();
}

it('shows the code, keeps waiting when the screen closes, and signs in by name', async () => {
  const open = vi.spyOn(Linking, 'openURL');
  const first = render(<CloudScreen />);
  click('Sign in to Mainframe Cloud');
  expect(await screen.findByText('WXYZ-1234')).toBeVisible();
  click('Open sign-in page');
  await waitFor(() => expect(open).toHaveBeenCalledWith(`${CLOUD}/device`));
  first.unmount();
  render(<CloudScreen />);
  expect(await signedIn()).toBeVisible();
  expect(cloud.auth.devices).toBe(1);
});

it('explains a refused sign-in and starts over with a new code', async () => {
  cloud.auth.polls = ['access_denied'];
  render(<CloudScreen />);
  click('Sign in to Mainframe Cloud');
  expect(await screen.findByRole('alert', undefined, { timeout: 3000 })).toHaveTextContent('Refused: access_denied');
  click('Try again');
  expect(await signedIn()).toBeVisible();
  expect(cloud.auth.devices).toBe(2);
});

it('retries Cloud sign-out after the phone has cleared the account', async () => {
  await signIn();
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  render(<CloudScreen />);
  cloud.auth.down = true;
  click('Sign out');
  await waitFor(() => expect(alert.mock.lastCall?.[0]).toBe('Signed out on this phone'));
  expect(screen.queryByText('James')).toBeNull();
  cloud.auth.down = false;
  alert.mock.lastCall![2]!.find(({ text }) => text === 'Try again')!.onPress!();
  await waitFor(() => expect(cloud.auth.refresh).toBe(''));
});

it('signs out everywhere only after confirmation, and stays signed in when Cloud can’t be reached', async () => {
  await signIn();
  const alert = vi.spyOn(Alert, 'alert').mockImplementation(() => {});
  const confirm = () =>
    act(async () => alert.mock.lastCall![2]!.find(({ text }) => text === 'Sign out everywhere')!.onPress!());
  render(<CloudScreen />);
  click('Sign out everywhere');
  expect(cloud.sent('/v1/auth/sign-out-everywhere')).toHaveLength(0);
  cloud.auth.down = true;
  await confirm();
  await waitFor(() => expect(alert.mock.lastCall![0]).toBe('Couldn’t sign out everywhere'));
  expect(screen.getByText('James')).toBeVisible();
  cloud.auth.down = false;
  await act(async () => alert.mock.lastCall![2]!.find(({ text }) => text === 'Try again')!.onPress!());
  expect(await screen.findByRole('button', { name: 'Sign in to Mainframe Cloud' })).toBeVisible();
  expect(cloud.auth.refresh).toBe('');
});

it('previews a link opened before sign-in, says where to join and never sends Cloud the secret', async () => {
  expect(redirectSystemPath({ path: LINK, initial: true })).toBe('/invite');
  render(<InviteScreen />);
  click('Sign in to Mainframe Cloud');
  const title = await screen.findByText('Olivia invited you to Garden', undefined, { timeout: 3000 });
  expect(title).toBeVisible();
  expect(screen.getByText(/You’re signed in as James\. This link works once/)).toBeVisible();
  expect(screen.getByText(/To join, open the same link in Mainframe on your computer/)).toBeVisible();
  expect(screen.queryByRole('button', { name: /join/i })).toBeNull();
  click('Decline');
  expect(await screen.findByText('Invitation declined')).toBeVisible();
  expect(cloud.sent('/v1/invitations/preview')[0]!.body).toEqual({ link: CLOUD_LINK });
  expect(cloud.sent('/v1/invitations/decline')[0]!.body).toEqual({ link: CLOUD_LINK });
  expect(JSON.stringify(cloud.calls)).not.toContain(SECRET);
  click('Go to Projects');
  expect(nav.dismissTo).toHaveBeenCalledWith('/(tabs)/projects');
});

it('takes a pasted link before any worker or sign-in, and goes back to Welcome', async () => {
  const welcome = render(<WelcomeScreen />);
  click('Open an invitation');
  expect(nav.push).toHaveBeenCalledWith('/invite');
  welcome.unmount();
  render(<InviteScreen />);
  fireEvent.change(screen.getByLabelText('Invitation link'), { target: { value: LINK } });
  click('Open invitation');
  expect(screen.getByRole('button', { name: 'Sign in to Mainframe Cloud' })).toBeVisible();
  fireEvent.click(screen.getByTestId('invite-nav-back'));
  expect(nav.dismissTo).toHaveBeenCalledWith('/welcome');
});

it.each([
  ['without the part after the dot', CLOUD_LINK],
  ['cut short', LINK.slice(0, -1)],
  ['with extra characters', `${LINK}x`],
])('asks for the whole link when one arrives %s', (_case, path) => {
  setInvitationLink(null);
  expect(redirectSystemPath({ path, initial: false })).toBe('/invite');
  render(<InviteScreen />);
  fireEvent.change(screen.getByLabelText('Invitation link'), { target: { value: path } });
  click('Open invitation');
  expect(screen.getByRole('alert')).toHaveTextContent('Copy the whole link');
});

it('opens a pasted link with words around it and declines it', async () => {
  await signIn();
  render(<InviteScreen />);
  const paste = (value: string) => {
    fireEvent.change(screen.getByLabelText('Invitation link'), { target: { value } });
    click('Open invitation');
  };
  paste('see you there');
  expect(screen.getByRole('alert')).toHaveTextContent('This isn’t a Mainframe invitation link.');
  paste(`Join us: ${LINK} (one use)`);
  await screen.findByText('Olivia invited you to Garden');
  click('Decline');
  expect(await screen.findByText('Invitation declined')).toBeVisible();
  expect(cloud.auth.declined).toBe(true);
});

it.each([
  { status: 410, code: 'membership_ended', copy: /^Your access to this project ended after this link was created/ },
  { status: 410, code: 'invitation_used', copy: /already used/ },
  { status: 404, code: 'invitation_not_found', copy: /Check that you copied the whole link/ },
])('says why $code can’t be opened and offers another link, not a retry', async ({ status, code, copy }) => {
  await signIn();
  cloud.auth.invitation = { status, code };
  setInvitationLink(LINK);
  render(<InviteScreen />);
  expect(await screen.findByRole('alert')).toHaveTextContent(copy);
  expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  click('Use another link');
  expect(screen.getByLabelText('Invitation link')).toHaveValue('');
});

it('keeps the invitation open when the answer didn’t get through', async () => {
  await signIn();
  setInvitationLink(LINK);
  render(<InviteScreen />);
  await screen.findByText('Olivia invited you to Garden');
  cloud.auth.down = true;
  click('Decline');
  expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t reach Mainframe Cloud. Try again.');
  cloud.auth.down = false;
  click('Decline');
  expect(await screen.findByText('Invitation declined')).toBeVisible();
});

it('leaves other links to the router', () => {
  expect(redirectSystemPath({ path: 'mainframe://chat/1', initial: false })).toBe('mainframe://chat/1');
});

it('sends a link to a shared artifact to the screen that says where it opens', () => {
  const link = 'mainframe://projects/garden/artifacts/plan?version=2';
  const target = new URL(redirectSystemPath({ path: link, initial: true }), 'app:/');
  expect(target.pathname).toBe('/artifact');
  expect(target.searchParams.get('link')).toBe(link);
});
