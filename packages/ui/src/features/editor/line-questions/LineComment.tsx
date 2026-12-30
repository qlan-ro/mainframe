import { useAuiState } from '@assistant-ui/react';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { useSideChatScope } from '@/features/side-chat/side-chat-scope';
import { useLayoutStore } from '@/store/layout';
import { InlineCommentWidget } from '../inline-comments/InlineCommentWidget';
import type { FileNote } from '../inline-comments/use-file-notes';
import { askSideChat } from './ask-side-chat';
import { useLineQuestions, type LineQuestion } from './line-questions-store';
import { QuestionThread } from './QuestionThread';
import { useAnswers } from './use-answer';

interface LineCommentProps {
  note: FileNote;
  filePath: string | undefined;
  setText: (text: string) => void;
  /** The field's words went to the side chat. */
  asked: () => void;
  add: () => void;
  close: () => void;
  remove: () => void;
}

/** Asking needs a session that has started: the side chat belongs to it. */
function useAsk(note: FileNote, filePath: string | undefined) {
  const port = useKnownDaemonPort();
  const parentId = useAuiState((s) => s.threadListItem?.remoteId);
  const inSideChat = useSideChatScope() != null;
  if (port === null || !parentId || !filePath || inSideChat) return undefined;
  return (question: string, failed?: LineQuestion) => {
    const { startLine, endLine, lineContent } = note;
    void askSideChat({
      port,
      parentId,
      sessionId: useLayoutStore.getState().activeSessionId ?? parentId,
      noteId: note.id,
      question,
      lines: { filePath, startLine, endLine, lineContent },
      failed,
    });
  };
}

/** A comment open under its line, which can also be asked as a question. */
export function LineComment({ note, filePath, setText, asked, add, close, remove }: LineCommentProps) {
  const questions = useLineQuestions(note.id);
  const answers = useAnswers(questions);
  const ask = useAsk(note, filePath);
  const waits = answers.some(({ state }) => state === 'waiting' || state === 'needs-you');
  return (
    <InlineCommentWidget
      text={note.text}
      lineNumber={note.startLine}
      endLine={note.endLine}
      lineContent={note.lineContent}
      notice={note.notice}
      onTextChange={setText}
      onSave={add}
      onClose={close}
      onDelete={remove}
      onAsk={
        ask &&
        (() => {
          ask(note.text.trim());
          asked();
        })
      }
      askWaits={waits}
      placeholder={questions.length ? 'Ask more, or write what should change…' : undefined}
    >
      {questions.length > 0 && (
        <QuestionThread
          questions={questions}
          answers={answers}
          waits={waits}
          askAgain={ask && ((question) => ask(question.text, question))}
        />
      )}
    </InlineCommentWidget>
  );
}
