import { type ComponentPropsWithoutRef, type ReactElement, type ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from './tooltip';
import { useIndexHintsStore } from '@/features/shortcuts/index-hints';
import { chordHint } from '@/features/shortcuts/chord-hint';
import type { ShortcutId } from '@/features/shortcuts/registry';
import { useKeybindingsStore } from '@/features/shortcuts/keybindings-store';

interface HintProps {
  label: ReactNode;
  children: ReactElement;
  side?: ComponentPropsWithoutRef<typeof TooltipContent>['side'];
  sideOffset?: number;
  shortcut?: ShortcutId;
}

export function Hint(props: HintProps) {
  if (props.shortcut) return <ShortcutHint {...props} shortcut={props.shortcut} />;
  return <ControlHint {...props} />;
}

function ShortcutHint({ shortcut, ...props }: HintProps & { shortcut: ShortcutId }) {
  const revealed = useIndexHintsStore((s) => s.revealed);
  const chord = useKeybindingsStore(() => chordHint(shortcut));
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
}: HintProps & { chord?: string | null; badge?: string }) {
  if (!chord && (!label || label === (children.props as { children?: ReactNode }).children)) return children;
  return (
    <Tooltip>
      <TooltipTrigger
        asChild
        data-shortcut={badge}
        className={
          badge
            ? 'relative after:pointer-events-none after:absolute after:top-full after:z-50 after:rounded-sm after:bg-tooltip after:px-1 after:text-meta after:text-tooltip-foreground after:shadow-tooltip after:content-[attr(data-shortcut)]'
            : undefined
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent side={side} sideOffset={sideOffset}>
        {label}
        {chord && <kbd>{chord}</kbd>}
      </TooltipContent>
    </Tooltip>
  );
}
