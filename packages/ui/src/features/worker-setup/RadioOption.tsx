import type { ReactNode } from 'react';
import { RadioGroupItem } from '@/components/ui/radio-group';
import { FadeLabel } from '@/components/ui/fade-label';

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
        <FadeLabel className="font-medium">{title}</FadeLabel>
        <span className="text-meta text-muted-foreground">{hint}</span>
      </span>
    </label>
  );
}
