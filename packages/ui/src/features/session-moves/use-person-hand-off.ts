import { useState } from 'react';
import type { CloudMember } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { MoveReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { projectAccess } from '../cloud/workspace';
import type { HandOffRequest } from './hand-off-request';
import { decideMoveRequest } from './move-requests';
import { handoffsApi, refreshOffers } from './offers';
import { offerSource, reviewForPerson } from './person-transfer';
import { describeProblem, type Problem } from './review-rules';
import type { MoveSource } from './rows';

export interface PersonPlan {
  member: CloudMember;
  source: MoveSource;
  sourceId: string;
  review: MoveReview;
  /** Sent again on a retry, so one review makes one offer. */
  requestId: string;
}

export function usePersonHandOff(request: HandOffRequest, read: () => MoveSource, close: () => void) {
  const [plan, setPlan] = useState<PersonPlan>();
  const [error, setError] = useState<Problem>();
  const [busy, setBusy] = useState(false);

  async function attempt(work: () => Promise<void>) {
    setBusy(true);
    setError(undefined);
    try {
      await work();
    } catch (e) {
      setError(describeProblem(e));
    } finally {
      setBusy(false);
    }
  }

  const review = (member: CloudMember) =>
    attempt(async () => {
      const source = read();
      const [sourceId, reviewed] = await Promise.all([offerSource(request.chatId), reviewForPerson(request.chatId)]);
      setPlan({ member, source, sourceId, review: reviewed, requestId: crypto.randomUUID() });
    });

  const send = ({ member, source, sourceId, requestId }: PersonPlan) =>
    attempt(async () => {
      read();
      const access = projectAccess(request.localId);
      if (!access) throw new Error('Reconnect to this project to hand the chat off.');
      const { account, project } = access;
      const offer = { sourceId, recipientId: member.membershipId, title: source.title, requestId };
      await handoffsApi(account, project.id).create(offer);
      if (request.suggestion)
        await decideMoveRequest(request.chatId, request.suggestion.requestId, 'accepted').catch(() => undefined);
      await refreshOffers(account, project.id).catch(() => undefined);
      close();
    });

  return { plan, error, busy, review, send, back: () => setPlan(undefined) };
}
