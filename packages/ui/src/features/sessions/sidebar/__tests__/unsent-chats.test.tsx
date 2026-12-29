// @vitest-environment jsdom
import { act, render, screen, waitFor } from '@testing-library/react';
import { expect, it } from 'vitest';
import { handoffDraft, takeStash } from '@/features/chat/runtime/draft-stash';
import { row, rowItem, SessionRowProviders } from '../../__tests__/session-rows-fixture';
import { SessionRow } from '../../SessionRow';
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
