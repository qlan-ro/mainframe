/** The tokens a definition's triggers produce — split out of tokens.ts to stay under the file-size limit. */
import type { AutomationEventName, AutomationTrigger } from '../automation.js';
import { TOKEN_STEP_TRIGGER } from '../automation.js';
import type { TokenDescriptor } from './tokens.js';

const EVENT_RESULT_DESCRIPTION: Record<AutomationEventName, string> = {
  'session.finished': "How the session ended: completed, error or interrupted. It is not the agent's reply.",
  'automation.finished': "What the other automation's last step returned.",
  'automation.failed': 'The error the other automation stopped with.',
};

/**
 * Curated event triggers produce `result`, and a finished chat its `chatId` too
 * (automation.ts's doc comment). Webhook triggers produce a `payload` object dug
 * into via `field` — its shape is only known once a sample is captured (editor
 * concern, not modeled here). Schedule triggers produce nothing.
 */
export function triggerTokens(triggers: AutomationTrigger[]): TokenDescriptor[] {
  const out: TokenDescriptor[] = [];
  for (const trigger of triggers) {
    if (trigger.kind === 'event') {
      out.push({
        ref: { stepId: TOKEN_STEP_TRIGGER, output: 'result' },
        label: 'Result',
        type: 'text',
        sourceKind: 'trigger',
        source: 'Trigger',
        description: EVENT_RESULT_DESCRIPTION[trigger.event],
      });
      if (trigger.event === 'session.finished') {
        out.push({
          ref: { stepId: TOKEN_STEP_TRIGGER, output: 'chatId' },
          label: 'Session',
          type: 'text',
          sourceKind: 'trigger',
          source: 'Trigger',
        });
      }
    } else if (trigger.kind === 'webhook') {
      out.push({
        ref: { stepId: TOKEN_STEP_TRIGGER, output: 'payload' },
        label: 'Payload',
        type: 'object',
        sourceKind: 'trigger',
        source: 'Trigger',
      });
    }
  }
  return out;
}
