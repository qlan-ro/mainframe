/** A chat nobody wrote in for a week: when that was, and where it stands once asked. */
import { CATCH_UP_POINTS, lastUsedLine } from '@qlan-ro/mainframe-client-core/sessions/view-model/last-used';
import type { CatchUp } from '@qlan-ro/mainframe-types';
import { ClockIcon } from 'lucide-react';
import { create } from 'zustand';
import { catchUp } from '@/lib/api/chats';
import { useNow } from '@/lib/use-now';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { StopAction, StopRow } from './StopRow';

interface Answer {
  step: 'asking' | 'failed' | 'shown' | 'hidden';
  points?: CatchUp;
}

/** By chat and when it was last used, so an answer survives a switch of sessions and ends with the next message. */
const useAnswers = create<Record<string, Answer>>(() => ({}));

export interface UnusedChat {
  chatId: string;
  port: number;
  line: string;
  answerKey: string;
}

export function useUnusedChat(): UnusedChat | null {
  const chat = useChatExtrasSelector((extras) => extras?.state.chatConfig);
  const port = useChatExtrasSelector((extras) => extras?.port);
  const now = useNow();
  const line = chat && lastUsedLine(chat, now);
  if (!line || port == null) return null;
  return { chatId: chat.id, port, line, answerKey: `${chat.id} ${chat.lastWrittenAt ?? chat.updatedAt}` };
}

async function ask({ port, chatId, answerKey }: UnusedChat) {
  const set = (answer: Answer) => useAnswers.setState({ [answerKey]: answer });
  set({ step: 'asking' });
  try {
    const points = await catchUp(port, chatId);
    set(points ? { step: 'shown', points } : { step: 'failed' });
  } catch (error) {
    console.warn('[composer] could not catch up on a chat', error);
    set({ step: 'failed' });
  }
}

export function CatchUpRow(unused: UnusedChat) {
  const { line, answerKey } = unused;
  const { step, points } = useAnswers((s) => s[answerKey]) ?? {};
  const lines = { asking: 'Reading the whole session…', failed: 'Couldn’t catch you up', shown: 'Where this stands' };
  const show = (next: 'shown' | 'hidden') => useAnswers.setState({ [answerKey]: { step: next, points } });
  return (
    <>
      <StopRow testId="composer-catch-up" icon={ClockIcon} line={!step || step === 'hidden' ? line : lines[step]}>
        {step === 'shown' ? (
          <StopAction testId="composer-catch-up-hide" busy={false} onClick={() => show('hidden')}>
            Hide
          </StopAction>
        ) : (
          <StopAction
            testId="composer-catch-up-ask"
            busy={step === 'asking'}
            onClick={() => (points ? show('shown') : void ask(unused))}
          >
            {step === 'failed' ? 'Try again' : 'Catch me up'}
          </StopAction>
        )}
      </StopRow>
      {step === 'shown' && points && <Points points={points} />}
    </>
  );
}

function Points({ points }: { points: CatchUp }) {
  return (
    <div role="listitem" className="col-span-full pt-0.5 pr-2 pb-2 pl-8 text-small">
      <dl
        aria-label="Where this stands"
        data-testid="composer-catch-up-points"
        className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-1.5"
      >
        {CATCH_UP_POINTS.map(
          ([key, label]) =>
            points[key] && (
              <div key={key} className="col-span-full grid grid-cols-subgrid">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="break-words text-foreground">{points[key]}</dd>
              </div>
            ),
        )}
      </dl>
    </div>
  );
}
