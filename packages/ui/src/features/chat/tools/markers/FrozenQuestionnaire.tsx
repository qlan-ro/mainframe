/**
 * The answered question's record: the gate's own shadcn Questionnaire, frozen
 * with the component's documented disabled state. Each question is its own
 * one-item Questionnaire (the kit shows only the active item of a root, and a
 * record shows every question at once); every choice is a disabled native
 * control, controlled `checked` where it was chosen. Nothing in it takes
 * focus or input, and the root never moves focus on mount.
 *
 * The viewer's own words are a chosen choice of their own (dashed, "Your
 * answer"), not a disabled `QuestionnaireInput`: a one-line input clips a long
 * answer, and the record must show all of it.
 */
import { useId } from 'react';
import { Pencil } from 'lucide-react';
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
import { visibleLine, visibleText } from '../../gates/visible-text';
import type { QuestionRecord } from './question-record';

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
      className="border-dashed data-checked:border-input"
    >
      <span className="flex items-center gap-1.5 text-caption text-muted-foreground">
        <Pencil aria-hidden className="size-3" />
        Your answer
      </span>
      <span className="text-row/[20.55px] break-words whitespace-pre-wrap text-foreground">
        <span className="sr-only">Written by you: </span>
        {visibleText(text)}
      </span>
    </QuestionnaireChoice>
  );
}

function FrozenHead({ record, titleId }: { record: QuestionRecord; titleId: string }) {
  const header = visibleLine(record.question.header ?? 'Question');
  return (
    <div className="flex flex-col gap-0.5">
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
            className={cn(!isPicked && 'opacity-70')}
          >
            <QuestionChoiceText label={option.label} description={option.description} testId={testId} />
          </QuestionnaireChoice>
        );
      })}
      {record.other && <OwnAnswer text={record.other} />}
    </QuestionnaireChoices>
  );
}

function FrozenQuestion({ record }: { record: QuestionRecord }) {
  const titleId = useId();
  const { question, chosen, other, notes, preview, status } = record;
  // A native radio group holds one checked radio: a record with more than one answer draws checkboxes.
  const multiple = Boolean(question.multiSelect) || chosen.length + (other ? 1 : 0) > 1;
  return (
    <Questionnaire defaultItem="answer" onSubmit={ignore} data-testid="chat-ask-question" className="px-4 py-3">
      <QuestionnaireItem name="answer" multiple={multiple} aria-labelledby={titleId} className="gap-2">
        <FrozenHead record={record} titleId={titleId} />
        {((question.options ?? []).length > 0 || other) && <FrozenChoices record={record} />}
        {status && (
          <p data-testid="chat-ask-status" className="text-meta text-muted-foreground">
            {status}
          </p>
        )}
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
  return (
    <section
      data-testid="chat-ask-card"
      data-activity-id={activityId}
      aria-label={label}
      className="w-full divide-y divide-border overflow-clip rounded-tile border border-border bg-card"
    >
      {records.map((entry, index) => (
        <FrozenQuestion key={`${index}-${entry.question.question}`} record={entry} />
      ))}
    </section>
  );
}
