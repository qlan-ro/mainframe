import { fireEvent, render, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Composer } from '../Composer';
import { EmbeddedComposer } from './EmbeddedComposer';

const { request } = vi.hoisted(() => ({ request: vi.fn() }));

vi.mock('../../../store/projects', () => ({
  useProjectsStore: (select: (state: { projects: [] }) => unknown) => select({ projects: [] }),
}));

vi.mock('./TranscriptHost', () => ({
  useTranscriptHost: () => ({
    request,
    unavailable: false,
    state: {
      chatId: 'chat-1',
      canSend: true,
      queueRows: [
        { messageId: 'message-1', content: 'First draft' },
        { messageId: 'message-2', content: 'Second draft' },
      ],
      queuedCount: 2,
      running: true,
      stopping: false,
    },
  }),
}));

vi.mock('../Composer', () => ({
  Composer: ({ isEditing, onSend, prefillText }: ComponentProps<typeof Composer>) => (
    <div>
      {isEditing && <span>Editing</span>}
      <input aria-label="Draft" value={prefillText ?? ''} readOnly />
      <button onClick={() => void onSend('Revised draft', [])}>Submit draft</button>
    </div>
  ),
}));

beforeEach(() => request.mockReset().mockResolvedValue(true));

it('prefills the selected queued message and submits its edit', async () => {
  const { getByRole, getByText, queryByText } = render(<EmbeddedComposer chatId="chat-1" />);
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

  fireEvent.click(getByRole('button', { name: 'Remove queued message 1' }));

  expect(request).toHaveBeenCalledExactlyOnceWith('chat-1', {
    type: 'remove-queued',
    chatId: 'chat-1',
    messageId: 'message-1',
  });
});
