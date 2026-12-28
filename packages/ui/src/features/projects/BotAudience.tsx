import { StateRow } from '@/features/shared/StateRow';
import { Button } from '@/components/ui/button';
import { RadioGroup } from '@/components/ui/radio-group';
import { nameList, readersOf, useAudience, type Audience } from '../shared-bots/audience';
import type { SharedCreation } from '../shared-bots/use-shared-creation';
import { AudienceChoice } from '../shared-sessions/ShareAudience';

const NEEDS_WORKER = 'A shared bot runs on a project worker';

function whoReads({ worker, status, notOffered, scope }: SharedCreation, audience: Audience) {
  if (status !== 'ready') return `${NEEDS_WORKER}.`;
  if (!worker && notOffered) return `${NEEDS_WORKER}. ${notOffered} Add a server that’s already set up.`;
  if (!worker) return `${NEEDS_WORKER}, and this project has none that can run bots yet.`;
  const others = (readersOf(audience, { workerId: worker.id, audience: 'project' }) ?? []).filter(
    (id) => id !== scope.project.membershipId,
  );
  const now = others.length > 0 && others.length < 4 ? `Right now that’s ${nameList(audience, others)}. ` : '';
  return `${now}They can all read every chat with it, and so can people who get access later.`;
}

interface Props {
  shared: SharedCreation;
  forAll: boolean;
  change: (forAll: boolean) => void;
  openWorkers: () => void;
  disabled: boolean;
}

/** The owner's choice of who a new bot is for, and so who reads its chats. */
export function BotAudience({ shared, forAll, change, openWorkers, disabled }: Props) {
  const audience = useAudience(shared.scope);
  const { worker, status, retry } = shared;
  const again = { onRetry: retry, testId: 'bot-audience-workers-retry' };
  return (
    <div className="grid gap-2">
      <p className="text-sm font-medium">Who can use it</p>
      <RadioGroup
        aria-label="Who can use it"
        value={forAll ? 'worker' : 'me'}
        onValueChange={(value) => change(value === 'worker')}
        disabled={disabled}
      >
        <AudienceChoice
          value="me"
          testId="bot-audience"
          title="Only you"
          detail="Nobody else sees the bot or its chats."
        />
        <AudienceChoice
          value="worker"
          testId="bot-audience"
          title={`Everyone with access to ${worker?.name ?? 'a project worker'}`}
          detail={whoReads(shared, audience)}
          disabled={!worker}
        />
      </RadioGroup>
      {status !== 'ready' && (
        <div className="ml-6.5">
          {status === 'loading' ? (
            <StateRow state="loading" message="Loading project workers…" {...again} />
          ) : (
            <StateRow
              state="failed"
              message="Couldn’t load the project’s workers"
              reason="Mainframe Cloud didn’t answer"
              {...again}
            />
          )}
        </div>
      )}
      {status === 'ready' && !worker && (
        <Button
          type="button"
          size="sm"
          variant="outline"
          className="ml-6.5 justify-self-start"
          data-testid="bot-audience-open-workers"
          onClick={openWorkers}
        >
          Open Workers
        </Button>
      )}
    </div>
  );
}
