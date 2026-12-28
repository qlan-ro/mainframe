import { workerInSentence } from '@/lib/daemon/local-target';
import { Segmented } from '@/components/ui/segmented';

const SCOPES = [
  { id: 'project', label: 'This project', testId: 'bot-scope-project' },
  { id: 'all', label: 'All my projects', testId: 'bot-scope-all' },
] as const;

type Props = { personal: boolean; change: (value: boolean) => void; worker: string; disabled: boolean };

export function BotScope({ personal, change, worker, disabled }: Props) {
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm font-medium">
        Available in
        <Segmented
          label="Available in"
          options={SCOPES}
          value={personal ? 'all' : 'project'}
          disabled={disabled}
          onChange={(scope) => change(scope === 'all')}
          testId="bot-scope"
        />
      </div>
      <p className="text-meta text-muted-foreground">
        {personal
          ? `All your projects on ${workerInSentence(worker)} use these settings. Each has its own private conversation.`
          : `Your private conversation stays on ${workerInSentence(worker)}.`}
      </p>
    </div>
  );
}
