import { useCallback, useRef, useState } from 'react';
import { useFocusEffect, useNavigation } from 'expo-router';
import { KeyboardAvoidingView, Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text, TextInput } from '../../ui/text';
import { ChatHeader } from '../ChatHeader';
import { ReadOnlyFooter } from '../ReadOnlyFooter';
import { useChatsStore } from '../../../store/chats';
import { useTranscriptHost } from './TranscriptHost';

export function EmbeddedChat({ chatId, readOnly }: { chatId: string; readOnly: boolean }) {
  const chat = useChatsStore((s) => s.chats.find((c) => c.id === chatId));
  const placeholder = useRef<View>(null);
  const { activate, position, state, unavailable, retry, request } = useTranscriptHost();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [commandFailed, setCommandFailed] = useState(false);
  const navigation = useNavigation<{
    addListener(event: 'transitionEnd', callback: () => void): () => void;
  }>();
  useFocusEffect(
    useCallback(() => {
      const deactivate = activate(chatId, placeholder);
      const unsubscribe = navigation.addListener('transitionEnd', position);
      return () => {
        unsubscribe();
        deactivate();
      };
    }, [activate, chatId, navigation, position]),
  );

  async function command(type: 'send' | 'stop') {
    setBusy(true);
    const ok = await request(chatId, type === 'send' ? { type, text: draft } : { type });
    if (ok && type === 'send') setDraft('');
    setCommandFailed(!ok);
    setBusy(false);
  }

  return (
    <KeyboardAvoidingView className="flex-1 bg-mv-window-bg" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ChatHeader chat={chat} isWorking={state.chatId === chatId && state.running} />
      <View ref={placeholder} collapsable={false} onLayout={position} className="flex-1 bg-white dark:bg-[#171717]">
        {unavailable && (
          <Pressable onPress={retry} className="flex-1 items-center justify-center">
            <Text className="text-mv-text">Transcript unavailable. Tap to reload.</Text>
          </Pressable>
        )}
      </View>
      {readOnly ? (
        <ReadOnlyFooter />
      ) : (
        <BridgeComposer
          {...{ draft, setDraft, busy, commandFailed, command }}
          canSend={state.chatId === chatId && !unavailable && state.canSend}
          running={state.chatId === chatId && !unavailable && state.running}
          queuedCount={state.chatId === chatId ? state.queuedCount : 0}
        />
      )}
    </KeyboardAvoidingView>
  );
}

type ComposerProps = {
  draft: string;
  setDraft: (value: string) => void;
  busy: boolean;
  commandFailed: boolean;
  command: (type: 'send' | 'stop') => Promise<void>;
  canSend: boolean;
  running: boolean;
  queuedCount: number;
};

function BridgeComposer({
  draft,
  setDraft,
  busy,
  commandFailed,
  command,
  canSend,
  running,
  queuedCount,
}: ComposerProps) {
  const { bottom } = useSafeAreaInsets();
  const sendDisabled = busy || !canSend || !draft.trim();
  return (
    <View className="border-t border-mv-border px-4 pt-2" style={{ paddingBottom: Math.max(8, bottom) }}>
      {commandFailed && <Text className="text-mv-text">Command could not be confirmed.</Text>}
      {queuedCount > 0 && <Text className="text-mv-text">{queuedCount} queued</Text>}
      <View className="flex-row items-end gap-3">
        <TextInput
          className="min-h-10 max-h-32 flex-1 text-mv-text"
          accessibilityLabel="Message"
          placeholder="Message"
          multiline
          value={draft}
          onChangeText={setDraft}
          editable={!busy}
        />
        {running && (
          <Pressable accessibilityRole="button" disabled={busy} onPress={() => void command('stop')}>
            <Text className="py-2 text-mv-text">Stop</Text>
          </Pressable>
        )}
        <Pressable accessibilityRole="button" disabled={sendDisabled} onPress={() => void command('send')}>
          <Text className={sendDisabled ? 'py-2 text-mv-text opacity-40' : 'py-2 text-mv-text'}>Send</Text>
        </Pressable>
      </View>
    </View>
  );
}
