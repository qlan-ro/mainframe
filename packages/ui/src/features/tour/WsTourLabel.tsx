import type { CSSProperties } from 'react';
import { Button } from '@/components/ui/button';
import { useTutorialStore } from '@/store/tutorial';
import type { TourStep } from './steps';

interface Props {
  step: TourStep;
  style: CSSProperties;
  onOpen: () => void;
}
export function WsTourLabel({ step, style, onOpen }: Props) {
  const skip = useTutorialStore((s) => s.skip);
  return (
    <aside
      style={style}
      data-testid="tour-label-card"
      aria-label="Tip"
      className="fixed z-50 w-[288px] max-w-[calc(100vw-16px)] rounded-xl border border-border bg-popover p-4 text-popover-foreground shadow-mf-pop"
    >
      <div role="status">
        <h2 className="text-title font-semibold">{step.title}</h2>
        <p className="mt-1 text-body text-muted-foreground">{step.body}</p>
      </div>
      <div className="mt-3 flex flex-wrap justify-end gap-1">
        <Button data-testid="tour-skip-btn" variant="ghost" size="xs" onClick={skip}>
          No more tips
        </Button>
        <Button data-testid="tour-open" size="xs" onClick={onOpen}>
          {step.action}
        </Button>
      </div>
    </aside>
  );
}
