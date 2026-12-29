/** The chat header: what it calls the open conversation, and which controls come with it. */
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { BotDirectory } from '@qlan-ro/mainframe-types';

const active = vi.hoisted(() => ({ firstRun: false, identity: {} as object, titles: {} as Record<string, string> }));
vi.mock('@/features/sessions/use-active-identity', () => ({ useActiveIdentity: () => active.identity }));
vi.mock('@/features/sessions/sidebar/use-merged-projects', () => ({ useMergedProjects: (own: object[]) => own }));
vi.mock('@/features/sessions/use-projects', () => ({
  useProjects: () => ({ listed: true, projects: active.firstRun ? [] : [{ id: 'p', name: 'Northwind' }] }),
}));
vi.mock('@/features/chat/orchestration/use-session-items', () => ({
  useSessionItems: () => [],
  findSession: () => undefined,
  useChatTitle: (id: string) => active.titles[id],
}));
vi.mock('@/features/session-actions/SessionActions', () => ({
  SessionActions: () => <button data-testid="session-actions" />,
}));

import { SidebarToggle } from '@/layout/TitleBar';
import { SidebarProvider } from '@/components/ui/sidebar';
import { TooltipProvider } from '@/components/ui/tooltip';
import { followShare, stopFollowing } from '@/features/branch-view/navigation';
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
}));

const bots = (...list: object[]) => ({ loading: false, data: { bots: list } as unknown as BotDirectory });

beforeEach(() => {
  active.firstRun = false;
  active.titles = { fix: 'Fix the parser' };
  useOverlaysStore.setState({ paletteOpen: false });
  useProjectSettings.setState({ projectId: undefined, tab: 'general' });
  localStorage.clear();
  useKnownCloud.setState({ known: null });
  useDirectory.setState({
    entries: new Map([
      ['p', bots({ id: 'c', name: 'Ada', coordinator: true, chatId: 'lead' }, { id: 'q', name: 'QA', chatId: 'qa' })],
      ['home', bots({ id: 'h', name: 'Assistant', coordinator: true, chatId: 'mine' })],
    ]),
  });
});

afterEach(() => stopFollowing());

const show = (identity: object, column?: ReactNode) => {
  active.identity = { noProject: false, ...identity };
  const onOpenChange = vi.fn();
  render(
    <TooltipProvider>
      <SidebarProvider open onOpenChange={onOpenChange}>
        <SidebarToggle inside />
        <ChatColumnHeader />
        {column}
      </SidebarProvider>
    </TooltipProvider>,
  );
  return onOpenChange;
};
const DETAILS = /session details$/;
const SETTINGS = 'Project settings';
const SHARE = 'Share project';
const COORDINATOR = 'Ada memory and settings';

it.each<[string, object, string, (RegExp | string)[]]>([
  ['a session', { chatId: 'fix', projectId: 'p' }, 'Northwind / Fix the parser', [DETAILS]],
  ['a session with no title yet', { chatId: 'new', projectId: 'p' }, 'Northwind / Untitled session', [DETAILS]],
  ['a session outside projects', { chatId: 'fix', noProject: true }, 'Fix the parser', [DETAILS]],
  ['a draft', { projectId: 'p' }, 'Northwind / New session', [DETAILS]],
  ['a bot', { chatId: 'qa', projectId: 'p' }, 'Northwind / QA', [DETAILS, 'QA memory and settings']],
  ['a project’s page', { chatId: 'lead', projectId: 'p' }, 'Northwind', [SHARE, SETTINGS]],
  ['Home', { chatId: 'mine', noProject: true }, 'Home', []],
])('names %s, and offers only what applies to it', (_, identity, name, controls) => {
  show(identity);
  expect(screen.getByRole('button', { name: `Switch conversation, now in ${name}` })).toBeVisible();
  const offered = [DETAILS, SHARE, COORDINATOR, SETTINGS, 'QA memory and settings'].filter((label) =>
    screen.queryByRole('button', { name: label }),
  );
  expect(offered).toEqual(controls);
  expect(screen.getByRole('banner')).toContainElement(screen.getByTestId('session-actions'));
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
  expect(screen.getAllByRole('button', { name: /^Switch conversation/ })).toEqual([
    within(header).getByRole('button', { name: 'Switch conversation, now in Northwind / Launch copy' }),
  ]);
  expect(header).toHaveTextContent('Shared by James · Read-only');
  expect(within(header).getByRole('button', { name: 'Fork privately' })).toBeEnabled();
  expect(screen.queryByTestId('session-actions')).toBeNull();
  expect(screen.queryByRole('button', { name: DETAILS })).toBeNull();
});

it('opens search from the name, and hides the sidebar', async () => {
  const user = userEvent.setup();
  const onOpenChange = show({ chatId: 'lead', projectId: 'p' });
  await user.click(screen.getByRole('button', { name: 'Hide sidebar' }));
  expect(onOpenChange).toHaveBeenCalledWith(false);
  await user.click(screen.getByRole('button', { name: /^Switch conversation/ }));
  expect(useOverlaysStore.getState().paletteOpen).toBe(true);
});

it.each<[string, object]>([
  [SHARE, { projectId: 'p', tab: 'members' }],
  [SETTINGS, { projectId: 'p', tab: 'general' }],
])('opens project settings where “%s” belongs', async (name, place) => {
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

it('hides session details on first run', () => {
  active.firstRun = true;
  show({ noProject: true });
  expect(screen.queryByRole('button', { name: DETAILS })).toBeNull();
});

it('keeps the workspace button last in the header while the workspace is open', () => {
  act(() => useLayoutStore.setState({ layout: { top: ['chat', 'workspace'], topFlex: {} } }));
  show({ chatId: 'c', projectId: 'p' });
  expect(within(screen.getByTestId('chat-header')).getAllByRole('button').at(-1)).toHaveAccessibleName(
    'Hide workspace',
  );
});
