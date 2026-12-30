import { StateRow } from '@/features/shared/StateRow';
import { NOT_HERE } from './use-load-parent-call';

export function CallState({
  error,
  retry,
  toolCallId,
}: {
  error: string | null;
  retry: () => void;
  toolCallId: string;
}) {
  const again = { onRetry: retry, testId: `workspace-agent-retry-${toolCallId}` };
  if (error === NOT_HERE) return <StateRow state="empty" message={NOT_HERE} />;
  if (error) return <StateRow state="failed" message="Couldn’t load the sub-agent" reason={error} {...again} />;
  return <StateRow state="loading" message="Loading the sub-agent…" {...again} />;
}
