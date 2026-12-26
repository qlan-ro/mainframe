import { OrderedList, QuoteListItem, useQuotableItem } from './QuoteListItem';
/**
 * Markdown list rendering: native markers, and a task-list checkbox that reads
 * as a state rather than as a disabled control (T1b).
 *
 * Registered into markdownComponents' `ul`/`ol`/`li`/`input` slots.
 */
import type { ComponentProps } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export function MarkdownUl({ className, ...props }: ComponentProps<'ul'>) {
  return (
    <OrderedList value={false}>
      <ul
        className={cn(
          'aui-md-ul my-2 list-disc pl-5.5 [&.contains-task-list]:list-none [&.contains-task-list]:pl-0',
          className,
        )}
        {...props}
      />
    </OrderedList>
  );
}

export function MarkdownOl({ className, ...props }: ComponentProps<'ol'>) {
  return (
    <OrderedList value>
      <ol className={cn('group/points aui-md-ol my-2 list-decimal pl-5.5', className)} {...props} />
    </OrderedList>
  );
}

export function MarkdownLi({ className, children, ...props }: ComponentProps<'li'>) {
  const quotable = useQuotableItem();
  return (
    <li
      className={cn(
        'aui-md-li mt-1',
        quotable &&
          'group/point relative isolate pr-7 before:absolute before:-inset-y-0.5 before:right-0 before:-left-5.5 before:-z-10 before:rounded-md hover:before:bg-muted',
        // A done task is struck through. The box is in the item, or in its first paragraph in a loose list.
        className?.includes('task-list-item') &&
          'aui-md-li-task has-[>[data-checked=true],>p>[data-checked=true]]:text-muted-foreground has-[>[data-checked=true],>p>[data-checked=true]]:line-through',
        className,
      )}
      {...props}
    >
      {children}
      {quotable && <QuoteListItem />}
    </li>
  );
}

export function MarkdownTaskCheckbox({ checked, ...props }: ComponentProps<'input'>) {
  return (
    <span
      data-slot="md-task-checkbox"
      data-checked={checked ? 'true' : 'false'}
      className={cn(
        'me-2 inline-grid size-3.5 translate-y-0.5 place-items-center rounded-sm',
        checked ? 'bg-mf-tr-link text-background' : 'border border-input',
      )}
    >
      {checked ? <Check aria-hidden className="size-2.5" strokeWidth={3} /> : null}
      <span className="sr-only">{checked ? 'Done: ' : 'Not done: '}</span>
      <input type="checkbox" checked={checked} readOnly {...props} aria-hidden tabIndex={-1} className="hidden" />
    </span>
  );
}
