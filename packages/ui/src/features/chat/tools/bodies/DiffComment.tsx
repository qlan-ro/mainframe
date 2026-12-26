import { useState, type KeyboardEvent } from 'react';
import { InlineCommentWidget } from '@/features/editor/inline-comments/InlineCommentWidget';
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

export function DiffComment({ path, line, close }: { path: string; line: DiffLine; close: () => void }) {
  const [text, setText] = useState('');
  const add = useAddToDraft();
  const save = () => {
    if (
      add([
        {
          kind: 'code',
          filePath: path,
          startLine: line.number,
          endLine: line.number,
          lineContent: line.text,
          note: text.trim(),
        },
      ])
    )
      close();
  };
  return (
    <div className="sticky left-0 col-span-2 max-w-[calc(100cqw-1.5rem)]">
      <InlineCommentWidget
        text={text}
        lineNumber={line.number}
        notice="The file may have changed since this edit."
        onTextChange={setText}
        onSave={save}
        onClose={close}
      />
    </div>
  );
}
