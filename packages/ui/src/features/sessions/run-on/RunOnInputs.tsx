/**
 * The origin draft's additional folders, each matched by an explicit pick
 * among this worker's linked folders of the destination project (J40). Only
 * the origin folder's name is shown; nothing is copied, matched or sent.
 */
import { FadeLabel } from '@/components/ui/fade-label';
import { StateRow } from '@/features/shared/StateRow';
import { workerInSentence } from '@/lib/daemon/local-target';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { folderLabel, useNamedProjectFolders } from '@/features/chat/composer/strips/DraftFolderPicker';
import { useDaemonPort } from '../runtime/daemon-port-context';
import { useDraftConfig } from '../runtime/draft-config';
import { pickRunOnInput, runOnInputPicks } from './run-on-handoff';
import type { RunOnArrivalView } from './use-run-on-arrival';

const baseName = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;

export function RunOnInputs({ view, threadId }: { view: RunOnArrivalView; threadId: string }) {
  const port = useDaemonPort();
  const draft = useDraftConfig(threadId);
  const origins = view.handoff.origin.setup?.inputFolders ?? [];
  const projectId = draft?.projectId ?? '';
  const { folders, failed, retry } = useNamedProjectFolders(
    port,
    projectId,
    projectId !== '' && origins.length > 0,
    projectId,
  );
  if (origins.length === 0 || projectId === '') return null;
  if (folders == null) {
    const worker = workerInSentence(view.workerLabel);
    const again = { onRetry: retry, testId: 'run-on-folders-retry' };
    if (!failed) return <StateRow state="loading" message={`Loading folders on ${worker}…`} {...again} />;
    return (
      <StateRow
        state="failed"
        message={`Couldn’t load the folders on ${worker}`}
        reason="It didn’t answer"
        {...again}
      />
    );
  }

  const primary = draft?.boundProjectPath ?? folders[0];
  const candidates = folders.filter((folder) => folder !== primary);
  const picks = runOnInputPicks(view.handoff, projectId);
  const originNames = origins.map(baseName);
  return (
    <div data-testid="run-on-inputs" className="flex min-w-0 flex-col gap-1.5">
      <p className="text-muted-foreground">
        Choose the folder on {workerInSentence(view.workerLabel)} for each additional folder. Nothing is copied from{' '}
        {view.handoff.origin.worker.label}.
      </p>
      {candidates.length < origins.length && (
        <p role="alert" className="text-warning">
          This project links too few folders on {workerInSentence(view.workerLabel)}. Link them in project settings, or
          go back.
        </p>
      )}
      {originNames.map((name, index) => {
        const taken = picks.filter((pick, other) => other !== index && pick !== undefined);
        const pick = picks[index] !== primary ? picks[index] : undefined;
        return (
          <div key={index} className="flex min-w-0 items-center gap-2">
            <FadeLabel>{name}</FadeLabel>
            <Select value={pick ?? ''} onValueChange={(folder) => pickRunOnInput(threadId, projectId, index, folder)}>
              <SelectTrigger
                size="sm"
                data-testid={`run-on-input-${index}`}
                aria-label={`Folder on ${workerInSentence(view.workerLabel)} for ${name}`}
              >
                <SelectValue placeholder="Choose a folder" />
              </SelectTrigger>
              <SelectContent>
                {candidates
                  .filter((folder) => folder === pick || !taken.includes(folder))
                  .map((folder) => (
                    <SelectItem key={folder} value={folder} description={folder}>
                      {folderLabel(folder, folders)}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
        );
      })}
    </div>
  );
}
