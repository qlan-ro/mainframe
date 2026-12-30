import { PROMPT_REFUSED } from '@qlan-ro/mainframe-types';
import { AttachmentsNotHonored, NotSentError } from '@qlan-ro/mainframe-client-core';
import { afterEach, expect, it } from 'vitest';
import { getActiveDaemon, setActiveDaemon } from '@/lib/daemon/active-daemon';
import { sendFailureReason, sendRefusal } from '../describe-send-error';

const local = getActiveDaemon();
afterEach(() => setActiveDaemon(local));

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

it('names the worker that did not take the message, and where to pair it again', () => {
  setActiveDaemon({ id: 'studio', kind: 'remote', label: 'Studio', baseUrl: 'https://studio.test', token: 'old' });
  const unauthorized = Object.assign(new Error('raw'), { status: 401 });
  expect(sendFailureReason(unauthorized)).toBe(
    'Studio no longer knows this Mac. Pair it again in Account and workers.',
  );
  expect(sendFailureReason(new TypeError('Failed to fetch'))).toBe(
    'Studio can’t be reached. Check that it is online, then send again.',
  );
  expect(sendRefusal(new NotSentError('connection closed'))).toBe('the connection to Studio was lost.');
  expect(sendRefusal(new AttachmentsNotHonored())).toBe(
    'Studio can’t take attachments until Mainframe is updated there.',
  );
});

it('names this computer’s own Mainframe once when it can’t take attachments', () => {
  expect(sendRefusal(new AttachmentsNotHonored())).toBe('Mainframe can’t take attachments until it is updated.');
});
