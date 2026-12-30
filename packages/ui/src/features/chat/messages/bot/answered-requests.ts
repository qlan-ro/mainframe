/** What the person answered in a bot's chat, for as long as the window lives: the transcript keeps no record of it. */
import { create } from 'zustand';
import type { ControlResponse } from '@qlan-ro/mainframe-types';
import type { ChatPermissionEntry } from '@qlan-ro/mainframe-client-core/controller/chat-thread-state';

export interface AnsweredRequest {
  id: string;
  /** The message it stands under. */
  messageId: string;
  /** The words that asked, which stay too. */
  textKey?: string;
  allowed: boolean;
  words: string;
  subject: string;
}

export const useAnsweredRequests = create<{
  byMessage: Readonly<Record<string, readonly AnsweredRequest[]>>;
  texts: ReadonlySet<string>;
  add: (request: AnsweredRequest) => void;
}>((set) => ({
  byMessage: {},
  texts: new Set(),
  add: (request) =>
    set(({ byMessage, texts }) => ({
      texts: request.textKey ? new Set(texts).add(request.textKey) : texts,
      byMessage: { ...byMessage, [request.messageId]: [...(byMessage[request.messageId] ?? []), request] },
    })),
}));

/** Undefined for a question or a plan: their answers are in the transcript. */
export function answeredWords(entry: ChatPermissionEntry, response: ControlResponse, optionId?: string) {
  const { toolName, input } = entry.request;
  if (toolName === 'AskUserQuestion' || toolName === 'ExitPlanMode') return undefined;
  const allowed = response.behavior === 'allow';
  const always = entry.options.find((option) => option.optionId === optionId)?.kind === 'allow_always';
  const subject = [input.command, input.file_path].find((value) => typeof value === 'string' && value.trim());
  return {
    allowed,
    words: allowed ? (always ? 'You always allow' : 'You allowed once') : 'You didn’t allow',
    subject: typeof subject === 'string' ? subject.trim().split('\n')[0]! : toolName.replace(/^mcp__/, ''),
  };
}
