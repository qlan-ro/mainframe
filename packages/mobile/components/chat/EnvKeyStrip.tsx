import { useEffect, useMemo, useState } from 'react';
import { TextInput, View } from 'react-native';
import { KeyRound } from 'lucide-react-native';
import type { Chat, EnvKeyRequest } from '@qlan-ro/mainframe-types';
import { waitingTasks } from '@qlan-ro/mainframe-client-core/sessions/view-model/agent-provenance';
import { chatToSessionItem } from '@qlan-ro/mainframe-client-core/sessions/view-model/chat-to-thread-custom';
import { ApiRequestError, fillEnvKey, getEnvKeys, skipEnvKey } from '../../lib/api';
import { useChatsStore } from '../../store/chats';
import { activeServer } from '../../store/servers';
import { showToast } from '../../store/toast';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { TRAY_ROW_HEIGHT, TrayCard, useTrayTheme } from './activity/ComposerTray';

/** Above the composer of a chat whose program needs a key. What is typed goes to `.env.local` and stays nowhere else. */
export function EnvKeyStrip({ chat, from }: { chat: Chat | undefined; from?: string }) {
  const [request, setRequest] = useState<EnvKeyRequest>();
  const chatId = chat?.id;
  const waits = chat?.displayStatus === 'waiting';
  useEffect(() => setRequest(undefined), [chatId, waits]);
  // The card stays while this asks again, with what is typed in it.
  useEffect(() => {
    if (!chatId || !waits) return;
    let current = true;
    getEnvKeys(chatId).then(
      ([first]) => current && setRequest(first),
      (error: unknown) => console.warn('[chat] could not read which key is needed', error),
    );
    return () => {
      current = false;
    };
  }, [chatId, waits, chat?.updatedAt]);
  return request ? (
    <EnvKeyCard key={request.id} request={request} from={from} onDone={() => setRequest(undefined)} />
  ) : null;
}

/** What the tasks and bots of this chat need: their own chats may never be opened. */
export function TaskEnvKeyStrips({ chatId }: { chatId: string }) {
  const chats = useChatsStore((s) => s.chats);
  const waiting = useMemo(() => waitingTasks(chats.map(chatToSessionItem), chatId), [chats, chatId]);
  return waiting.map((task) => (
    <EnvKeyStrip key={task.chatId} chat={chats.find(({ id }) => id === task.chatId)} from={task.row.title} />
  ));
}

function EnvKeyCard(props: { request: EnvKeyRequest; from?: string; onDone: () => void }) {
  const { request, from, onDone } = props;
  const { id, name, git } = request;
  const t = useTrayTheme();
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  async function run(answer: Promise<void>) {
    setBusy(true);
    try {
      await answer;
      onDone();
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'The key wasn’t saved. Try again.');
      // The request is over; only its agent didn’t hear of it.
      if (error instanceof ApiRequestError && error.code === 'agent_not_told') onDone();
    }
    setBusy(false);
  }
  const fill = () => value.trim() && !busy && void run(fillEnvKey(id, value));
  return (
    <TrayCard testID="chat-env-key">
      <View style={{ gap: 8, minHeight: TRAY_ROW_HEIGHT, paddingHorizontal: 12, paddingVertical: 10 }}>
        <View className="flex-row items-center" style={{ gap: 8 }}>
          <KeyRound size={14} color={t.text3} />
          <Text accessibilityLiveRegion="polite" style={{ flex: 1, color: t.text, fontSize: 14 }}>
            Fill in {name}
          </Text>
        </View>
        {from ? <Text style={{ color: t.text3, fontSize: 13 }}>For {from}</Text> : null}
        <TextInput
          testID="chat-env-key-value"
          accessibilityLabel={name}
          secureTextEntry
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="done"
          value={value}
          onChangeText={setValue}
          onSubmitEditing={fill}
          className="min-h-11 rounded-lg border-hairline border-mv-border px-3 text-mv-16 text-mv-text"
        />
        <Text style={{ color: t.text3, fontSize: 13 }}>
          Goes into .env.local{git ? ', which Git ignores' : ''}. It isn’t shown in the chat, but programs and agents on{' '}
          {activeServer()?.label ?? 'that computer'} can open that file.
        </Text>
        <View className="flex-row flex-wrap justify-end" style={{ gap: 8 }}>
          <Btn
            small
            kind="secondary"
            testID="chat-env-key-skip"
            disabled={busy}
            onPress={() => void run(skipEnvKey(id))}
          >
            Go on without it
          </Btn>
          <Btn small kind="tinted" testID="chat-env-key-save" disabled={busy || !value.trim()} onPress={fill}>
            Save and go on
          </Btn>
        </View>
      </View>
    </TrayCard>
  );
}
