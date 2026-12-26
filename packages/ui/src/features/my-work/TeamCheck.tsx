import { useState } from 'react';
import { Checkbox } from '@/components/ui/checkbox';
import { Button } from '@/components/ui/button';
import { useSharedWork, refreshCloud } from '../cloud/workspace';
import type { Assignment } from './assignments';

export function TeamCheck({ task, testId }: { task: Assignment; testId: string }) {
  const work = useSharedWork();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<boolean>();
  const { project, issue } = task;
  async function save(done: boolean) {
    if (!work || busy) return;
    setBusy(true);
    setFailed(undefined);
    try {
      await work.account.api.updateIssue(project.id, issue.id, {
        revision: issue.revision,
        status: done ? 'done' : 'open',
      });
    } catch {
      setFailed(done);
    } finally {
      setBusy(false);
      void refreshCloud();
    }
  }
  return (
    <>
      <Checkbox
        className="relative z-2"
        aria-label={'Complete ' + issue.title}
        data-testid={testId + '-complete'}
        disabled={!work?.open || busy}
        checked={issue.status === 'done'}
        onCheckedChange={(v) => void save(v === true)}
      />
      {failed !== undefined && failed !== (issue.status === 'done') && (
        <Button
          variant="outline"
          size="xs"
          data-testid={testId + '-retry'}
          className="absolute right-2 z-10 bg-background"
          onClick={() => void save(failed)}
        >
          Couldn’t save. Retry
        </Button>
      )}
    </>
  );
}
