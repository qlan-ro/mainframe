// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { attachChatSession } from '../../lib/acp/sessions';
import { useChatsStore } from '../../store/chats';
import { chatId, createReplay, liveCount } from './replay';

vi.mock('../../lib/acp/clients', () => ({ getAcpClient: vi.fn() }));

afterEach(() => vi.useRealTimers());

it.each([30, 60])('publishes replay to the chat store and paces 100 updates at %i Hz', async (rate) => {
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance', 'requestAnimationFrame', 'cancelAnimationFrame'],
  });
  const done = vi.fn();
  const messages = () => useChatsStore.getState().messages.get(chatId);
  const replay = createReplay();
  try {
    const opened = attachChatSession(chatId, 'claude');
    await vi.advanceTimersByTimeAsync(10);
    await opened;
    expect(messages()).toHaveLength(240);
    const history = JSON.stringify(messages());
    expect(history).toContain('Checking the sample inventory.');
    expect(history).toContain('Three sample items.');
    expect(history).toContain('sample-read');
    replay.stream(rate, done);
    await vi.advanceTimersByTimeAsync((1000 * liveCount) / rate + 250);
    expect(done).toHaveBeenCalledTimes(1);
    expect(done.mock.calls[0][0]).toBeCloseTo((1000 * liveCount) / rate, -1);
    expect(messages()).toHaveLength(242);
    expect(JSON.stringify(messages()?.at(-1))).toContain(' Sample text.'.repeat(97));
  } finally {
    replay.close();
    useChatsStore.getState().removeChat(chatId);
  }
});
