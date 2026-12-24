import { workerInSentence } from '@/lib/daemon/local-target';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';

type Props = { personal: boolean; change: (value: boolean) => void; worker: string; disabled: boolean };

export function BotScope({ personal, change, worker, disabled }: Props) {
  return (
    <div className="grid gap-1">
      <Label className="flex items-center justify-between gap-3">
        Available in
        <Select value={personal ? 'all' : 'project'} disabled={disabled} onValueChange={(v) => change(v === 'all')}>
          <SelectTrigger aria-label="Available in" data-testid="bot-scope" className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="project">This project</SelectItem>
            <SelectItem value="all">All my projects</SelectItem>
          </SelectContent>
        </Select>
      </Label>
      <p className="text-meta text-muted-foreground">
        {personal
          ? `All your projects on ${workerInSentence(worker)} use these settings. Each has its own private conversation.`
          : `Your private conversation stays on ${workerInSentence(worker)}.`}
      </p>
    </div>
  );
}
