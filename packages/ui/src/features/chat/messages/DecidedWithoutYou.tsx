/** At the end of a chat: the questions that went on without the person, each with Change. */
import { useId, useState } from 'react';
import type { DecidedAlone } from '@qlan-ro/mainframe-types';
import { Button } from '@/components/ui/button';
import { QuestionIcon } from '@/components/ui/glyphs';
import {
  Questionnaire,
  QuestionnaireActions,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireInput,
  QuestionnaireItem,
} from '@/components/ui/questionnaire';
import { changeDecision } from '@/lib/api/chats';
import { errorMessage } from '@/lib/error-message';
import { mfToast } from '@/lib/toast';
import { cn } from '@/lib/utils';
import { questionField, readPicks } from '../gates/answers';
import { QuestionChoiceText } from '../gates/question-choice';
import { visibleText } from '../gates/visible-text';
import { useChatExtrasSelector } from '../runtime/chat-extras';

function OtherAnswer({
  decided,
  labelId,
  send,
  close,
}: {
  decided: DecidedAlone;
  labelId: string;
  send: (answer: string) => Promise<void>;
  close: () => void;
}) {
  const [item, setItem] = useState(questionField(0));
  const [busy, setBusy] = useState(false);
  const submit = (form: HTMLFormElement) => {
    const pick = readPicks(form, 1)[0];
    const answer = [...(pick?.options ?? []), pick?.other].filter(Boolean).join(', ');
    if (!answer || busy) return;
    setBusy(true);
    void send(answer).finally(() => setBusy(false));
  };
  return (
    <Questionnaire
      item={item}
      onItemChange={setItem}
      className="pt-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        submit(event.currentTarget);
      }}
    >
      <QuestionnaireItem name={questionField(0)} multiple={Boolean(decided.multiSelect)} aria-labelledby={labelId}>
        <QuestionnaireChoices>
          {decided.options.map(({ label, description }) => (
            <QuestionnaireChoice key={label} value={label} data-testid={`chat-decided-option-${label}`}>
              <QuestionChoiceText label={label} description={description} testId={`chat-decided-option-${label}`} />
            </QuestionnaireChoice>
          ))}
          <QuestionnaireInput
            data-testid="chat-decided-other"
            aria-label="Other answer"
            placeholder="Other: write your own answer"
          />
        </QuestionnaireChoices>
      </QuestionnaireItem>
      <QuestionnaireActions className="justify-end pt-2">
        <Button type="button" size="sm" variant="outline" data-testid="chat-decided-cancel" onClick={close}>
          Cancel
        </Button>
        <Button type="submit" size="sm" data-testid="chat-decided-send" aria-disabled={busy}>
          Send answer
        </Button>
      </QuestionnaireActions>
    </Questionnaire>
  );
}

function Decision({ decided, send }: { decided: DecidedAlone; send: (answer: string) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const labelId = useId();
  return (
    <li
      data-testid="chat-decided-row"
      className={cn('group/decided relative rounded-md px-2.5 py-1.5', !open && 'hover:bg-muted focus-within:bg-muted')}
    >
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <p id={labelId} className="text-meta text-muted-foreground">
            <bdi>{visibleText(decided.question)}</bdi>
          </p>
          <p className="text-row font-medium">
            {decided.answers.length > 0 ? visibleText(decided.answers.join(', ')) : 'The agent decided itself'}
          </p>
        </div>
        {!open && (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-testid="chat-decided-change"
            aria-describedby={labelId}
            onClick={() => setOpen(true)}
            className="absolute right-2.5 bottom-1 bg-muted text-accent-ink opacity-0 group-hover/decided:opacity-100 focus-visible:opacity-100 pointer-coarse:static pointer-coarse:bg-transparent pointer-coarse:opacity-100"
          >
            Change
          </Button>
        )}
      </div>
      {open && <OtherAnswer decided={decided} labelId={labelId} send={send} close={() => setOpen(false)} />}
    </li>
  );
}

export function DecidedWithoutYou() {
  const decided = useChatExtrasSelector((extras) => extras?.state.chatConfig?.decidedAlone);
  const chatId = useChatExtrasSelector((extras) => extras?.state.chatId);
  const port = useChatExtrasSelector((extras) => extras?.port);
  const elsewhere = useChatExtrasSelector((extras) => extras?.state.historyWindow?.detached !== undefined);
  if (!chatId || !decided?.length || elsewhere) return null;
  const send = async (id: string, answer: string) => {
    try {
      await changeDecision(port, chatId, id, answer);
    } catch (error) {
      mfToast.error('Couldn’t send your answer', { description: errorMessage(error) });
    }
  };
  return (
    <section
      data-testid="chat-decided"
      aria-label="Decided without you"
      className="my-4 rounded-xl border border-border bg-card p-2"
    >
      <h3 className="flex items-center gap-2 px-2.5 pt-1 pb-1.5 text-row font-semibold">
        <QuestionIcon aria-hidden className="size-4 shrink-0 text-muted-foreground" />
        Decided without you
      </h3>
      <ul>
        {decided.map((one) => (
          <Decision key={one.id} decided={one} send={(answer) => send(one.id, answer)} />
        ))}
      </ul>
    </section>
  );
}
