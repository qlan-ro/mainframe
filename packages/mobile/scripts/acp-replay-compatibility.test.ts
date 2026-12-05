// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { BASE, smokeSession, reconnectAndWake } from './acp-smoke-kit';

describe.skipIf(!BASE)('isolated facade capability compatibility', () => {
  it('verifies runtime identity and completes replay under the advertised independent capabilities', async () => {
    const smoke = await smokeSession();
    try {
      expect(smoke.sink.publications).toHaveLength(1);
      expect(smoke.sink.publications[0]).toMatchObject({ messages: [], historyLoaded: true });
      await reconnectAndWake(smoke);
      expect(smoke.sink.publications.length).toBeGreaterThanOrEqual(4);
      expect(smoke.sink.messages).toEqual([]);
    } finally {
      smoke.close();
    }
  }, 60_000);
});
