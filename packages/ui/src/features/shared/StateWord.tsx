import { Spinner } from '@/components/ui/spinner';

const words = { permission: 'Permission', question: 'Question', plan: 'Plan', failed: 'Failed' };
export type WorkState = keyof typeof words | 'working';

export function StateWord({ state }: { state: WorkState }) {
  if (state === 'working') return <Spinner aria-label="Working" className="size-3.5 shrink-0 text-live" />;
  return <span className={state === 'failed' ? 'text-meta text-fail' : 'text-meta text-warning'}>{words[state]}</span>;
}
