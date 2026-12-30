import { useEffect, useState } from 'react';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { RelayRefusal } from '@qlan-ro/mainframe-client-core/api/cloud-relay-device';
import type { TakeOverReceipt } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import type { CheckoutReview } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { reloadProjects } from '@/store/projects';
import type { Account } from '../cloud/account';
import { RelayRefused } from '../cloud/relay-device';
import { bindLocalProject, boundProject } from '../cloud/workspace';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { rememberWorkspace } from '../project-workers/known-workspaces';
import { useClone } from './clone-project';
import type { DestinationClient, MoveDestination } from './destinations';
import { Stopped, useLifetime } from './follow';
import { dropHeld } from './held-handoffs';
import { land, type MoveChoice } from './landing';
import { handoffsApi, isEndedOffer, knownOffer, refreshOffers, senderOf, takenElsewhere } from './offers';
import { activateReviewed, ChangedCheckout, showTakenOver } from './open-continuation';
import { receiveChat, type Arrival } from './receive-chat';
import { describeProblem, ExplainedError, type Problem } from './review-rules';
import { takeOverPlaces } from './take-over-places';
import { useWorkerConnection } from './use-worker-connection';

export interface Arrived {
  receipt: TakeOverReceipt;
  checkout: CheckoutReview;
  /** The key of the worker that has the copy, which Cloud keeps as the one that took the chat. */
  publicKey: string;
}

/** `waiting` lasts as long as the sender's worker is offline. */
export type TakeOverStep = 'checking' | 'waiting' | 'receiving' | 'preparing' | 'finishing';

const FILES_CHANGED = {
  title: 'The files changed since you looked',
  detail: 'Look through them again before you open the session.',
};

const STILL_YOURS = 'The session is yours already. Try again, or open it later.';

/** One signed-in step at a time, with what went wrong in the last one. */
function useAttempt(offer: CloudHandoffOffer, account: Account | undefined, signal: () => AbortSignal) {
  const [error, setError] = useState<Problem>();
  const [step, setStep] = useState<TakeOverStep>();
  const [refusal, setRefusal] = useState<RelayRefusal>();

  async function failed(e: unknown, signedIn: Account) {
    if (e instanceof RelayRefused && e.refusal) return setRefusal(e.refusal);
    setRefusal(undefined);
    // The offer may have ended, or a step went through whose answer was lost: the fresh offer says which.
    await refreshOffers(signedIn, offer.projectId).catch(() => undefined);
    setError(describeProblem(e));
  }

  async function attempt(first: TakeOverStep, work: (signedIn: Account) => Promise<void>) {
    if (!account) return;
    setStep(first);
    setError(undefined);
    try {
      await work(account);
      setRefusal(undefined);
    } catch (e) {
      if (!(e instanceof Stopped) && !signal().aborted) await failed(e, account);
    } finally {
      setStep(undefined);
    }
  }
  /** Past the point where a device can still be refused. */
  function reach(next: TakeOverStep) {
    setRefusal(undefined);
    setStep(next);
  }
  return { step, reach, error, setError, refusal, attempt };
}

/** Stops the transfer and drops the copy of a chat that ended or that another worker took. */
function useDiscard(
  offer: CloudHandoffOffer,
  { client, arrived, stop }: { client?: DestinationClient; arrived?: Arrived; stop: () => void },
) {
  const over = isEndedOffer(offer) || (!!arrived && takenElsewhere(offer, arrived.publicKey));
  useEffect(() => {
    if (!over || !client || takeOverPlaces.of(offer.id) !== client.id) return;
    stop();
    // Without an answer the next background round tries again.
    client.handoffs.arrivals.discard(offer.id).then(
      () => dropHeld(offer.id, client.id),
      () => undefined,
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per ended offer and worker
  }, [over, client, offer.id]);
}

/**
 * The copy the chosen worker already prepared. One that was interrupted is finished first. The worker removes
 * one it can't finish, and then the chat can go to another project there.
 */
async function preparedOn({ handoffs }: DestinationClient, offerId: string): Promise<TakeOverReceipt | undefined> {
  const find = async () => (await handoffs.arrivals.list()).incoming.find((chat) => chat.offerId === offerId);
  const held = await find();
  if (!held) return undefined;
  try {
    return await handoffs.arrivals.takeOver(held.localProjectId, offerId, held.adapterId);
  } catch (error) {
    if (await find()) throw error;
    return undefined;
  }
}

function useCopy(offer: CloudHandoffOffer, state: ReturnType<typeof useAttempt>, life: ReturnType<typeof useLifetime>) {
  const [arrived, setArrived] = useState<Arrived>();
  const [here, setHere] = useState(false);
  const { clone, progress } = useClone();
  const port = useDaemonPort();
  const { attempt, reach } = state;

  async function look({ moves, handoffs }: DestinationClient, receipt: TakeOverReceipt) {
    const { projectId, moveId, fingerprint } = receipt;
    const checkout = await moves.reviewCheckout(projectId, { moveId, fingerprint });
    const { publicKey } = await handoffs.arrivals.list();
    life.signal().throwIfAborted();
    setArrived({ receipt, checkout, publicKey });
  }

  async function landing(client: DestinationClient, { remote }: Arrival, choice: MoveChoice, account: Account) {
    const shared = { id: offer.projectId, membershipId: offer.recipientId };
    const landed = await land(choice, client, {
      clone,
      async url() {
        if (remote) return remote.url;
        throw new Error('This project has no Git remote to clone. Choose a project instead.');
      },
      signal: life.signal(),
      linked: boundProject(account, shared, client.id),
      link: (id) => bindLocalProject(account, shared, id, client.id),
    });
    if ('clone' in choice && client.id === getActiveDaemon().id) await reloadProjects(port);
    return landed;
  }

  /** Picks up what an earlier try left on the worker. */
  const resume = (client: DestinationClient) =>
    attempt('checking', async () => {
      const prepared = await preparedOn(client, offer.id);
      if (prepared) return look(client, prepared);
      setHere((await client.handoffs.arrivals.arrival(offer.id))?.state === 'arrived');
    });

  const copy = (client: DestinationClient, choice: MoveChoice) =>
    attempt('checking', async (signedIn) => {
      const prepared = await preparedOn(client, offer.id);
      if (prepared) return look(client, prepared);
      const cloud = handoffsApi(signedIn, offer.projectId);
      takeOverPlaces.save(offer.id, client.id);
      const accepted = offer.status === 'accepted' ? offer : await cloud.accept(offer.id);
      await refreshOffers(signedIn, offer.projectId).catch(() => undefined);
      const { arrivals } = client.handoffs;
      const arrival = await receiveChat({ offer: accepted, arrivals, cloud, signal: life.signal(), onStep: reach });
      setHere(true);
      reach('preparing');
      const projectId = await landing(client, arrival, choice, signedIn);
      life.signal().throwIfAborted();
      await look(client, await arrivals.takeOver(projectId, offer.id, choice.adapterId));
    });

  return { arrived, setArrived, here, cloning: progress, resume, copy };
}

/** Cloud settles who owns the chat. Only then can the copy become one. */
async function complete(account: Account, { id, projectId }: CloudHandoffOffer, publicKey: string) {
  const isHere = () => {
    const offer = knownOffer(projectId, id);
    return offer?.status === 'completed' && !takenElsewhere(offer, publicKey);
  };
  if (isHere()) return;
  try {
    await handoffsApi(account, projectId).complete(id, publicKey);
  } catch (error) {
    await refreshOffers(account, projectId).catch(() => undefined);
    if (!isHere()) throw error;
  }
}

/** Accept in Cloud, copy to the chosen worker, let the person look, then complete the offer and open the chat. */
export function useTakeOver(offer: CloudHandoffOffer, account: Account | undefined, close: () => void) {
  const change = useDaemonSwitch();
  const [dest, setDest] = useState<MoveDestination>();
  const [choice, setChoice] = useState<MoveChoice>();
  // Ends before the connection below closes, so a running clone can still be cancelled.
  const life = useLifetime();
  const state = useAttempt(offer, account, life.signal);
  const { step, error, refusal, attempt } = state;
  const { arrived, setArrived, here, cloning, resume, ...copying } = useCopy(offer, state, life);
  const link = useWorkerConnection(() => state.setError(undefined));
  const { client } = link;
  useDiscard(offer, { client, arrived, stop: life.end });

  async function connect(next: MoveDestination) {
    setDest(next);
    const opened = await link.connect(next);
    if (opened && offer.status === 'accepted') await resume(opened);
  }

  async function copy(chosen: MoveChoice) {
    if (!client) return;
    setChoice(chosen);
    // The background rounds reach a project worker only once this device knows it.
    if (dest?.grant) rememberWorkspace(dest.grant.worker);
    await copying.copy(client, chosen);
  }

  const finish = ({ receipt, checkout, publicKey }: Arrived) =>
    attempt('finishing', async (signedIn) => {
      if (!client || !dest || !change) return;
      await complete(signedIn, offer, publicKey);
      try {
        const chat = await activateReviewed(client, receipt, {
          reviewed: checkout.git.manifest.fingerprint,
          person: senderOf(offer.id),
        });
        await showTakenOver(dest, client.target, { chatId: chat.id, offerId: offer.id, title: offer.title }, change);
      } catch (e) {
        await refreshOffers(signedIn, offer.projectId).catch(() => undefined);
        if (!(e instanceof ChangedCheckout))
          throw new ExplainedError({ title: describeProblem(e).title, detail: STILL_YOURS });
        setArrived({ receipt, checkout: e.review, publicKey });
        return state.setError(FILES_CHANGED);
      }
      await refreshOffers(signedIn, offer.projectId).catch(() => undefined);
      close();
    });

  const retry = () => void (choice && copy(choice));
  const trust = async () => {
    if (client && refusal) await client.trust(refusal.peer).then(retry);
  };
  const device = refusal && { refusal, trust, retry };
  const refused = !!error && error !== FILES_CHANGED;
  return {
    dest,
    client,
    failed: link.failed,
    arrived,
    here,
    step,
    cloning,
    error,
    refused,
    device,
    connect,
    copy,
    finish,
  };
}
