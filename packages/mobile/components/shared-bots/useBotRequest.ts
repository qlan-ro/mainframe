import { useEffect, useMemo, useState } from 'react';
import type { z } from 'zod';
import type { embedBotAnswer, embedBotChat } from '@qlan-ro/mainframe-client-core/embed/bridge';
import {
  errorText,
  type BotDecision,
  type BotSession,
  type ToolInput,
} from '@qlan-ro/mainframe-client-core/api/shared-bot-types';

export type RunActions = {
  review: (permissionId: string) => Promise<ToolInput>;
  stop: () => Promise<void>;
  decide: (permissionId: string, decision: BotDecision) => Promise<void>;
};

export type BotAsk = z.output<typeof embedBotChat>['request'];
type Answer = Pick<z.output<typeof embedBotAnswer>, 'id' | 'answer'>;
type Reader = { initiator: boolean; starter: string };

function noteOf(session: BotSession | undefined, { initiator, starter }: Reader) {
  if (!session?.waiting) return undefined;
  if (!initiator) return `Waiting for ${starter} to answer a request from the bot.`;
  return 'The bot is waiting for an answer that can’t be given here. You can stop the run.';
}

/** What a shared bot waits for, as the transcript shows it, and what happens with the answer given there. */
export function useBotRequest(session: BotSession | undefined, { review, decide }: RunActions, reader: Reader) {
  const ask = reader.initiator ? session?.permission : undefined;
  const id = ask?.id;
  const [reading, setReading] = useState(0);
  const [details, setDetails] = useState<{ of: string; input: ToolInput | null }>();
  const [failed, setFailed] = useState({ of: '', times: 0, error: '' });
  useEffect(() => {
    if (!id) return;
    let active = true;
    review(id).then(
      (input) => active && setDetails({ of: id, input }),
      () => active && setDetails({ of: id, input: null }),
    );
    return () => {
      active = false;
    };
  }, [review, id, reading]);

  const input = details?.of === id ? details?.input : undefined;
  const attempt = failed.of === id ? failed.times : 0;
  const toolName = ask?.toolName;
  const note = noteOf(session, reader);
  const request = useMemo<BotAsk>(() => {
    if (id && toolName !== undefined) return { id, toolName, input, attempt };
    return note ? { note } : undefined;
  }, [id, toolName, input, attempt, note]);

  async function onAnswer({ id: of, answer }: Answer) {
    if (of !== id) return;
    if (answer === 'reload') {
      setDetails(undefined);
      setReading((n) => n + 1);
      return;
    }
    try {
      setFailed((last) => ({ ...last, error: '' }));
      await decide(of, answer);
    } catch (failure) {
      const error = errorText(failure, 'Couldn’t send your answer. Try again.');
      setFailed((last) => ({ of, times: last.of === of ? last.times + 1 : 1, error }));
    }
  }
  return { request, onAnswer, error: failed.of === id ? failed.error : '' };
}
