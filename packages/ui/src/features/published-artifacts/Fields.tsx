import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { cn } from '@/lib/utils';
import type { CloudArtifactFolder } from '@qlan-ro/mainframe-client-core/api/cloud-artifacts';

export interface ChoiceOption {
  value: string;
  label: string;
}

interface ChoiceProps {
  label: string;
  options: readonly ChoiceOption[];
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  testId: string;
}

// Radix keeps '' for "nothing chosen", so an option that means "none" travels under a name.
const NONE = '__none__';

export function Choice({ label, options, value, onChange, placeholder, disabled, className, testId }: ChoiceProps) {
  const chosen = value === '' && options.some((option) => option.value === '') ? NONE : value;
  return (
    <Select value={chosen} disabled={disabled} onValueChange={(next) => onChange(next === NONE ? '' : next)}>
      <SelectTrigger size="sm" aria-label={label} data-testid={testId} className={cn('min-w-0 max-w-full', className)}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value || NONE}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export const folderOptions = (folders: readonly CloudArtifactFolder[]): ChoiceOption[] => [
  { value: '', label: 'No folder' },
  ...folders.map(({ id, name }) => ({ value: id, label: name })),
];

export function ReadState({ error, retry }: { error?: string; retry: () => void }) {
  return error ? (
    <div className="space-y-2">
      <p role="alert" className="text-sm text-fail">
        {error}
      </p>
      <Button size="sm" variant="outline" data-testid="published-retry" onClick={retry}>
        Retry
      </Button>
    </div>
  ) : (
    <p role="status" className="text-sm text-muted-foreground">
      Loading…
    </p>
  );
}

export function ActionError({ error }: { error: string }) {
  return error ? (
    <p role="alert" className="break-words text-sm text-fail">
      {error}
    </p>
  ) : null;
}
