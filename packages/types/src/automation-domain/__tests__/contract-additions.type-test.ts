import { expectTypeOf } from 'vitest';
import type {
  AutomationStep,
  SchedulePattern,
  ScheduleTrigger,
  SetVariableStep,
  WebhookTrigger,
} from '../../automation.js';

const once: SchedulePattern = { type: 'once', at: '2026-08-01T14:00' };
expectTypeOf(once).toExtend<{ type: 'once'; at: string }>();

const webhook = { id: 'trigger-hook', kind: 'webhook', hookId: 'hook-1' } satisfies WebhookTrigger;
expectTypeOf<NonNullable<WebhookTrigger['registration']>['lastDeliveryAt']>().toEqualTypeOf<string | null>();

const scheduled: ScheduleTrigger = { id: 'trigger-once', kind: 'schedule', schedule: once, onMissed: 'skip' };
const registered: WebhookTrigger = {
  ...webhook,
  registration: { hookId: 'hook-1', url: 'https://example.org/hook', lastDeliveryAt: null },
};
const step: SetVariableStep = { kind: 'set_variable', id: 'set-1', name: 'release_notes', value: ['v2 ships'] };
expectTypeOf<Extract<AutomationStep, { kind: 'set_variable' }>>().toEqualTypeOf<SetVariableStep>();
void [scheduled, registered, step];
