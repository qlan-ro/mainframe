import { useState } from 'react';
import { Alert, View } from 'react-native';
import type { StandingOffer } from '../../../lib/chat-offer';
import { Btn } from '../../ui/btn';
import { Text } from '../../ui/text';

export function TakeBack({ takeBack }: Pick<StandingOffer, 'takeBack'>) {
  const [busy, setBusy] = useState(false);
  if (!takeBack) return null;
  const press = () => {
    setBusy(true);
    takeBack()
      .catch((error: unknown) =>
        Alert.alert('Couldn’t take the session back', error instanceof Error ? error.message : undefined),
      )
      .finally(() => setBusy(false));
  };
  return (
    <Btn small disabled={busy} onPress={press} testID="offer-take-back">
      {busy ? 'Taking back…' : 'Take back'}
    </Btn>
  );
}

/** Above the message box of a chat that is offered to someone and still takes messages. */
export function OfferNote({ note, takeBack }: StandingOffer) {
  return (
    <View testID="offer-note" className="flex-row items-center gap-3 px-4 pt-1.5">
      <Text accessibilityLiveRegion="polite" className="flex-1 text-mv-13 text-mv-text-2">
        {note}
      </Text>
      <TakeBack takeBack={takeBack} />
    </View>
  );
}
