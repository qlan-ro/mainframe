import { CircleAlert, CircleQuestionMark, CircleX, Shield, SquareCheck } from 'lucide-react';
import { Spinner } from '@/components/ui/spinner';
import { cn } from '@/lib/utils';

export const STATE_WORDS = { permission: 'Permission', question: 'Question', plan: 'Plan', failed: 'Failed' };
export type WorkState = keyof typeof STATE_WORDS | 'working';

const ICONS = {
  permission: Shield,
  question: CircleQuestionMark,
  plan: SquareCheck,
  failed: CircleX,
  'needs-you': CircleAlert,
};

/** The state in the narrow rows of the sidebar, where a word would shorten the name. */
export function StateIcon({ state }: { state: WorkState | 'needs-you' }) {
  if (state === 'working') return <StateWord state="working" />;
  const Icon = ICONS[state];
  return (
    <>
      <Icon aria-hidden className={cn('size-3.5 shrink-0', state === 'failed' ? 'text-fail' : 'text-warning')} />
      <span className="sr-only">{state === 'needs-you' ? 'Needs you' : STATE_WORDS[state]}</span>
    </>
  );
}

export function StateWord({ state }: { state: WorkState | 'needs-you' }) {
  if (state === 'working') return <Spinner aria-label="Working" className="size-3.5 shrink-0 text-live" />;
  return (
    <span className={state === 'failed' ? 'text-meta text-fail' : 'text-meta text-warning'}>
      {state === 'needs-you' ? 'Needs you' : STATE_WORDS[state]}
    </span>
  );
}
