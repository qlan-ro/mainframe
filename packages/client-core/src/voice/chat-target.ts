import type { PromptSubmission } from '../controller/acp-prompt-submissions';
import type { ChatThreadState } from '../controller/chat-thread-state';
import { NotSentError } from '../not-sent-error';
import { parseAgentText } from '../transcript/markers/agent-message';
import { userMessageWireId } from '../transcript/view-model/entity-key';
import { messageMeta, type TranscriptMessageLike } from '../transcript/view-model/transcript-message';
import type { SendResult, TargetEvent, VoiceReply, VoiceTarget } from './ports';

export const AGENT_ERROR = 'The agent reported an error. It is on screen.';

/** Withdrawals the person asked for, on any device: what they removed stays removed. */
const REMOVED = new Set(['removed', 'request_cancel']);

export interface VoiceChatState {
  /** A user message carries its wire id, the one a send is answered with. */
  readonly messages: readonly TranscriptMessageLike[];
  readonly running: boolean;
  readonly waiting: boolean;
}

/** A client's own access to one chat: an ordinary session, a private bot, a coordinator or the assistant. */
export interface VoiceChatSource {
  readonly chatId: string;
  /** The client's normal send, with its context and queueing, under `key` as the idempotency key. */
  submit(text: string, key: string): Promise<PromptSubmission>;
  stop(): Promise<void>;
  getState(): VoiceChatState;
  /** Keeps the chat live until unsubscribed, also while another chat is open. */
  subscribe(listener: () => void): () => void;
}

/** The transcript lists messages under their container id. */
const withWireId = (message: TranscriptMessageLike): TranscriptMessageLike =>
  message.role === 'user' && message.id !== undefined ? { ...message, id: userMessageWireId(message.id) } : message;

export function voiceChatState(state: ChatThreadState): VoiceChatState {
  return {
    messages: state.messages.map(withWireId),
    running: state.runState.type === 'running' || state.runState.type === 'cancelling',
    waiting: Object.keys(state.interactions.permissions).length > 0,
  };
}

/** The prose of one assistant message, and nothing else it holds. */
function repliesIn(message: TranscriptMessageLike, at: { sentKey: string; last: boolean; running: boolean }) {
  const { sentKey } = at;
  const meta = messageMeta(message);
  if (meta?.errorText !== undefined) return [{ id: `${message.id}#error`, sentKey, text: AGENT_ERROR, done: true }];
  if (typeof message.content === 'string') return [];
  const parts = message.content;
  return parts.flatMap((part, index): VoiceReply[] => {
    if (part.type !== 'text' || !part.text.trim()) return [];
    const streaming = part.status ? part.status.type === 'running' : at.last && index === parts.length - 1;
    const id = meta?.partKeys?.[index] ?? `${message.id}#${index}`;
    return [{ id, sentKey, text: part.text, done: !streaming || !at.running }];
  });
}

const textOf = ({ content }: TranscriptMessageLike): string =>
  typeof content === 'string' ? content : content.map((part) => (part.type === 'text' ? part.text : '')).join('');

/** Whether Mainframe wrote this user message, such as a delegated task's result, and no person did. */
const isInjected = (message: TranscriptMessageLike): boolean => parseAgentText(textOf(message)) !== null;

/** A message the chat sends itself. Voice never learns its id, so its words have to tell. */
interface Expected {
  readonly key: string;
  readonly text: string;
  /** The last message before it: an earlier one with the same words is not this one. */
  readonly after: string | undefined;
}

const plain = (text: string) => text.replace(/\s+/g, ' ').trim();

/** Adds the expected messages that have arrived to `keys`, and returns the others. */
function claim(messages: VoiceChatState['messages'], expected: readonly Expected[], keys: Map<string, string>) {
  return expected.filter(({ key, text, after }) => {
    const later = messages.slice(messages.findIndex(({ id }) => id === after) + 1);
    const found = later.find(
      (message) => message.role === 'user' && !keys.has(message.id ?? '') && plain(textOf(message)) === text,
    );
    if (found?.id === undefined) return true;
    keys.set(found.id, key);
    return false;
  });
}

/** `keys` maps the id of each message voice sent to its key. What came before the first of them is not voice's. */
export function voiceReplies({ messages, running }: VoiceChatState, keys: ReadonlyMap<string, string>) {
  const replies: VoiceReply[] = [];
  let sentKey: string | undefined;
  let steps = 0;
  messages.forEach((message, index) => {
    if (message.role === 'user' && !isInjected(message)) {
      // A message typed in between is not voice's, and neither is its answer.
      sentKey = message.id === undefined ? undefined : keys.get(message.id);
      steps = 0;
    }
    if (sentKey === undefined || message.role !== 'assistant') return;
    if (typeof message.content !== 'string') steps += message.content.filter(({ type }) => type === 'tool-call').length;
    replies.push(...repliesIn(message, { sentKey, last: index === messages.length - 1, running }));
  });
  return { replies, steps };
}

async function resultOf(
  submission: PromptSubmission,
): Promise<SendResult & { readonly messageId?: string; readonly refused?: true }> {
  const outcome = await submission.outcome;
  if (outcome.kind === 'inserted') return { kind: 'sent', messageId: outcome.messageId };
  if (outcome.kind === 'uncertain') return { kind: 'uncertain' };
  if (outcome.kind === 'refused') return { kind: 'returned', refused: true };
  if (REMOVED.has(outcome.reason)) return { kind: 'dropped' };
  return { kind: 'returned', ...(outcome.draft && { text: outcome.draft.content }) };
}

export function createChatVoiceTarget(source: VoiceChatSource): VoiceTarget {
  const keys = new Map<string, string>();
  /** They may have arrived, so a later try that does not go out says nothing about them. */
  const unsure = new Set<string>();
  let expected: readonly Expected[] = [];
  const listeners = new Set<(event: TargetEvent) => void>();
  const report = (listener: (event: TargetEvent) => void) => {
    const state = source.getState();
    expected = claim(state.messages, expected, keys);
    const { replies, steps } = voiceReplies(state, keys);
    // Prose first: what the agent said before it asked is heard before "it needs you".
    for (const reply of replies) listener({ type: 'reply', reply });
    listener({ type: 'activity', running: state.running, steps });
    listener({ type: 'attention', waiting: state.waiting });
  };
  return {
    id: source.chatId,
    async send(text, key) {
      try {
        const { messageId, refused, ...result } = await resultOf(await source.submit(text, key));
        if (result.kind === 'uncertain') unsure.add(key);
        // A withdrawal is about the message itself, a refusal only about this try.
        if (refused && unsure.has(key)) return { kind: 'uncertain' };
        if (messageId !== undefined) {
          keys.set(messageId, key);
          // The reply can be on screen before the send's own answer.
          listeners.forEach(report);
        }
        return result;
      } catch (error) {
        if (error instanceof NotSentError && !unsure.has(key)) return { kind: 'returned' };
        unsure.add(key);
        return { kind: 'uncertain' };
      }
    },
    expectReply(text, key) {
      expected = [...expected, { key, text: plain(text), after: source.getState().messages.slice(-1)[0]?.id }];
    },
    follow(listener) {
      listeners.add(listener);
      report(listener);
      const unsubscribe = source.subscribe(() => report(listener));
      return () => {
        listeners.delete(listener);
        unsubscribe();
      };
    },
    stop: () => source.stop(),
  };
}
