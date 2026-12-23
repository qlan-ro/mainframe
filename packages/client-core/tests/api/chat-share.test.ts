import { expect, it } from 'vitest';
import type { ChatShareStatus } from '@qlan-ro/mainframe-types';
import { createHttpClient } from '../../src/api/http';
import { createChatShareApi } from '../../src/api/chat-share';

it('asks the worker what teammates would see a chat called', async () => {
  const http = createHttpClient({ getBaseUrl: () => 'https://mine.test', getToken: () => null }, async (url) =>
    Response.json({ success: true, data: { title: url } }),
  );
  expect(await createChatShareApi(http).title(42505, 'project a', 'chat/1')).toEqual({
    title: 'https://mine.test/api/projects/project%20a/branch-sources/chat%2F1/title',
  });
});

it('asks the worker how one chat is shared', async () => {
  const urls: string[] = [];
  const status: ChatShareStatus = {
    state: 'live',
    sourceId: 'branch_a',
    share: { shareId: 'share-1', revision: 3, audience: 'selected', membershipIds: ['m-2'] },
    checked: true,
  };
  const http = createHttpClient({ getBaseUrl: () => 'https://mine.test', getToken: () => null }, async (url) => {
    urls.push(url);
    return Response.json({ success: true, data: status });
  });
  expect(await createChatShareApi(http).status(42505, 'project a', 'chat/1')).toEqual(status);
  expect(urls).toEqual(['https://mine.test/api/projects/project%20a/branch-sources/chat%2F1/status']);
});
