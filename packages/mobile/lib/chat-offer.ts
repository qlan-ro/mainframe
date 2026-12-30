/** Where this chat's offer to another member stands. The sender's desktop carries it out; the phone can only take it back. */
import { createCloudHandoffsApi, isOpenOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { CloudHandoffOffer, HandoffReadiness } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import type { OutgoingHandoff } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { memberName } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import { offerNote } from '@qlan-ro/mainframe-client-core/sessions/view-model/offer-note';
import { getOutgoingHandoffs, releaseHandoff } from './api';
import { useCloudAccount } from './cloud/account';
import { useSharedDirectory } from './shared-bots/directory';

export interface StandingOffer {
  note: string;
  /** The chat takes no message until the offer ends. */
  resting: boolean;
  /** Missing while Cloud can't be asked about the offer. */
  takeBack?: () => Promise<void>;
}

const ON_COMPUTER = 'Open it in Mainframe on your computer.';
const SETTLED_THERE: readonly HandoffReadiness[] = ['review', 'files', 'size', 'git', 'other'];

const recipientName = (membershipId: string) =>
  memberName(
    useSharedDirectory.getState().projects.flatMap((entry) => entry.members),
    membershipId,
  );

export const takenOverNote = (membershipId: string) =>
  `${recipientName(membershipId) ?? 'Someone in the project'} took this session over · This original is read-only`;

function cloudHandoffs(projectId: string) {
  const { account } = useCloudAccount.getState();
  return account ? createCloudHandoffsApi(account.transport, projectId) : undefined;
}

async function stateOf(offer: CloudHandoffOffer, cloud: NonNullable<ReturnType<typeof cloudHandoffs>>) {
  if (offer.status === 'pending') return 'pending';
  const { online, state } = await cloud.sourceStatus(offer.id);
  return online ? state : 'waiting';
}

async function takeBack(chatId: string, offer: CloudHandoffOffer) {
  if (isOpenOffer(offer)) await cloudHandoffs(offer.projectId)?.withdraw(offer.id);
  // Without an answer the desktop's next round frees the chat.
  await releaseHandoff(chatId, offer.id).catch(() => undefined);
}

async function readHeld({ chatId, offerId, projectId, recipientId, prepared }: OutgoingHandoff) {
  const cloud = cloudHandoffs(projectId);
  if (!offerId) return undefined;
  const asked = cloud?.outcome(offerId);
  const offer = await (prepared ? asked?.catch(() => undefined) : asked);
  if (offer?.status === 'completed') return { note: takenOverNote(recipientId), resting: true };
  const state = prepared ? 'ready' : cloud && offer && isOpenOffer(offer) && (await stateOf(offer, cloud));
  if (!state) return undefined;
  const detail = state !== 'pending' && SETTLED_THERE.includes(state) ? ON_COMPUTER : undefined;
  return {
    note: offerNote(recipientName(recipientId), state, detail),
    resting: prepared,
    takeBack: offer && (() => takeBack(chatId, offer)),
  };
}

/** Undefined without an open offer. */
export async function readChatOffer(chatId: string): Promise<StandingOffer | undefined> {
  const held = (await getOutgoingHandoffs()).find((row) => row.chatId === chatId);
  return held && readHeld(held);
}
