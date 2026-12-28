import { useId, type ReactNode } from 'react';
import { CircleAlert } from 'lucide-react';
import { cn } from '@/lib/utils';

export interface FieldFeedbackProps {
  help?: string;
  error?: string;
}

export function useFieldFeedback({ help, error }: FieldFeedbackProps, description?: string) {
  const id = useId();
  const feedback = error || help ? <FieldMessage id={id} error={error} help={help} /> : null;
  const attributes = {
    'aria-describedby': feedback ? [description, id].filter(Boolean).join(' ') : description,
    ...(error ? { 'aria-invalid': true } : {}),
  };
  return { attributes, feedback };
}

export function FieldMessage({ id, help, error }: { id?: string } & FieldFeedbackProps) {
  if (!error && !help) return null;
  return (
    <span
      id={id}
      role={error ? 'alert' : undefined}
      className={cn(
        'flex min-w-0 items-start gap-1 text-meta [overflow-wrap:anywhere]',
        error ? 'text-fail' : 'text-muted-foreground',
      )}
    >
      {error && <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
      {error || help}
    </span>
  );
}

export function AddressField({ children, feedback }: { children: ReactNode; feedback: ReactNode }) {
  return (
    <span className="flex min-h-8 w-full min-w-0 items-center gap-1 rounded-md border border-input pr-2 [&>input]:outline-none focus-within:focus-line-inset has-aria-invalid:border-fail [&>span]:max-w-1/2">
      {children}
      {feedback}
    </span>
  );
}
