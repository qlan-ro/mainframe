import { useSettingsStore } from '@/store/settings';
import type { ReactNode } from 'react';
import { MoreHorizontalIcon } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Label } from '@/components/ui/label';
import { cn } from '@/lib/utils';
import { FadeLabel } from '@/components/ui/fade-label';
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
      <Label htmlFor={htmlFor} className="text-sm text-foreground">
        {label}
      </Label>
    );
  return <FadeLabel className="block text-sm font-medium text-foreground">{label}</FadeLabel>;
}

const OPENS =
  'relative isolate before:absolute before:-inset-x-2 before:inset-y-0 before:-z-10 before:rounded-md hover:before:bg-sidebar-accent';

/** One setting: its name and a line of help on the left, its control on the right. A wide
 *  control moves below the text when they no longer fit side by side. */
export function SettingRow(props: SettingRowProps) {
  const { description, descriptionId, error, testId, onOpen, children } = props;
  const query = useSettingsStore((s) => s.search.trim().toLowerCase());
  const aliases: Record<string, string> = {
    'Show the agent’s steps': 'finished work',
    'New chat scrolling': 'scroller',
    'Turns to load at a time': 'history',
    Mode: 'theme system light dark',
    Channel: 'updates version stable prerelease',
    'UI size': 'appearance compact normal large',
    'Chat text': 'appearance',
    'Sidebar material': 'appearance graphite',
    'Enter while running': 'queue steer',
    'Open links in': 'workspace browser',
  };
  if (
    query &&
    props.label in aliases &&
    ![props.label, aliases[props.label], typeof description === 'string' ? description : '']
      .join(' ')
      .toLowerCase()
      .includes(query)
  )
    return null;
  return (
    <div
      data-testid={testId}
      className={cn('group/row flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3', onOpen && OPENS)}
    >
      <div className="min-w-0 flex-1 basis-40">
        <RowLabel {...props} />
        {!error && description && (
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
          className="relative -my-1.5 text-muted-foreground opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100"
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
