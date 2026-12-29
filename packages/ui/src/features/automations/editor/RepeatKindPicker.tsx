/** What makes a Repeat block go round again: each item of a list, or a condition. */
import { useRef } from 'react';
import { Segmented } from '@/components/ui/segmented';
import type { TokenDescriptor } from '../domain/tokens';
import { repeatAs, repeatKindOf, type RepeatingStep, type RepeatKind } from './new-step';

const KINDS: Array<{ id: RepeatKind; label: string }> = [
  { id: 'each', label: 'For each item' },
  { id: 'until', label: 'Until' },
  { id: 'while', label: 'While' },
];

interface RepeatKindPickerProps {
  step: RepeatingStep;
  tokens: TokenDescriptor[];
  onChange: (next: RepeatingStep) => void;
}

export function RepeatKindPicker({ step, tokens, onChange }: RepeatKindPickerProps) {
  const left = useRef<RepeatingStep>(undefined);
  function choose(kind: RepeatKind) {
    const next = repeatAs(kind, step, tokens, left.current);
    if (next.kind !== step.kind) left.current = step;
    onChange(next);
  }
  return (
    <Segmented
      label="Repeat"
      className="self-start"
      value={repeatKindOf(step)}
      onChange={choose}
      options={KINDS.map((kind) => ({ ...kind, testId: `automations-repeat-kind-${step.id}-${kind.id}` }))}
    />
  );
}
