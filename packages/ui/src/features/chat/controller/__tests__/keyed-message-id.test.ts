// @vitest-environment jsdom
/** The id a keyed send's message takes matches the daemon's `keyed_message_id`, byte for byte. */
import { expect, it } from 'vitest';
import { keyedMessageId } from '../keyed-message-id';

// Derived outside this code from the daemon's recipe (`acp_ws/prompts/admit.rs`).
it.each([
  ['chat-1', 'key-1', '0d23ca22-89e8-8a7f-b6b2-e39ca2ab34ef'],
  ['chat-1', 'key-2', '88086cf0-4959-8793-a952-78667f75dae5'],
  ['9f1c2e7a-chat', '3b2a6c1e-5f4d-4e8a-9c7b-1d2e3f4a5b6c', '312f46e1-766f-8266-874e-2fa3a04f37ef'],
])('derives the daemon’s message id for session %s and key %s', async (session, key, id) => {
  expect(await keyedMessageId(session, key)).toBe(id);
});
