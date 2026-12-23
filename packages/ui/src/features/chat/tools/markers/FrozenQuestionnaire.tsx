/**
 * The answered question's record: the gate's own shadcn Questionnaire, frozen
 * with the component's documented disabled state. Each question is its own
 * one-item Questionnaire; every choice is a disabled native control,
 * controlled `checked` where it was chosen. Nothing in it takes focus or
 * input, and the root never moves focus on mount.
 *
 * With several questions the record pages through them as the live card does:
 * one question at a time, the same "N of M" counter in the corner and Back and
 * Next below. The pager is the only thing that takes focus, and the arrow keys
 * page while it has it. Its buttons are Mainframe's, not the kit's
 * `QuestionnairePrevious`/`Next`: the kit's Next refuses to leave a question
 * nobody answered, and a controlled root moves focus into the question on
 * every page. The other questions stay in the record, `hidden` and `inert` the
 * way the kit hides an inactive item.
 *
 * The viewer's own words are a chosen choice of their own (dashed, "Your
 * answer"), not a disabled `QuestionnaireInput`: a one-line input clips a long
 * answer, and the record must show all of it.
 */
import { useId, useState, type KeyboardEvent } from 'react';
import { Pencil } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { QuestionIcon } from '@/components/ui/glyphs';
import {
  Questionnaire,
  QuestionnaireChoice,
  QuestionnaireChoices,
  QuestionnaireItem,
  QuestionnaireTitle,
} from '@/components/ui/questionnaire';
import { cn } from '@/lib/utils';
import { QuestionChoiceText } from '../../gates/question-choice';
import { GATE_BUTTON, GATE_COUNTER, GATE_OUTLINE } from '../../gates/shared/GateShell';
import { visibleLine, visibleText } from '../../gates/visible-text';
import type { QuestionRecord } from '@qlan-ro/mainframe-client-core/transcript/tools/markers/question-record';

const OWN_ANSWER = '__own_answer__';
const ignore = (event: { preventDefault: () => void }) => event.preventDefault();

function OwnAnswer({ text }: { text: string }) {
  return (
    <QuestionnaireChoice
      value={OWN_ANSWER}
      checked
      disabled
      data-testid="chat-ask-answer"
      data-listed="false"
      className="border-dashed"
    >
      <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Pencil aria-hidden className="size-3" />
        Your answer
      </span>
      <span className="text-row/[20.55px] break-words whitespace-pre-wrap text-muted-foreground">
        <span className="sr-only">Written by you: </span>
        {visibleText(text)}
      </span>
    </QuestionnaireChoice>
  );
}

function FrozenHead({ record, titleId, counted }: { record: QuestionRecord; titleId: string; counted: boolean }) {
  const header = visibleLine(record.question.header ?? 'Question');
  return (
    <div className={cn('flex flex-col gap-0.5', counted && 'pr-14')}>
      <div data-testid="chat-ask-header" className="flex items-center gap-1.5 text-meta/5.5 text-muted-foreground">
        <QuestionIcon aria-hidden className="size-3.5" />
        {record.status ? header : `${header} · answered`}
      </div>
      <QuestionnaireTitle
        id={titleId}
        render={<p />}
        data-testid="chat-ask-question-text"
        className="text-transcript font-medium"
      >
        <bdi>{visibleText(record.question.question)}</bdi>
      </QuestionnaireTitle>
    </div>
  );
}

/** Every option the agent offered, the chosen ones checked, then the viewer's own words. */
function FrozenChoices({ record }: { record: QuestionRecord }) {
  const picked = new Set(record.chosen);
  return (
    <QuestionnaireChoices>
      {(record.question.options ?? []).map((option) => {
        const isPicked = picked.has(option.label);
        const testId = isPicked ? 'chat-ask-answer' : 'chat-ask-option';
        return (
          <QuestionnaireChoice
            key={option.label}
            value={option.label}
            checked={isPicked}
            disabled
            data-testid={testId}
            data-listed="true"
          >
            <QuestionChoiceText
              label={option.label}
              description={option.description}
              testId={testId}
              frozen
              chosen={isPicked}
            />
          </QuestionnaireChoice>
        );
      })}
      {record.other && <OwnAnswer text={record.other} />}
    </QuestionnaireChoices>
  );
}

function FrozenQuestion({ record, counted, hidden }: { record: QuestionRecord; counted: boolean; hidden: boolean }) {
  const titleId = useId();
  const { question, chosen, other, notes, preview, status } = record;
  // A native radio group holds one checked radio: a record with more than one answer draws checkboxes.
  const multiple = Boolean(question.multiSelect) || chosen.length + (other ? 1 : 0) > 1;
  return (
    <Questionnaire
      defaultItem="answer"
      onSubmit={ignore}
      hidden={hidden}
      inert={hidden}
      data-testid="chat-ask-question"
      className="px-4 py-3"
    >
      <QuestionnaireItem name="answer" multiple={multiple} aria-labelledby={titleId} className="gap-2">
        <FrozenHead record={record} titleId={titleId} counted={counted} />
        {((question.options ?? []).length > 0 || other) && <FrozenChoices record={record} />}
        {status && (
          <p data-testid="chat-ask-status" className="text-meta text-muted-foreground">
            {status}
          </p>
        )}
        {/* Only an answer from before the note field was removed carries one. */}
        {notes && (
          <p data-testid="chat-ask-answer-notes" className="text-meta break-words text-muted-foreground">
            Note: “{visibleText(notes)}”
          </p>
        )}
        {preview && (
          <p data-testid="chat-ask-answer-preview" className="text-meta text-muted-foreground">
            {visibleText(preview)}
          </p>
        )}
      </QuestionnaireItem>
    </Questionnaire>
  );
}

const PAGER_BUTTON = cn(GATE_BUTTON, GATE_OUTLINE, 'aria-disabled:cursor-default aria-disabled:opacity-50');

/**
 * Back and Next under the question, the live card's buttons. At either end the
 * button stays in place and focused, `aria-disabled`, so the arrow keys and a
 * screen reader keep their place.
 */
function FrozenPager({ page, total, onPage }: { page: number; total: number; onPage: (page: number) => void }) {
  const go = (to: number) => {
    if (to >= 0 && to < total) onPage(to);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    go(event.key === 'ArrowLeft' ? page - 1 : page + 1);
  };
  const first = page === 0;
  const last = page === total - 1;
  return (
    <div
      role="group"
      aria-label="Questions"
      data-testid="chat-ask-pager"
      onKeyDown={onKeyDown}
      className="flex items-center gap-2 px-4 pb-3"
    >
      <Button
        variant="outline"
        size="sm"
        className={PAGER_BUTTON}
        data-testid="chat-ask-previous"
        aria-label="Back to the previous question"
        aria-disabled={first || undefined}
        onClick={() => go(page - 1)}
      >
        Back
      </Button>
      <div className="flex-1" />
      <Button
        variant="outline"
        size="sm"
        className={PAGER_BUTTON}
        data-testid="chat-ask-next"
        aria-label="Next question"
        aria-disabled={last || undefined}
        onClick={() => go(page + 1)}
      >
        Next
      </Button>
    </div>
  );
}

/** A full-width card in the transcript column, where the question was asked: never a bubble. */
export function FrozenQuestionnaire({
  records,
  label,
  activityId,
}: {
  records: readonly QuestionRecord[];
  label: string;
  activityId: string;
}) {
  const [chosenPage, setPage] = useState(0);
  const several = records.length > 1;
  // A record rebuilt with fewer questions keeps the page in range.
  const page = Math.min(chosenPage, Math.max(records.length - 1, 0));
  return (
    <section
      data-testid="chat-ask-card"
      data-activity-id={activityId}
      aria-label={label}
      className="relative w-full overflow-clip rounded-tile border border-border bg-card"
    >
      {several && (
        <span data-testid="chat-ask-progress" aria-live="polite" className={cn('absolute top-3 right-4', GATE_COUNTER)}>
          <span className="sr-only">Question </span>
          {page + 1} of {records.length}
        </span>
      )}
      {records.map((entry, index) => (
        <FrozenQuestion
          key={`${index}-${entry.question.question}`}
          record={entry}
          counted={several}
          hidden={several && index !== page}
        />
      ))}
      {several && <FrozenPager page={page} total={records.length} onPage={setPage} />}
    </section>
  );
}
