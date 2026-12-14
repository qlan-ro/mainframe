import { fireEvent, render, waitFor } from '@testing-library/react';
import type { Chat } from '@qlan-ro/mainframe-types';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Composer } from '../Composer';
import { EmbeddedComposer } from './EmbeddedComposer';

const { request, adapter, run } = vi.hoisted(() => ({
  request: vi.fn(),
  adapter: { id: 'codex', capabilities: { steer: true } },
  run: { stopping: false },
}));

vi.mock('../../../store/adapters', () => ({
  useAdaptersStore: (select: (state: { adapters: (typeof adapter)[] }) => unknown) => select({ adapters: [adapter] }),
}));

vi.mock('../../../store/projects', () => ({
  useProjectsStore: (select: (state: { projects: [] }) => unknown) => select({ projects: [] }),
}));

vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    request,
    failure: null,
    state: {
      chatId: 'chat-1',
      canSend: true,
      queueRows: [
        { messageId: 'message-1', content: 'First draft' },
        { messageId: 'message-2', content: 'Second draft' },
      ],
      queuedCount: 2,
      running: true,
      stopping: run.stopping,
    },
  }),
}));

vi.mock('../../../lib/api', () => ({}));
vi.mock('uniwind', () => ({ useUniwind: () => ({ theme: 'light' }) }));

vi.mock('../Composer', () => ({
  Composer: ({ isEditing, onSend, prefillText, canSteer }: ComponentProps<typeof Composer>) => (
    <div>
      {isEditing && <span>Editing</span>}
      <input aria-label="Draft" value={prefillText ?? ''} readOnly />
      {canSteer && <button onClick={() => void onSend('Check the rain plan', [], undefined, true)}>Steer</button>}
      <button onClick={() => void onSend('Revised draft', [])}>Submit draft</button>
    </div>
  ),
}));

beforeEach(() => {
  request.mockReset().mockResolvedValue(true);
  run.stopping = false;
});

it('prefills the selected queued message and submits its edit', async () => {
  const { getByRole, getByText, queryByText } = render(<EmbeddedComposer chatId="chat-1" />);
  fireEvent.click(getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(getByRole('button', { name: 'Edit queued message 2' }));

  expect(getByText('Editing')).toBeTruthy();
  expect(getByRole('textbox', { name: 'Draft' })).toHaveProperty('value', 'Second draft');
  expect(request).not.toHaveBeenCalled();

  fireEvent.click(getByRole('button', { name: 'Submit draft' }));

  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'edit-queued',
    chatId: 'chat-1',
    messageId: 'message-2',
    text: 'Revised draft',
  });
  await waitFor(() => expect(queryByText('Editing')).toBeNull());
});

it('removes the selected queued message', () => {
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" />);

  fireEvent.click(getByRole('button', { name: 'Show queued messages' }));
  fireEvent.click(getByRole('button', { name: 'Remove queued message 1' }));

  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'remove-queued',
    chatId: 'chat-1',
    messageId: 'message-1',
  });
});

it('sends an explicit steer through the active chat bridge', () => {
  const { getByRole } = render(<EmbeddedComposer chatId="chat-1" chat={{ adapterId: 'codex' } as Chat} />);
  fireEvent.click(getByRole('button', { name: 'Steer' }));
  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'send',
    text: 'Check the rain plan',
    steer: true,
    images: [],
    command: undefined,
  });
});

it.each([
  { adapterId: 'other', stopping: false },
  { adapterId: 'codex', stopping: true },
])('hides Steer for %j', ({ adapterId, stopping }) => {
  run.stopping = stopping;
  const { queryByRole } = render(<EmbeddedComposer chatId="chat-1" chat={{ adapterId } as Chat} />);
  expect(queryByRole('button', { name: 'Steer' })).toBeNull();
});
