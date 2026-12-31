/** Bots in the sidebar as one row of faces. A press opens the bot's own chat. */
import { useLayoutEffect, useState, type ReactNode } from 'react';
import { BotFace, faceUrl } from '@/components/ui/bot-face';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { FadeLabel } from '@/components/ui/fade-label';
import { Hint } from '@/components/ui/hint';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';
import { botLabel, botSays, mostUrgent, type SidebarBot } from './sidebar-bots';

/** A face with room around it for the hover and selected grounds. */
export const PLACE =
  'size-9 rounded-md p-0 hover:bg-sidebar-accent aria-expanded:bg-sidebar-accent data-active:bg-chrome-selected data-active:hover:bg-chrome-selected';
/** One place and the gap after it. */
const PITCH_REM = 2.5;
const GAP_REM = 0.25;

/** How many places the row has. Undefined until it is measured. */
function usePlaces(row: HTMLElement | null): number | undefined {
  const [places, setPlaces] = useState<number>();
  useLayoutEffect(() => {
    if (!row) return;
    const measure = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const width = row.getBoundingClientRect().width;
      if (width) setPlaces(Math.max(1, Math.floor((width / rem + GAP_REM) / PITCH_REM)));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(row);
    return () => observer.disconnect();
  }, [row]);
  return places;
}

function Dot({ state }: { state?: SidebarBot['state'] }) {
  if (state !== 'needs-you' && state !== 'unread') return null;
  return (
    <span
      aria-hidden
      data-dot={state}
      className={cn(
        'absolute right-0 bottom-0 size-2.5 rounded-full ring-2 ring-sidebar in-data-[slot=dropdown-menu-item]:size-2 in-data-[slot=dropdown-menu-item]:ring-popover',
        state === 'needs-you' ? 'bg-warning-dot' : 'bg-accent-fill',
      )}
    />
  );
}

/** The sweep of a running session's title, over the face's own shape. With less motion it is the row's still ring. */
function Working({ face }: Pick<SidebarBot, 'face'>) {
  const mask = `url("${faceUrl(face)}") center / contain no-repeat`;
  return (
    <>
      <span
        aria-hidden
        data-working=""
        className="absolute inset-0 shimmer bg-clip-border! text-transparent shimmer-spread-3 shimmer-color-white/60 [animation-timing-function:steps(24)] motion-reduce:hidden"
        style={{ mask }}
      />
      <Spinner
        aria-hidden
        className="absolute right-0 bottom-0 size-3 rounded-full bg-sidebar text-muted-foreground in-data-[slot=dropdown-menu-item]:bg-popover motion-safe:hidden"
      />
    </>
  );
}

function Face({ bot, size }: { bot: SidebarBot; size: number }) {
  return (
    <span className="relative block shrink-0">
      <BotFace face={bot.face} size={size} className={cn(bot.offline && 'opacity-45')} />
      {bot.state === 'running' && <Working face={bot.face} />}
      <Dot state={bot.state} />
    </span>
  );
}

function FaceButton({ bot }: { bot: SidebarBot }) {
  return (
    <Hint label={botLabel(bot)} side="bottom" sideOffset={4}>
      <Button
        variant="ghost"
        className={PLACE}
        aria-label={botSays(bot)}
        aria-current={bot.selected || undefined}
        data-active={bot.selected || undefined}
        data-testid={`bot-face-${bot.key}`}
        onClick={bot.open}
      >
        <Face bot={bot} size={32} />
      </Button>
    </Hint>
  );
}

function More({ bots }: { bots: readonly SidebarBot[] }) {
  const urgent = mostUrgent(bots);
  const open = bots.find((bot) => bot.selected);
  const says = [
    `${bots.length} more ${bots.length === 1 ? 'bot' : 'bots'}`,
    open && `${botLabel(open)} is open`,
    urgent && { 'needs-you': 'one needs you', unread: 'one unread' }[urgent],
  ];
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          className={cn(PLACE, 'relative text-meta font-normal text-ink-secondary tabular-nums')}
          aria-label={says.filter(Boolean).join(', ')}
          aria-current={open && true}
          data-active={open && true}
          data-testid="bot-faces-more"
        >
          +{bots.length}
          <span className="absolute right-0.5 bottom-0.5">
            <Dot state={urgent} />
          </span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44">
        {bots.map((bot) => (
          <DropdownMenuItem
            key={bot.key}
            aria-label={botSays(bot)}
            aria-current={bot.selected || undefined}
            data-testid={`bot-face-${bot.key}`}
            onSelect={bot.open}
          >
            <Face bot={bot} size={24} />
            <FadeLabel className={cn('flex-1', bot.offline && 'text-muted-foreground')}>{botLabel(bot)}</FadeLabel>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

interface Props {
  bots: readonly SidebarBot[];
  /** Whose bots they are. */
  label: string;
  /** Stands after the last face. */
  children?: ReactNode;
}

export function BotFaces({ bots, label, children }: Props) {
  const [row, setRow] = useState<HTMLElement | null>(null);
  const places = usePlaces(row);
  const room = places === undefined ? bots.length : places - (children ? 1 : 0);
  const shown = bots.length > room ? bots.slice(0, Math.max(0, room - 1)) : bots;
  return (
    <div className="pr-3 pl-3.5">
      <div ref={setRow} role="group" aria-label={label} className="flex items-center gap-1">
        {shown.map((bot) => (
          <FaceButton key={bot.key} bot={bot} />
        ))}
        {shown.length < bots.length && <More bots={bots.slice(shown.length)} />}
        {children}
      </div>
    </div>
  );
}
