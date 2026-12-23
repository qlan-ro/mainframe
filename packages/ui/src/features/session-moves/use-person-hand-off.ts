import { useRef, useState } from 'react';
import type { PrivateForkRow } from '@qlan-ro/mainframe-types';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { projectAccess } from '../cloud/workspace';
import { hasUnsentMessage } from '../sessions/new-thread/draft-carry';
import type { HandOffRequest } from './hand-off-request';
import { readTogether } from './move-flow';
import { acceptMoveRequest } from './move-requests';
import { refreshOffers } from './offers';
import { rememberHolder } from './outgoing-offers';
import { activeHandoffs } from './person-transfer';
import { describeProblem, type Problem } from './review-rules';
import { createOffer, noteAgreed, OfferRefused, type NewOffer } from './send-offer';
import { requireWorker, sourceMoves } from './status';

export interface PersonPlan extends NewOffer {
  member: CloudMember;
  rows: PrivateForkRow[];
  /** The composer held a message that was not sent. */
  unsent: boolean;
}

function accessTo(localId: string) {
  const access = projectAccess(localId);
  if (!access) throw new Error('Reconnect to this project to hand the chat off.');
  return access;
}

/** Cloud's name for the chat once a plan is noted, so a retry after a lost answer doesn't note it again. */
function useKept() {
  const kept = useRef(new Map<string, string>());
  return {
    async of(plan: PersonPlan, take: () => Promise<string>) {
      const sourceId = kept.current.get(plan.requestId) ?? (await take());
      kept.current.set(plan.requestId, sourceId);
      return sourceId;
    },
    forget: (plan: PersonPlan) => kept.current.delete(plan.requestId),
  };
}

export function usePersonHandOff({ chatId, localId, suggestion }: HandOffRequest, close: () => void) {
  const [plan, setPlan] = useState<PersonPlan>();
  const [error, setError] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [workerId] = useState(() => getActiveDaemon().id);
  const kept = useKept();

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      requireWorker(workerId);
      await work();
    } catch (e) {
      setError(describeProblem(e));
    } finally {
      setBusy(false);
    }
  }

  const review = (member: CloudMember) =>
    attempt(async () => {
      const { chat, reviewed } = await readTogether(
        () => sourceMoves().conversation(chatId),
        () => activeHandoffs().source.review(chatId),
      );
      const { title, rows } = chat;
      const recipientId = member.membershipId;
      const unsent = hasUnsentMessage(chatId);
      setPlan({ chatId, title, rows, unsent, member, recipientId, review: reviewed, requestId: crypto.randomUUID() });
    });

  /** `replaces` is the open offer the owner was told this ends. */
  const send = (plan: PersonPlan, replaces?: string) =>
    attempt(async () => {
      const offered = { ...plan, replaces };
      const { account, project } = accessTo(localId);
      const sourceId = await kept.of(offered, () => noteAgreed(account, project, offered));
      const offer = await createOffer(account, project, offered, sourceId).catch((e: unknown) => {
        if (e instanceof OfferRefused) kept.forget(offered);
        throw e;
      });
      rememberHolder(offer.id, workerId);
      if (suggestion) await acceptMoveRequest(chatId, suggestion.requestId, offer.id).catch(() => undefined);
      await refreshOffers(account, project.id).catch(() => undefined);
      close();
    });

  return { plan, error, busy, review, send, back: () => setPlan(undefined) };
}
