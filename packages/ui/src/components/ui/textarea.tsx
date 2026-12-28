import * as React from 'react';

import { useFieldFeedback, type FieldFeedbackProps } from './field-feedback';
import { cn } from '@/lib/utils';

function Textarea({ className, help, error, ...props }: React.ComponentProps<'textarea'> & FieldFeedbackProps) {
  const { attributes, feedback } = useFieldFeedback({ help, error }, props['aria-describedby']);
  const field = (
    <textarea
      data-slot="textarea"
      className={cn(
        'flex field-sizing-content min-h-16 w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-sm shadow-xs transition-[color,box-shadow] outline-none placeholder:text-muted-foreground focus-visible:focus-line-inset disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:border-fail dark:bg-input/30 dark:aria-invalid:border-fail/50',
        className,
      )}
      {...props}
      {...attributes}
    />
  );
  return (
    <>
      {field}
      {feedback}
    </>
  );
}

export { Textarea };
