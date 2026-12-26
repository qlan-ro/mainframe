import {
  aui,
  flush,
  mount,
  openDraft,
  text,
  type,
} from '@/features/sessions/runtime/__tests__/sessions-runtime-fixture';
import { act, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { getAttachment } from '@/lib/api/attachments';
import { nameWorkerDatabase } from '@/lib/daemon/worker-database';
import { chatControllerRegistry } from '@/features/sessions/runtime/chat-controller-registry';
import { useWorkerSessions } from '@/features/sessions/runtime/worker-sessions';
import { readAll } from '../disk';
import { hold } from './outbox-kit';
import { openChat, startDaemon, stopDaemon } from './every-send-kit';

afterEach(() => nameWorkerDatabase(null));

it('puts a returned file in the composer when the database becomes known during its download', async () => {
  startDaemon();
  try {
    const chat = await openChat();
    vi.mocked(getAttachment).mockImplementationOnce(async () => {
      nameWorkerDatabase('primary');
      return { name: 'todo.txt', mediaType: 'text/plain', data: 'YQ==' } as never;
    });
    act(
      () =>
        void hold(chat, {
          messageId: 'row',
          content: 'sent back',
          attachmentIds: ['attachment'],
          timestamp: new Date().toISOString(),
        }),
    );
    await waitFor(() => expect(text()).toBe('sent back'));
    expect(
      aui()
        .composer.getState()
        .attachments.map((f) => f.name),
    ).toEqual(['todo.txt']);
  } finally {
    stopDaemon();
  }
});

it('retains the saved copy without writing newer text while the session privacy is unknown', async () => {
  mount();
  await openDraft();
  const chat = 'unloaded';
  await act(async () => void (await aui().threads.switchToThread(chat)));
  await flush();
  act(() => void hold(chat, { messageId: 'old', content: 'on disk', timestamp: new Date().toISOString() }));
  await waitFor(() => expect(text()).toBe('on disk'));
  await type('must stay in memory');
  act(() => {
    useWorkerSessions.setState({ workers: {} });
    chatControllerRegistry.dispose(chat);
    window.dispatchEvent(new Event('pagehide'));
  });
  expect(readAll()).toMatchObject([{ message: { text: 'on disk' } }]);
  expect(text()).toBe('must stay in memory');
});
