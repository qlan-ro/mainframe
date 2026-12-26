import { expect, it, vi } from 'vitest';
import { createChatQueueApi } from '../src/api/chat-queue';

it.each([undefined, {}, { cancelled: false }])(
  'requires explicit cancellation before returning a queued message (%j)',
  async (reply) => {
    const http = { apiBase: () => '', request: vi.fn().mockResolvedValue(reply), requestEmpty: vi.fn() };
    const result = await createChatQueueApi(http).takeBackQueuedMessage(1, 'chat', 'message');
    expect(result.outcome).toBe('unknown');
  },
);
