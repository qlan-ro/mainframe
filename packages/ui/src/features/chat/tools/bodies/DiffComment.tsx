import type { KeyboardEvent } from 'react';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
import { NoteRow } from '@/features/editor/inline-comments/NoteRow';
import { useAddToDraft } from '../../composer/draft-content/use-add-to-draft';
import type { DiffLine } from './diff-preview';

export function moveLine(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
  event.preventDefault();
  const buttons = Array.from(
    event.currentTarget.closest('code')!.querySelectorAll<HTMLButtonElement>('[data-comment-line]'),
  );
  buttons[buttons.indexOf(event.currentTarget) + (event.key === 'ArrowUp' ? -1 : 1)]?.focus();
}

export interface LineCommentProps {
  id: string;
  path: string;
  line: DiffLine;
  text: string;
  open: boolean;
  onText: (text: string) => void;
  onOpen: () => void;
  onClose: () => void;
}

/** The comment on one line: its field, or what is written and not in the message. */
export function DiffComment({ id, path, line, text, open, onText, onOpen, onClose }: LineCommentProps) {
  const add = useAddToDraft();
  const { number, text: lineContent } = line;
  const remove = () => {
    onText('');
    onClose();
  };
  const save = () => {
    const note = text.trim();
    if (add([{ kind: 'code', filePath: path, startLine: number, endLine: number, lineContent, note }])) remove();
  };
  return (
    <div className="sticky left-0 col-span-2 max-w-[calc(100cqw-1.5rem)]">
      {open ? (
        <InlineCommentWidget
          text={text}
          cancel
          lineNumber={number}
          notice="The file may have changed since this edit."
          onTextChange={onText}
          onSave={save}
          onClose={onClose}
          onDelete={text.trim() ? remove : undefined}
        />
      ) : (
        <NoteRow
          note={{ id, startLine: number, endLine: number, lineContent, text, unsent: 'comment' }}
          onOpen={onOpen}
          onAdd={save}
          onRemove={remove}
        />
      )}
    </div>
  );
}
