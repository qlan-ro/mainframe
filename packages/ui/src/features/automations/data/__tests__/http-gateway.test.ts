/** Most gateway methods delegate 1:1 (covered by `api-automations.test.ts`); these are the ones that transform. */
import { expect, it, vi } from 'vitest';
import type { DaemonEvent } from '../../contract';

const ws = vi.hoisted(() => ({ emit: (_event: DaemonEvent) => {}, unsubscribe: vi.fn() }));
vi.mock('@/lib/daemon/ws-client', () => ({
  daemonWs: {
    onEvent: (listener: (event: DaemonEvent) => void) => {
      ws.emit = listener;
      return ws.unsubscribe;
    },
  },
}));
vi.mock('@/lib/api/automations', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/api/automations')>()),
  getAutomationRun: async (id: string) => ({ run: { id }, timeline: [{ stepRef: `step-of-${id}` }] }),
  listAutomationCredentialLabels: async () => ({ labels: ['github', 'notion'] }),
}));

import { createHttpGateway } from '../http-gateway';

it('unwraps the run detail and credential label envelopes', async () => {
  const gateway = createHttpGateway();
  expect(await gateway.getRun('run-1')).toEqual({ id: 'run-1' });
  expect(await gateway.getRunTimeline('run-1')).toEqual([{ stepRef: 'step-of-run-1' }]);
  expect(await gateway.listCredentialLabels()).toEqual(['github', 'notion']);
});

it('forwards only automation.* daemon events, until unsubscribed', () => {
  const listener = vi.fn();
  const unsubscribe = createHttpGateway().onEvent(listener);

  const event = { type: 'automation.interaction.resolved', interactionId: 'i1', runId: 'r1' } as const;
  ws.emit({ type: 'chat.updated', chat: { id: 'chat-1' } } as unknown as DaemonEvent);
  ws.emit(event);
  expect(listener.mock.calls).toEqual([[event]]);

  unsubscribe();
  expect(ws.unsubscribe).toHaveBeenCalledOnce();
});
