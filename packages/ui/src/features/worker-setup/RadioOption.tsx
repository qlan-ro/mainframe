import type { ReactNode } from 'react';
import { RadioGroupItem } from '@/components/ui/radio-group';

interface Props {
  value: string;
  title: ReactNode;
  hint: string;
  disabled?: boolean;
  testId: string;
}

export function RadioOption({ value, title, hint, disabled, testId }: Props) {
  return (
    <label className="flex min-w-0 items-start gap-2.5 has-disabled:opacity-60" data-testid={testId}>
      <RadioGroupItem value={value} disabled={disabled} className="mt-0.5" />
      <span className="grid min-w-0 gap-0.5">
        <span className="min-w-0 truncate font-medium">{title}</span>
        <span className="text-meta text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
