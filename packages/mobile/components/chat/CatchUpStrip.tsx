import { useState } from 'react';
import { View } from 'react-native';
import { Clock } from 'lucide-react-native';
import type { CatchUp, Chat } from '@qlan-ro/mainframe-types';
import { CATCH_UP_POINTS, lastUsedLine } from '@qlan-ro/mainframe-client-core/sessions/view-model/last-used';
import { useNow } from '../../hooks/useNow';
import { catchUp } from '../../lib/api';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import {
  TRAY_END,
  TRAY_ICON,
  TRAY_INSET,
  TRAY_ROW_HEIGHT,
  TRAY_TEXT_INSET,
  TrayCard,
  useTrayTheme,
} from './activity/ComposerTray';

/** Above the composer of a chat nobody wrote in for a week: when that was, and where it stands once asked. */
export function CatchUpStrip({ chat }: { chat: Chat | undefined }) {
  const now = useNow();
  const line = chat && lastUsedLine(chat, now);
  // A new message ends the answer with the line.
  return line ? <Strip key={`${chat.id} ${chat.lastWrittenAt}`} chatId={chat.id} line={line} /> : null;
}

const LINES = { asking: 'Reading the whole session…', failed: 'Couldn’t catch you up', shown: 'Where this stands' };

function Strip({ chatId, line }: { chatId: string; line: string }) {
  const t = useTrayTheme();
  const [step, setStep] = useState<keyof typeof LINES | null>(null);
  const [points, setPoints] = useState<CatchUp | null>(null);

  async function ask() {
    if (points) return setStep('shown');
    setStep('asking');
    try {
      const found = await catchUp(chatId);
      setPoints(found);
      setStep(found ? 'shown' : 'failed');
    } catch (error) {
      console.warn('[chat] could not catch up on a chat', error);
      setStep('failed');
    }
  }

  return (
    <TrayCard testID="chat-catch-up">
      <View
        className="flex-row items-center"
        style={{ gap: 8, minHeight: TRAY_ROW_HEIGHT, paddingLeft: TRAY_INSET, paddingRight: TRAY_END }}
      >
        <Clock size={TRAY_ICON} color={t.text3} />
        <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: t.text, fontSize: 15 }}>
          {step ? LINES[step] : line}
        </Text>
        {step === 'shown' ? (
          <Btn small testID="chat-catch-up-hide" onPress={() => setStep(null)}>
            Hide
          </Btn>
        ) : (
          <Btn small testID="chat-catch-up-ask" disabled={step === 'asking'} onPress={() => void ask()}>
            {step === 'failed' ? 'Try again' : 'Catch me up'}
          </Btn>
        )}
      </View>
      {step === 'shown' && points && <Points points={points} />}
    </TrayCard>
  );
}

function Points({ points }: { points: CatchUp }) {
  const t = useTrayTheme();
  return (
    <View
      testID="chat-catch-up-points"
      style={{ gap: 6, paddingLeft: TRAY_TEXT_INSET, paddingRight: TRAY_END, paddingBottom: 12 }}
    >
      {CATCH_UP_POINTS.map(
        ([key, label]) =>
          points[key] && (
            <View key={key} accessible className="flex-row" style={{ gap: 12 }}>
              <Text style={{ width: 62, color: t.text3, fontSize: 15 }}>{label}</Text>
              <Text style={{ flex: 1, color: t.text, fontSize: 15 }}>{points[key]}</Text>
            </View>
          ),
      )}
    </View>
  );
}
