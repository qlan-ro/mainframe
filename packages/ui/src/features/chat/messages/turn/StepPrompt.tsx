import { TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceLine } from '@/components/ui/trace';
import { FadeName } from '@/features/chat/parts/FadeName';
import { Prose } from './Prose';
import { useRowOpen } from './use-row-open';

/** What the agent was asked: one line that unfolds to the whole of it. */
export function StepPrompt({ toolCallId, asked }: { toolCallId: string; asked: string }) {
  const { open, setOpen } = useRowOpen(`asked:${toolCallId}`);
  return (
    <TraceCollapsible data-testid="chat-agent-prompt" retain={false} open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger data-testid={'chat-agent-request-' + toolCallId} className="min-h-6">
        <TraceLine>
          <FadeName>{open ? 'Asked' : `Asked: ${asked}`}</FadeName>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent inset={false} className="py-1 text-sm text-foreground">
        <Prose text={asked} />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}
