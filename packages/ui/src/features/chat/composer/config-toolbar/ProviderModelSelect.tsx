'use client';

/**
 * The composer's model control: model name, effort as a dimmed suffix
 * ("Opus 4.5 High", C5), as plain text with no dot or chevron (#626); the
 * provider is in its label and the picker's strip. While a turn runs the model is locked but the
 * label stays readable: `aria-disabled`, not `disabled`, so the tooltip that
 * says why still opens.
 */

import { FadeName } from '@/features/chat/parts/FadeName';
import { useState } from 'react';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { ComposerHint } from '../composer-card-context';
import { activeModel } from './active-model';
import { ModelPicker } from './model-picker/ModelPicker';
import { PickerPopover } from './model-picker/PickerPopover';
import type { ModelMenuProps } from './model-picker/picker-props';
import { nextTurnNotes } from './model-report';
import { toolbarButton } from './toolbar-button';

export interface ProviderModelSelectProps extends ModelMenuProps {
  /** True while a turn is running. */
  disabled: boolean;
  className?: string;
}

export function ProviderModelSelect({ disabled, className, ...menu }: ProviderModelSelectProps) {
  const [open, setOpen] = useState(false);
  if (menu.adapters.length === 0) return null;
  const active = activeModel(menu);
  const { modelLabel, effortLabel } = active;
  const { label, notes } = nextTurnNotes(active, disabled);
  const shown = open && !disabled;

  return (
    <Popover open={shown} onOpenChange={setOpen}>
      <ComposerHint label={`${notes.join('. ')}.`}>
        <PopoverTrigger asChild onClick={(e) => disabled && e.preventDefault()}>
          <button
            type="button"
            data-testid="composer-model-select"
            data-model-control
            aria-disabled={disabled || undefined}
            aria-haspopup="dialog"
            aria-label={[`Provider and model: ${label}`, ...notes.slice(1)].join('. ')}
            className={toolbarButton(shown, cn('overflow-hidden text-foreground', className))}
          >
            <FadeName>
              {modelLabel}
              {effortLabel != null && <span className="ml-1 text-muted-foreground">{effortLabel}</span>}
            </FadeName>
          </button>
        </PopoverTrigger>
      </ComposerHint>
      <PickerPopover
        data-testid="composer-provider-model-popover"
        align="end"
        aria-label="Model and effort"
        onOpenAutoFocus={(event) => event.preventDefault()}
      >
        {shown && <ModelPicker {...menu} onClose={() => setOpen(false)} />}
      </PickerPopover>
    </Popover>
  );
}
