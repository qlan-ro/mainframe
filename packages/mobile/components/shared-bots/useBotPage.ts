import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { useUniwind } from 'uniwind';
import type { BotSession } from '@qlan-ro/mainframe-client-core/api/shared-bot-types';
import { EMBED_BOT_CHAT } from '@qlan-ro/mainframe-client-core/embed/bridge';
import { decodeEmbedEvent } from '../../lib/transcript-bridge';
import { useSettingsStore } from '../../store/settings';
import { useBridgeRequests } from '../chat/embed/bridge-requests';
import { openEmbedLink } from '../chat/embed/open-embed-link';
import type { BotAsk } from './useBotRequest';
import type { Failure } from '../chat/embed/TranscriptFailure';
import { useNativeMessageActions } from '../chat/embed/useNativeMessageActions';
import { useStartupTimeout } from '../chat/embed/useTranscriptBridge';
import { useTranscriptDocument } from '../chat/embed/useTranscriptDocument';

export type BotPageProps = {
  /** What the bot waits for, answered in the page. */
  request?: BotAsk;
  onAnswer?: (answer: { id: string; answer: 'allow' | 'deny' | 'reload' }) => void;
  botId: string;
  name: string;
  session: BotSession;
  /** Absent where the reader has no message box. */
  onQuote?: (text: string) => void;
};

function useBotCommand({ id, running, rows }: BotSession, name: string, request: BotAsk) {
  const dark = useUniwind().theme === 'dark';
  const fontScale = Math.min(2, Math.max(0.75, useWindowDimensions().fontScale));
  const showRunningSteps = useSettingsStore((s) => s.showRunningSteps);
  return useMemo(() => {
    const theme = dark ? ('dark' as const) : ('light' as const);
    const chat = { id, name, running, rows, request };
    return { type: 'show-bot-chat' as const, chat, display: { theme, fontScale, showRunningSteps } };
  }, [id, name, running, rows, request, dark, fontScale, showRunningSteps]);
}

/** What one load of the page has come to. A new attempt starts over. */
type Progress = { attempt: number; ready?: boolean; shown?: boolean; failure?: Failure };

/**
 * The transcript page over a shared bot's rows. It is a page of its own, because the app's one page belongs to the
 * paired worker in use: this one is given no worker and no token, and its policy lets it reach nothing.
 */
export function useBotPage({ botId, name, session, onQuote, request: ask, onAnswer }: BotPageProps) {
  const [attempt, setAttempt] = useState(0);
  const [progress, setProgress] = useState<Progress>({ attempt });
  const { ready, shown, failure } = progress.attempt === attempt ? progress : ({} as Partial<Progress>);
  const update = useCallback(
    (next: Partial<Progress>) =>
      setProgress((last) => ({ ...(last.attempt === attempt ? last : {}), ...next, attempt })),
    [attempt],
  );
  const fail = useCallback((reason: Failure) => update({ failure: reason }), [update]);

  const { document, failed } = useTranscriptDocument(attempt);
  const generation = String(attempt);
  const { web, secret, request, acknowledge } = useBridgeRequests(document, generation);
  const command = useBotCommand(session, name, ask);
  useStartupTimeout(Boolean(document && !ready && !failure), generation, fail);
  useEffect(() => {
    if (!ready) return;
    let current = true;
    void request(command, () => current).then((outcome) => {
      if (outcome === 'accepted') update({ shown: true });
      else if (current) fail(outcome === 'timeout' ? 'init-timeout' : 'init-rejected');
    });
    return () => {
      current = false;
    };
  }, [ready, command, request, update, fail]);

  const opened = useRef(EMBED_BOT_CHAT);
  const replies = { readAs: botId, quote: onQuote };
  const showActions = useNativeMessageActions(document, generation, opened, web, EMBED_BOT_CHAT, replies);
  const receive = (data: string) => {
    const event = decodeEmbedEvent(data, secret);
    if (event?.type === 'ready') update({ ready: true });
    if (event?.type === 'result') acknowledge(event.requestId, event.ok ? 'accepted' : 'rejected');
    if (event?.type === 'message-actions' || event?.type === 'link-actions') showActions(event);
    if (event?.type === 'bot-answer') onAnswer?.(event);
    if (event?.type === 'quote') onQuote?.(event.text);
    if (event?.type === 'open-link') openEmbedLink(event.url, document, '');
  };
  const reload = () => setAttempt((value) => value + 1);
  const retry = () =>
    void import('../../lib/transcript-assets').then(({ restartTranscriptServer }) => {
      restartTranscriptServer();
      reload();
    });
  return {
    web,
    document,
    attempt,
    shown,
    failure: failed ? ('assets' as const) : failure,
    fail,
    receive,
    reload,
    retry,
  };
}
