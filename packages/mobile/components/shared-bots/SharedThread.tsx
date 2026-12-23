import { useEffect, useMemo } from 'react';
import { Copy, Volume2 } from 'lucide-react-native';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from 'react-native';
import { router } from 'expo-router';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { useSharedBotSession, type SessionState } from '../../hooks/useSharedBotSession';
import type { Account } from '../../lib/cloud/account';
import { personName, refreshSharedDirectory, type SharedProject } from '../../lib/shared-bots/directory';
import { draftKey, forgetDraft } from '../../lib/shared-bots/drafts';
import { audienceText } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import type { BotRow, BotSession } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { useUniwind } from 'uniwind';
import { MV_DARK, MV_LIGHT } from '../../theme/tokens';
import { NavBar } from '../ui/nav-bar';
import { Text } from '../ui/text';
import { BotComposer } from './BotComposer';
import { RunControls } from './RunControls';
import { ReadingBar } from '../voice/ReadingBar';
import { copyText } from '../../lib/copy';
import { useFollowEnd } from '../../hooks/useFollowEnd';
import { readAloud } from '../../lib/voice/read-aloud';
import { sharedBotSubject } from '../../lib/voice/shared-bot-subject';

type Props = { account: Account; entry: SharedProject; bot: SharedBot; sessionId?: string };

const NOTICE: Record<'loading' | 'offline', string> = {
  loading: 'Checking access…',
  offline: 'Waiting for the bot’s worker. The conversation is hidden until it answers and access is checked again.',
};

function Notice({ state }: { state: Exclude<SessionState, { status: 'ready' }> }) {
  const lost = state.status === 'lost';
  return (
    <Text
      testID={`shared-bot-${state.status}`}
      accessibilityRole={lost ? 'alert' : undefined}
      className="px-5 py-6 text-center text-mv-15 text-mv-text-2"
    >
      {lost ? state.message : NOTICE[state.status]}
    </Text>
  );
}

function Transcript({
  rows,
  sender,
  botName,
  empty,
  chatId,
}: {
  rows: BotRow[];
  sender: string;
  botName: string;
  empty: string;
  chatId: string;
}) {
  if (rows.length === 0)
    return (
      <Text testID="shared-bot-empty" className="text-mv-15 text-mv-text-2">
        {empty}
      </Text>
    );
  const labels = { user: sender, assistant: botName, tool: 'Tool' };
  return (
    <View accessibilityLabel="Conversation" testID="shared-bot-transcript" className="gap-2">
      {rows.map((row) => (
        <View
          key={row.id}
          testID={`shared-bot-row-${row.id}`}
          className={`rounded-xl border-hairline border-mv-border p-3 ${row.role === 'assistant' ? 'bg-mv-content' : 'bg-mv-chip-bg'}`}
        >
          <View className="mb-1 flex-row justify-between gap-2">
            <Text numberOfLines={1} className="flex-1 text-mv-13 font-semibold text-mv-text">
              {labels[row.role]}
            </Text>
            {!row.complete && <Text className="text-mv-13 text-mv-accent">Writing…</Text>}
            {row.stopped && <Text className="text-mv-13 text-mv-text-3">Stopped</Text>}
            {row.complete && <RowActions row={row} chatId={chatId} />}
          </View>
          <Text selectable className="text-mv-15 text-mv-text">
            {row.text}
          </Text>
        </View>
      ))}
    </View>
  );
}

function RowActions({ row: { role, text }, chatId }: { row: BotRow; chatId: string }) {
  const { theme } = useUniwind();
  const color = (theme === 'dark' ? MV_DARK : MV_LIGHT).text3;
  const button = { accessibilityRole: 'button', hitSlop: 14 } as const;
  return (
    <View className="flex-row gap-7">
      <Pressable
        {...button}
        testID="shared-bot-copy"
        accessibilityLabel="Copy message"
        onPress={() => void copyText(text)}
      >
        <Copy size={16} color={color} />
      </Pressable>
      {role === 'assistant' && (
        <Pressable
          {...button}
          testID="shared-bot-read"
          accessibilityLabel="Read aloud"
          onPress={() => void readAloud(chatId, text)}
        >
          <Volume2 size={16} color={color} />
        </Pressable>
      )}
    </View>
  );
}

/** Why this conversation takes no message. `starter` is set when someone else started it. */
function readOnlyNote({ name, removedAt }: SharedBot, session: BotSession | undefined, starter?: string) {
  if (removedAt) return `The project owner removed ${name}. You can still read this conversation.`;
  if (starter) return `Started by ${starter} · Read only. You can’t send messages, approve or stop this run.`;
  return session?.kind === 'consult' ? `You asked ${name} this from a session.` : undefined;
}

function useForgetOnLoss(lost: boolean, draft: string) {
  useEffect(() => {
    if (!lost) return;
    forgetDraft(draft);
    void refreshSharedDirectory();
  }, [lost, draft]);
}

export function SharedThread({ account, entry, bot, sessionId }: Props) {
  const mine = entry.project.membershipId;
  const scope = { account, projectId: entry.project.id, membershipId: mine };
  const { state, send, ...actions } = useSharedBotSession(scope, bot, sessionId);
  const draft = draftKey(account.profile.id, entry.project.id, mine, bot.id);
  const followEnd = useFollowEnd();
  useForgetOnLoss(state.status === 'lost', draft);
  const voice = useMemo(() => sharedBotSubject(account, entry, bot, draft), [account, entry, bot, draft]);
  const session = state.status === 'ready' ? state.session : undefined;
  const owner = session?.membershipId ?? mine;
  const initiator = owner === mine;
  const starter = personName(entry, owner);
  const readOnly = readOnlyNote(bot, session, initiator ? undefined : starter);
  const writable = !bot.removedAt && state.status === 'ready' && (!session || (session.kind === 'direct' && initiator));
  return (
    <KeyboardAvoidingView className="flex-1 bg-mv-window-bg" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <NavBar
        back
        title={bot.name}
        sub={`${entry.project.name} · Shared`}
        testID="shared-bot-nav"
        onBackPress={() => router.back()}
      />
      {state.status !== 'ready' ? (
        <Notice state={state} />
      ) : (
        <ScrollView
          {...followEnd}
          className="flex-1"
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ padding: 16, gap: 12 }}
        >
          {readOnly && (
            <Text testID="shared-bot-readonly" className="text-mv-13 text-mv-text-3">
              {readOnly}
            </Text>
          )}
          <Transcript
            rows={session?.rows ?? []}
            sender={starter}
            botName={bot.name}
            chatId={bot.id}
            empty={`Ask ${bot.name} something. This is your own conversation with the shared bot.`}
          />
        </ScrollView>
      )}
      {session && <RunControls session={session} initiator={initiator} starter={starter} {...actions} />}
      <ReadingBar chatId={bot.id} />
      {writable && (
        <BotComposer
          voice={voice}
          draft={draft}
          botName={bot.name}
          audience={audienceText(entry, bot)}
          busy={Boolean(session?.running)}
          send={send}
        />
      )}
    </KeyboardAvoidingView>
  );
}
