import { useState } from 'react';
import { View } from 'react-native';
import { MousePointerClick } from 'lucide-react-native';
import type { ComputerMode } from '@qlan-ro/mainframe-types';
import { approveText, type ComputerNotice } from '@qlan-ro/mainframe-client-core/computer/notice';
import type { ChatComputer } from '../../hooks/useChatComputer';
import { showToast } from '../../store/toast';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { TRAY_END, TRAY_ICON, TRAY_INSET, TRAY_ROW_HEIGHT, TrayCard, useTrayTheme } from './activity/ComposerTray';

const MODES: Record<ComputerMode, string> = {
  seeOnly: 'The agent can only see it.',
  seeAndControl: 'The agent can see and control it.',
};

function words(notice: ComputerNotice): { title: string; detail?: string } {
  if (notice.kind === 'ended') return { title: notice.text };
  if (notice.kind === 'active') return { title: `Using ${notice.app} on the Mac`, detail: MODES[notice.mode] };
  return { title: approveText(notice.question, 'the Mac’s', notice.app), detail: 'You can only approve it there.' };
}

/** Above the composer: the Mac app the chat uses, asks for or lost. The phone can stop it, never approve it. */
export function ComputerStrip({ notice, stop, dismiss, onContinue }: ChatComputer & { onContinue?: () => void }) {
  const t = useTrayTheme();
  const [stopping, setStopping] = useState(false);
  if (!notice) return null;
  const { title, detail } = words(notice);
  const ended = notice.kind === 'ended';

  async function stopNow() {
    setStopping(true);
    try {
      await stop();
    } catch (error) {
      console.warn('[chat] could not stop Computer Use', error);
      showToast('Could not stop Computer Use');
    }
    setStopping(false);
  }

  return (
    <TrayCard testID="chat-computer-strip">
      <View
        className="flex-row flex-wrap items-center justify-end"
        style={{
          gap: 8,
          minHeight: TRAY_ROW_HEIGHT,
          paddingLeft: TRAY_INSET,
          paddingRight: TRAY_END,
          paddingVertical: 6,
        }}
      >
        <MousePointerClick size={TRAY_ICON} color={notice.kind === 'waiting' ? t.amber : t.text3} />
        <View style={{ flex: 1, minWidth: onContinue && ended ? '80%' : 0 }}>
          <Text accessibilityLiveRegion="polite" style={{ color: t.text, fontSize: 15 }}>
            {title}
          </Text>
          {detail && <Text style={{ color: t.text3, fontSize: 13 }}>{detail}</Text>}
        </View>
        {ended ? (
          <>
            {onContinue && (
              <Btn small kind="tinted" testID="chat-computer-continue" onPress={onContinue}>
                Continue
              </Btn>
            )}
            <Btn small testID="chat-computer-dismiss" onPress={dismiss}>
              Dismiss
            </Btn>
          </>
        ) : (
          <Btn
            small
            testID="chat-computer-stop"
            accessibilityLabel="Stop Computer Use"
            disabled={stopping}
            onPress={() => void stopNow()}
          >
            {stopping ? 'Stopping' : 'Stop'}
          </Btn>
        )}
      </View>
    </TrayCard>
  );
}
