'use client';

import { useAui, useAuiState } from '@assistant-ui/react';
import { Minimize2 } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Progress } from '@/components/ui/progress';
import { cn } from '@/lib/utils';
import { useContextPercent } from '@/features/session-panel/use-context-percent';
import { useKnownDaemonPort } from '@/features/sessions/runtime/daemon-port-context';
import { formatTokenCount } from '@/features/session-panel/context-tokens';
import { useChatSkills } from '@/features/skills/use-chat-skills';
import { matchCommandInvocation } from '../../commands/command-registry';
import { useChatExtras } from '../../runtime/chat-extras';
import { ContextBreakdownView } from './ContextBreakdownView';
import { useContextBreakdown } from './use-context-breakdown';

const WARN_AT = 80;
const COMPACT_AT = 95;
const COMPACT_COMMAND = '/compact';
const QUIET = 'text-muted-foreground!';

function useContextDisclosure() {
  const [open, setOpen] = useState(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const trigger = useRef<HTMLButtonElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const restoringFocus = useRef(false);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const setVisible = (value: boolean) => {
    clearTimeout(closeTimer.current);
    setOpen(value);
  };

  const dismiss = (event?: Event) => {
    event?.preventDefault();
    if (content.current?.contains(document.activeElement)) {
      restoringFocus.current = true;
      trigger.current?.focus();
      restoringFocus.current = false;
    }
    setVisible(false);
  };

  const pointer = {
    onPointerEnter: (event: React.PointerEvent) => {
      if (event.pointerType === 'mouse') setVisible(true);
    },
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType !== 'mouse') return;
      clearTimeout(closeTimer.current);
      closeTimer.current = setTimeout(() => {
        if (document.activeElement !== trigger.current && !content.current?.contains(document.activeElement)) {
          setVisible(false);
        }
      }, 120);
    },
  };

  const focus = () => {
    if (!restoringFocus.current) setVisible(true);
  };

  const activate = (event: React.MouseEvent) => {
    event.preventDefault();
    setVisible(true);
  };

  return { open, setVisible, trigger, content, focus, activate, dismiss, pointer };
}

export function ComposerContext() {
  const reportedPercent = useContextPercent('raw');
  const state = useChatExtras()?.state;
  const empty = useAuiState(({ thread }) => thread.messages.length === 0);
  const draft = empty && state?.chatId?.startsWith('__LOCALID_') && state.chatConfig == null;
  const percent = reportedPercent ?? (draft ? 0 : null);
  const aui = useAui();
  const port = useKnownDaemonPort();
  const tokenDescription = useId();
  if (percent == null) return null;

  const usage = state?.contextUsage;
  const tokens =
    usage == null ? undefined : `${formatTokenCount(usage.totalTokens)} / ${formatTokenCount(usage.maxTokens)} tokens`;
  const compact = () => aui.thread.append({ role: 'user', content: [{ type: 'text', text: COMPACT_COMMAND }] });
  return (
    <>
      {tokens && (
        <span id={tokenDescription} hidden>
          {tokens}
        </span>
      )}
      <ContextCard
        percent={percent}
        tokens={tokens}
        descriptionId={tokens ? tokenDescription : undefined}
        compact={compact}
        source={{ port, chatId: state?.chatId?.startsWith('__LOCALID_') ? undefined : state?.chatId, totals: usage }}
      />
    </>
  );
}

type ContextCardProps = {
  percent: number;
  tokens?: string;
  descriptionId?: string;
  compact: () => void;
  /** Where the breakdown comes from: fetched when the card opens, once a turn. */
  source: BreakdownSource;
};

type BreakdownSource = {
  port: number | null;
  chatId: string | undefined;
  totals: { totalTokens: number; maxTokens: number } | null | undefined;
};

/** A provider's commands are listed only while its process runs; Claude has this one whether or not it does. */
function useCanCompact(): boolean {
  const { commands } = useChatSkills().slash;
  const adapterId = useChatExtras()?.state.chatConfig?.adapterId;
  const reported = commands.some((command) => command.source !== 'mainframe');
  return reported ? matchCommandInvocation(COMPACT_COMMAND, commands) != null : adapterId === 'claude';
}

function ContextCard({ percent, tokens, descriptionId, compact, source }: ContextCardProps) {
  const { open, setVisible, trigger, content, focus, activate, dismiss, pointer } = useContextDisclosure();
  const breakdown = useContextBreakdown(open, source.port, source.chatId, source.totals);
  const action = useRef<HTMLButtonElement>(null);
  const displayPercent = Math.round(percent);
  const full = percent >= COMPACT_AT;
  const canCompact = useCanCompact() && full;
  const tone = full ? 'text-crit!' : percent >= WARN_AT ? 'text-warning!' : QUIET;

  return (
    <Popover open={open} onOpenChange={setVisible}>
      <PopoverTrigger asChild>
        <Button
          ref={trigger}
          aria-label={`Context ${displayPercent}% used`}
          aria-describedby={descriptionId}
          variant="ghost"
          size="icon-sm"
          data-testid="composer-context-percent"
          className={cn('size-7 rounded-md hover:bg-sidebar-accent focus-visible:focus-line', tone)}
          {...pointer}
          onFocus={focus}
          onClick={activate}
          onKeyDown={(event) => {
            if (event.key === 'Tab' && !event.shiftKey && open && canCompact) {
              event.preventDefault();
              action.current?.focus();
            }
          }}
        >
          <ContextRing percent={displayPercent} />
        </Button>
      </PopoverTrigger>
      <PopoverContent
        ref={content}
        aria-label="Context usage"
        side="top"
        align="end"
        sideOffset={6}
        className={cn(
          'max-w-(--radix-popover-content-available-width) gap-2.5 p-3 text-control',
          breakdown ? 'w-72' : 'w-64',
        )}
        {...pointer}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={dismiss}
      >
        <ContextUsageMeter percent={displayPercent} tokens={tokens} tone={tone}>
          {breakdown && <ContextBreakdownView breakdown={breakdown} percent={displayPercent} tone={tone} />}
        </ContextUsageMeter>
        {full && <CompactContextAction action={action} enabled={canCompact} dismiss={dismiss} compact={compact} />}
      </PopoverContent>
    </Popover>
  );
}

const RING_RADIUS = 6;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

/** The usage as a 16px ring: a faint track, filled clockwise from the top (#625). */
function ContextRing({ percent }: { percent: number }) {
  const filled = (Math.min(100, Math.max(0, percent)) / 100) * RING_LENGTH;
  return (
    <svg viewBox="0 0 16 16" className="size-4 -rotate-90" aria-hidden>
      <circle cx="8" cy="8" r={RING_RADIUS} fill="none" strokeWidth="2" className="stroke-current opacity-20" />
      <circle
        cx="8"
        cy="8"
        r={RING_RADIUS}
        fill="none"
        strokeWidth="2"
        strokeLinecap="round"
        strokeDasharray={`${filled} ${RING_LENGTH}`}
        className={cn('stroke-current', filled === 0 && 'hidden')}
      />
    </svg>
  );
}

type MeterProps = { percent: number; tokens?: string; tone: string; children?: React.ReactNode };

/** The header row, then the breakdown when there is one, else a plain bar. */
function ContextUsageMeter({ percent, tokens, tone, children }: MeterProps) {
  return (
    <>
      <div data-testid="composer-context-header" className="flex flex-wrap items-baseline justify-between gap-x-2">
        <span className="flex items-baseline gap-1.5">
          <span className="font-medium">Context</span>
          <span className={cn('font-medium tabular-nums', tone !== QUIET && tone)}>{percent}%</span>
        </span>
        {tokens && <span className="text-muted-foreground tabular-nums">{tokens}</span>}
      </div>
      {children ?? (
        <Progress
          aria-label="Context used"
          value={Math.min(100, Math.max(0, percent))}
          className={cn('h-1.5 bg-foreground/10 [&_[data-slot=progress-indicator]]:bg-current', tone)}
        />
      )}
    </>
  );
}

function CompactContextAction({
  action,
  enabled,
  dismiss,
  compact,
}: {
  action: React.RefObject<HTMLButtonElement | null>;
  enabled: boolean;
  dismiss: () => void;
  compact: () => void;
}) {
  return (
    <div className="border-t pt-2">
      <Button
        ref={action}
        data-testid="composer-context-compact"
        className="w-full justify-start"
        variant="ghost"
        size="sm"
        disabled={!enabled}
        onKeyDown={(event) => {
          if (event.key !== 'Tab') return;
          dismiss();
          if (event.shiftKey) event.preventDefault();
        }}
        onClick={() => {
          dismiss();
          compact();
        }}
      >
        <Minimize2 /> Compact conversation
      </Button>
      {!enabled && <p className="px-2 text-meta text-muted-foreground">This agent has no compact command</p>}
    </div>
  );
}
