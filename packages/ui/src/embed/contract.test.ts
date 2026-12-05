import { describe, expect, it } from 'vitest';
import { embedConfig, embedCommand } from '@qlan-ro/mainframe-client-core/embed/bridge';

describe('transcript embed bridge', () => {
  it('accepts a LAN endpoint and rejects endpoint credentials and paths', () => {
    const config = { version: 1, endpoint: 'http://192.168.1.5:8080', chatId: 'fixture', token: 'fixture' };
    expect(embedConfig.safeParse(config).success).toBe(true);
    for (const endpoint of ['https://user@example.com', 'https://example.com/path', 'file:///index.html']) {
      expect(embedConfig.safeParse({ ...config, endpoint }).success).toBe(false);
    }
  });

  it('checks protocol version, request ID, and nonblank prompt text', () => {
    const send = { version: 1, type: 'send', requestId: '1', text: 'Hello' };
    expect(embedCommand.safeParse(send).success).toBe(true);
    expect(embedCommand.safeParse({ ...send, version: 2 }).success).toBe(false);
    expect(embedCommand.safeParse({ ...send, text: '  ' }).success).toBe(false);
    expect(embedCommand.safeParse({ version: 1, type: 'stop' }).success).toBe(false);
  });
});
