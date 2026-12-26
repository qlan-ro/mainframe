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
export const dropDiffComments = (chatId: string): void => void shelf.take(workerId(), chatId);

export const hasDiffComments = (): boolean =>
  shelf.entries().some(([, , changes]) => Object.values(changes).some((texts) => Object.keys(texts).length > 0));

export function useDiffComments(toolCallId: string) {
  const chatId = useTranscriptScope().chatId ?? '';
  const read = () => shelf.peek(workerId(), chatId)?.[toolCallId] ?? {};
  const [texts, setTexts] = useState<Texts>(read);
  return {
    texts,
    write(line: string, text: string) {
      const { [line]: _, ...others } = read();
      const next = text.trim() ? { ...others, [line]: text } : others;
      shelf.keep(workerId(), chatId, { ...shelf.peek(workerId(), chatId), [toolCallId]: next });
      setTexts({ ...others, [line]: text });
    },
  };
}
