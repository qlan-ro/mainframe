import { useState } from 'react';
import { View } from 'react-native';
import { Clock } from 'lucide-react-native';
import type { Chat } from '@qlan-ro/mainframe-types';
import {
  agentWithRoom,
  limitLine,
  limitStop,
  providerName,
} from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { useNow } from '../../hooks/useNow';
import { continueChat, waitForMe } from '../../lib/api';
import { useAdaptersStore } from '../../store/adapters';
import { useQuotaStore } from '../../store/quota';
import { showToast } from '../../store/toast';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { TRAY_ROW_HEIGHT, TrayCard, useTrayTheme } from './activity/ComposerTray';

/** Above the composer of a chat at its usage limit: when it goes on, and what to do instead of waiting. */
export function LimitStrip({ chat }: { chat: Chat | undefined }) {
  const t = useTrayTheme();
  const now = useNow();
  const adapters = useAdaptersStore((s) => s.adapters);
  const quotas = useQuotaStore((s) => s.byId);
  const [busy, setBusy] = useState(false);
  const limit = limitStop(chat?.stoppedBy, now);
  if (!chat || !limit || chat.isRunning) return null;
  const installed = adapters.flatMap(({ id, installed: here }) => (here ? [id] : []));
  const other = chat.temporary ? undefined : agentWithRoom(chat.adapterId, installed, quotas, now);

  async function run(request: Promise<void>) {
    setBusy(true);
    try {
      await request;
    } catch (error) {
      console.warn('[chat] could not continue a session at its limit', error);
      showToast(`Couldn’t continue: ${error instanceof Error ? error.message : String(error)}`);
    }
    setBusy(false);
  }
  const button = (label: string, testID: string, request: () => Promise<void>, main = false) => (
    <Btn small kind={main ? 'tinted' : 'secondary'} testID={testID} disabled={busy} onPress={() => void run(request())}>
      {label}
    </Btn>
  );

  return (
    <TrayCard testID="chat-limit-strip">
      <View style={{ gap: 6, minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 12, paddingVertical: 8 }}>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <Clock size={14} color={t.text3} />
          <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: t.text, fontSize: 14 }}>
            {limitLine(limit, providerName(chat.adapterId), now)}
          </Text>
        </View>
        <View className="flex-row flex-wrap justify-end" style={{ gap: 8 }}>
          {limit.byItself && button('Wait for me', 'chat-limit-wait', () => waitForMe(chat.id, true))}
          {!limit.byItself &&
            limit.resetsAt != null &&
            button('Continue by itself', 'chat-limit-resume', () => waitForMe(chat.id, false))}
          {limit.resetsAt == null && button('Continue', 'chat-limit-continue', () => continueChat(chat.id), true)}
          {other &&
            button(`Continue with ${other.label}`, 'chat-limit-switch', () => continueChat(chat.id, other.id), true)}
        </View>
      </View>
    </TrayCard>
  );
}
