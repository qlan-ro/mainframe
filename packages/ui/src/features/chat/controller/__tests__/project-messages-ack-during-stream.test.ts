/**
 * A trailing USER message must not stop the running-status search: the tail
 * walk looks backward for the nearest ASSISTANT message, not literally the
 * last entry in `state.messages` — an acked user bubble that lands after
 * the streaming assistant turn (order is server-authoritative, taken
 * verbatim from `transcript.updated`) must not steal or block the "running"
 * status from the assistant still streaming ahead of it.
 */
import { describe, it, expect } from 'vitest';
import type { MainframeCapabilities } from '@qlan-ro/mainframe-types';
import { AcpSessionAttachment } from '../acp-session-attachment';
import { makeHost } from './acp-attachment-support';
import { makeFakeAcpClient } from './acp-test-kit';
import type { TranscriptMessageLike } from '@qlan-ro/mainframe-client-core/transcript/view-model/transcript-message';
import {
  reduceChatThreadState,
  createChatThreadState,
} from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { projectChatThreadMessages } from '../project-messages.js';

const asst = (id: string): TranscriptMessageLike => ({
  id,
  role: 'assistant',
  content: [{ type: 'text', text: 'streaming…' }],
});
const user = (id: string): TranscriptMessageLike => ({ id, role: 'user', content: [{ type: 'text', text: id }] });

describe('ack-during-stream — a trailing user bubble does not block the assistant running status', () => {
  it('the assistant ahead of a trailing user message still shows running; the user message never does', () => {
    let state = createChatThreadState('c1');
    state = reduceChatThreadState(state, { type: 'run.started' });
    // Server order: assistant streaming, then a just-acked user bubble at the tail.
    state = reduceChatThreadState(state, { type: 'transcript.updated', messages: [asst('a1'), user('q')] });

    expect(state.messages.map((m) => m.id)).toEqual(['a1', 'q']);

    const projected = projectChatThreadMessages(state);
    const a1 = projected.find((m) => m.id === 'a1') as { status?: { type?: string } };
    const q = projected.find((m) => m.id === 'q') as { status?: { type?: string } };

    expect(a1.status?.type).toBe('running');
    expect(q.status?.type ?? 'complete').not.toBe('running');
  });
});

it.each<MainframeCapabilities>([
  { authoritativeItemStreaming: false },
  { replayComplete: true, itemCreationMarkers: true },
])('retains the acknowledgment fallback after binding negotiated legacy capabilities %j', (capabilities) => {
  let state = createChatThreadState('c1');
  const { host } = makeHost();
  host.dispatch = (event) => {
    state = reduceChatThreadState(state, event);
  };
  const attachment = new AcpSessionAttachment(host);
  attachment.bindClient(makeFakeAcpClient({ capabilities: { authoritativeItemStreaming: true } }));
  attachment.bindClient(makeFakeAcpClient({ capabilities }));
  state = reduceChatThreadState(state, { type: 'run.started' });
  state = reduceChatThreadState(state, { type: 'transcript.updated', messages: [asst('a1'), user('q')] });
  const messages = projectChatThreadMessages(state);
  expect(state.authoritativeItemStreaming).toBe(false);
  expect(messages[0]!.status?.type).toBe('running');
  expect(messages[1]).not.toHaveProperty('status');
  attachment.dispose();
});
