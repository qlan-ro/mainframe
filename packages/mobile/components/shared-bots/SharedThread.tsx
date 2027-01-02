import { useCallback, useEffect, useMemo } from 'react';
import { KeyboardAvoidingView, Platform, View } from 'react-native';
import { router } from 'expo-router';
import { faceFromId } from '@qlan-ro/mainframe-client-core/projects/bot-faces';
import type { SharedBot } from '@qlan-ro/mainframe-client-core/api/cloud-bots';
import { useSharedBotSession, type SessionState } from '../../hooks/useSharedBotSession';
import type { Account } from '../../lib/cloud/account';
import { personName, refreshSharedDirectory, type SharedProject } from '../../lib/shared-bots/directory';
import { draftKey, forgetDraft, quoteInDraft } from '../../lib/shared-bots/drafts';
import { audienceText } from '@qlan-ro/mainframe-client-core/api/shared-bot-audience';
import { mayStop, type BotSession } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { BackButton, HeaderFrame } from '../chat/HeaderFrame';
import { BotFace } from '../ui/bot-face';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { BotComposer } from './BotComposer';
import { useBotRequest } from './useBotRequest';
import { useStopRun } from './useStopRun';
import { SharedTranscript } from './SharedTranscript';
import { ReadingBar } from '../voice/ReadingBar';
import { sharedBotSubject } from '../../lib/voice/shared-bot-subject';

type Props = { account: Account; entry: SharedProject; bot: SharedBot; sessionId?: string };

const NOTICE: Record<'loading' | 'offline', string> = {
  loading: 'Checking access…',
  offline: 'Waiting for the bot’s worker. The chat is hidden until it answers and access is checked again.',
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

type Other = { starter: string; canStop: boolean };

/** Why this conversation takes no message. `other` is set when someone else started it. */
function readOnlyNote({ name, removedAt }: SharedBot, session: BotSession | undefined, other?: Other) {
  if (removedAt) return `The project owner removed ${name}. You can still read this chat.`;
  if (other) {
    const limits = other.canStop
      ? 'You can’t send messages or approve, but you can stop this run.'
      : 'You can’t send messages, approve or stop this run.';
    return `Started by ${other.starter} · Read only. ${limits}`;
  }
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
  useForgetOnLoss(state.status === 'lost', draft);
  const quote = useCallback((text: string) => quoteInDraft(draft, text), [draft]);
  const voice = useMemo(() => sharedBotSubject(account, entry, bot, draft), [account, entry, bot, draft]);
  const session = state.status === 'ready' ? state.session : undefined;
  const owner = session?.membershipId ?? mine;
  const initiator = owner === mine;
  const starter = personName(entry, owner);
  const canStop = mayStop(session, initiator);
  const readOnly = readOnlyNote(bot, session, initiator ? undefined : { starter, canStop });
  const writable = !bot.removedAt && state.status === 'ready' && (!session || (session.kind === 'direct' && initiator));
  const { request, onAnswer, error } = useBotRequest(session, actions, { initiator, starter });
  const stop = useStopRun(actions.stop);
  const failure = error || stop.error;
  return (
    <KeyboardAvoidingView className="flex-1 bg-mv-window-bg" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <HeaderFrame left={<BackButton onPress={() => router.back()} />}>
        <View testID="shared-bot-nav" className="min-w-0 flex-1 flex-row items-center justify-center gap-2 px-1">
          <BotFace face={faceFromId(bot.id)} size={32} />
          <View className="min-w-0 shrink">
            <Text accessibilityRole="header" numberOfLines={1} className="text-mv-17 font-semibold text-mv-text">
              {bot.name}
            </Text>
            <Text numberOfLines={1} className="text-mv-12 text-mv-text-2">
              {`${entry.project.name} · Shared`}
            </Text>
          </View>
        </View>
      </HeaderFrame>
      {state.status !== 'ready' ? (
        <Notice state={state} />
      ) : (
        <View className="flex-1">
          {readOnly && (
            <Text testID="shared-bot-readonly" className="px-4 py-2 text-mv-13 text-mv-text-3">
              {readOnly}
            </Text>
          )}
          {session && (session.rows.length > 0 || request) ? (
            <SharedTranscript
              key={session.id}
              botId={bot.id}
              name={bot.name}
              session={session}
              request={request}
              onAnswer={(answer) => void onAnswer(answer)}
              onQuote={writable ? quote : undefined}
            />
          ) : (
            <Text testID="shared-bot-empty" className="p-4 text-mv-15 text-mv-text-2">
              {`Ask ${bot.name} something. This is your own chat with the shared bot.`}
            </Text>
          )}
        </View>
      )}
      {failure ? (
        <Text accessibilityRole="alert" testID="shared-bot-control-error" className="px-4 py-1 text-mv-13 text-mv-red">
          {failure}
        </Text>
      ) : null}
      {session?.running && canStop && !writable && (
        <View className="px-4 pb-6">
          <Btn small kind="danger" testID="shared-bot-stop" disabled={stop.stopping} onPress={stop.run}>
            Stop
          </Btn>
        </View>
      )}
      <ReadingBar chatId={bot.id} />
      {writable && (
        <BotComposer
          voice={voice}
          draft={draft}
          botName={bot.name}
          audience={audienceText(entry, bot)}
          busy={Boolean(session?.running)}
          send={send}
          stop={stop}
        />
      )}
    </KeyboardAvoidingView>
  );
}
