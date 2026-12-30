import { CircleQuestionMark, ShieldIcon, SquareCheck } from 'lucide-react';
import { clock } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-stop';
import { Button } from '@/components/ui/button';
import { FadeLabel } from '@/components/ui/fade-label';
import { requestSummary } from './request-summary';
import type { PendingGate } from './use-gate-queue';
import { visibleLine } from './visible-text';

interface Line {
  icon: typeof ShieldIcon;
  says: string;
  /** What it is about; `code` as it would run. */
  about?: string;
  code?: boolean;
}

function lineOf({ entry }: PendingGate): Line {
  const { toolName, input } = entry.request;
  if (!entry.synthesizedRequest && toolName === 'AskUserQuestion') {
    const questions = Array.isArray(input.questions) ? (input.questions as { question?: unknown }[]) : [];
    return { icon: CircleQuestionMark, says: 'Asks', about: String(questions[0]?.question ?? 'a question') };
  }
  if (!entry.synthesizedRequest && toolName === 'ExitPlanMode')
    return { icon: SquareCheck, says: 'Has a plan for you' };
  if (typeof input.command === 'string' && input.command.trim())
    return { icon: ShieldIcon, says: 'Asks to run', about: input.command, code: true };
  return { icon: ShieldIcon, says: 'Asks to use', about: requestSummary(toolName, input).name };
}

/** A request that came while the person was writing: one line, until they press Answer or send. */
export function RequestLine({ gate, more, onAnswer }: { gate: PendingGate; more: number; onAnswer: () => void }) {
  const { icon: Icon, says, about, code } = lineOf(gate);
  const who = gate.from?.name;
  return (
    <div
      role="status"
      data-testid="chat-request-line"
      data-chat-gate
      className="mb-2 flex min-h-10 min-w-0 shrink-0 items-center gap-2 rounded-tile border border-warning-dot/45 bg-card py-1 pr-1.5 pl-3.5 text-body ring-3 ring-warning-dot/15"
    >
      <Icon aria-hidden className="size-4 shrink-0 text-warning" />
      <span className="shrink-0 font-medium">{who ? `${visibleLine(who)} ${says.toLowerCase()}` : says}</span>
      <span dir={code ? 'ltr' : undefined} className="min-w-0 flex-1 text-ink-secondary">
        {about && (
          <FadeLabel className={code ? 'stored-order font-mono text-command' : undefined}>
            {visibleLine(about)}
          </FadeLabel>
        )}
      </span>
      {gate.goesOnAt !== undefined && (
        <span data-testid="chat-request-line-clock" className="shrink-0 text-meta text-muted-foreground">
          Goes on at {clock(gate.goesOnAt)}
        </span>
      )}
      {more > 0 && <span className="shrink-0 text-meta text-muted-foreground tabular-nums">{more} more</span>}
      <Button
        type="button"
        variant="ghost"
        size="xs"
        data-testid="chat-request-line-answer"
        className="shrink-0 text-body font-semibold text-accent-ink hover:text-accent-ink"
        onClick={onAnswer}
      >
        Answer
      </Button>
    </div>
  );
}
