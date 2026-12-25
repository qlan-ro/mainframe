import { useEffect } from 'react';
import { Alert } from 'react-native';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { noticeSeen, useDraftNotice as useStoredNotice } from '../../../store/composer-drafts';
import type { Notice } from '../../../store/send-copies';

function wording({ unconfirmed, photosLost }: Notice): [title: string, message: string] {
  if (!photosLost) return ['Not confirmed', new UnconfirmedSend().message];
  if (!unconfirmed) {
    return ['Not delivered', 'A message was not delivered, and its photos are gone. Attach them and send again.'];
  }
  const gone = 'Delivery could not be confirmed, and the photos are gone.';
  return ['Not confirmed', `${gone} Check the conversation before you attach them and send again.`];
}

/** Says once, where a message is back in the composer, that it may have arrived or that its photos are gone. */
export function useDraftNotice(draftKey: string) {
  const notice = useStoredNotice(draftKey);
  useEffect(() => {
    if (!notice) return;
    noticeSeen(draftKey);
    Alert.alert(...wording(notice));
  }, [notice, draftKey]);
}
