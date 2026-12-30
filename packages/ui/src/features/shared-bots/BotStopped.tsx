import { TraceLine, TraceTitle } from '@/components/ui/trace';
import { stoppedWithoutSteps, type BotRun } from './bot-messages';

/** The transcript marks a stop on the run's steps. This stands in when there are none. */
export function BotStopped({ session }: { session: BotRun | undefined }) {
  if (!session || !stoppedWithoutSteps(session)) return null;
  return (
    <TraceLine status="stopped" statusLabel="" data-testid="shared-bot-stopped">
      <TraceTitle>Stopped</TraceTitle>
    </TraceLine>
  );
}
