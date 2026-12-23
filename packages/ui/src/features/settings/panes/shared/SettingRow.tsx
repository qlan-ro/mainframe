import type { ReactNode } from 'react';
import { Label } from '@/components/ui/label';
import { SaveError } from './SaveError';

interface SettingRowProps {
  label: string;
  /** The control's id, when it is one a label can point at. */
  htmlFor?: string;
  description?: string;
  /** Give it to the control's `aria-describedby`. */
  descriptionId?: string;
  error?: string | null;
  children: ReactNode;
}

/** One setting: its name and a line of help on the left, its control on the right. A wide
 *  control moves below the text when they no longer fit side by side. */
export function SettingRow({ label, htmlFor, description, descriptionId, error, children }: SettingRowProps) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-0.5 py-3">
      <div className="min-w-0 flex-1 basis-40">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-sm text-foreground">
            {label}
          </Label>
        ) : (
          <span className="flex text-sm leading-none font-medium text-foreground">{label}</span>
        )}
        {description !== undefined && (
          <p id={descriptionId} className="mt-0.5 text-xs text-muted-foreground">
            {description}
          </p>
        )}
        <SaveError message={error} />
      </div>
      {children}
    </div>
  );
}
