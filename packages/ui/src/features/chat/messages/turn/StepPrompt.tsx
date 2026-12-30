import { UserBubble } from '../UserBubble';
import { TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceLine } from '@/components/ui/trace';
import { FadeName } from '@/features/chat/parts/FadeName';
import { isTouchTranscript } from '../../transcript-density';
import { Prose } from './Prose';
import { useRowOpen } from './use-row-open';

/** What the agent was asked: one line that unfolds to the whole of it. */
export function StepPrompt({ toolCallId, asked }: { toolCallId: string; asked: string }) {
  const touch = isTouchTranscript();
  const { open, setOpen } = useRowOpen(`asked:${toolCallId}`);
  return (
    <TraceCollapsible data-testid="chat-agent-prompt" retain={false} open={open} onOpenChange={setOpen}>
      <TraceCollapsibleTrigger data-testid={'chat-agent-request-' + toolCallId} className="min-h-6">
        <TraceLine>
          <FadeName>
            {open && 'Asked'}
            {!open && !touch && `Asked: ${asked}`}
            {!open && touch && (
              <>
                <span className="text-foreground">Asked:</span> {asked}
              </>
            )}
          </FadeName>
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent inset={false} className="py-1 text-sm text-foreground">
        <Prose text={asked} />
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

/** What the agent was asked: a line above its steps, or the message its chat starts with. */
export function Asked({ asked, asChat, toolCallId }: { asked: string; asChat?: boolean; toolCallId: string }) {
  if (!asChat) return <StepPrompt toolCallId={toolCallId} asked={asked} />;
  return (
    <div data-testid="chat-agent-prompt" className="flex flex-col pt-1 pb-3">
      <UserBubble>
        <Prose text={asked} />
      </UserBubble>
    </div>
  );
}
