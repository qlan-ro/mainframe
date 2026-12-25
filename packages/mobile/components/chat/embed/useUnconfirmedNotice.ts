import { useEffect } from 'react';
import { Alert } from 'react-native';
import { UnconfirmedSend } from '../../../lib/unconfirmed-send';
import { confirmDraftSeen, useUnconfirmedDraft } from '../../../store/composer-drafts';

/** Says once, where the message is back in the composer, that it may have been delivered. */
export function useUnconfirmedNotice(draftKey: string) {
  const unconfirmed = useUnconfirmedDraft(draftKey);
  useEffect(() => {
    if (!unconfirmed) return;
    confirmDraftSeen(draftKey);
    Alert.alert('Not confirmed', new UnconfirmedSend().message);
  }, [unconfirmed, draftKey]);
}
