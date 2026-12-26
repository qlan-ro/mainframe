'use client';

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

export interface BranchSelectProps {
  value: string;
  options: string[];
  currentBranch: string;
  onChange: (v: string) => void;
  /** Test id prefix for the trigger; `${testId}-list` and `${testId}-option-<branch>` key the popover contents. */
  testId: string;
  disabled?: boolean;
}

export function BranchSelect({ value, options, currentBranch, onChange, testId, disabled }: BranchSelectProps) {
  return (
    <Select value={value || undefined} onValueChange={onChange} disabled={disabled}>
      <SelectTrigger data-testid={testId} size="sm" className="h-6.5 w-full text-xs">
        <SelectValue placeholder="Select…" />
      </SelectTrigger>
      <SelectContent data-testid={`${testId}-list`} position="popper" className="max-h-[200px]">
        {options.map((b) => (
          <SelectItem key={b} value={b} data-testid={`${testId}-option-${b}`} className="text-xs">
            {b === currentBranch ? `${b} (current)` : b}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
