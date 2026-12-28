import { expect, it } from 'vitest';
import type { Credentials } from '../use-credentials';
import { removalWarning } from '../AutomationCredentials';

const automation = (name: string, credential: string) => ({
  name,
  definition: { steps: [{ kind: 'run_action', credential }] },
});
const AGAIN = 'until you connect GitHub again.';

it.each([
  ['github', [], `Its value is deleted. Your linked issues stop syncing ${AGAIN}`],
  [
    'github',
    [automation('Weekly digest', 'github')],
    `Its value is deleted. “Weekly digest” fails at its GitHub step and your linked issues stop syncing ${AGAIN}`,
  ],
  [
    'notion',
    [automation('A', 'notion'), automation('B', 'notion'), automation('C', 'github')],
    'Its value is deleted. “A” and “B” fail at their Notion step until you connect Notion again.',
  ],
  ['notion', [], 'Its value is deleted. No automation uses it.'],
  ['notion', null, 'Its value is deleted. We couldn’t check which automations will stop.'],
])('says what breaks when the %s key goes, with %j', (label, automations, expected) => {
  expect(removalWarning({ automations } as unknown as Credentials, label)).toBe(expected);
});
