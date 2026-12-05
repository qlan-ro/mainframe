import { afterEach, expect, it, vi } from 'vitest';
import { completeHandshake, harness } from './facade-kit';
import { flush, initializeResult } from './fake-socket';
import { lazyToolImagesActive } from '../capabilities';

afterEach(() => vi.restoreAllMocks());

it.each([
  [true, true],
  [true, false],
  [false, true],
  [false, false],
  ['invalid', true],
  [true, 'invalid'],
  [undefined, undefined],
])('negotiates creation=%s and completion=%s independently', async (creation, completion) => {
  const { client, sockets } = harness();
  const pending = client.ensureConnected();
  await flush();
  await completeHandshake(
    sockets[0]!,
    initializeResult({
      _meta: {
        '_mainframe.dev': {
          itemCreationMarkers: creation,
          replayComplete: completion,
          richPermissionAnswers: true,
          heartbeatIntervalMs: 5000,
        },
      },
    }),
  );
  await pending;
  expect(client.mainframeCapabilities?.itemCreationMarkers).toBe(typeof creation === 'boolean' ? creation : undefined);
  expect(client.mainframeCapabilities?.replayComplete).toBe(typeof completion === 'boolean' ? completion : undefined);
  expect(client.mainframeCapabilities?.richPermissionAnswers).toBe(true);
  expect(client.mainframeCapabilities?.heartbeatIntervalMs).toBe(5000);
  client.disconnect();
});

it('parses the facade opt-in capabilities and ignores invalid ones independently', async () => {
  const { client, sockets } = harness();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const pending = client.ensureConnected();
  await flush();
  await completeHandshake(
    sockets[0]!,
    initializeResult({
      _meta: {
        '_mainframe.dev': {
          revisionCursors: true,
          compressedReplay: true,
          replayResultPreviews: 'yes',
          windowedHistory: true,
          historySearch: false,
          lazyToolImages: true,
        },
      },
    }),
  );
  await pending;
  expect(client.mainframeCapabilities).toMatchObject({
    revisionCursors: true,
    compressedReplay: true,
    windowedHistory: true,
    historySearch: false,
    lazyToolImages: true,
  });
  expect(client.mainframeCapabilities?.replayResultPreviews).toBeUndefined();
});

it('parses windowed history and search independently and ignores non-boolean values', async () => {
  const { client, sockets } = harness();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const pending = client.ensureConnected();
  await flush();
  await completeHandshake(
    sockets[0]!,
    initializeResult({ _meta: { '_mainframe.dev': { windowedHistory: 'yes', historySearch: true } } }),
  );
  await pending;
  expect(client.mainframeCapabilities?.windowedHistory).toBeUndefined();
  expect(client.mainframeCapabilities?.historySearch).toBe(true);
  client.disconnect();
  client.disconnect();
});

it.each([
  [true, true],
  [false, false],
  ['yes', false],
  [undefined, false],
])('treats lazyToolImages=%s as active=%s only when the daemon advertises it back', async (advertised, active) => {
  const { client, sockets } = harness();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  const pending = client.ensureConnected();
  await flush();
  await completeHandshake(
    sockets[0]!,
    initializeResult({ _meta: { '_mainframe.dev': { lazyToolImages: advertised } } }),
  );
  await pending;
  expect(lazyToolImagesActive(client.mainframeCapabilities)).toBe(active);
  client.disconnect();
});
