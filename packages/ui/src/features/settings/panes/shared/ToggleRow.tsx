import { useId } from 'react';
import { Switch } from '@/components/ui/switch';
import { SettingRow } from './SettingRow';

interface ToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  error?: string | null;
  onChange: (checked: boolean) => void;
  testId: string;
}

export function ToggleRow({ label, description, checked, onChange, testId, disabled, error }: ToggleRowProps) {
  const id = useId();
  const descriptionId = `${id}-description`;
  return (
    <SettingRow
      label={label}
      htmlFor={id}
      description={description}
      descriptionId={descriptionId}
      error={error}
      kept={checked ? 'still on' : 'still off'}
    >
      <Switch
        id={id}
        disabled={disabled}
        aria-describedby={description ? descriptionId : undefined}
        checked={checked}
        onCheckedChange={onChange}
        data-testid={testId}
      />
    </SettingRow>
  );
}
