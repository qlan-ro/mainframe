/**
 * What the owner typed or chose in a request's card and hasn't sent. A dropped connection takes the card
 * away, and the daemon asks the same thing again once it is back, also when the
 * answer itself got lost, so an answered request keeps its draft too. In memory only, for the latest requests.
 */
import type { ControlRequest, ExecutionMode } from '@qlan-ro/mainframe-types';
import type { QuestionPick } from './answers';

export interface PlanDraft {
  /** Missing while the card follows the message box. */
  execMode?: ExecutionMode;
  clearContext: boolean;
  revising: boolean;
  feedback: string;
}
export interface QuestionDraft {
  item: string;
  picks: QuestionPick[];
}

const MOST = 20;

type About = (request: ControlRequest) => unknown;

/** `about`: what was asked, because a provider may number its requests from 1 again after a restart. */
function draftsOf<T>(about: About) {
  const keyOf = (chatId: string | undefined, request: ControlRequest) =>
    JSON.stringify([chatId, request.toolUseId, request.toolName, about(request)]);
  const drafts = new Map<string, T>();
  return {
    read: (chatId: string | undefined, request: ControlRequest) => drafts.get(keyOf(chatId, request)),
    keep(chatId: string | undefined, request: ControlRequest, draft: T) {
      const key = keyOf(chatId, request);
      drafts.delete(key);
      drafts.set(key, draft);
      if (drafts.size > MOST) drafts.delete(drafts.keys().next().value!);
    },
    clear: () => drafts.clear(),
  };
}

export const planDrafts = draftsOf<PlanDraft>(({ input }) => input.plan);
export const questionDrafts = draftsOf<QuestionDraft>(({ input }) => input);
