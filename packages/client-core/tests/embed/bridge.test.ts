import { expect, it } from 'vitest';
import { embedCommand, embedConfig } from '../../src/embed/bridge';

it('accepts a LAN endpoint and rejects endpoint credentials, paths and other schemes', () => {
  const config = { version: 1, endpoint: 'http://192.168.1.5:8080', chatId: 'fixture', token: 'fixture' };
  expect(embedConfig.safeParse(config).success).toBe(true);
  for (const endpoint of ['https://user@example.com', 'https://example.com/path', 'file:///index.html']) {
    expect(embedConfig.safeParse({ ...config, endpoint }).success, endpoint).toBe(false);
  }
});

const SEND = { version: 1, type: 'send', requestId: '1', text: 'Hello' };
const IMAGE = { name: 'fixture.png', mediaType: 'image/png', base64: 'Zg==' };
it.each([
  ['a text send', SEND, true],
  ['an image-only send', { ...SEND, text: '', images: [IMAGE] }, true],
  ['a blank send', { ...SEND, text: '  ' }, false],
  ['a blank send with an empty image list', { ...SEND, text: '  ', images: [] }, false],
  ['another protocol version', { ...SEND, version: 2 }, false],
  ['a command without a request ID', { version: 1, type: 'stop' }, false],
])('a command is checked: %s', (_name, command, valid) => {
  const parsed = embedCommand.safeParse(command);
  expect(parsed.success).toBe(valid);
  expect(parsed.data).toEqual(valid ? command : undefined);
});
