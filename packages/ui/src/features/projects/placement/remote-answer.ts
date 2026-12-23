import { workerInSentence } from '@/lib/daemon/local-target';
import { useEffect, useState } from 'react';
import type { DisplayMessage } from '@qlan-ro/mainframe-types';
import type { ConsultLink } from './consult-links';
import type { ConsultResult } from '../consults/consult-result';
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

async function read(workerId: string, chatId: string): Promise<ConsultResult> {
  const api = await workerApi(workerId);
  const [chat, history] = await Promise.all([api.chat(chatId), api.messages(chatId)]);
  const { text: answer, failed } = consultAnswer(history.messages);
  if (chat.displayStatus === 'waiting')
    return {
      answer,
      status: `Needs your attention on ${workerInSentence(api.label)}`,
      tone: 'warning',
      settled: false,
    };
  if (chat.isRunning || chat.displayStatus === 'working') return { answer, status: 'Working…', settled: false };
  if (failed) return { answer, status: 'Failed', tone: 'fail', settled: true };
  if (answer) return { answer, settled: true };
  const replied = history.messages.some((m) => m.type === 'assistant');
  return { answer, status: replied ? 'No answer' : 'Waiting for an answer…', settled: replied };
}

function unread(workerId: string, error: unknown, answer: string): ConsultResult {
  const status =
    error instanceof WorkerUnavailable
      ? `${workerLabel(workerId)} is offline. The answer stays there.`
      : 'Couldn’t load the answer';
  return { answer, status, tone: 'fail', settled: false };
}

/** Polls the worker that runs the consult until its answer settles. */
export function useRemoteAnswer({ workerId, chatId }: ConsultLink): ConsultResult {
  const [result, setResult] = useState<ConsultResult>({ answer: '', status: 'Loading…', settled: false });
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let active = true;
    const later = () => {
      timer = setTimeout(poll, POLL_MS);
    };
    const poll = () =>
      void read(workerId, chatId).then(
        (next) => {
          if (!active) return;
          setResult(next);
          if (!next.settled) later();
        },
        (error: unknown) => {
          if (!active) return;
          setResult((last) => unread(workerId, error, last.answer));
          later();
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
