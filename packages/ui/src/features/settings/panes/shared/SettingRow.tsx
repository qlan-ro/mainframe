import { useRowMatch } from '../../settings-search';
import { type ReactNode } from 'react';
import { MoreHorizontalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { FadeLabel } from '@/components/ui/fade-label';
import { SaveError } from './SaveError';

interface SettingRowProps {
  label: string;
  /** Stands before the text. */
  icon?: ReactNode;
  /** The control's id, when it is one a label can point at. */
  htmlFor?: string;
  description?: ReactNode;
  keywords?: string;
  /** Give it to the control's `aria-describedby`. */
  descriptionId?: string;
  error?: string | null;
  /** What stayed as it was, such as "still on". */
  kept?: string;
  testId?: string;
  /** Makes the whole row open something. Its controls keep their own clicks. */
  onOpen?: () => void;
  children?: ReactNode;
}

function RowLabel({ label, htmlFor, testId, onOpen }: SettingRowProps) {
  if (onOpen)
    return (
      <button
        type="button"
        data-testid={testId && `${testId}-open`}
        className="flex max-w-full text-left text-sm font-medium text-foreground outline-none after:absolute after:-inset-x-2 after:inset-y-0 after:rounded-md focus-visible:after:focus-line-inset"
        onClick={onOpen}
      >
        <FadeLabel>{label}</FadeLabel>
      </button>
    );
  if (htmlFor)
    return (
      <Label htmlFor={htmlFor} className="text-sm leading-(--text-sm--line-height) text-foreground">
        {label}
      </Label>
    );
  return <FadeLabel className="block text-sm font-medium text-foreground">{label}</FadeLabel>;
}

function clickSwitch(event: React.MouseEvent<HTMLDivElement>) {
  const { target, currentTarget } = event;
  if (!(target instanceof Element) || !currentTarget.contains(target) || event.defaultPrevented) return;
  const control = target.closest('button,a,input,label,select,textarea,[role=button],[contenteditable],[tabindex]');
  if (control && currentTarget.contains(control)) return;
  const selection = window.getSelection();
  if (selection && !selection.isCollapsed && currentTarget.contains(selection.anchorNode)) return;
  currentTarget.querySelector<HTMLButtonElement>('button[role=switch]')?.click();
}

const HOVER = 'relative isolate before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-md';
const OPENS = 'hover:before:bg-sidebar-accent';
const SWITCHES = 'hover:has-[button[role=switch]:enabled]:before:bg-sidebar-accent';

/** One setting: its name and a line of help on the left, its control on the right. A wide
 *  control moves below the text when they no longer fit side by side. */
export function SettingRow(props: SettingRowProps) {
  const { description, descriptionId, error, kept, testId, onOpen, children } = props;
  if (!useRowMatch(props.label, description, props.keywords)) return null;
  return (
    <div
      onClick={props.htmlFor ? clickSwitch : undefined}
      data-setting-row={props.label}
      data-testid={testId}
      className={cn(
        'group group/row flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3',
        (onOpen || props.htmlFor) && HOVER,
        onOpen ? OPENS : props.htmlFor && SWITCHES,
      )}
    >
      {props.icon && <div className="-mr-1">{props.icon}</div>}
      <div className="min-w-0 flex-1 basis-40">
        <RowLabel {...props} />
        {!error && description && (
          <div id={descriptionId} className="mt-0.5 text-xs text-muted-foreground">
            {description}
          </div>
        )}
        <SaveError id={descriptionId} message={error} kept={kept} />
      </div>
      {children}
    </div>
  );
}

interface RowMenuProps {
  label: string;
  testId: string;
  /** For an action that puts the focus somewhere else than back on the menu. */
  onCloseAutoFocus?: (event: Event) => void;
  children: ReactNode;
}

/** The row's rare actions, shown on hover and focus. The row carries `group/row`. */
export function RowMenu({ label, testId, onCloseAutoFocus, children }: RowMenuProps) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={label}
          data-setting-row=""
          data-testid={testId}
          className="relative -my-1.5 text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 pointer-coarse:opacity-100"
        >
          <MoreHorizontalIcon />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-auto min-w-44" onCloseAutoFocus={onCloseAutoFocus}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
