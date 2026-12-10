import { expect, it } from 'vitest';
import { initializeRequest, parseCapabilities } from '../src/acp-capability-state';

it('keeps valid capabilities and extension keys beside a malformed capability', () => {
  const capabilities = { queuedPrompts: true, heartbeatIntervalMs: 'fast', futureExtension: 3 };
  expect(
    parseCapabilities({
      protocolVersion: 2,
      info: { name: 'test-daemon', version: '1.0.0' },
      _meta: { '_mainframe.dev': capabilities },
    }),
  ).toEqual({ queuedPrompts: true, futureExtension: 3 });
});

it('opts into turn rows and compressed replay, and into binary history only where it can be inflated', () => {
  const flags = (binary: boolean) =>
    initializeRequest({ name: 'x', version: '1' }, binary)._meta!['_mainframe.dev'] as Record<string, unknown>;
  expect(flags(true)).toMatchObject({ turnRows: true, compressedReplay: true, binaryHistoryFrames: true });
  expect(flags(false)).not.toHaveProperty('binaryHistoryFrames');
});
