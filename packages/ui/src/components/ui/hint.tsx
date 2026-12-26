import { useMemo, useState, type ComponentPropsWithoutRef, type ReactElement, type ReactNode } from 'react';
import { HintReasonContext } from './button-reason';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { cn } from '@/lib/utils';
import { useIndexHintsStore } from '@/features/shortcuts/index-hints';
import { chordHint } from '@/features/shortcuts/chord-hint';
import type { ShortcutId } from '@/features/shortcuts/registry';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';

type Placement = Pick<ComponentPropsWithoutRef<typeof TooltipContent>, 'collisionBoundary' | 'collisionPadding'>;

interface HintProps extends Placement {
  label: ReactNode;
  children: ReactElement;
  /** Keeps it open. */
  held?: boolean;
  side?: ComponentPropsWithoutRef<typeof TooltipContent>['side'];
  sideOffset?: number;
  shortcut?: ShortcutId;
  fixedChord?: string | null;
  visibleLabel?: React.RefObject<HTMLElement | null>;
}

export function Hint(props: HintProps) {
  const { fixedChord, ...other } = props;
  if (fixedChord) return <ChordHint {...other} chord={fixedChord} inside />;
  if (props.shortcut) return <ShortcutHint {...other} shortcut={props.shortcut} />;
  return <ControlHint {...other} />;
}

function ShortcutHint({ shortcut, ...props }: HintProps & { shortcut: ShortcutId }) {
  const chord = useKeybindingsStore(() => chordHint(shortcut));
  return <ChordHint {...props} chord={chord} />;
}
function ChordHint({ chord, ...props }: HintProps & { chord: string | null; inside?: boolean }) {
  const revealed = useIndexHintsStore((s) => s.revealed);
  const key = chord?.replace(/^(⌘|Ctrl\+)/, '');
  return <ControlHint {...props} chord={chord} badge={revealed && key !== chord ? key : undefined} />;
}

function ControlHint({
  label,
  children,
  side,
  sideOffset = 8,
  chord,
  badge,
  inside,
  visibleLabel,
  held = false,
  ...placement
}: HintProps & { chord?: string | null; badge?: string; inside?: boolean }) {
  // Leave the portal mounted after its first use so Radix can play the exit animation.
  const [open, setOpen] = useState<boolean>();
  const [reason, setReason] = useState<string>();
  const slot = useMemo(() => ({ setReason, show: () => setOpen(true) }), []);
  if (!chord && (!label || label === (children.props as { children?: ReactNode }).children)) return children;
  return (
    <HintReasonContext value={slot}>
      <Tooltip
        open={held || (open ?? false)}
        onOpenChange={(next) => setOpen(next && (!!chord || !visibleLabel?.current?.offsetWidth))}
      >
        <TooltipTrigger
          asChild
          data-shortcut={badge}
          className={
            badge &&
            cn(
              'relative after:pointer-events-none after:absolute after:z-50 after:rounded-sm after:bg-tooltip after:px-1 after:text-meta after:text-tooltip-foreground after:shadow-tooltip after:content-[attr(data-shortcut)]',
              inside
                ? 'after:top-1/2 after:left-1/2 after:-translate-1/2'
                : side === 'top'
                  ? 'after:bottom-full'
                  : 'after:top-full',
            )
          }
        >
          {children}
        </TooltipTrigger>
        {(held || open !== undefined) && (
          <TooltipContent side={side} sideOffset={sideOffset} {...placement}>
            {reason ?? label}
            {!reason && chord && <kbd>{chord}</kbd>}
          </TooltipContent>
        )}
      </Tooltip>
    </HintReasonContext>
  );
}
