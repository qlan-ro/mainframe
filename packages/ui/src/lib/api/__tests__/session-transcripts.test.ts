import { expect, it } from 'vitest';
import { resolveSessionTranscripts } from '../session-transcripts';
import { PORT, fetchMock, withLocalDaemon } from './route-harness';

withLocalDaemon();

it('splits more than 500 chats into accepted batches and returns all results in order', async () => {
  const chatIds = Array.from({ length: 501 }, (_, index) => `chat-${index}`);
  fetchMock().mockImplementation(async (_url: string, options: RequestInit) => {
    const ids = (JSON.parse(options.body as string) as { chatIds: string[] }).chatIds;
    const resolutions = ids.map((chatId) => ({ chatId, state: 'resolved', path: `/t/${chatId}` }));
    return { ok: true, json: async () => ({ success: true, data: { resolutions } }) };
  });

  const result = await resolveSessionTranscripts(PORT, chatIds);

  expect(fetchMock()).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetchMock().mock.calls[0]![1].body).chatIds).toHaveLength(500);
  expect(JSON.parse(fetchMock().mock.calls[1]![1].body).chatIds).toEqual(['chat-500']);
  expect(result.map((resolution) => resolution.chatId)).toEqual(chatIds);
});
