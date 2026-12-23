import { useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { Failure } from './settings/Failure';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { projectBots } from '@/lib/api/project-bots';
import { addSpecialist, useBotDirectory } from './bot-directory';
import { useDiscardGuard } from '../shared/use-discard-guard';
import { BotSkillsField } from './bot-skills/BotSkillsField';
import { skillsReady, useAvailableSkills } from './bot-skills/use-bot-skills';
import { createOnWorker, workerProject } from './placement/open-placed';
import { defaultWorkerOf, usePlacement } from './placement/placement-store';
import { choiceLabel, useWorkerChoices, WorkerSelect } from './placement/WorkerSelect';
import { useProjectSettings } from './project-settings-store';
import { useCreationWorker } from './use-creation-worker';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useSharedWork } from '../cloud/workspace';
import { listKey, refreshSharedBots } from '../shared-bots/bots';
import { CreateSharedBotDialog } from '../shared-bots/CreateSharedBotDialog';
import { BotScope } from './BotScope';
import { workerApi, workerLabel } from './placement/worker-client';
import { useProjectsStore } from '@/store/projects';

/** Starts on the default personal worker while it is paired, otherwise here. */
function useRunsOn(activeId: string) {
  const choices = useWorkerChoices();
  const preferred = usePlacement(defaultWorkerOf);
  const [picked, setPicked] = useState<string>();
  const worker = picked ?? (choices.some((c) => c.id === preferred) ? preferred : activeId);
  return { here: activeId, choices, worker, setWorker: setPicked };
}

function useVisibility(id: string, close: () => void) {
  const work = useSharedWork(id);
  const scope = work?.project?.role === 'owner' ? { account: work.account, project: work.project } : undefined;
  const key = scope && listKey(scope.account, scope.project);
  const [shared, setShared] = useState<string>();
  const choose = key ? () => setShared(key) : undefined;
  const privateBot = useBotDirectory(id).data?.bots.some((b) => !b.coordinator && !b.shared && !b.removedAt);
  const leave = (open: () => void) => () => {
    close();
    open();
  };
  const settings = useProjectSettings.getState();
  const prepare = {
    template: privateBot ? leave(() => settings.shareTemplate(id)) : undefined,
    privateBot: () => setShared(undefined),
    worker: leave(() => settings.open(id, 'workers')),
  };
  const review =
    scope && key === shared ? (
      <CreateSharedBotDialog
        scope={scope}
        prepare={prepare}
        onClose={() => setShared(undefined)}
        onCreated={() => {
          void refreshSharedBots(id);
          close();
        }}
      />
    ) : null;
  return { choose, review };
}

/** The selected provider's skills on the worker the bot will run on, for its project there. */
function useWorkerSkills(projectId: string, projectName: string, worker: string, here: string, adapter: string) {
  const port = useDaemonPort();
  const [selected, setSelected] = useState<string[]>([]);
  const available = useAvailableSkills(
    `${worker}|${projectId}|${adapter}`,
    async () => {
      if (worker === here) return projectBots.skills(port, projectId, adapter);
      const remote = await workerProject(worker, { workerId: here, projectId }, projectName);
      if (!remote) throw new Error(`Choose a project on ${workerLabel(worker)} to list its skills.`);
      return (await workerApi(worker)).skills(remote, adapter);
    },
    selected.length > 0,
  );
  return { selected, setSelected, available };
}

export function NewBotDialog({ id, close }: { id: string; close: () => void }) {
  const adapters = useAdapters().filter((a) => a.installed);
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const [adapter, setAdapter] = useState(() =>
    resolveDefaultAdapterId(adapters.find((a) => a.id === preferred)?.id, adapters),
  );
  const [name, setName] = useState('');
  const [instructions, setInstructions] = useState('');
  const visibility = useVisibility(id, close);
  const [personal, setPersonal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const port = useDaemonPort();
  const runsOn = useRunsOn(useCreationWorker(close));
  const projectName = useProjectsStore((s) => s.projects.find((p) => p.id === id)?.name ?? 'this project');
  const canReuse = !isWorkspace(runsOn.worker) && !isWorkspace(runsOn.here);
  const skills = useWorkerSkills(id, projectName, runsOn.worker, runsOn.here, adapter);
  const valid =
    !!name.trim() && adapters.some((a) => a.id === adapter) && skillsReady(skills.selected, skills.available);
  async function create() {
    const input = {
      name: name.trim(),
      instructions: instructions.trim(),
      adapterId: adapter,
      skills: skills.selected,
      ...(personal && canReuse ? { personal: true } : {}),
    };
    if (runsOn.worker === runsOn.here) return !!(await addSpecialist(port, id, input));
    const origin = { workerId: runsOn.here, projectId: id };
    return !!(await createOnWorker(runsOn.worker, origin, projectName, input));
  }
  async function submit() {
    if (!valid || busy) return;
    setBusy(true);
    setError('');
    try {
      if (!(await create())) return setBusy(false);
      close();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Couldn’t create bot.');
      if (skills.selected.length) skills.available.reload();
      setBusy(false);
    }
  }
  const { leave, keepOpen } = useDiscardGuard({
    changed: name.trim() !== '' || instructions.trim() !== '',
    saving: busy,
    body: 'This bot is not created yet.',
    onClose: close,
  });
  if (visibility.review) return visibility.review;
  return (
    <Dialog open onOpenChange={(open) => !open && leave()}>
      <DialogContent showCloseButton={!busy} className="max-h-[90vh] overflow-y-auto" onInteractOutside={keepOpen}>
        <DialogHeader>
          <DialogTitle>New bot</DialogTitle>
          <DialogDescription>Only you can see this bot and its conversations.</DialogDescription>
        </DialogHeader>
        <form
          className="grid gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Label className="grid gap-2">
            Name
            <Input autoFocus data-testid="bot-name" value={name} onChange={(e) => setName(e.target.value)} />
          </Label>
          <Label className="grid gap-2">
            Instructions
            <Textarea
              data-testid="bot-instructions"
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
            />
          </Label>
          <Label className="flex items-center justify-between gap-3">
            Provider
            <Select value={adapter} onValueChange={setAdapter} disabled={busy || !adapters.length}>
              <SelectTrigger className="w-56" aria-label="Provider" data-testid="bot-provider">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {adapters.map((a) => (
                  <SelectItem data-testid={`bot-provider-${a.id}`} key={a.id} value={a.id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Label>
          <WorkerSelect
            label="Runs on"
            disabled={busy}
            testId="bot-worker"
            choices={runsOn.choices}
            value={runsOn.worker}
            onChange={(workerId) => workerId && runsOn.setWorker(workerId)}
          />
          {canReuse && (
            <BotScope
              personal={personal}
              change={setPersonal}
              disabled={busy}
              worker={choiceLabel(runsOn.choices, runsOn.worker)}
            />
          )}
          <BotSkillsField
            selected={skills.selected}
            onChange={skills.setSelected}
            available={skills.available}
            disabled={busy}
          />
          {!adapters.length && <p role="status">Install a provider to create a bot.</p>}
          <Failure>{error}</Failure>
          <DialogFooter>
            {visibility.choose && (
              <Button variant="ghost" className="mr-auto" type="button" disabled={busy} onClick={visibility.choose}>
                Create shared bot…
              </Button>
            )}
            <Button data-testid="bot-cancel" type="button" variant="outline" onClick={() => leave()} disabled={busy}>
              Cancel
            </Button>
            <Button data-testid="bot-create" type="submit" disabled={!valid || busy}>
              {busy ? 'Creating…' : 'Create'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
