import { parseCapabilities } from '../src/acp-capability-state';
import type { InitializeResponse } from '@qlan-ro/mainframe-types';

it('keeps valid capabilities and extension keys beside a malformed capability', () => {
  const response: InitializeResponse = {
    protocolVersion: 2,
    info: { name: 'test-daemon', version: '1.0.0' },
    _meta: { '_mainframe.dev': { queuedPrompts: true, heartbeatIntervalMs: 'fast', futureExtension: 3 } },
  };

  expect(parseCapabilities(response)).toEqual({ queuedPrompts: true, futureExtension: 3 });
});
