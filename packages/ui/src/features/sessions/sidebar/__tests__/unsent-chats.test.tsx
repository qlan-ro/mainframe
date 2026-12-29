// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, onTestFinished, vi } from 'vitest';
import { handoffDraft, takeStash } from '@/features/chat/runtime/draft-stash';
import { row, rowItem, SessionRowProviders } from '../../__tests__/session-rows-fixture';
import { chat, installWorkers, project, show, workers } from '../../__tests__/workers-fixture';
import { leaveAwaySession, showAwaySession } from '../../new-thread/away-session';
import { SessionRow } from '../../SessionRow';
import { useSidebarPrefs } from '@/store/sidebar-prefs';
import { WatchUnsentChats } from '../unsent-chats';

it('marks the row of a session whose message was written and not sent, until it is', async () => {
  render(
    <SessionRowProviders>
      <WatchUnsentChats />
      <SessionRow item={rowItem('alpha')} />
      <SessionRow item={rowItem('beta')} />
    </SessionRowProviders>,
  );
  await screen.findByText('beta');
  act(() => handoffDraft('beta', { text: 'Also check the tablet layout', attachments: [] }));
  expect(row('beta')).toContainElement(await screen.findByText('Unsent message'));
  act(() => void takeStash('beta'));
  await waitFor(() => expect(screen.queryByText('Unsent message')).toBeNull());
});

it('marks the open session once another worker’s session covers what was typed in it', async () => {
  onTestFinished(() => {
    leaveAwaySession();
    vi.unstubAllGlobals();
  });
  await installWorkers();
  useSidebarPrefs.setState({ folded: { p: false } });
  workers.local.projects = [project('p', 'Garden')];
  workers.local.chats = [chat('live', 'Plans', 'p', 20)];
  show();
  await waitFor(() => expect(screen.getByTestId('on-screen')).toHaveTextContent('local/live'));
  await act(() => new Promise((resolve) => setTimeout(resolve, 300)));
  fireEvent.change(screen.getByTestId('message'), { target: { value: 'Also check the tablet layout' } });
  act(() => showAwaySession({ workerId: 'studio', projectId: 'p-studio', chatId: 'c1' }));
  expect(await screen.findByText('Unsent message')).toBeInTheDocument();
});
