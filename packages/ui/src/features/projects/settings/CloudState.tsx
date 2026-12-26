import { refreshCloud } from '@/features/cloud/workspace';
import { StateRow } from '@/features/shared/StateRow';

/** Something Mainframe Cloud keeps for the project that isn't here yet. */
export function CloudState({ failed, what, testId }: { failed?: boolean; what: string; testId: string }) {
  if (failed)
    return (
      <StateRow
        state="failed"
        message={`Couldn’t load ${what}`}
        reason="Mainframe Cloud didn’t answer"
        onRetry={refreshCloud}
        testId={testId}
      />
    );
  return <StateRow state="loading" message={`Loading ${what}…`} onRetry={refreshCloud} testId={testId} />;
}
