import { useEffect, useState } from 'react';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { ConsultLink } from './consult-links';
import { WorkerUnavailable, workerApi, workerLabel } from './worker-client';

const POLL_MS = 5000;

/** The reply to a consult's question: its first turn's text, read on the worker. */
export function consultAnswer(messages: DisplayMessage[]): { text: string; failed: boolean } {
  const start = messages.findIndex((m) => m.type === 'user');
  const next = messages.findIndex((m, i) => i > start && m.type === 'user');
  const turn = start < 0 ? [] : messages.slice(start + 1, next < 0 ? undefined : next);
  const text = turn
    .filter((m) => m.type === 'assistant')
    .flatMap((m) => m.content.flatMap((part) => (part.type === 'text' && !part.parentToolUseId ? [part.text] : [])))
    .join('\n\n');
  return { text, failed: turn.some((m) => m.type === 'error' || m.content.some((c) => c.type === 'error')) };
}

async function read(workerId: string, chatId: string): Promise<{ result: string; settled: boolean }> {
  const api = await workerApi(workerId);
  const [chat, history] = await Promise.all([api.chat(chatId), api.messages(chatId)]);
  if (chat.displayStatus === 'waiting') return { result: `Needs your attention on ${api.label}`, settled: false };
  const running = !!chat.isRunning || chat.displayStatus === 'working';
  const { text, failed } = consultAnswer(history.messages);
  if (text) return { result: text, settled: !running };
  if (running) return { result: 'Working…', settled: false };
  return { result: failed ? 'Failed' : 'Open session', settled: true };
}

/** Polls the worker that runs the consult until its answer settles. */
export function useRemoteAnswer({ workerId, chatId }: ConsultLink): string {
  const [result, setResult] = useState('Loading…');
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const poll = () =>
      void read(workerId, chatId).then(
        (next) => {
          if (!active) return;
          setResult(next.result);
          if (!next.settled) timer = setTimeout(poll, POLL_MS);
        },
        (error: unknown) => {
          if (!active) return;
          const offline = error instanceof WorkerUnavailable;
          setResult(
            offline ? `${workerLabel(workerId)} is offline. The answer stays there.` : 'Couldn’t load the answer',
          );
        },
      );
    poll();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [workerId, chatId]);
  return result;
}
