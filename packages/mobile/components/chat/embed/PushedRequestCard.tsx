import { useEffect } from 'react';
import { ScrollView, View, useWindowDimensions } from 'react-native';
import { ListChecks, MessageCircleQuestion, Shield } from 'lucide-react-native';
import { useLostWorker } from '../../../hooks/useLostWorker';
import { answerPushedRequest, readPushedRequest, sessionShows } from '../../../lib/pushed-request';
import { forgetPushedRequest, stillAsks, usePushedRequest, type PushedRequest } from '../../../store/pushed-request';
import { hexAlpha, MV_MONO } from '../../../theme/tokens';
import { Btn } from '../../ui/btn';
import { Spin } from '../../ui/spin';
import { Text } from '../../ui/text';
import { useTrayTheme } from '../activity/ComposerTray';

const KINDS = {
  permission: { icon: Shield, name: 'Permission' },
  question: { icon: MessageCircleQuestion, name: 'Question' },
  plan: { icon: ListChecks, name: 'Plan' },
};

const ANSWERED = {
  allowed: 'Allowed once',
  rejected: 'Rejected',
  answered: 'This no longer waits for an answer',
};

function Head({ request }: { request: PushedRequest }) {
  const t = useTrayTheme();
  const { icon: Icon, name } = KINDS[request.kind];
  const tint = request.kind === 'permission' ? t.amber : t.accentInk;
  return (
    <View className="flex-row items-start gap-2.5">
      <View
        className="size-6 items-center justify-center rounded-md"
        style={{ backgroundColor: hexAlpha(tint, 0.12), marginTop: 6 }}
      >
        <Icon size={14} color={tint} />
      </View>
      <View className="min-w-0 flex-1">
        <Text className="text-mv-13 text-mv-text-2">{name}</Text>
        <Text className="text-mv-16 font-semibold text-mv-text">{request.title}</Text>
      </View>
    </View>
  );
}

function Details({ request }: { request: PushedRequest }) {
  const { height } = useWindowDimensions();
  if (!request.command && !request.text.length && !request.options?.length) return null;
  return (
    <ScrollView style={{ maxHeight: height * 0.3, flexGrow: 0 }} contentContainerStyle={{ gap: 8 }}>
      {request.command && (
        <Text className="text-mv-15 text-mv-text" style={{ fontFamily: MV_MONO }}>
          {request.command}
        </Text>
      )}
      {request.text.map((part, index) => (
        <Text key={index} className="text-mv-14 text-mv-text-2">
          {part}
        </Text>
      ))}
      {request.options?.map((option, index) => (
        <Text key={index} className="text-mv-15 text-mv-text">{`${index + 1}. ${option}`}</Text>
      ))}
    </ScrollView>
  );
}

function Answers({ request }: { request: PushedRequest }) {
  const lost = useLostWorker();
  const busy = request.state === 'sending' || lost !== undefined;
  return (
    <>
      {request.state === 'failed' && (
        <Text accessibilityRole="alert" className="text-mv-14 text-mv-red">
          Couldn’t send your answer. Try again, or answer when the session is here.
        </Text>
      )}
      {request.reject && (
        <Btn
          kind="danger"
          disabled={busy}
          testID="pushed-reject"
          onPress={() => void answerPushedRequest(request, 'reject')}
        >
          Reject
        </Btn>
      )}
      {request.allow && (
        <Btn
          kind="primary"
          disabled={busy}
          testID="pushed-allow"
          onPress={() => void answerPushedRequest(request, 'allow')}
        >
          Allow once
        </Btn>
      )}
    </>
  );
}

interface Props {
  chatId: string;
  /** The session is on screen, and shows its own request from now on. */
  loaded: boolean;
  /** It waits for an answer. */
  pending: boolean;
}

/** The request of the notice that opened this session, over the place where the session shows it once it is here. */
export function PushedRequestCard({ chatId, loaded, pending }: Props) {
  const t = useTrayTheme();
  const request = usePushedRequest((s) => (s.request?.chatId === chatId ? s.request : null));
  const state = request?.state;
  useEffect(() => {
    const asked = usePushedRequest.getState().request;
    if (asked?.chatId === chatId) void readPushedRequest(asked);
    return () => forgetPushedRequest(chatId);
  }, [chatId]);
  useEffect(() => {
    const asked = usePushedRequest.getState().request;
    if (loaded && asked?.chatId === chatId) sessionShows(asked, pending);
  }, [chatId, loaded, pending, state]);
  if (!request) return null;
  const asks = stillAsks(request);
  const edge = request.kind === 'permission' ? t.amber : t.accent;
  return (
    <View testID="pushed-request" className="gap-4 px-[18px] pb-2 pt-2">
      {!loaded && (
        <View className="flex-row items-center gap-2 px-4">
          <Spin size={14} color={t.live} />
          <Text className="text-mv-15 text-mv-text-2">Getting the session</Text>
        </View>
      )}
      <View className="rounded-[19px] p-[3px]" style={{ backgroundColor: asks ? hexAlpha(edge, 0.14) : undefined }}>
        <View
          className="gap-3 rounded-2xl border bg-mv-content p-4"
          style={{ borderColor: asks ? hexAlpha(edge, 0.5) : t.border }}
        >
          <Head request={request} />
          {asks ? (
            <>
              <Details request={request} />
              <Answers request={request} />
            </>
          ) : (
            <View className="flex-row items-center gap-3">
              <Text accessibilityLiveRegion="polite" className="min-w-0 flex-1 text-mv-15 text-mv-text-2">
                {ANSWERED[request.state as keyof typeof ANSWERED]}
              </Text>
              {loaded && (
                <Btn small testID="pushed-close" onPress={() => forgetPushedRequest(chatId)}>
                  Close
                </Btn>
              )}
            </View>
          )}
        </View>
      </View>
    </View>
  );
}
