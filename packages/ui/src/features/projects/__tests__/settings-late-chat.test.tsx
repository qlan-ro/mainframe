// @vitest-environment jsdom
/** A project's settings, while the chat they cover is still being read: what the person picks meanwhile stays. */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ProjectBot } from '@qlan-ro/mainframe-types';
import { resetHostForTesting } from '@/lib/host';
import { mfToast } from '@/lib/toast';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { useThreadItems } from '../../sessions/runtime/use-thread-items';
import { threadItemsToSessionItems } from '../../sessions/view-model/chat-to-thread-custom';
import { chat, installWorkers, project, show, workers } from '../../sessions/__tests__/workers-fixture';
import { endTurn } from '../../sessions/navigation-turn';
import { resetWorkerRetries } from '../../sessions/runtime/worker-feed';
import { useWorkerSessions } from '../../sessions/runtime/worker-sessions';
import { resetBotDirectories } from '../bot-directory';
import { SessionRows } from '../page/SessionRows';
import { readPlacement, usePlacement } from '../placement/placement-store';
import { useOpenSettingsHere } from '../open-settings-here';
import { useProjectSettings } from '../project-settings-store';

const { local } = workers;
const HOME = '/api/chats/own-home';

function Page() {
  const open = useOpenSettingsHere();
  return (
    <>
      <button onClick={() => void open('p-local', 'bots')}>Bot settings</button>
      <SessionRows sessions={threadItemsToSessionItems(useThreadItems())} />
    </>
  );
}

beforeEach(async () => {
  localStorage.clear();
  endTurn();
  resetWorkerRetries();
  resetBotDirectories();
  usePlacement.setState(readPlacement());
  useWorkerSessions.setState({ workers: {} });
  useSidebarPrefs.setState({ folded: { 'p-local': false }, pinnedProjects: [], hiddenProjects: [], families: {} });
  useProjectSettings.setState({ projectId: undefined, tab: 'general' });
  await installWorkers();
  local.projects = [project('p-local', 'Northwind')];
  local.chats = [
    chat('own', 'Own work', 'p-local', 20),
    chat('other', 'Other work', 'p-local', 30),
    chat('own-home', 'Lead', 'p-local', 60),
  ];
  local.bots = [{ id: 'lead', name: 'Lead', coordinator: true, chatId: 'own-home' }] as ProjectBot[];
  show(<Page />);
  await waitFor(() => expect(onScreen()).toBe('local/own'));
});
afterEach(() => {
  cleanup();
  resetHostForTesting();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const onScreen = () => screen.getByTestId('on-screen').textContent;
const settings = () => useProjectSettings.getState().projectId;
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)));

const FROM = {
  'a link to its bots': async () => fireEvent.click(screen.getByRole('button', { name: 'Bot settings' })),
  'the project menu': async () => {
    fireEvent.click(await screen.findByTestId('project-more-p-local'));
    fireEvent.click(await screen.findByTestId('project-settings-p-local'));
  },
};

const PICKS = {
  'its row in the sidebar': () => fireEvent.click(screen.getAllByText('Other work')[0]!),
  'its row on the project page': () => fireEvent.click(screen.getByTestId('project-session-other-open')),
};

it.each([
  ['a link to its bots', 'its row in the sidebar'],
  ['the project menu', 'its row in the sidebar'],
  ['a link to its bots', 'its row on the project page'],
] as const)('stays on the session picked while the settings from %s were on their way, by %s', async (from, pick) => {
  const said = vi.spyOn(mfToast, 'error');
  const release = local.hold(HOME);
  await FROM[from]();
  await settle();
  PICKS[pick]();
  await waitFor(() => expect(onScreen()).toBe('local/other'));
  release();
  await settle();
  expect(onScreen()).toBe('local/other');
  expect(settings()).toBeUndefined();
  expect(said).not.toHaveBeenCalled();
});

it.each(Object.keys(FROM) as (keyof typeof FROM)[])(
  'opens the settings from %s only once the page they cover is on screen',
  async (from) => {
    const release = local.hold(HOME);
    await FROM[from]();
    await settle();
    expect(onScreen()).toBe('local/own');
    expect(settings()).toBeUndefined();
    release();
    await waitFor(() => expect(settings()).toBe('p-local'));
    expect(onScreen()).toBe('local/own-home');
  },
);

it('opens no settings and says so when the page they cover can’t be shown', async () => {
  const said = vi.spyOn(mfToast, 'error');
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const { chats } = local;
  local.chats = [...chats, chat('gone', 'Lead', 'p-local', 1)];
  local.bots = [{ ...local.bots[0]!, chatId: 'gone' }];
  const release = local.hold('/api/chats/gone');
  await FROM['a link to its bots']();
  await settle();
  local.chats = chats;
  release();
  await waitFor(() => expect(said).toHaveBeenCalledWith('Couldn’t open project settings', expect.anything()));
  expect(onScreen()).toBe('local/own');
  expect(settings()).toBeUndefined();
});
