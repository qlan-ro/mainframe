/**
 * BlankState — how to make the first automation: "Build it" (straight to the
 * editor) and, once there is a drafting endpoint (`DESCRIBE_ENABLED`),
 * "Describe it".
 */
import React from 'react';
import { ChevronRight, MessageSquareText, SlidersHorizontal, Zap } from 'lucide-react';
import { cn } from '@/lib/utils';

interface CreationCardProps {
  testId: string;
  icon: React.ComponentType<{ size?: number; 'aria-hidden'?: boolean }>;
  accent: 'primary' | 'neutral';
  title: string;
  body: string;
  cta: string;
  onClick: () => void;
}

function CreationCard({
  testId,
  icon: Icon,
  accent,
  title,
  body,
  cta,
  onClick,
}: CreationCardProps): React.ReactElement {
  const tint = accent === 'primary' ? 'bg-primary/10 text-accent-ink' : 'bg-muted text-foreground';
  const ctaColor = accent === 'primary' ? 'text-accent-ink' : 'text-foreground';
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cn(
        'flex flex-1 flex-col gap-[11px] rounded-xl border border-border bg-card p-[22px] text-left shadow-[var(--mf-shadow-card)]',
        'transition-colors hover:border-primary/40 hover:shadow-[var(--mf-shadow-card-hover)]',
      )}
    >
      <span className={cn('inline-flex size-[42px] items-center justify-center rounded-lg', tint)}>
        <Icon size={20} aria-hidden />
      </span>
      <span className="text-base font-semibold tracking-tight text-foreground">{title}</span>
      <span className="flex-1 text-xs leading-normal text-muted-foreground">{body}</span>
      <span className={cn('inline-flex items-center gap-1.5 text-xs font-semibold', ctaColor)}>
        {cta}
        <ChevronRight size={13} aria-hidden />
      </span>
    </button>
  );
}

interface BlankStateProps {
  onDescribe: () => void;
  onBuild: () => void;
  describeEnabled: boolean;
}

export function BlankState({ onDescribe, onBuild, describeEnabled }: BlankStateProps): React.ReactElement {
  return (
    <div
      data-testid="automations-blank-state"
      className="flex h-full flex-col items-center justify-center gap-[22px] p-[32px]"
    >
      <div className="text-center">
        <div className="mx-auto mb-[12px] inline-flex size-[52px] items-center justify-center rounded-xl bg-primary/10">
          <Zap size={26} className="text-accent-ink" aria-hidden />
        </div>
        <div className="text-lg font-semibold tracking-tight text-foreground">Create an automation</div>
        <div className="mt-[4px] text-sm text-muted-foreground">Automate the repetitive parts of your day.</div>
      </div>
      <div className={cn('flex w-full gap-[16px]', describeEnabled ? 'max-w-[620px]' : 'max-w-[302px]')}>
        {describeEnabled && (
          <CreationCard
            testId="automations-blank-describe"
            icon={MessageSquareText}
            accent="primary"
            title="Describe it"
            body="Say what you want in plain English. I'll draft the When and Do steps — you tweak from there."
            cta="Describe"
            onClick={onDescribe}
          />
        )}
        <CreationCard
          testId="automations-blank-build"
          icon={SlidersHorizontal}
          accent="neutral"
          title="Build it"
          body="Start from a trigger and add steps yourself from the menu and action catalog."
          cta="Build"
          onClick={onBuild}
        />
      </div>
    </div>
  );
}
