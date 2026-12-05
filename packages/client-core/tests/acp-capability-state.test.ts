import { parseCapabilities } from '../src/acp-capability-state';
import type { InitializeResponse } from '@qlan-ro/mainframe-types';

it('keeps valid capabilities and extension keys beside a malformed capability', () => {
  const response = {
    _meta: { '_mainframe.dev': { queuedPrompts: true, heartbeatIntervalMs: 'fast', futureExtension: 3 } },
  } as InitializeResponse;

  expect(parseCapabilities(response)).toEqual({ queuedPrompts: true, futureExtension: 3 });
});
