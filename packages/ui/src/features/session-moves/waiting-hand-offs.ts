/** Hand-offs between people that wait for this person, in every shared project. */
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useSharedWork } from '../cloud/workspace';
import { useAcceptedOffers, type AcceptedOffer } from './accepted-offers';
import { isTakenOver, useHeldHandoffs, type HeldHandoff } from './held-handoffs';
import { incomingOffers, memberName, useOffersStore, type IncomingOffer, type ProjectOffers } from './offers';
import { useRefusedDevices, type RefusedDevice } from './refused-devices';

interface OwnAccepted {
  chatId: string;
  workerId: string;
  offer: CloudHandoffOffer;
  to: string;
  project: CloudProject;
}

export interface WaitingHandOffs {
  offers: IncomingOffer[];
  /** Already this person's, but never completed. */
  taken: { held: HeldHandoff; project?: CloudProject }[];
  /** This person's own chats, held up until they check the device of the member who accepted. */
  devices: OwnAccepted[];
  /** This person's own chats that somebody accepted and that can't go until this person settles something. */
  held: OwnAccepted[];
}

type ByProject = Record<string, ProjectOffers>;

/** The accepted offers this person made and that `chats` names. */
function ownAccepted(
  projects: readonly CloudProject[],
  byProject: ByProject,
  chats: Readonly<Record<string, RefusedDevice | AcceptedOffer>>,
) {
  return projects.flatMap((project) => {
    const entry = byProject[project.id];
    return (entry?.offers ?? []).flatMap((offer): OwnAccepted[] => {
      const chat = chats[offer.id];
      if (!chat || offer.status !== 'accepted' || offer.ownerId !== project.membershipId) return [];
      const { chatId, workerId } = chat;
      return [{ chatId, workerId, offer, to: memberName(entry?.members, offer.recipientId), project }];
    });
  });
}

/** A busy chat goes by itself. One that waits for an answer is in the list already. */
const needsOwner = ({ prepared }: AcceptedOffer) => prepared.state === 'blocked' && prepared.by !== 'busy';

const NONE: ByProject = {};

export function useWaitingHandOffs(): WaitingHandOffs {
  const work = useSharedWork();
  const byProject = useOffersStore((s) => (s.account === work?.account ? s.projects : NONE));
  const held = useHeldHandoffs((s) => s.held);
  const refused = useRefusedDevices((s) => s.byOffer);
  const accepted = useAcceptedOffers((s) => s.byOffer);
  if (!work) return { offers: [], taken: [], devices: [], held: [] };
  const stuck = Object.fromEntries(Object.entries(accepted).filter(([, chat]) => needsOwner(chat)));
  const projects = work.snapshot?.projects ?? [];
  const completed = new Set(held.filter((chat) => chat.completed).map((chat) => chat.offerId));
  return {
    offers: incomingOffers(projects, byProject).filter(({ offer }) => !completed.has(offer.id)),
    taken: held
      .filter((chat) => isTakenOver(chat, byProject))
      .map((chat) => ({ held: chat, project: projects.find(({ id }) => id === chat.projectId) })),
    devices: ownAccepted(projects, byProject, refused),
    held: ownAccepted(projects, byProject, stuck),
  };
}
