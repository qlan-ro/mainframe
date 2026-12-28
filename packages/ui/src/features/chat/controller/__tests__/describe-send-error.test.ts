import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';
import { expect, it } from 'vitest';
import { sendRefusal } from '../describe-send-error';

it.each([
  [
    'shared file',
    'A file reference can’t be sent to a shared session, where teammates can read it. Remove the file and send again.',
  ],
  ['unavailable instructions', 'This session’s instructions couldn’t be read, so the message was not sent. Try again.'],
  ['unconfirmed worker grant', 'Access to this project worker could not be confirmed, so the message was not queued.'],
  ['a restart for an update', 'Mainframe is restarting to finish an update. Send the message again in a moment.'],
])('keeps the worker’s recovery instructions for a refused prompt with %s', (_, reason) => {
  const refusal = { code: PROMPT_REFUSED, data: { '_mainframe.dev': { reason, neverDelivered: true } } };
  expect(sendRefusal(refusal)).toBe(reason);
});
