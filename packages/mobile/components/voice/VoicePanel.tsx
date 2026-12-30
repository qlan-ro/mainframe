import { useCallback, useEffect, useState } from 'react';
import { Linking, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import type { VoiceSnapshot } from '@qlan-ro/mainframe-client-core/voice/voice-engine';
import {
  hearAnswer,
  startVoice,
  useVoiceSnapshot,
  useVoiceUi,
  voiceEngine,
  type VoiceSubject,
} from '../../lib/voice/voice-session';
import { showToast } from '../../store/toast';
import { useKeyboardUp } from '../../hooks/useKeyboardUp';
import { voiceView, type VoiceFix, type VoiceView } from '../../lib/voice/voice-view';
import { Btn } from '../ui/btn';
import { SegmentedControl } from '../ui/segmented';
import { Text } from '../ui/text';
import { VoiceControls } from './VoiceControls';
import { VoiceStateIcon } from './VoiceStateIcon';

const CAPTION_CHARS = 160;
const BILLING = 'https://platform.openai.com/settings/organization/billing/overview';

export function useVoiceView(snapshot: VoiceSnapshot, workerName: string): VoiceView {
  const held = useVoiceUi((s) => s.held);
  const workerOnline = useVoiceUi((s) => s.workerOnline);
  return voiceView(snapshot, { held, workerOnline, workerName });
}

/** The end of a caption: the newest words are the ones to read. */
function tail(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim();
  if (line.length <= CAPTION_CHARS) return line;
  return `…${line.slice(-CAPTION_CHARS).replace(/^\S*\s/, '')}`;
}

function VoiceDetail({ view }: { view: VoiceView }) {
  const caption = useVoiceUi((s) => s.caption);
  const keyboardUp = useKeyboardUp();
  if (view.detail) {
    return (
      <Text
        testID="voice-detail"
        accessibilityRole={view.tone === 'fail' ? 'alert' : undefined}
        className="text-mv-14 text-mv-text-2"
      >
        {view.detail}
      </Text>
    );
  }
  if (!caption) return null;
  const who = caption.who === 'you' ? 'You' : 'Voice';
  // The keyboard leaves room for one line, or it would push Send under the keys.
  if (keyboardUp) {
    return (
      <View testID="voice-caption" accessible className="flex-row gap-1">
        <Text className="text-mv-14 font-semibold text-mv-text">{who}</Text>
        <Text numberOfLines={1} ellipsizeMode="head" className="min-w-0 flex-1 text-mv-14 text-mv-text-2">
          {tail(caption.text)}
        </Text>
      </View>
    );
  }
  return (
    <Text testID="voice-caption" className="text-mv-14 text-mv-text-2">
      <Text className="font-semibold text-mv-text">{who}</Text> {tail(caption.text)}
    </Text>
  );
}

function VoiceUsage() {
  const [usage, setUsage] = useState(() => voiceEngine.usage());
  useEffect(() => {
    const timer = setInterval(() => setUsage(voiceEngine.usage()), 1_000);
    return () => clearInterval(timer);
  }, []);
  const seconds = Math.floor(usage.elapsedMs / 1_000);
  if (seconds === 0) return null;
  const time = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  return (
    <Text testID="voice-usage" className="text-mv-13 text-mv-text-3">
      {time} · about ${usage.estimatedCostUsd.toFixed(2)}
    </Text>
  );
}

const FIXES: Record<VoiceFix, { label: string; open: () => Promise<unknown> }> = {
  billing: { label: 'Add credit', open: () => Linking.openURL(BILLING) },
  microphone: { label: 'Open Settings', open: () => Linking.openSettings() },
};

const QUIET = new Set<VoiceSnapshot['phase']>(['muted', 'listening', 'ready']);

/** Missed or not caught: the last answer again, until the person talks. */
function HearAnswer({ snapshot: { answer, phase, mode } }: Pick<CardProps, 'snapshot'>) {
  const recording = mode === 'exact' && phase === 'listening';
  if (!answer || recording || !QUIET.has(phase)) return null;
  return (
    <View className="flex-row">
      <Btn small testID="voice-hear-answer" onPress={() => void hearAnswer()}>
        Hear the answer
      </Btn>
    </View>
  );
}

function VoiceRemedies({ view: { fix, retry, tone } }: { view: VoiceView }) {
  if (!fix && !retry) return null;
  const again = () => void (retry === 'recording' ? voiceEngine.retryRecording() : voiceEngine.resume());
  return (
    <View className="flex-row flex-wrap gap-2">
      {fix && (
        <Btn
          small
          testID={`voice-fix-${fix}`}
          onPress={() => void FIXES[fix].open().catch(() => showToast('Could not open link'))}
        >
          {FIXES[fix].label}
        </Btn>
      )}
      {retry && (
        <Btn small testID="voice-retry" onPress={again}>
          {tone === 'muted' ? 'Continue' : 'Try again'}
        </Btn>
      )}
    </View>
  );
}

/** Words that may or may not have reached the chat. Sending them again cannot make a second message. */
export function UnconfirmedWords({ unconfirmed }: Pick<VoiceSnapshot, 'unconfirmed'>) {
  if (unconfirmed.length === 0) return null;
  return (
    <View testID="voice-unconfirmed" className="flex-row items-center gap-2">
      <Text accessibilityRole="alert" numberOfLines={2} className="min-w-0 flex-1 text-mv-13 text-mv-red">
        No answer yet to “{unconfirmed.join(' ')}”
      </Text>
      <Btn small testID="voice-send-again" onPress={() => void voiceEngine.retryUnconfirmed()}>
        Send again
      </Btn>
      <Btn small testID="voice-dismiss-unconfirmed" onPress={() => voiceEngine.dismissUnconfirmed()}>
        Dismiss
      </Btn>
    </View>
  );
}

function VoiceModeSwitch({ snapshot, subject }: { snapshot: VoiceSnapshot; subject: VoiceSubject }) {
  const value = snapshot.mode === 'exact' ? 'Exact' : 'Live';
  return (
    <View className="w-32 shrink">
      <SegmentedControl
        testID="voice-mode"
        options={['Live', 'Exact']}
        value={value}
        onChange={(next) => next !== value && void startVoice(subject, next === 'Exact' ? 'exact' : 'live')}
      />
    </View>
  );
}

type CardProps = { subject: VoiceSubject; snapshot: VoiceSnapshot; view: VoiceView; framed?: boolean };

/** Inside a message box voice ends in a line. Above one it is a card of its own. */
export function voiceFrame(framed?: boolean) {
  return framed
    ? 'mx-3 mt-1.5 overflow-hidden rounded-2xl border-hairline border-mv-border bg-mv-content'
    : 'border-b-hairline border-mv-border';
}

/** Holds the floating bar back, but not from a screen that is open under another. */
export function useVoiceShown() {
  useFocusEffect(
    useCallback(() => {
      useVoiceUi.setState((s) => ({ panels: s.panels + 1 }));
      return () => useVoiceUi.setState((s) => ({ panels: s.panels - 1 }));
    }, []),
  );
}

/** The voice session of the chat on screen, in its message box or above it. */
export function VoicePanel({ subject, framed }: { subject: VoiceSubject; framed?: boolean }) {
  const snapshot = useVoiceSnapshot();
  const view = useVoiceView(snapshot, subject.workerName);
  useVoiceShown();
  return <VoiceCard {...{ subject, snapshot, view, framed }} />;
}

export function VoiceCard({ subject, snapshot, view, framed }: CardProps) {
  return (
    <View
      testID="voice-panel"
      accessibilityLabel={`Voice with ${subject.name}`}
      className={`gap-2 px-4 pb-2 pt-3 ${voiceFrame(framed)}`}
    >
      <View className="flex-row items-center gap-2">
        <VoiceStateIcon phase={snapshot.phase} tone={view.tone} />
        <Text
          testID="voice-state"
          accessibilityLiveRegion="polite"
          numberOfLines={2}
          className="min-w-0 flex-1 text-mv-15 font-semibold text-mv-text"
        >
          {view.label}
        </Text>
        <VoiceUsage />
      </View>
      <VoiceDetail view={view} />
      {snapshot.audience && (
        <Text testID="voice-audience" className="text-mv-13 text-mv-text-3">
          {snapshot.audience.readers} can read what you send.
        </Text>
      )}
      <HearAnswer snapshot={snapshot} />
      <VoiceRemedies view={view} />
      <UnconfirmedWords unconfirmed={snapshot.unconfirmed} />
      <View className="flex-row items-center gap-1">
        <VoiceModeSwitch snapshot={snapshot} subject={subject} />
        <View className="flex-1" />
        <VoiceControls snapshot={snapshot} />
      </View>
    </View>
  );
}
