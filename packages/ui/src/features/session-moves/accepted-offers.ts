/** What the sender's workers said about chats somebody accepted: on their way, or held up. */
import { create } from 'zustand';
import type { HandoffHoldUp } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { HandoffPrepared } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { refusalProblem, type Problem } from './review-rules';

type Blocked = Extract<HandoffPrepared, { state: 'blocked' }>;

/** The chat to open, where its owner settles what holds it up. */
export interface AcceptedOffer {
  chatId: string;
  workerId: string;
  prepared: HandoffPrepared;
}

export const useAcceptedOffers = create<{ byOffer: Readonly<Record<string, AcceptedOffer>> }>(() => ({ byOffer: {} }));

export const acceptedOffers = {
  of: (offerId: string) => useAcceptedOffers.getState().byOffer[offerId]?.prepared,
  set: (offerId: string, offer: AcceptedOffer) =>
    useAcceptedOffers.setState(({ byOffer }) => ({ byOffer: { ...byOffer, [offerId]: offer } })),
  drop: (offerId: string) =>
    useAcceptedOffers.setState((state) => {
      if (!(offerId in state.byOffer)) return state;
      const byOffer = { ...state.byOffer };
      delete byOffer[offerId];
      return { byOffer };
    }),
  clear: () => useAcceptedOffers.setState({ byOffer: {} }),
};

/** By what the worker says the chat is busy with. */
const BUSY: Record<string, string> = {
  'pending request': 'once you answer the agent',
  'queued messages': 'once the queued messages are sent',
  'background tasks': 'once its background work has ended',
  'delegated work': 'once its delegated work is done',
  'undelivered results': 'once its delegated work is done',
};
export const busyUntil = ({ message }: Blocked) => BUSY[message] ?? 'once the agent is done';

export const holdUpProblem = ({ code, message }: Blocked): Problem => refusalProblem(code, message);

/** For the recipient, who learns the kind of trouble and nothing about the content. */
const HOLD_UPS: Record<HandoffHoldUp, (from: string) => string> = {
  busy: (from) => `The agent is still working in ${from}’s session. It comes over when that’s done, with the result.`,
  review: (from) => `Something new came up in the session. ${from} has to check it before it can be sent.`,
  files: (from) => `The session has a changed file that can’t be sent. ${from} has to sort that out first.`,
  size: (from) => `The changes are too large to send. ${from} has to push them first.`,
  git: (from) => `${from}’s Git repository isn’t in a state that can be sent. ${from} has to sort that out first.`,
  other: (from) => `The session can’t be sent as it is. ${from} has to sort that out first.`,
};
export const holdUpText = (by: HandoffHoldUp, from: string) => HOLD_UPS[by](from);
