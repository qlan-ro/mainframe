/**
 * ConditionRow — token chip · comparator · value (ts153 wf2-editor.jsx
 * `WfConditionRow`, ported onto the contract's typed `Comparator` enum and
 * A3's `is_one_of`).
 *
 * The contract's `ConditionRow.token` is a non-optional `TokenRef` (unlike
 * ts153's `token: null` placeholder for "not yet picked") — so there is no
 * unpicked state to render: the chip is always shown, resolved against the
 * `tokens` scope, with a `TokenPicker` alongside it to CHANGE the pick
 * (never to first-assign one). `ConditionRow` entries carry no `id` in the
 * wire contract, so the caller's `testId` is index-keyed — the one place in
 * this feature where a domain id genuinely doesn't exist to key by.
 */
import { useState } from 'react';
import { X } from 'lucide-react';
import { onFirstClick } from '@/lib/first-click';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { Comparator, ConditionRow as ConditionRowModel, TokenRef } from '../contract';
import { comparatorNeedsValue, comparatorsFor, isMultiValue } from '../domain/comparators';
import type { TokenDescriptor } from '../domain/tokens';
import { TokenChip } from '../fields/TokenChip';
import { TokenPicker } from '../fields/TokenPicker';
import { COMPARATOR_LABELS } from './comparator-labels';
import { gap } from './issue-focus';

function resolve(tokens: TokenDescriptor[], ref: TokenRef): TokenDescriptor | null {
  return tokens.find((t) => t.ref.stepId === ref.stepId && t.ref.output === ref.output) ?? null;
}

function MultiValueEditor({
  descriptor,
  value,
  onChange,
  testId,
}: {
  descriptor: TokenDescriptor | null;
  value: Array<string | number>;
  onChange: (next: Array<string | number>) => void;
  testId: string;
}) {
  if (descriptor?.type === 'choice' && descriptor.options) {
    return (
      <div data-testid={testId} className="flex flex-wrap gap-1">
        {descriptor.options.map((option, i) => {
          const active = value.includes(option);
          return (
            <button
              key={option}
              type="button"
              data-testid={`${testId}-option-${option}`}
              {...gap(i === 0 && value.length === 0)}
              onClick={() => onChange(active ? value.filter((v) => v !== option) : [...value, option])}
              className={cn(
                'h-6 rounded-full border-[0.5px] px-2.5 text-xs font-medium',
                active
                  ? 'border-primary/40 bg-primary/10 text-accent-ink'
                  : 'border-border text-muted-foreground hover:bg-accent',
              )}
            >
              {option}
            </button>
          );
        })}
      </div>
    );
  }
  return <ValueChipList value={value} onChange={onChange} testId={testId} />;
}

function ValueChipList({
  value,
  onChange,
  testId,
}: {
  value: Array<string | number>;
  onChange: (next: Array<string | number>) => void;
  testId: string;
}) {
  const [draft, setDraft] = useState('');

  function commit() {
    if (!draft.trim()) return;
    onChange([...value, draft.trim()]);
    setDraft('');
  }

  return (
    <div
      data-testid={testId}
      className="flex min-h-7 flex-wrap items-center gap-1 rounded-md border-[0.5px] border-input bg-card px-2 py-1 has-[input:focus-visible]:focus-line-inset"
    >
      {value.map((v, i) => (
        <span key={i} className="inline-flex h-5 items-center gap-1 rounded-full bg-muted px-2 text-xs text-foreground">
          {v}
          <button
            type="button"
            aria-label={`Remove ${v}`}
            data-testid={`${testId}-remove-${i}`}
            onClick={onFirstClick(() => onChange(value.filter((_, k) => k !== i)))}
            className="text-muted-foreground hover:text-foreground"
          >
            <X size={9} aria-hidden />
          </button>
        </span>
      ))}
      <input
        data-testid={`${testId}-input`}
        aria-label="Values"
        {...gap(value.length === 0)}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            commit();
          }
        }}
        onBlur={commit}
        placeholder={value.length === 0 ? 'value' : undefined}
        className="min-w-[60px] flex-1 border-none bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground"
      />
    </div>
  );
}

export interface ConditionRowProps {
  condition: ConditionRowModel;
  tokens: TokenDescriptor[];
  onChange: (next: ConditionRowModel) => void;
  testId: string;
}

export function ConditionRow({ condition, tokens, onChange, testId }: ConditionRowProps) {
  const descriptor = resolve(tokens, condition.token);
  const comparators = comparatorsFor(descriptor?.type ?? 'text');
  const needsValue = comparatorNeedsValue(condition.comparator);
  const multi = isMultiValue(condition.comparator);

  function handleTokenPick(ref: TokenRef) {
    const next = resolve(tokens, ref);
    const nextComparators = comparatorsFor(next?.type ?? 'text');
    // comparatorsFor always returns a non-empty array — see comparators.ts BY_TYPE.
    onChange({ token: ref, comparator: nextComparators[0] ?? 'is' });
  }

  function handleComparator(comparator: Comparator) {
    onChange({ ...condition, comparator, value: comparatorNeedsValue(comparator) ? condition.value : undefined });
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <TokenChip descriptor={descriptor} testId={`${testId}-token`} />
      <TokenPicker tokens={tokens} onInsert={handleTokenPick} testId={`${testId}-token-picker`} />
      <Select value={condition.comparator} onValueChange={(next) => handleComparator(next as Comparator)}>
        <SelectTrigger size="sm" data-testid={`${testId}-comparator`} className="data-[size=sm]:h-7 w-[116px]">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {comparators.map((comparator) => (
            <SelectItem key={comparator} value={comparator} data-testid={`${testId}-comparator-option-${comparator}`}>
              {COMPARATOR_LABELS[comparator]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {needsValue &&
        (multi ? (
          <MultiValueEditor
            descriptor={descriptor}
            value={Array.isArray(condition.value) ? condition.value : []}
            onChange={(value) => onChange({ ...condition, value })}
            testId={`${testId}-value`}
          />
        ) : descriptor?.type === 'choice' && descriptor.options ? (
          <Select
            required
            value={typeof condition.value === 'string' ? condition.value : ''}
            onValueChange={(value) => onChange({ ...condition, value })}
          >
            <SelectTrigger size="sm" data-testid={`${testId}-value`} className="data-[size=sm]:h-7 w-[130px]">
              <SelectValue placeholder="Choose" />
            </SelectTrigger>
            <SelectContent>
              {descriptor.options.map((option) => (
                <SelectItem key={option} value={option} data-testid={`${testId}-value-option-${option}`}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <Input
            data-testid={`${testId}-value`}
            aria-label="Value"
            aria-required
            value={
              typeof condition.value === 'string' || typeof condition.value === 'number' ? String(condition.value) : ''
            }
            onChange={(e) => onChange({ ...condition, value: e.target.value })}
            placeholder="value"
            className="h-7 w-[130px] px-2.5"
          />
        ))}
    </div>
  );
}
