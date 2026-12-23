import { useEffect, useState } from 'react';
import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { CheckoutReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { mfToast } from '@/lib/toast';
import type { Account } from '../cloud/account';
import { RelayRefused } from '../cloud/relay-device';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import type { DestinationClient, MoveDestination } from './destinations';
import { handoffsApi, refreshOffers } from './offers';
import { showOn } from './open-continuation';
import type { TakeOverReceipt } from './person-transfer';
import { describeProblem, type Problem } from './review-rules';
import type { MoveChoice } from './use-move-dialog';
import { useWorkerConnection } from './use-worker-connection';

export interface Arrived {
  receipt: TakeOverReceipt;
  checkout: CheckoutReview;
}

/** One signed-in step at a time, with what went wrong in the last one. */
function useAttempt(offer: CloudHandoffOffer, account: Account | undefined) {
  const [error, setError] = useState<Problem>();
  const [busy, setBusy] = useState(false);
  const [refusal, setRefusal] = useState<RelayRefusal>();
  async function attempt(work: (signedIn: Account) => Promise<void>) {
    if (!account) return;
    setBusy(true);
    setError(undefined);
    try {
      await work(account);
      setRefusal(undefined);
    } catch (e) {
      if (e instanceof RelayRefused && e.refusal) return setRefusal(e.refusal);
      setRefusal(undefined);
      // A conflict means the offer changed: the refreshed offer says how.
      if (e instanceof CloudError) await refreshOffers(account, offer.projectId).catch(() => undefined);
      setError(describeProblem(e));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, setError, refusal, attempt };
}

/** Drops the copy of a chat its owner took back before it was completed. */
function useDiscard(offer: CloudHandoffOffer, arrived: Arrived | undefined, client: DestinationClient | undefined) {
  const withdrawn = offer.status === 'withdrawn' ? arrived : undefined;
  useEffect(() => {
    if (!withdrawn || !client) return;
    const { projectId, moveId, fingerprint } = withdrawn.receipt;
    client.moves.discard(projectId, { moveId, fingerprint }).catch(() => undefined);
  }, [withdrawn, client]);
}

/** Accept in Cloud, copy to the chosen worker, let the person look, then complete the offer and make it their chat. */
export function useTakeOver(offer: CloudHandoffOffer, account: Account | undefined, close: () => void) {
  const change = useDaemonSwitch();
  const [dest, setDest] = useState<MoveDestination>();
  const [arrived, setArrived] = useState<Arrived>();
  const [choice, setChoice] = useState<MoveChoice>();
  const { busy, error, setError, refusal, attempt } = useAttempt(offer, account);
  const link = useWorkerConnection(setError);
  const { client } = link;

  async function connect(next: MoveDestination) {
    setDest(next);
    await link.connect(next);
  }

  const copy = (chosen: MoveChoice) =>
    attempt(async (signedIn) => {
      if (!client) return;
      setChoice(chosen);
      const api = handoffsApi(signedIn, offer.projectId);
      const accepted = offer.status === 'accepted' ? offer : await api.accept(offer.id);
      await refreshOffers(signedIn, offer.projectId).catch(() => undefined);
      const projectId = 'projectId' in chosen ? chosen.projectId : null;
      const receipt = await client.takeOver({ offer: accepted, projectId, adapterId: chosen.adapterId });
      const { moveId, fingerprint } = receipt;
      setArrived({ receipt, checkout: await client.moves.reviewCheckout(receipt.projectId, { moveId, fingerprint }) });
    });

  const finish = ({ receipt, checkout }: Arrived) =>
    attempt(async (signedIn) => {
      if (!client || !dest || !change) return;
      const { projectId, moveId, fingerprint } = receipt;
      if (offer.status !== 'completed') await handoffsApi(signedIn, offer.projectId).complete(offer.id);
      const reviewedFingerprint = checkout.git.manifest.fingerprint;
      const chat = await client.moves.activate(projectId, { moveId, fingerprint, reviewedFingerprint });
      await refreshOffers(signedIn, offer.projectId).catch(() => undefined);
      await showOn(dest, client.target, chat.id, change);
      mfToast.success(`“${offer.title}” is yours now`, { description: 'Your agent starts when you send a message.' });
      close();
    });

  useDiscard(offer, arrived, client);
  const trust = async () => {
    if (!client || !refusal || !choice) return;
    await client.trust(refusal.peer);
    void copy(choice);
  };
  const device = refusal && choice && { refusal, trust, retry: () => void copy(choice) };
  return { dest, client, arrived, error, busy, device, connect, copy, finish };
}
