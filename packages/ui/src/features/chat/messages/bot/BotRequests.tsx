import { useCallback } from 'react';
import { ChatGateMount } from '../../gates/ChatGateMount';
import type { AnswerListener } from '../../gates/gate-types';
import { useTurnActions } from '../turn/turn-context';
import { answeredWords, useAnsweredRequests } from './answered-requests';
import { useBotLook } from './bot-look';
import { botTurns } from './bot-turns';

/** What waits on the person, as the last card of the chat. */
export function BotRequests() {
  const look = useBotLook();
  const { model } = useTurnActions();
  const add = useAnsweredRequests((s) => s.add);
  const onAnswered = useCallback<AnswerListener>(
    (entry, response, optionId) => {
      const words = answeredWords(entry, response, optionId);
      const turn = [...botTurns(model()).values()].pop();
      if (words && turn?.lastMessageId)
        add({ id: entry.requestId, messageId: turn.lastMessageId, textKey: turn.lastText?.key, ...words });
    },
    [model, add],
  );
  if (!look) return null;
  return look.request ?? <ChatGateMount onAnswered={onAnswered} />;
}
