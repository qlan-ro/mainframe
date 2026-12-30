import { CloudError } from '@qlan-ro/mainframe-client-core/api/cloud';
import { Alert } from 'react-native';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { memberName } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import { declineOffer, type SharedProject } from '../../lib/shared-bots/directory';
import { ListRow } from './ListRow';

function declineReason(error: unknown) {
  if (error instanceof CloudError) {
    if (error.status === 401) return 'Your Cloud session ended. Sign in again.';
    if (error.status === 403) return 'You no longer have permission to decline this session.';
    if ([404, 409, 410].includes(error.status))
      return 'This offer is no longer available. Check the project for changes.';
  }
  return 'Cloud didn’t confirm the change. Check your connection and reopen the project.';
}

function decline(offer: CloudHandoffOffer) {
  declineOffer(offer).catch((error: unknown) => Alert.alert('Couldn’t decline the session', declineReason(error)));
}

function decide(offer: CloudHandoffOffer, ask: string) {
  if (offer.status !== 'pending')
    return Alert.alert(offer.title, `${ask} in Mainframe on your computer.`, [{ text: 'OK', style: 'cancel' }]);
  Alert.alert(offer.title, `${ask}. To take it over, open Mainframe on your computer.`, [
    { text: 'Not now', style: 'cancel' },
    { text: 'Decline', style: 'destructive', onPress: () => decline(offer) },
  ]);
}

/** A chat a member hands to this person. Taking it over needs a worker's files, so it happens on the computer. */
export function OfferRow({
  entry,
  offer,
  summary,
  level,
}: {
  summary?: boolean;
  level?: 'under';
  entry: SharedProject;
  offer: CloudHandoffOffer;
}) {
  const from = memberName(entry.members, offer.ownerId) ?? 'a former member';
  const ask =
    offer.status === 'pending'
      ? `${from[0]!.toUpperCase()}${from.slice(1)} handed you this session`
      : `Finish taking over from ${from}`;
  return (
    <ListRow
      waiting
      level={level}
      testID={`${summary ? 'waiting-' : ''}offer-${offer.id}`}
      title={offer.title}
      warning={`From ${from}`}
      detail={summary ? entry.project.name : ''}
      context={entry.project.name}
      onPress={() => decide(offer, ask)}
    />
  );
}
