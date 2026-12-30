/** What the bot does now, in one line. It goes when the answer comes. */
import type { TurnUnit, ToolPart } from '@qlan-ro/mainframe-client-core/transcript/view-model/turn/types';
import { FadeLabel } from '@/components/ui/fade-label';
import type { TurnPhase } from '../../thread/turn-phase';
import { useChatExtrasSelector } from '../../runtime/chat-extras';
import { useRowTarget, useToolFacts } from '../turn/ToolRow';
import { useTurnSelector } from '../turn/turn-context';
import { botTurns, readsAsAnswer, workingTurn } from './bot-turns';
import { SeeSteps } from './BotFooter';

/** `status`: what a screen reader hears, once per step. A remark that is being written would be read again and again. */
function Line({ words, status = words, turnKey }: { words: string; status?: string; turnKey?: string }) {
  return (
    <div data-testid="bot-working" className="group/working relative flex min-h-7 min-w-0 items-center gap-2.5">
      <span aria-hidden className="mf-bot-dots flex shrink-0 gap-1">
        <i />
        <i />
        <i />
      </span>
      <span role="status" className="sr-only">
        {status}
      </span>
      <span aria-hidden className="min-w-0">
        <FadeLabel className="text-body text-muted-foreground">{words}</FadeLabel>
      </span>
      {turnKey && (
        <SeeSteps
          turnKey={turnKey}
          className="[@media(hover:hover)]:not-group-hover/working:not-focus-visible:sr-only"
        />
      )}
    </div>
  );
}

function ToolLine({ unit, part, turnKey }: { unit: TurnUnit; part: ToolPart; turnKey: string }) {
  const facts = useToolFacts({ unit, part });
  const { target } = useRowTarget(part, facts);
  return <Line turnKey={turnKey} words={[facts.verb, target, facts.where].filter(Boolean).join(' ')} />;
}

/** The newest words of a remark, without its Markdown marks. */
const remark = (text: string) =>
  text
    .trim()
    .split('\n')
    .pop()!
    .replace(/[*_`#>]/g, '')
    .trim();

export function BotWorking({ phase }: { phase: TurnPhase | null }) {
  const runAfter = useChatExtrasSelector((extras) => extras?.state.run?.after);
  const turnKey = useTurnSelector(({ model }) => workingTurn(model, runAfter), undefined);
  const last = useTurnSelector(({ model }) => (turnKey ? botTurns(model).get(turnKey)?.last : undefined), undefined);
  if (phase?.kind === 'needs-you')
    return (
      <span role="status" className="sr-only">
        Waiting on you
      </span>
    );
  if (phase?.kind === 'label' && phase.identity !== 'Thinking') return <Line words={phase.text} turnKey={turnKey} />;
  if (!turnKey || !last) return <Line words="Thinking" />;
  if (last.part.type === 'tool-call' && last.part.result === undefined)
    return <ToolLine unit={last} part={last.part} turnKey={turnKey} />;
  const words = last.part.type === 'text' && !readsAsAnswer(last) ? remark(last.part.text) : '';
  return <Line words={words || 'Thinking'} status="Thinking" turnKey={turnKey} />;
}
