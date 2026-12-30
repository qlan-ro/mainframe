/** The one list a step is chosen from, behind Add step and behind Change on an action. */
import { useRef, useState, type ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { FadeLabel } from '@/components/ui/fade-label';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import type { ActionCatalogEntry } from '../contract';
import { AddButton } from '../parts/AddButton';
import { actionLook } from '../steps/action-look';
import { gap } from './issue-focus';
import type { StepChoice } from './new-step';
import { STEP_KINDS, STRUCTURE_KINDS, VERB_META } from './verb-meta';

interface StepMenuProps {
  catalog: ActionCatalogEntry[];
  onPick: (choice: StepChoice) => void;
  /** A loop surrounds this place, so a step here can stop it. */
  inLoop: boolean;
  testId: string;
}

interface RowProps {
  icon: LucideIcon;
  iconClass?: string;
  label: string;
  hint?: string;
  /** Why it can't be picked. The arrow keys still reach it, which cmdk's `disabled` and `aria-disabled` prevent. */
  reason?: string;
  testId: string;
  onPick: () => void;
}

function Row({ icon: Icon, iconClass, label, hint, reason, testId, onPick }: RowProps) {
  const dimmed = reason !== undefined && 'opacity-50';
  return (
    <CommandItem
      value={testId}
      keywords={[label, hint ?? '']}
      data-testid={testId}
      onSelect={() => reason === undefined && onPick()}
      className="flex-wrap gap-x-2.5 gap-y-0 data-selected:**:[svg]:text-inherit [&>svg:last-child]:hidden"
    >
      <span className={cn(iconClass ?? 'text-muted-foreground', dimmed)}>
        <Icon className="size-4" aria-hidden />
      </span>
      <FadeLabel className={cn('flex-1 text-body font-medium', dimmed)}>{label}</FadeLabel>
      {hint && <span className="shrink-0 text-xs text-muted-foreground">{hint}</span>}
      {reason && <span className="basis-full pl-[26px] text-xs text-muted-foreground">{reason}</span>}
    </CommandItem>
  );
}

function KindRows({ kinds, testId, onPick }: Pick<StepMenuProps, 'testId' | 'onPick'> & { kinds: typeof STEP_KINDS }) {
  return kinds.map((kind) => {
    const { icon, iconClass, label, menuLabel = label, hint } = VERB_META[kind];
    return (
      <Row
        key={kind}
        {...{ icon, iconClass, hint }}
        label={menuLabel}
        testId={`${testId}-verb-${kind}`}
        onPick={() => onPick({ kind })}
      />
    );
  });
}

/** cmdk's own match is fuzzy and reorders the rows; people look for a word they can see. */
const matches = (_value: string, search: string, keywords: string[] = []): number =>
  keywords.join(' ').toLowerCase().includes(search.trim().toLowerCase()) ? 1 : 0;

function StepList({ catalog, onPick, inLoop, testId }: StepMenuProps) {
  return (
    <Command filter={matches} label="Steps" className="p-1">
      <CommandInput data-testid={`${testId}-search`} placeholder="Search" aria-label="Search steps" />
      <CommandList className="max-h-[min(30rem,calc(var(--radix-popover-content-available-height)-3.5rem))]">
        <CommandEmpty className="py-4 text-xs text-muted-foreground">Nothing matches</CommandEmpty>
        <CommandGroup heading="Steps">
          <KindRows kinds={STEP_KINDS} testId={testId} onPick={onPick} />
        </CommandGroup>
        {catalog.length > 0 && (
          <CommandGroup heading="Actions, without an agent">
            {catalog.map(({ id, title, available, unavailableReason }) => (
              <Row
                key={id}
                {...actionLook(id)}
                label={title}
                // A daemon that leaves `available` out can run every action.
                reason={available === false ? (unavailableReason ?? 'Not available here') : undefined}
                testId={`${testId}-action-${id}`}
                onPick={() => onPick({ kind: 'run_action', actionId: id })}
              />
            ))}
          </CommandGroup>
        )}
        <CommandGroup heading="Structure">
          <KindRows kinds={inLoop ? [...STRUCTURE_KINDS, 'break'] : STRUCTURE_KINDS} testId={testId} onPick={onPick} />
        </CommandGroup>
      </CommandList>
    </Command>
  );
}

interface StepMenuPopoverProps extends StepMenuProps {
  startOpen?: boolean;
  /** The action the step already is. Choosing it again keeps everything filled in. */
  current?: string;
  onClose?: (picked: boolean) => void;
  /** The button that opens the list. */
  children: ReactNode;
}

export function StepMenu({ startOpen = false, current, onClose, children, onPick, ...list }: StepMenuPopoverProps) {
  const [open, setOpen] = useState(startOpen);
  const picked = useRef(false);

  function changeOpen(next: boolean, chosen = false) {
    picked.current = chosen;
    setOpen(next);
    if (!next) onClose?.(chosen);
  }

  return (
    <Popover open={open} onOpenChange={(next) => changeOpen(next)}>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent
        // The new step takes the focus; a list closed without a pick gives it back.
        onCloseAutoFocus={(event) => picked.current && event.preventDefault()}
        data-testid={`${list.testId}-menu`}
        align="start"
        className="w-86 max-w-[90vw] p-0"
      >
        <StepList
          {...list}
          onPick={(choice) => {
            const same = choice.kind === 'run_action' && choice.actionId === current;
            if (!same) onPick(choice);
            changeOpen(false, !same);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

export interface AddStepMenuProps extends StepMenuProps {
  /** The block around this menu has no step yet and needs one. */
  missing?: boolean;
  /** Stands in a step's heading, open at once, and adds the step before that one. */
  above?: boolean;
  onClose?: (picked: boolean) => void;
}

export function AddStepMenu({ missing = false, above = false, ...menu }: AddStepMenuProps) {
  return (
    <StepMenu {...menu} startOpen={above}>
      <AddButton
        data-testid={menu.testId}
        className={above ? undefined : 'gap-3 pr-2 has-data-[icon=inline-start]:pl-3'}
        {...gap(missing)}
      >
        Add step
      </AddButton>
    </StepMenu>
  );
}
