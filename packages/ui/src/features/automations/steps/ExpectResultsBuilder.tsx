/**
 * ExpectResultsBuilder — A2's "Expect results" rows: key + type + options-
 * for-choice (contract §6 A2). Declared keys become named, typed tokens
 * alongside `result`/`chatId` — `domain/tokens.ts`'s `stepProduces` already
 * reads `step.expects` this way (Phase 0); this component only authors it.
 *
 * No ts153 artboard for this (A2 postdates the prototype) — styled from the
 * same field-row idiom as `AskMeConfig`'s `FormFieldRow`. Rows have no
 * stable id besides the (transiently-editable, possibly-duplicate) `key`
 * itself, so — same documented exception as `ConditionRow` — the caller's
 * `testId` is index-keyed.
 */
import { useEffect, useState } from 'react';
import { Input } from '@/components/ui/input';
import { Plus, X } from 'lucide-react';
import { onFirstClick } from '@/lib/first-click';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { AutomationExpectedOutput } from '../contract';
import { OptionsEditor } from './OptionsEditor';

const EXPECT_TYPES: AutomationExpectedOutput['type'][] = ['text', 'number', 'list', 'choice'];

export interface ExpectResultsBuilderProps {
  expects: AutomationExpectedOutput[];
  onChange: (next: AutomationExpectedOutput[]) => void;
  testId: string;
}

interface ResultKeyFieldProps {
  value: string;
  onCommit: (key: string) => void;
  testId: string;
}

/** Commits on blur or Enter, like a set value's name: a half-typed key could rebind the `$name` text of later steps. */
function ResultKeyField({ value, onCommit, testId }: ResultKeyFieldProps) {
  const [draft, setDraft] = useState(value);

  useEffect(() => {
    setDraft(value);
  }, [value]);

  function commit() {
    if (draft !== value) onCommit(draft);
  }

  return (
    <Input
      data-testid={testId}
      aria-label="Result name"
      aria-required
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        commit();
      }}
      placeholder="key"
      className="h-7 flex-1 px-2 font-mono text-xs"
    />
  );
}

export function ExpectResultsBuilder({ expects, onChange, testId }: ExpectResultsBuilderProps) {
  function setRow(index: number, patch: Partial<AutomationExpectedOutput>) {
    const next = expects.slice();
    const current = next[index];
    if (!current) return;
    next[index] = { ...current, ...patch };
    onChange(next);
  }

  function addRow() {
    onChange([...expects, { key: `result_${expects.length + 1}`, type: 'text' }]);
  }

  function removeRow(index: number) {
    onChange(expects.filter((_, i) => i !== index));
  }

  return (
    <div className="flex flex-col gap-2">
      {expects.map((row, i) => (
        <div
          key={i}
          data-testid={`${testId}-row-${i}`}
          className="flex flex-col gap-1.5 rounded-md border-[0.5px] border-border bg-card p-2"
        >
          <div className="flex items-center gap-2">
            <ResultKeyField value={row.key} onCommit={(key) => setRow(i, { key })} testId={`${testId}-key-${i}`} />
            <Select
              value={row.type}
              onValueChange={(next) => {
                const type = next as AutomationExpectedOutput['type'];
                setRow(i, { type, options: type === 'choice' ? (row.options ?? []) : undefined });
              }}
            >
              <SelectTrigger
                size="sm"
                data-testid={`${testId}-type-${i}`}
                className="data-[size=sm]:h-7 w-[100px] font-mono text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {EXPECT_TYPES.map((type) => (
                  <SelectItem
                    key={type}
                    value={type}
                    data-testid={`${testId}-type-${i}-option-${type}`}
                    className="font-mono"
                  >
                    {type}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <button
              type="button"
              data-testid={`${testId}-remove-${i}`}
              onClick={onFirstClick(() => removeRow(i))}
              aria-label="Remove expected result"
              className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
            >
              <X size={11} aria-hidden />
            </button>
          </div>
          {row.type === 'choice' && (
            <div className="pl-[20px]">
              <OptionsEditor
                options={row.options ?? []}
                onChange={(options) => setRow(i, { options })}
                testId={`${testId}-options-${i}`}
              />
            </div>
          )}
        </div>
      ))}
      <button
        type="button"
        data-testid={`${testId}-add`}
        onClick={addRow}
        className="inline-flex w-fit items-center gap-1.5 rounded-sm border border-dashed border-input px-2.5 py-1 text-xs font-semibold text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <Plus size={10} aria-hidden />
        Add a result
      </button>
    </div>
  );
}
