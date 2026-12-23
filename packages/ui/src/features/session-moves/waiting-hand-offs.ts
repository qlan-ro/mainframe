/** Hand-offs between people that wait for this person, in every shared project. */
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { CloudProject } from '@qlan-ro/mainframe-client-core/api/cloud';
import { useSharedWork } from '../cloud/workspace';
import { isTakenOver, useHeldHandoffs, type HeldHandoff } from './held-handoffs';
import { incomingOffers, memberName, useOffersStore, type IncomingOffer, type ProjectOffers } from './offers';
import { useRefusedDevices, type RefusedDevice } from './refused-devices';

/** This person's own chat, held up until they check the device of the member who accepted it. */
export interface DeviceToCheck extends RefusedDevice {
  offer: CloudHandoffOffer;
  to: string;
  project: CloudProject;
}

export interface WaitingHandOffs {
  offers: IncomingOffer[];
  /** Already this person's, but never completed. */
  taken: { held: HeldHandoff; project?: CloudProject }[];
  devices: DeviceToCheck[];
}

type ByProject = Record<string, ProjectOffers>;

function devicesToCheck(
  projects: readonly CloudProject[],
  byProject: ByProject,
  refused: Record<string, RefusedDevice>,
) {
  return projects.flatMap((project) => {
    const entry = byProject[project.id];
    return (entry?.offers ?? []).flatMap((offer): DeviceToCheck[] => {
      const chat = refused[offer.id];
      if (!chat || offer.status !== 'accepted' || offer.ownerId !== project.membershipId) return [];
      return [{ ...chat, offer, to: memberName(entry?.members, offer.recipientId), project }];
    });
  });
}

const NONE: ByProject = {};

export function useWaitingHandOffs(): WaitingHandOffs {
  const work = useSharedWork();
  const byProject = useOffersStore((s) => (s.account === work?.account ? s.projects : NONE));
  const held = useHeldHandoffs((s) => s.held);
  const refused = useRefusedDevices((s) => s.byOffer);
  if (!work) return { offers: [], taken: [], devices: [] };
  const projects = work.snapshot?.projects ?? [];
  const completed = new Set(held.filter((chat) => chat.completed).map((chat) => chat.offerId));
  return {
    offers: incomingOffers(projects, byProject).filter(({ offer }) => !completed.has(offer.id)),
    taken: held
      .filter((chat) => isTakenOver(chat, byProject))
      .map((chat) => ({ held: chat, project: projects.find(({ id }) => id === chat.projectId) })),
    devices: devicesToCheck(projects, byProject, refused),
  };
}
