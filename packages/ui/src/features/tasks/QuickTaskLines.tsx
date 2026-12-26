import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { plainLines } from './quick-lines';

interface Props {
  lines: string[];
  disabled: boolean;
  change: (lines: string[]) => void;
  submit: () => void;
  makeOne: () => void;
}

/** A pasted list: one row per task. */
export function QuickTaskLines({ lines, disabled, change, submit, makeOne }: Props) {
  const list = useRef<HTMLUListElement>(null);
  const focus = (index: number) =>
    requestAnimationFrame(() => list.current?.querySelectorAll('input')[Math.max(0, index)]?.focus());
  useEffect(() => {
    const frame = focus(list.current!.children.length - 1);
    return () => cancelAnimationFrame(frame);
  }, []);
  function replace(index: number, next: string[], at: number) {
    change([...lines.slice(0, index), ...next, ...lines.slice(index + 1)]);
    focus(at);
  }
  function key(event: React.KeyboardEvent<HTMLInputElement>, index: number) {
    if (event.nativeEvent.isComposing) return;
    const { value, selectionStart } = event.currentTarget;
    if (event.key === 'Enter') {
      if (event.metaKey || event.ctrlKey) submit();
      else {
        const cut = selectionStart ?? value.length;
        replace(index, [value.slice(0, cut), value.slice(cut).trimStart()], index + 1);
      }
    } else if (event.key === 'Backspace' && !value) replace(index, [], index - 1);
    else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') focus(index + (event.key === 'ArrowDown' ? 1 : -1));
    else return;
    event.preventDefault();
  }
  function paste(event: React.ClipboardEvent<HTMLInputElement>, index: number) {
    const pasted = plainLines(event.clipboardData.getData('text'));
    if (pasted.length < 2) return;
    event.preventDefault();
    const { value, selectionStart, selectionEnd } = event.currentTarget;
    const [first = '', ...rest] = pasted;
    const last = rest.pop() ?? '';
    const start = value.slice(0, selectionStart ?? value.length) + first;
    replace(index, [start, ...rest, last + value.slice(selectionEnd ?? value.length)], index + pasted.length - 1);
  }
  return (
    <div>
      <ul
        ref={list}
        aria-label="Tasks to create"
        className="max-h-[min(20rem,45dvh)] divide-y divide-border overflow-auto rounded-md border border-input shadow-xs"
      >
        {lines.map((line, index) => (
          <li
            key={index}
            className="group/line flex h-8.5 items-center gap-1 pr-1.5 pl-2.5 first:rounded-t-md last:rounded-b-md has-[input:focus-visible]:focus-line-inset"
          >
            <input
              data-noring
              className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none"
              aria-label={'Task ' + (index + 1)}
              data-testid={'tasks-quick-line-' + index}
              disabled={disabled}
              value={line}
              onChange={(event) => replace(index, [event.target.value], index)}
              onKeyDown={(event) => key(event, index)}
              onPaste={(event) => paste(event, index)}
            />
            <Button
              variant="ghost"
              size="icon-xs"
              className="opacity-0 group-focus-within/line:opacity-100 group-hover/line:opacity-100 [@media(hover:none)]:opacity-100"
              aria-label={'Leave out ' + (line || 'the empty line')}
              data-testid={'tasks-quick-drop-' + index}
              disabled={disabled}
              onClick={() => replace(index, [], index === lines.length - 1 ? index - 1 : index)}
            >
              <X />
            </Button>
          </li>
        ))}
      </ul>
      <div className="mt-1 flex items-center justify-between gap-2 text-meta text-muted-foreground">
        Each line becomes a task
        <Button
          variant="ghost"
          size="xs"
          className="-mr-2 text-foreground"
          data-testid="tasks-quick-one"
          disabled={disabled}
          onClick={makeOne}
        >
          Make it one task
        </Button>
      </div>
    </div>
  );
}
