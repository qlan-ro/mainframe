/** Comments on the lines of a change that are not in the message yet. They outlive the change on screen, by session. */
import { useState } from 'react';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { createShelf } from '@/lib/unsent-shelf';
import { useTranscriptScope } from '../../messages/turn/transcript-scope';

type Texts = Readonly<Record<string, string>>;
/** Every change of a chat with such a comment, by its tool call. */
const shelf = createShelf<Readonly<Record<string, Texts>>>();

const workerId = () => getActiveDaemon().id;

/** The session is gone. */
export const dropDiffComments = (chatId: string, worker = workerId()): void => void shelf.take(worker, chatId);

export const unfinishedDiffs = () =>
  shelf
    .entries()
    .filter(([, chat, changes]) => chat && Object.values(changes).some((texts) => Object.keys(texts).length > 0));

export function useDiffComments(toolCallId: string) {
  const chatId = useTranscriptScope().chatId ?? '';
  const worker = workerId();
  const read = () => shelf.peek(worker, chatId)?.[toolCallId] ?? {};
  const key = JSON.stringify([worker, chatId, toolCallId]);
  const [field, setField] = useState(() => ({ key, texts: read() }));
  if (field.key !== key) setField({ key, texts: read() });
  return {
    texts: field.texts,
    write(line: string, text: string) {
      const next = { ...read() };
      if (text.trim()) next[line] = text;
      else delete next[line];
      if (worker !== workerId()) return;
      shelf.keep(worker, chatId, { ...shelf.peek(worker, chatId), [toolCallId]: next });
      setField({ key, texts: { ...next, [line]: text } });
    },
  };
}
