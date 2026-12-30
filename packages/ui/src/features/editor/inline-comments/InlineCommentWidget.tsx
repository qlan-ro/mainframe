import type { ReactNode } from 'react';
import { SnippetLines } from '@/features/chat/messages/code-snippet';
import { NoteBox } from '@/features/shared/NoteBox';
import { CodeBlock } from '@/components/ui/code-block';
import { Button } from '@/components/ui/button';

export interface InlineCommentWidgetProps {
  text: string;
  lineNumber?: number;
  endLine?: number;
  lineContent?: string;
  /** Names it where no line numbers show: "Paragraph 1". */
  place?: string;
  notice?: string;
  onTextChange: (text: string) => void;
  onSave: () => void;
  onClose: () => void;
  onDelete?: () => void;
  /** A button to leave it, where nothing around the box closes it. */
  cancel?: boolean;
  /** Sends the words to the side chat instead. */
  onAsk?: () => void;
  /** The last question has no answer yet. */
  askWaits?: boolean;
  placeholder?: string;
  /** Above the field. */
  children?: ReactNode;
}

function linesOf(start: number | undefined, end = start): string {
  if (start === undefined) return '';
  return end === start ? `Line ${start}` : `Lines ${start}–${end}`;
}

/** The note box between the lines of a file. */
export function InlineCommentWidget(props: InlineCommentWidgetProps) {
  const { text, lineNumber, endLine, lineContent, notice, onDelete, onClose, cancel = false } = props;
  const { onAsk, askWaits } = props;
  const written = !!text.trim();
  return (
    <div data-testid="editor-comment-widget" className="px-3.5 py-[5px] font-sans whitespace-normal">
      <NoteBox
        testId="editor-comment-widget"
        place={props.place ?? linesOf(lineNumber, endLine)}
        note={text}
        setNote={props.onTextChange}
        add={props.onSave}
        close={onClose}
        blocked={written ? undefined : 'Write a note first'}
        placeholder={props.placeholder}
        actions={
          <>
            {onDelete && (
              <Button data-testid="editor-comment-widget-remove" variant="ghost" size="xs" onClick={onDelete}>
                Remove
              </Button>
            )}
            {cancel && (
              <Button data-testid="editor-comment-widget-cancel" variant="ghost" size="xs" onClick={onClose}>
                Cancel
              </Button>
            )}
            {onAsk && (
              <Button
                data-testid="editor-comment-widget-ask"
                variant="outline"
                size="xs"
                onClick={(event) => {
                  onAsk();
                  // The button is off until the answer is there.
                  event.currentTarget.closest('[data-note-editor]')?.querySelector('textarea')?.focus();
                }}
                disabledReason={askWaits ? 'Wait for the answer' : written ? undefined : 'Write a question first'}
              >
                Ask now
              </Button>
            )}
          </>
        }
      >
        {notice && lineContent && (
          <div data-testid="editor-comment-widget-snippet" className="border-b border-border p-2">
            <CodeBlock size="sm">
              <SnippetLines
                className="max-h-30 scroll-fade-y"
                lines={lineContent.split('\n')}
                start={lineNumber ?? 1}
              />
            </CodeBlock>
          </div>
        )}
        {notice && (
          <p
            data-testid="editor-comment-widget-notice"
            className="border-b border-border px-3 py-1.5 text-xs text-muted-foreground"
          >
            {notice}
          </p>
        )}
        {props.children}
      </NoteBox>
    </div>
  );
}
