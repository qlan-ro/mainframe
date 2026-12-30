import { useState } from 'react';
import { Pressable, View } from 'react-native';
import { ArrowUp } from 'lucide-react-native';
import { attemptId, clearDraft, setDraft, useDraft } from '../../lib/shared-bots/drafts';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { StopAction } from '../chat/composer/ComposerToolbar';
import { Spin } from '../ui/spin';
import { Text, TextInput } from '../ui/text';
import { VoiceButton } from '../voice/VoiceButton';
import { VoiceSlot } from '../voice/VoiceSlot';
import { sendAloud, useVoiceIsHere, useVoiceSnapshot, type VoiceSubject } from '../../lib/voice/voice-session';

type Props = {
  draft: string;
  botName: string;
  audience: string;
  busy: boolean;
  send: (question: string, requestId: string) => Promise<void>;
  stop: { stopping: boolean; run: () => void };
  voice: VoiceSubject;
};

function useSubmit(draft: string, blocked: boolean, send: Props['send']) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  async function submit(question: string) {
    if (blocked || sending) return;
    const requestId = attemptId(draft);
    setSending(true);
    setError('');
    try {
      await send(question, requestId);
      clearDraft(draft, question);
    } catch (failure) {
      setError(errorText(failure, 'Couldn’t send. Your message is still here.'));
    } finally {
      setSending(false);
    }
  }
  return { sending, error, submit };
}

export function BotComposer({ draft, botName, audience, busy, send, stop, voice }: Props) {
  const text = useDraft(draft);
  const t = useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT;
  const placeholder = t.text4;
  const { audience: spokenAudience } = useVoiceSnapshot();
  const panelNamesReaders = useVoiceIsHere(voice.id) && spokenAudience !== null;
  const { sending, error, submit } = useSubmit(draft, busy || !text.trim(), send);
  const blocked = sending || busy || !text.trim();
  const press = () => {
    // Through voice, so that the answer is read. What the bot then refuses comes back to this box.
    if (sendAloud(voice.id, text)) clearDraft(draft, text);
    else void submit(text);
  };
  return (
    <>
      <View className="bg-mv-content">
        <VoiceSlot subject={voice} />
      </View>
      <View className="gap-1.5 bg-mv-content px-3 pb-6 pt-1.5">
        {!panelNamesReaders && (
          <Text testID="shared-bot-audience" className="px-2 text-mv-13 text-mv-text-2">
            {audience} can read this conversation.
          </Text>
        )}
        <View className="flex-row items-end rounded-[23px] border border-mv-border-h bg-mv-card pl-4 pr-1">
          <TextInput
            multiline
            value={text}
            accessibilityLabel={`Message ${botName}`}
            placeholder={`Message ${botName}`}
            placeholderTextColor={placeholder}
            testID="shared-bot-input"
            className="max-h-40 min-h-11 flex-1 py-[11px] text-mv-17 text-mv-text"
            onChangeText={(value) => setDraft(draft, value)}
          />
          <VoiceButton subject={voice} />
          {busy ? (
            <StopAction touch testID="shared-bot-stop" isStopping={stop.stopping} onStop={stop.run} />
          ) : (
            text.trim() !== '' && (
              <Pressable
                testID="shared-bot-send"
                accessibilityRole="button"
                accessibilityLabel={sending ? 'Sending' : 'Send message'}
                disabled={blocked}
                onPress={press}
                className="size-11 items-center justify-center"
              >
                {sending ? <Spin size={20} /> : <ArrowUp size={22} color={t.accent} />}
              </Pressable>
            )
          )}
        </View>
        {error ? (
          <Text accessibilityRole="alert" testID="shared-bot-send-error" className="px-2 text-mv-13 text-mv-red">
            {error}
          </Text>
        ) : null}
      </View>
    </>
  );
}
