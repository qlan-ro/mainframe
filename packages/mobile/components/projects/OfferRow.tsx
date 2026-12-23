import { Alert } from 'react-native';
import { ArrowRightLeft } from 'lucide-react-native';
import type { CloudHandoffOffer } from '@qlan-ro/mainframe-client-core/api/cloud-handoffs';
import { memberName } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import { declineOffer, type SharedProject } from '../../lib/shared-bots/directory';
import { ListRow } from './ListRow';

function decline(offer: CloudHandoffOffer) {
  declineOffer(offer).catch((error: unknown) =>
    Alert.alert('Couldn’t decline the chat', error instanceof Error ? error.message : undefined),
  );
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
export function OfferRow({ entry, offer }: { entry: SharedProject; offer: CloudHandoffOffer }) {
  const from = memberName(entry.members, offer.ownerId) ?? 'A former member';
  const ask = offer.status === 'pending' ? `${from} handed you this chat` : `Finish taking over from ${from}`;
  return (
    <ListRow
      testID={`offer-${offer.id}`}
      icon={ArrowRightLeft}
      title={offer.title}
      warning={ask}
      detail=""
      context={entry.project.name}
      onPress={() => decide(offer, ask)}
    />
  );
}
