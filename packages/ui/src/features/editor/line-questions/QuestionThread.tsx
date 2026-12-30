import { Button } from '@/components/ui/button';
import { Spinner } from '@/components/ui/spinner';
import { MarkdownBody } from '@/features/chat/parts/markdown-text';
import { openSideChatTab } from '@/features/side-chat/use-side-chat-tab';
import { useOverlaysStore } from '@/store/overlays';
import type { LineQuestion } from './line-questions-store';
import type { Answer } from './use-answer';

function openSideChat(sideChatId: string) {
  useOverlaysStore.getState().setReviewOpen(false);
  openSideChatTab(sideChatId);
}

interface ReplyProps {
  answer: Answer;
  question: LineQuestion;
  /** Another question has no answer yet. */
  waits: boolean;
  askAgain?: (question: LineQuestion) => void;
}

function Reply({ answer, question, waits, askAgain }: ReplyProps) {
  const { sideChatId } = question;
  const { state, text, reason } = answer;
  if (state === 'failed')
    return (
      <div className="flex items-start gap-2">
        <p role="alert" className="min-w-0 flex-1 text-small wrap-break-word text-muted-foreground">
          <span className="text-fail">Not answered</span> · {reason}
        </p>
        {askAgain && (
          <Button
            data-testid={`editor-line-question-retry-${question.id}`}
            size="xs"
            variant="outline"
            disabledReason={waits ? 'Wait for the answer' : undefined}
            onClick={(event) => {
              // The button goes with the failure.
              event.currentTarget.closest('[data-note-editor]')?.querySelector('textarea')?.focus();
              askAgain(question);
            }}
          >
            Try again
          </Button>
        )}
      </div>
    );
  return (
    <>
      {text && <MarkdownBody text={text} running={state === 'waiting'} />}
      {state === 'waiting' && !text && (
        <p className="flex items-center gap-1.5 text-small text-muted-foreground">
          <Spinner className="size-3" aria-hidden role="presentation" />
          The side chat is reading…
        </p>
      )}
      {state === 'needs-you' && (
        <p className="flex items-center gap-2 text-small text-warning">
          The side chat needs you
          {sideChatId && (
            <Button size="xs" variant="outline" onClick={() => openSideChat(sideChatId)}>
              Open side chat
            </Button>
          )}
        </p>
      )}
    </>
  );
}

/** What was asked about some lines and what the side chat said, above the comment's field. */
export function QuestionThread({
  questions,
  answers,
  ...asking
}: Pick<ReplyProps, 'waits' | 'askAgain'> & { questions: readonly LineQuestion[]; answers: Answer[] }) {
  return (
    <div
      role="log"
      aria-label="Answers from the side chat"
      data-testid="editor-line-questions"
      className="flex max-h-80 flex-col gap-3 overflow-auto border-b border-border px-3 py-2.5 text-body"
    >
      {questions.map((question, index) => (
        <div key={question.id} className="flex flex-col gap-1.5">
          <p className="whitespace-pre-wrap text-muted-foreground">{question.text}</p>
          <Reply answer={answers[index]!} question={question} {...asking} />
        </div>
      ))}
    </div>
  );
}
