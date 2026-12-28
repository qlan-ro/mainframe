import { Spinner } from '@/components/ui/spinner';
import type { ReactNode } from 'react';
import { Check, Clock } from 'lucide-react';
import { cn } from '@/lib/utils';
import {
  Trace,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceDescription,
  TraceIcon,
  TraceLine,
  TraceTitle,
  type TraceStatus,
} from '@/components/ui/trace';
import { useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';
import { PanelEmpty, PanelSection, SECTION_HEADER } from './PanelSection';
import { SECTION_LABEL } from './panel-sections';
import { planSteps, stepList, type PlanStep, type PlanStepState } from './plan-view';

const STEP_STYLE: Record<PlanStepState, { glyph: ReactNode; label: string; status?: TraceStatus }> = {
  done: { glyph: <Check className="text-success" />, label: 'Done' },
  running: {
    glyph: <Spinner aria-hidden role="presentation" className="text-live" />,
    label: 'In progress',
    status: 'running',
  },
  next: { glyph: <Clock />, label: 'Next', status: 'pending' },
  todo: { glyph: <Clock />, label: 'To do', status: 'pending' },
};

function StepRow({ step, index, folded = false }: { step: PlanStep; index: number; folded?: boolean }) {
  const { glyph, label, status } = STEP_STYLE[step.state];
  return (
    <li data-testid={folded ? 'session-panel-plan-current' : `session-panel-plan-step-${index}`}>
      <TraceLine
        status={status}
        statusLabel={label}
        className="mx-1.5 flex min-h-7 w-auto items-start px-2.5 py-[4.5px] text-body text-ink-secondary data-[status=pending]:opacity-100 data-[status=running]:*:data-[slot=trace-title]:shimmer-none"
      >
        <TraceIcon className="h-[19px] text-muted-foreground">{glyph}</TraceIcon>
        <TraceTitle
          className={cn('flex-1', !folded && 'mr-0 overflow-visible mask-none pr-0 wrap-break-word whitespace-normal')}
        >
          {step.text}
        </TraceTitle>
      </TraceLine>
    </li>
  );
}

export function PlanSection({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const entries = stepList(useChatExtrasSelector((extras) => extras?.state.plans));
  if (entries.length === 0) return null;

  const { steps, done } = planSteps(entries);
  const current = steps.findIndex((step) => step.state === 'running' || step.state === 'next');
  return (
    <PanelSection section="plan" data-testid="session-panel-plan" header={false}>
      <TraceCollapsible open={open} onOpenChange={onToggle}>
        <h3>
          <TraceCollapsibleTrigger
            data-testid="session-panel-plan-toggle"
            className={cn(SECTION_HEADER, '[&>[data-slot=trace-icon]]:size-3 [&>[data-slot=trace-icon]>svg]:size-3')}
          >
            {SECTION_LABEL.plan}
            <TraceDescription className="order-last ml-auto text-muted-foreground">
              {done} of {steps.length} done
            </TraceDescription>
          </TraceCollapsibleTrigger>
        </h3>
        <TraceCollapsibleContent inset={false}>
          <Trace asChild className="gap-0">
            <ol role="list">
              {steps.map((step, index) => (
                <StepRow key={index} step={step} index={index} />
              ))}
            </ol>
          </Trace>
        </TraceCollapsibleContent>
        {!open &&
          (current === -1 ? (
            <PanelEmpty icon={<Check className="text-success" />}>
              {steps.length === 1 ? 'The only step is done' : `All ${steps.length} steps done`}
            </PanelEmpty>
          ) : (
            <Trace asChild className="gap-0">
              <ol role="list">
                <StepRow step={steps[current]!} index={current} folded />
              </ol>
            </Trace>
          ))}
      </TraceCollapsible>
    </PanelSection>
  );
}
