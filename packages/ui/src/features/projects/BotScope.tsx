import { workerInSentence } from '@/lib/daemon/local-target';
import { Segmented } from '@/components/ui/segmented';

const SCOPES = [
  { id: 'project', label: 'This project', testId: 'bot-scope-project' },
  { id: 'none', label: 'No project', testId: 'bot-scope-none' },
] as const;

type Props = { projectless: boolean; change: (value: boolean) => void; worker: string; disabled: boolean };

export function BotScope({ projectless, change, worker, disabled }: Props) {
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-sm font-medium">
        Belongs to
        <Segmented
          label="Belongs to"
          options={SCOPES}
          value={projectless ? 'none' : 'project'}
          disabled={disabled}
          onChange={(scope) => change(scope === 'none')}
          testId="bot-scope"
        />
      </div>
      <p className="text-meta text-muted-foreground">
        {projectless
          ? 'One chat of its own. You can ask it from any project with @.'
          : `Your private chat stays on ${workerInSentence(worker)}.`}
      </p>
    </div>
  );
}
