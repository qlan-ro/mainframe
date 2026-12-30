import { expect, it, vi } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { add } from '@/features/chat/outbox/__tests__/outbox-kit';
import { getRecord } from '@/features/chat/outbox/outbox';
import { resumeChat, queuedMessageStatus } from '@/lib/api/chats';
vi.mock('@/lib/api/chats');
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    setPort: vi.fn(),
    connect: vi.fn(),
    subscribeConnection: () => () => {},
    onEvent: () => () => {},
    subscribe: vi.fn(),
    unsubscribe: vi.fn(),
  },
}));
it('settles an unseen message after the phone selects its worker', { timeout: 60000 }, async () => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  vi.stubGlobal('WebSocket', class {});
  const before = getActiveDaemon();
  const config = { version: 1, endpoint: 'https://example.test', token: 'fixture', chatId: 'first' };
  setActiveDaemon({ ...before, id: 'embed', kind: 'remote', baseUrl: config.endpoint });
  const id = add({
    chat: 'unseen',
    messageId: 'old',
    state: 'uncertain',
    temporary: false,
    message: { text: 'earlier' },
  });
  setActiveDaemon(before);
  vi.mocked(resumeChat).mockReturnValue(new Promise(() => {}));
  vi.mocked(queuedMessageStatus).mockResolvedValue({ state: 'delivered' });
  document.body.innerHTML = '<div id="root"></div>';
  window.mainframeTranscriptConfig = config;
  try {
    await import('./main');
    await vi.waitFor(() => expect(getRecord(id)).toBeUndefined());
    window.dispatchEvent(new Event('pagehide'));
    const later = add({
      chat: 'unseen',
      messageId: 'later',
      state: 'uncertain',
      temporary: false,
      message: { text: 'after' },
    });
    window.dispatchEvent(new Event('pageshow'));
    await vi.waitFor(() => expect(getRecord(later)).toBeUndefined());
  } finally {
    window.dispatchEvent(new Event('pagehide'));
    setActiveDaemon(before);
    vi.unstubAllGlobals();
  }
});
