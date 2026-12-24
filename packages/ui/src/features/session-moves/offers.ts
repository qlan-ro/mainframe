/**
 * Hand-offs between project members, as Cloud lists them. `OfferSync` is the
 * one poller; everything else reads the store and refreshes it after acting.
 */
import { create } from 'zustand';
import type { CloudMember, CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import {
  createCloudHandoffsApi,
  isOpenOffer,
  type CloudHandoffOffer,
} from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { Account } from '../cloud/account';

export interface ProjectOffers {
  /** Newest first. */
  offers: CloudHandoffOffer[];
  members: CloudMember[];
}

interface OffersState {
  account: Account | null;
  projects: Record<string, ProjectOffers>;
}

const EMPTY: OffersState = { account: null, projects: {} };
export const useOffersStore = create<OffersState>(() => EMPTY);

export const handoffsApi = (account: Account, projectId: string) =>
  createCloudHandoffsApi(account.transport, projectId);

export { isOpenOffer };

/** It never became the recipient's chat, and never will. */
export const isEndedOffer = ({ status }: CloudHandoffOffer) =>
  status === 'declined' || status === 'withdrawn' || status === 'expired';

/** Another of this person's workers has the chat, so a copy on the worker with `publicKey` would be a second one. */
export const takenElsewhere = ({ status, completedKey }: CloudHandoffOffer, publicKey: string) =>
  status === 'completed' && !!completedKey && completedKey !== publicKey;

/** One of this person's projects, and who they are in it. */
export type WatchedProject = Pick<CloudProject, 'id' | 'membershipId'>;

/** An offer as Cloud last listed it. Undefined says nothing about it. */
export const knownOffer = (projectId: string, offerId: string) =>
  useOffersStore.getState().projects[projectId]?.offers.find((offer) => offer.id === offerId);

export const sentOffers = ({ id, membershipId }: WatchedProject) =>
  (useOffersStore.getState().projects[id]?.offers ?? []).filter((offer) => offer.ownerId === membershipId);

export function clearOffers() {
  useOffersStore.setState(EMPTY, true);
}

/** The offers as Cloud has them now. A failed read keeps the last ones. */
export async function refreshOffers(account: Account, projectId: string): Promise<ProjectOffers | undefined> {
  const [offers, members] = await Promise.all([handoffsApi(account, projectId).list(), account.api.members(projectId)]);
  if (account.signal.aborted) return undefined;
  const entry = { offers, members };
  useOffersStore.setState((state) => ({
    account,
    projects: { ...(state.account === account ? state.projects : {}), [projectId]: entry },
  }));
  return entry;
}

export function memberName(members: readonly CloudMember[] | undefined, id: string): string {
  return members?.find((member) => member.membershipId === id)?.name ?? 'A former member';
}

/** Who handed this chat over, while the project still lists them. */
export function senderOf(offerId: string): string | undefined {
  for (const { offers, members } of Object.values(useOffersStore.getState().projects)) {
    const offer = offers.find(({ id }) => id === offerId);
    if (offer) return members.find(({ membershipId }) => membershipId === offer.ownerId)?.name;
  }
  return undefined;
}

export interface IncomingOffer {
  offer: CloudHandoffOffer;
  from: string;
  project: CloudProject;
}

/** Offers this person can still act on: new ones, and ones they accepted but did not finish. */
export function incomingOffers(projects: readonly CloudProject[], byProject: OffersState['projects']): IncomingOffer[] {
  return projects.flatMap((project) => {
    const entry = byProject[project.id];
    return (entry?.offers ?? [])
      .filter((offer) => offer.recipientId === project.membershipId && isOpenOffer(offer))
      .map((offer) => ({ offer, from: memberName(entry?.members, offer.ownerId), project }));
  });
}
