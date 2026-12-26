'use client';

import { useAui, useAuiState } from '@assistant-ui/react';
import { Minimize2 } from 'lucide-react';
import { ComposerHint } from '../composer-card-context';
import { useId, useRef, useState } from 'react';
import type { ContextBreakdown } from '@qlan-ro/mainframe-types';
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
  const [open, setVisible] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dismiss = () => {
    setVisible(false);
    trigger.current?.focus();
  };
  const breakdown = useContextBreakdown(open, source.port, source.chatId, source.totals);
  const action = useRef<HTMLButtonElement>(null);
  const displayPercent = Math.round(percent);
  const full = percent >= COMPACT_AT;
  const canCompact = useCanCompact() && source.chatId != null;
  const tone = full ? 'text-crit!' : percent >= WARN_AT ? 'text-warning!' : QUIET;

  return (
    <Popover open={open} onOpenChange={setVisible}>
      <ComposerHint label={`Context ${displayPercent}% used`}>
        <PopoverTrigger asChild>
          <Button
            ref={trigger}
            aria-label={`Context ${displayPercent}% used`}
            aria-describedby={descriptionId}
            variant="ghost"
            size="icon"
            data-testid="composer-context-percent"
            className={cn(
              'size-7 rounded-md hover:bg-sidebar-accent focus-visible:focus-line',
              percent >= WARN_AT &&
                'w-auto gap-1 px-1 text-xs tabular-nums @max-[400px]/composer:w-7 @max-[400px]/composer:px-0',
              tone,
            )}
            onKeyDown={(event) => {
              if (event.key === 'Tab' && !event.shiftKey && open && canCompact) {
                event.preventDefault();
                action.current?.focus();
              }
            }}
          >
            <ContextRing percent={displayPercent} />
            {percent >= WARN_AT && <span className="@max-[400px]/composer:hidden">{displayPercent}%</span>}
          </Button>
        </PopoverTrigger>
      </ComposerHint>
      <PopoverContent
        aria-label="Context usage"
        side="top"
        align="end"
        sideOffset={6}
        className={cn(
          'max-w-(--radix-popover-content-available-width) gap-2.5 p-3 text-control',
          breakdown ? 'w-72' : 'w-64',
        )}
        onOpenAutoFocus={(event) => event.preventDefault()}
        onCloseAutoFocus={(event) => event.preventDefault()}
        onEscapeKeyDown={dismiss}
      >
        <ContextUsageMeter percent={displayPercent} tokens={tokens} tone={tone}>
          {breakdown && <ContextBreakdownView breakdown={breakdown} percent={displayPercent} tone={tone} />}
        </ContextUsageMeter>
        {/* Before the first message there is nothing to compact, and no telling whether the agent can. */}
        {canCompact && (
          <CompactContextAction
            action={action}
            automaticAt={automaticPercent(breakdown)}
            dismiss={dismiss}
            compact={compact}
          />
        )}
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

/** Where the agent compacts by itself, in percent of the window, when it reports that. */
function automaticPercent(breakdown: ContextBreakdown | null): number | null {
  const tokens = breakdown?.autoCompactTokens;
  return breakdown == null || tokens == null ? null : Math.round((tokens / breakdown.maxTokens) * 100);
}

function CompactContextAction({
  action,
  automaticAt,
  dismiss,
  compact,
}: {
  action: React.RefObject<HTMLButtonElement | null>;
  automaticAt: number | null;
  dismiss: () => void;
  compact: () => void;
}) {
  const note = useId();
  return (
    <div className="border-t pt-2">
      <Button
        ref={action}
        aria-describedby={note}
        data-testid="composer-context-compact"
        className="w-full justify-start"
        variant="ghost"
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
      <p id={note} className="pr-2 pl-8 text-xs text-muted-foreground">
        Keeps a summary.{automaticAt != null && ` Automatic at ${automaticAt}%.`}
      </p>
    </div>
  );
}
