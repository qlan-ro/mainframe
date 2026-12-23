import type { ReactNode } from 'react';
import { MoreHorizontalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { SaveError } from './SaveError';

interface SettingRowProps {
  label: string;
  /** The control's id, when it is one a label can point at. */
  htmlFor?: string;
  description?: ReactNode;
  /** Give it to the control's `aria-describedby`. */
  descriptionId?: string;
  error?: string | null;
  testId?: string;
  children?: ReactNode;
}

/** One setting: its name and a line of help on the left, its control on the right. A wide
 *  control moves below the text when they no longer fit side by side. */
export function SettingRow(props: SettingRowProps) {
  const { label, htmlFor, description, descriptionId, error, testId, children } = props;
  return (
    <div
      data-testid={testId}
      className="group/row flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-0.5 py-3"
    >
      <div className="min-w-0 flex-1 basis-40">
        {htmlFor ? (
          <Label htmlFor={htmlFor} className="text-sm text-foreground">
            {label}
          </Label>
        ) : (
          <span className="block truncate text-sm font-medium text-foreground">{label}</span>
        )}
        {description && (
          <div id={descriptionId} className="mt-0.5 text-xs text-muted-foreground">
            {description}
          </div>
        )}
        <SaveError message={error} />
      </div>
      {children}
    </div>
  );
}

/** The row's rare actions, shown on hover and focus. The row carries `group/row`. */
export function RowMenu({ label, testId, children }: { label: string; testId: string; children: ReactNode }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          data-testid={testId}
          className="-my-1.5 text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44">
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
