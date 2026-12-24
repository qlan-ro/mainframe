import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import {
  errorText,
  type BotDecision,
  type BotPermission,
  type BotSession,
  type ToolInput,
} from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { Btn } from '../ui/btn';
import { Text } from '../ui/text';
import { MV_MONO } from '../../theme/tokens';

export type RunActions = {
  review: (permissionId: string) => Promise<ToolInput>;
  stop: () => Promise<void>;
  decide: (permissionId: string, decision: BotDecision) => Promise<void>;
};

type Props = RunActions & { session: BotSession; initiator: boolean; starter: string };

function useAction() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function run(action: () => Promise<void>, fallback: string) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (failure) {
      setError(errorText(failure, fallback));
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, run };
}

type CardProps = { ask: BotPermission; review: RunActions['review']; busy: boolean; answer: (d: BotDecision) => void };

function useToolInput(review: RunActions['review'], id: string) {
  const [detail, setDetail] = useState<string | null>();
  useEffect(() => {
    let active = true;
    review(id).then(
      (input) => active && setDetail(JSON.stringify(input, null, 2)),
      () => active && setDetail(null),
    );
    return () => {
      active = false;
    };
  }, [review, id]);
  return detail;
}

function PermissionCard({ ask, review, busy, answer }: CardProps) {
  const detail = useToolInput(review, ask.id);
  const status =
    detail === null ? 'Couldn’t load the request. Reopen this conversation to try again.' : 'Loading tool input…';
  return (
    <View
      testID="shared-bot-permission"
      className="gap-2 rounded-xl border-hairline border-mv-border bg-mv-content p-3"
    >
      <Text className="text-mv-15 font-semibold text-mv-text">Allow {ask.toolName} to run once?</Text>
      {detail ? (
        <ScrollView style={{ maxHeight: 180 }} className="rounded-lg bg-mv-chip-bg p-2">
          <Text
            selectable
            testID="shared-bot-permission-input"
            className="text-mv-12 text-mv-text"
            style={{ fontFamily: MV_MONO }}
          >
            {detail}
          </Text>
        </ScrollView>
      ) : (
        <Text accessibilityRole="text" className="text-mv-13 text-mv-text-3">
          {status}
        </Text>
      )}
      <View className="flex-row gap-2">
        <Btn small flex testID="shared-bot-deny" disabled={busy} onPress={() => answer('deny')}>
          Deny
        </Btn>
        <Btn
          small
          flex
          kind="primary"
          testID="shared-bot-allow"
          disabled={busy || !detail}
          onPress={() => answer('allow')}
        >
          Allow once
        </Btn>
      </View>
    </View>
  );
}

export function RunControls({ session, initiator, starter, stop, decide, review }: Props) {
  const { busy, error, run } = useAction();
  if (!initiator) {
    if (!session.waiting) return null;
    return (
      <Text testID="shared-bot-waiting" className="px-4 text-mv-13 text-mv-text-3">
        Waiting for {starter} to answer a request from the bot.
      </Text>
    );
  }
  const ask = session.permission;
  if (!session.running && !ask) return null;
  const answer = (decision: BotDecision) =>
    void (ask && run(() => decide(ask.id, decision), 'Couldn’t send your answer. Try again.'));
  return (
    <View testID="shared-bot-controls" className="gap-2 px-4">
      {ask && <PermissionCard key={ask.id} review={review} ask={ask} busy={busy} answer={answer} />}
      {session.waiting && !ask && (
        <Text testID="shared-bot-waiting" className="text-mv-13 text-mv-text-3">
          The bot is waiting for an answer that can’t be given here. You can stop the run.
        </Text>
      )}
      {error ? (
        <Text accessibilityRole="alert" testID="shared-bot-control-error" className="text-mv-13 text-mv-red">
          {error}
        </Text>
      ) : null}
      {session.running && (
        <Btn
          small
          kind="danger"
          testID="shared-bot-stop"
          disabled={busy}
          onPress={() => void run(stop, 'Couldn’t stop the run. Try again.')}
        >
          Stop
        </Btn>
      )}
    </View>
  );
}
