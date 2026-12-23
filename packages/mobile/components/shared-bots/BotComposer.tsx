import { useState } from 'react';
import { View } from 'react-native';
import { attemptId, clearDraft, setDraft, useDraft } from '../../lib/shared-bots/drafts';
import { errorText } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { Btn } from '../ui/btn';
import { Divider } from '../ui/group';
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

export function BotComposer({ draft, botName, audience, busy, send, voice }: Props) {
  const text = useDraft(draft);
  const placeholder = (useUniwind().theme === 'dark' ? MV_DARK : MV_LIGHT).text3;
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
      <Divider inset={0} />
      <View className="bg-mv-content">
        <VoiceSlot subject={voice} />
      </View>
      <View className="gap-2 bg-mv-content px-4 pb-6 pt-3">
        {!panelNamesReaders && (
          <Text testID="shared-bot-audience" className="text-mv-13 text-mv-text-2">
            {audience} can read this conversation.
          </Text>
        )}
        <TextInput
          multiline
          value={text}
          accessibilityLabel={`Message ${botName}`}
          placeholder={`Message ${botName}`}
          placeholderTextColor={placeholder}
          testID="shared-bot-input"
          className="max-h-40 min-h-11 rounded-xl border-hairline border-mv-border bg-mv-window-bg px-3 py-2 text-mv-16 text-mv-text"
          onChangeText={(value) => setDraft(draft, value)}
        />
        {error ? (
          <Text accessibilityRole="alert" testID="shared-bot-send-error" className="text-mv-13 text-mv-red">
            {error}
          </Text>
        ) : null}
        <View className="flex-row items-center justify-between gap-2">
          <Text className="flex-1 text-mv-13 text-mv-text-3">{busy ? `${botName} is replying…` : ''}</Text>
          <VoiceButton subject={voice} />
          <Btn small kind="primary" testID="shared-bot-send" disabled={blocked} onPress={press}>
            {sending ? 'Sending…' : 'Send'}
          </Btn>
        </View>
      </View>
    </>
  );
}
