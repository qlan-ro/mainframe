import { useMemo, useRef, useState, type ComponentPropsWithoutRef, type ReactElement, type ReactNode } from 'react';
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
  /** The label where the control shows it itself: while it is on screen, the hint gives only the key. */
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

/** The label, under the control's name when that is cut off and a plain label does not repeat it. */
function withName(label: ReactNode, name: string | undefined) {
  if (!name || typeof label !== 'string' || label.includes(name)) return label;
  return (
    <span className="grid [overflow-wrap:anywhere]">
      <span>{name} </span>
      <span>{label}</span>
    </span>
  );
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
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<string>();
  const cutName = useRef<HTMLElement>(null);
  const [name, setName] = useState<string>();
  const [said, setSaid] = useState(false);
  const slot = useMemo(
    () => ({
      setReason,
      show: () => setOpen(true),
      addCutName(label: HTMLElement) {
        cutName.current = label;
        return () => {
          if (cutName.current === label) cutName.current = null;
        };
      },
    }),
    [],
  );
  if (!chord && (!label || label === (children.props as { children?: ReactNode }).children)) return children;
  return (
    <HintReasonContext value={slot}>
      <Tooltip
        open={held || open}
        onOpenChange={(next) => {
          if (next) setName(cutName.current?.textContent ?? undefined);
          const shown = !!visibleLabel?.current?.offsetWidth;
          if (next) setSaid(shown);
          setOpen(next && (!!chord || !shown));
        }}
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
        <TooltipContent side={side} sideOffset={sideOffset} {...placement}>
          {reason ?? (!said && withName(label, name))}
          {!reason && chord && <kbd>{chord}</kbd>}
        </TooltipContent>
      </Tooltip>
    </HintReasonContext>
  );
}
