/**
 * AskMeConfig — title + field list + add-field (ts153 wf2-stepconfig.jsx
 * `WfAskMeConfig`, ported onto `AskMeStep`). Rows have no domain id besides
 * their own transiently-editable `key`, so — like `ConditionRow` —
 * `FormFieldRow`s are index-keyed via `testId`.
 */
import { Input } from '@/components/ui/input';
import { Plus } from 'lucide-react';
import type { AskMeStep, AutomationFormField } from '../contract';
import { gap } from '../editor/issue-focus';
import { FailureToggle } from './FailureToggle';
import { FieldRow } from './FieldRow';
import { FormFieldRow } from './FormFieldRow';
import { MoreOptions } from './MoreOptions';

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
    const field: AutomationFormField = { key: `field_${n}`, label: '', type: 'text' };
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
    <div className="flex flex-col gap-2.5">
      <FieldRow label="Title">
        <Input
          data-testid={`${testId}-title`}
          aria-label="Title"
          aria-required
          value={step.title}
          onChange={(e) => onChange({ ...step, title: e.target.value })}
          placeholder="What am I answering?"
          className="h-8"
        />
      </FieldRow>

      <div className="flex flex-col gap-1.5">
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
        <button
          type="button"
          data-testid={`${testId}-add`}
          onClick={addField}
          {...gap(step.fields.length === 0)}
          className="inline-flex w-fit items-center gap-1.5 rounded-sm border border-dashed border-input px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-accent hover:text-foreground"
        >
          <Plus size={10} aria-hidden />
          Add a field
        </button>
      </div>

      <MoreOptions testId={`${testId}-more`}>
        <FailureToggle
          keepGoing={!!step.keepGoing}
          onChange={(keepGoing) => onChange({ ...step, keepGoing })}
          testId={`${testId}-keepgoing`}
        />
      </MoreOptions>
    </div>
  );
}
