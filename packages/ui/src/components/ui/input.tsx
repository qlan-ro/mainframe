import * as React from 'react';

import { useFieldFeedback, type FieldFeedbackProps, AddressField } from './field-feedback';
import { cn } from '@/lib/utils';

function Input({
  className,
  type,
  help,
  error,
  inlineError,
  lead,
  ...props
}: React.ComponentProps<'input'> &
  FieldFeedbackProps & {
    inlineError?: boolean;
    /** The first field of a form, which names what it makes. */
    lead?: boolean;
  }) {
  const { attributes, feedback } = useFieldFeedback({ help, error }, props['aria-describedby']);
  const field = (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-1 text-sm shadow-xs transition-[color,box-shadow] file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-fail dark:bg-input/30 dark:aria-invalid:border-fail/50',
        inlineError ? 'h-auto flex-1 border-0 shadow-none' : 'outline-none focus-visible:focus-line-inset',
        lead && 'h-11 px-3 text-base font-semibold placeholder:font-normal',
        className,
      )}
      {...props}
      {...attributes}
    />
  );
  if (inlineError)
    return (
      <>
        <AddressField feedback={error ? feedback : null}>{field}</AddressField>
        {!error && feedback}
      </>
    );
  return (
    <>
      {field}
      {feedback}
    </>
  );
}

export { Input };
