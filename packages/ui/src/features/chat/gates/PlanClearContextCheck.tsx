import { useId } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

export interface PlanClearContextCheckProps {
  checked: boolean;
  onChange: (v: boolean) => void;
}

export function PlanClearContextCheck({ checked, onChange }: PlanClearContextCheckProps) {
  const id = useId();

  return (
    <div data-gate-clear-context className="flex items-center gap-2">
      <Checkbox
        id={id}
        data-testid="chat-plan-clear-context"
        checked={checked}
        onCheckedChange={(val) => onChange(val === true)}
      />
      <Label htmlFor={id} className="cursor-pointer text-meta/[1.45] font-normal text-muted-foreground">
        Clear context
      </Label>
    </div>
  );
}
