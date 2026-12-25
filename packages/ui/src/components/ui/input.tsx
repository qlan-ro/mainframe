import * as React from 'react';

import { useFieldFeedback, type FieldFeedbackProps, AddressField } from './field-feedback';
import { cn } from '@/lib/utils';

function Input({
  className,
  type,
  help,
  error,
  inlineError,
  ...props
}: React.ComponentProps<'input'> & FieldFeedbackProps & { inlineError?: boolean }) {
  const { attributes, feedback } = useFieldFeedback({ help, error }, props['aria-describedby']);
  const field = (
    <input
      type={type}
      data-slot="input"
      className={cn(
        'h-8 w-full min-w-0 rounded-md border border-input bg-transparent px-2.5 py-1 text-sm shadow-xs transition-[color,box-shadow] outline-none file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:focus-line-inset disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-fail dark:bg-input/30 dark:aria-invalid:border-fail/50',
        inlineError && 'h-auto flex-1 border-0 shadow-none focus-visible:outline-none',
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
