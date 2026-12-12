/** An `AcpSessionPlane` over the fake ACP client, and what it dispatched. */
import type {
  MainframeCapabilities,
  ResumeSessionResponse,
  RevisionCursor,
  SessionUpdate,
} from '@qlan-ro/mainframe-types';
import type { ChatStateEvent } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';
import { AcpSessionPlane } from '../acp-session-plane';
import { CHAT_ID, flushMicrotasks, makeFakeAcpClient, type FakeAcpClient } from './acp-test-kit';

export const STAGED: MainframeCapabilities = { itemCreationMarkers: true, replayComplete: true };

export const chunk = (messageId: string, text = 'x'): SessionUpdate => ({
  sessionUpdate: 'agent_message_chunk',
  messageId,
  content: { type: 'text', text },
});

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
}

/** Holds every later `session/resume` open: `[n](meta)` answers the nth. */
export function holdReplies({ client }: { client: FakeAcpClient }) {
  const answers: Array<(meta?: FakeAcpClient['nextResumeMeta']) => Promise<void>> = [];
  client.resume = (sessionId, _cwd, cursor) => {
    const reply = deferred<ResumeSessionResponse>();
    client.resumeCalls.push({ sessionId, cursor });
    answers.push(async (meta) => {
      reply.resolve((meta ? { _meta: { '_mainframe.dev': meta } } : {}) as ResumeSessionResponse);
      await flushMicrotasks();
    });
    return reply.promise;
  };
  return answers;
}

export function planeRig(capabilities: MainframeCapabilities | null = STAGED) {
  const client = makeFakeAcpClient({ capabilities });
  const events: ChatStateEvent[] = [];
  const plane = new AcpSessionPlane({
    getChatId: () => CHAT_ID,
    dispatch: (event) => void events.push(event),
    isDisposed: () => false,
  });
  const transcripts = () => events.flatMap((event) => (event.type === 'transcript.updated' ? [event.messages] : []));
  return {
    client,
    plane,
    events,
    say: (messageId: string, text = messageId, meta: object = {}) =>
      client.emitUpdate(CHAT_ID, {
        sessionUpdate: 'agent_message',
        messageId,
        content: [{ type: 'text', text }],
        _meta: { '_mainframe.dev': { created: true, ...meta } },
      }),
    turn: (state: 'running' | 'idle') => client.emitUpdate(CHAT_ID, { sessionUpdate: 'state_update', state }),
    complete: (aborted = false) => client.emitReplayComplete(CHAT_ID, aborted),
    /** The item ids of every transcript dispatched, oldest first. */
    published: () => transcripts().map((messages) => messages.map((message) => message.id)),
    /** The first part of an item, as last dispatched. */
    part: (id: string) => {
      const message = transcripts()
        .slice(-1)[0]
        ?.find((candidate) => candidate.id === id);
      return (message?.content as unknown as Array<{ text?: string; status?: unknown }>)[0]!;
    },
    /** What each `session/resume` asked to replay from. */
    cursors: () => client.resumeCalls.map(({ cursor }) => cursor),
  };
}

export type PlaneRig = ReturnType<typeof planeRig>;

/** A rig whose first full replay published `ids`; its events and resumes count from there. */
export async function attachedRig({
  ids = ['base'],
  capabilities = STAGED,
  settled = false,
  cursor,
}: {
  ids?: string[];
  capabilities?: MainframeCapabilities | null;
  /** The replay says the turn is over, so a later resume asks from its last item. */
  settled?: boolean;
  cursor?: RevisionCursor;
} = {}): Promise<PlaneRig> {
  const rig = planeRig(capabilities);
  rig.client.nextResumeMeta = { itemCount: ids.length, fullReplay: true, cursor };
  const attached = rig.plane.attach(rig.client);
  await flushMicrotasks();
  for (const id of ids) rig.say(id);
  if (settled) rig.turn('idle');
  if (capabilities?.replayComplete) rig.complete();
  await attached;
  rig.client.nextResumeMeta = undefined;
  rig.client.resumeCalls.length = 0;
  rig.events.length = 0;
  return rig;
}
