/** The chat header: what it calls the open conversation, and which controls come with it. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory, Project } from '@qlan-ro/mainframe-types';

const active = vi.hoisted(() => ({ identity: {} as object, titles: {} as Record<string, string> }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => active.identity }));
vi.mock('@/features/sessions/sidebar/use-merged-projects', () => ({ useMergedProjects: (own: object[]) => own }));
vi.mock('@/features/chat/composer/config-toolbar/use-config-menu', () => ({
  useConfigMenu: () => ({ menu: null, tuning: {}, mode: 'default', unattended: {} }),
}));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ listed: true, projects: [{ id: 'p', name: 'Northwind' }] }),
}));
vi.mock('@/features/chat/orchestration/use-session-items', () => ({
  useSessionItems: () => [],
  findSession: () => undefined,
  useChatTitle: (id: string) => active.titles[id],
}));
vi.mock('@/features/session-actions/SessionActions', () => ({
  SessionActions: () => <button data-testid="session-actions" />,
}));

import { DaemonPortProvider } from '@/features/sessions/runtime/daemon-port-context';
import { SidebarToggle } from '@/layout/TitleBar';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { followShare, stopFollowing } from '@/features/branch-view/navigation';
import { createMockCloudApi, workspaceAnswer } from '@/features/cloud-team/__tests__/fixtures';
import { useCloudAccount } from '@/features/cloud/account';
import { refreshCloud } from '@/features/cloud/workspace';
import { useProjectsStore } from '@/store/projects';
import { useKnownCloud, type KnownCloud } from '@/features/cloud/known';
import { useDirectory } from '@/features/projects/bot-listings';
import { useProjectSettings } from '@/features/projects/project-settings-store';
import { SharedSessionView } from '@/features/shared-sessions';
import { makeFrame, makeShare } from '@/features/shared-sessions/__tests__/fixtures';
import { useLayoutStore } from '@/store/layout';
import { useOverlaysStore } from '@/store/overlays';
import { ChatColumnHeader } from '../ChatColumnHeader';

vi.mock('@/features/cloud/account', async (original) => ({
  ...(await original<typeof import('@/features/cloud/account')>()),
  cloudConfigured: () => true,
  beginCloudSignIn: async () => ({
    code: 'AB-12',
    url: '',
    cancel: () => undefined,
    finish: () => new Promise(() => {}),
  }),
}));

const bots = (...list: object[]) => ({
  loading: false,
  data: { bots: list, projectInstructions: '' } as unknown as BotDirectory,
});

beforeEach(() => {
  active.titles = { fix: 'Fix the parser' };
  useOverlaysStore.setState({ paletteOpen: false });
  useProjectSettings.setState({ projectId: undefined, tab: 'general' });
  localStorage.clear();
  useKnownCloud.setState({ known: null });
  useDirectory.setState({
    entries: new Map([
      [
        'p',
        bots(
          { id: 'c', name: 'Ada', coordinator: true, face: 'nova', chatId: 'lead' },
          { id: 'q', name: 'QA', face: 'dash', chatId: 'qa' },
        ),
      ],
      ['home', bots({ id: 'h', name: 'Assistant', coordinator: true, face: 'sunny', chatId: 'mine' })],
    ]),
  });
});

afterEach(() => stopFollowing());

const show = (identity: object, column?: ReactNode) => {
  active.identity = { noProject: false, ...identity };
  const onOpenChange = vi.fn();
  render(
    <DaemonPortProvider port={1}>
      <TooltipProvider>
        <SidebarProvider open onOpenChange={onOpenChange}>
          <SidebarToggle inside />
          <ChatColumnHeader />
          {column}
        </SidebarProvider>
      </TooltipProvider>
    </DaemonPortProvider>,
  );
  return onOpenChange;
};
const SETTINGS = 'Project settings';
const SHARE = 'Share project';
const COORDINATOR = 'Ada';

it.each([
  ['QA', { chatId: 'qa', projectId: 'p' }, 'dash'],
  ['Ada', { chatId: 'lead', projectId: 'p' }, 'nova'],
  ['Assistant', { chatId: 'mine', noProject: true }, 'sunny'],
])('shows the face of %s, and only its name to a screen reader', (name, identity, face) => {
  show(identity);
  const shown = screen.getByRole('button', { name });
  expect(shown.querySelector('img')).toHaveAttribute('data-face', face);
  expect(screen.queryByRole('img')).toBeNull();
});

it.each<[string, object, string, (RegExp | string)[]]>([
  ['a session', { chatId: 'fix', projectId: 'p' }, 'Northwind / Fix the parser', []],
  ['a session with no title yet', { chatId: 'new', projectId: 'p' }, 'Northwind / Untitled session', []],
  ['a session outside projects', { chatId: 'fix', noProject: true }, 'Fix the parser', []],
  ['a draft', { projectId: 'p' }, 'Northwind / New session', []],
  ['a bot', { chatId: 'qa', projectId: 'p' }, 'Northwind / QA', ['QA']],
  ['a project’s page', { chatId: 'lead', projectId: 'p' }, 'Northwind / Ada', [COORDINATOR, SHARE, SETTINGS]],
  ['Home', { chatId: 'mine', noProject: true }, 'Home / Assistant', ['Assistant']],
])('names %s, and offers only what applies to it', (_, identity, name, controls) => {
  show(identity);
  expect(screen.getByRole('button', { name: `Switch session, now in ${name}` })).toBeVisible();
  const known = [SHARE, COORDINATOR, SETTINGS, 'QA', 'Assistant'];
  const buttons = within(screen.getByRole('banner')).getAllByRole('button');
  const offered = buttons
    .map((b) => b.getAttribute('aria-label') ?? b.textContent ?? '')
    .filter((n) => known.includes(n));
  expect(offered).toEqual(controls);
  expect(screen.getByRole('banner')).toContainElement(screen.getByTestId('session-actions'));
});

it.each<[string, object, string, string]>([
  ['a project’s coordinator', { chatId: 'lead', projectId: 'p' }, 'Northwind', 'Ada'],
  ['a specialist', { chatId: 'qa', projectId: 'p' }, 'Northwind', 'QA'],
  ['the personal assistant', { chatId: 'mine', noProject: true }, 'Home', 'Assistant'],
])('writes %s right behind where it belongs, with one button for each', (_, identity, place, bot) => {
  show(identity);
  const [first, second] = within(screen.getByTestId('chat-header'))
    .getAllByRole('button')
    .filter((b) => b.textContent);
  expect(first).toHaveTextContent(`${place}/`);
  expect(second).toHaveTextContent(bot);
  expect(first!.nextElementSibling).toBe(second);
});

it('names a teammate’s session that has the column, with its own actions, and not the chat behind it', () => {
  const share = makeShare();
  const port = {
    subscribe: (_: unknown, receive: (frame: ReturnType<typeof makeFrame>) => void) => {
      receive(makeFrame());
      return () => undefined;
    },
    fork: async () => undefined,
    trust: async () => undefined,
  };
  followShare({ localId: 'p', share });
  show({ chatId: 'fix', projectId: 'p' }, <SharedSessionView port={port} share={share} projectId="p" owner="James" />);
  const header = screen.getByRole('banner');
  expect(screen.getAllByRole('button', { name: /^Switch session/ })).toEqual([
    within(header).getByRole('button', { name: 'Switch session, now in Northwind / Launch copy' }),
  ]);
  expect(header).toHaveTextContent('Shared by James · Read-only');
  expect(within(header).getByRole('button', { name: 'Fork privately' })).toBeEnabled();
  expect(screen.queryByTestId('session-actions')).toBeNull();
});

it('opens search from the name, and hides the sidebar', async () => {
  const user = userEvent.setup();
  const onOpenChange = show({ chatId: 'lead', projectId: 'p' });
  await user.click(screen.getByRole('button', { name: 'Hide sidebar' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  await user.click(screen.getByRole('button', { name: /^Switch session/ }));
  expect(useOverlaysStore.getState().paletteOpen).toBe(true);
});

it('opens the first invitation right from a private project, after the sign-in', async () => {
  useProjectsStore.setState({ projects: [{ id: 'p', name: 'Northwind' } as Project] });
  show({ chatId: 'lead', projectId: 'p' });
  await userEvent.click(screen.getByRole('button', { name: SHARE }));
  expect(await screen.findByRole('dialog', { name: 'Sign in to Mainframe Cloud' })).toHaveTextContent('AB-12');
  const api = createMockCloudApi({ workspace: async () => workspaceAnswer() });
  const { signal } = new AbortController();
  await act(async () => {
    useCloudAccount.setState({ account: { profile: { id: 'u1', name: 'James' }, api, signal, transport: vi.fn() } });
    await refreshCloud();
  });
  expect(await screen.findByRole('dialog', { name: 'Invite to Northwind' })).toHaveTextContent('What members can see');
  expect(useProjectSettings.getState().projectId).toBeUndefined();
  act(() => useCloudAccount.setState({ account: null }));
});

it.each<[string, object]>([
  [SHARE, { projectId: 'p', tab: 'members' }],
  [SETTINGS, { projectId: 'p', tab: 'general' }],
])('opens a shared project’s settings where “%s” belongs', async (name, place) => {
  useKnownCloud.setState({ known: people('owner', 'James') });
  show({ chatId: 'lead', projectId: 'p' });
  await userEvent.click(screen.getByRole('button', { name }));
  expect(useProjectSettings.getState()).toMatchObject(place);
});

it('returns to the Bots list from project settings after opening a bot directly', async () => {
  show({ chatId: 'lead', projectId: 'p' });
  const settings = useProjectSettings.getState();
  act(() => {
    settings.showBot('p', 'own:qa');
    settings.close();
  });
  await userEvent.click(screen.getByRole('button', { name: SETTINGS }));
  expect(useProjectSettings.getState()).toMatchObject({ projectId: 'p', tab: 'bots', botKey: undefined });
});

const people = (role: 'owner' | 'member', ...names: string[]) => {
  const project = { id: 'north', name: 'Northwind', membershipId: 'mine', role };
  localStorage.setItem(`mf:project-link:${JSON.stringify(['local', 'u1', 'north', 'mine'])}`, 'p');
  const members = { mine: { list: names.map((name) => ({ name })), savedAt: '' } };
  return { profile: { id: 'u1', name: 'James' }, projects: [project], members, savedAt: '' } as unknown as KnownCloud;
};
it.each<[string, string, () => KnownCloud | null, string]>([
  ['a private project', SHARE, () => null, 'Share project · Only you'],
  ['its owner', SHARE, () => people('owner', 'James', 'Olivia'), 'Share project · James, Olivia'],
  ['its owner, with many people', SHARE, () => people('owner', 'A', 'B', 'C', 'D'), 'Share project · 4 people'],
  ['a member, who can’t invite', 'Project members', () => people('member', 'James'), 'Project members · James'],
])('says who is in the project: %s', async (_, name, known, hint) => {
  useKnownCloud.setState({ known: known() });
  show({ chatId: 'lead', projectId: 'p' });
  await userEvent.hover(screen.getByRole('button', { name }));
  expect(await screen.findByRole('tooltip')).toHaveTextContent(hint);
});

it('keeps the workspace button last in the header while the workspace is open', () => {
  act(() => useLayoutStore.setState({ layout: { top: ['chat', 'workspace'], topFlex: {} } }));
  show({ chatId: 'c', projectId: 'p' });
  const buttons = within(screen.getByTestId('chat-header')).getAllByRole('button');
  expect(buttons[buttons.length - 1]).toHaveAccessibleName('Hide workspace');
});
