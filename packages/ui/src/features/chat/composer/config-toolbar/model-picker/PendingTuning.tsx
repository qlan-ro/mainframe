import { Checkbox } from '@/components/ui/checkbox';
import { useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { modelChoices } from '@/lib/cli-model';
import { formatApproxTokens } from '../tuning-warning-copy';
import type { ModelPickerProps } from './picker-props';

export function useTuningPreview(props: ModelPickerProps): ModelPickerProps {
  const { warning, chat, adapter } = props;
  const cancel = warning?.cancel;
  useEffect(() => () => cancel?.(), [cancel]);
  const request = warning?.request;
  if (!request || request.kind === 'feature') return props;
  const id = request.kind === 'both' ? request.model : request.kind === 'model' ? request.to : undefined;
  const model = id ? modelChoices(adapter, id).find((m) => m.id === id) : (props.nextModel ?? props.model);
  const effort =
    request.kind === 'both'
      ? request.effort
      : request.kind === 'effort'
        ? request.to
        : request.resetEffort
          ? null
          : chat.effort;
  return {
    ...props,
    model: model ?? props.model,
    nextModel: model,
    chat: { ...chat, sessionEffort: undefined, effort },
    setEffort(level) {
      cancel?.();
      if (id) props.setModel(id, { effort: level ?? undefined, resetEffort: level === null });
      else props.setEffort(level);
    },
  };
}

export function PendingTuning({ warning, contextTokens, modelLocked }: ModelPickerProps) {
  if (!warning?.pending || warning.pending.kind === 'feature') return null;
  const tokens = formatApproxTokens(contextTokens ?? null);
  return (
    <div
      data-testid="composer-tuning-warning"
      className="flex flex-wrap items-center gap-2 border-t border-picker-hair px-3 py-2 text-meta text-picker-sub"
    >
      <span role="status" className="flex-1">
        Next message re-sends {tokens ? `${tokens} tokens` : 'the conversation'}
      </span>
      <Button
        variant="outline"
        className="text-picker-ink"
        data-testid="composer-tuning-warning-cancel"
        onClick={warning.cancel}
      >
        Cancel
      </Button>
      <Button
        disabledReason={modelLocked ? 'Wait until the turn ends' : undefined}
        data-testid="composer-tuning-warning-confirm"
        onClick={warning.confirm}
      >
        Change
      </Button>
      <label className="flex w-full items-center gap-1">
        <Checkbox
          data-testid="composer-tuning-warning-suppress"
          checked={warning.suppressChecked}
          onCheckedChange={(checked) => warning.setSuppressChecked(checked === true)}
        />
        Don’t warn again
      </label>
    </div>
  );
}
