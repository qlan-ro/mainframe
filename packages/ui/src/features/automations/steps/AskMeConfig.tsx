/** What an Ask me step asks: its title and the fields of the answer. Fields have no lasting id, so their place names them. */
import { InputGroup, InputGroupAddon, InputGroupInput } from '@/components/ui/input-group';
import type { AskMeStep, AutomationFormField } from '../contract';
import { AddButton } from '../parts/AddButton';
import { gap } from '../editor/issue-focus';
import { FormFieldRow } from './FormFieldRow';

export interface AskMeConfigProps {
  step: AskMeStep;
  onChange: (next: AskMeStep) => void;
  testId: string;
}

export function AskMeConfig({ step, onChange, testId }: AskMeConfigProps) {
  function setField(index: number, patch: Partial<AutomationFormField>) {
    const next = step.fields.slice();
    const current = next[index];
    if (!current) return;
    next[index] = { ...current, ...patch };
    onChange({ ...step, fields: next });
  }

  function addField() {
    const taken = new Set(step.fields.map((field) => field.key));
    let n = step.fields.length + 1;
    while (taken.has(`field_${n}`)) n += 1;
    const field: AutomationFormField = { key: `field_${n}`, label: '', type: 'text', required: false };
    onChange({ ...step, fields: [...step.fields, field] });
  }

  function removeField(index: number) {
    const rest = step.fields.filter((_, i) => i !== index);
    const keys = new Set(rest.map((field) => field.key));
    const fields = rest.map((field) =>
      field.showWhen && !keys.has(field.showWhen.key) ? { ...field, showWhen: undefined } : field,
    );
    onChange({ ...step, fields });
  }

  return (
    <div className="flex flex-col gap-2">
      <InputGroup className="h-8">
        <InputGroupAddon>Title</InputGroupAddon>
        <InputGroupInput
          data-testid={`${testId}-title`}
          aria-label="Title"
          aria-required
          value={step.title}
          onChange={(e) => onChange({ ...step, title: e.target.value })}
          placeholder="What am I answering?"
        />
      </InputGroup>

      <div className="flex flex-col gap-2">
        {step.fields.map((field, i) => (
          <FormFieldRow
            key={i}
            field={field}
            fields={step.fields}
            onPatch={(patch) => setField(i, patch)}
            onRemove={() => removeField(i)}
            testId={`${testId}-field-${i}`}
          />
        ))}
        <AddButton
          data-testid={`${testId}-add`}
          onClick={addField}
          {...gap(step.fields.length === 0)}
          className="-ml-7 gap-3"
        >
          Add a field
        </AddButton>
      </div>
    </div>
  );
}
