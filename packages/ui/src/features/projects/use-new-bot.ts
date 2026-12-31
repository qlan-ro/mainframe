import { workerInSentence } from '@/lib/daemon/local-target';
import { useState } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import type { CloudBotTemplate } from '@qlan-ro/mainframe-client-core/api/cloud-templates';
import type { NewProjectBot } from '@qlan-ro/mainframe-types';
import { projectBots } from '@/lib/api/project-bots';
import { mfToast } from '@/lib/toast';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useAdapters } from '@/store/adapters';
import { useProjectsStore } from '@/store/projects';
import { useSettingsStore } from '@/store/settings';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { useSharedCreation } from '../shared-bots/use-shared-creation';
import { skillsReady, useAvailableSkills } from './bot-skills/use-bot-skills';
import { addSpecialist } from './bot-directory';
import { createOnWorker, workerProject } from './placement/open-placed';
import { defaultWorkerOf, usePlacement } from './placement/placement-store';
import { workerApi, workerLabel, WorkerUnavailable } from './placement/worker-client';
import { useWorkerChoices } from './placement/WorkerSelect';
import { useCreationWorker } from './use-creation-worker';

/** Starts on the default personal worker while it is paired, otherwise here. */
function useRunsOn(activeId: string) {
  const choices = useWorkerChoices();
  const preferred = usePlacement(defaultWorkerOf);
  const [picked, setPicked] = useState<string>();
  const [refused, setRefused] = useState<string>();
  const worker = picked ?? (choices.some((c) => c.id === preferred) ? preferred : activeId);
  const refuse = () => setRefused(worker);
  return { here: activeId, choices, worker, setWorker: setPicked, unavailable: refused === worker, refuse };
}

/** Starts on the template's provider while it is installed, then on the person's own default. */
function useProvider(wanted?: string | null) {
  const known = useAdapters();
  const adapters = known.filter((a) => a.installed);
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const [picked, setAdapter] = useState<string>();
  const first = [wanted, preferred].find((id) => adapters.some((a) => a.id === id));
  const adapter = picked ?? resolveDefaultAdapterId(first, adapters);
  return { adapters, adapter, setAdapter, loading: !known.length };
}

interface Place {
  /** The project, or `NO_PROJECT`. */
  id: string;
  name: string;
  worker: string;
  here: string;
}

interface SkillsAt extends Place {
  adapter: string;
  first: readonly string[];
}

/** The selected provider's skills on `worker`, for the project there. */
function useWorkerSkills({ id, name, worker, here, adapter, first }: SkillsAt) {
  const port = useDaemonPort();
  const [selected, setSelected] = useState(() => [...first]);
  const available = useAvailableSkills(
    `${worker}|${id}|${adapter}`,
    async () => {
      if (worker === here) return projectBots.skills(port, id, adapter);
      const remote = await workerProject(worker, { workerId: here, projectId: id }, name);
      if (!remote) throw new Error(`Choose a project on ${workerInSentence(workerLabel(worker))} to list its skills.`);
      return (await workerApi(worker)).skills(remote, adapter);
    },
    selected.length > 0,
  );
  return { selected, setSelected, available };
}

/** Runs `create` once at a time, and closes the form when it made something. */
function useSubmit(create: () => Promise<unknown>, close: () => void, failed: (error: unknown) => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      if (await create()) return close();
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Couldn’t create bot.');
      failed(e);
    }
    setBusy(false);
  }
  return { busy, error, submit };
}

function useText(template?: CloudBotTemplate) {
  const first = { name: template?.name ?? '', instructions: template?.instructions ?? '' };
  const [purpose, setPurpose] = useState('');
  const [name, setName] = useState(first.name);
  const [instructions, setInstructions] = useState(first.instructions);
  const changed = name.trim() !== first.name.trim() || instructions.trim() !== first.instructions.trim();
  return { name, setName, instructions, setInstructions, purpose, setPurpose, changed: changed || !!purpose.trim() };
}

/** Creates a private bot on its worker. One without a project shows up only in the sidebar, which can be hidden, so a toast says it worked. */
async function createPrivate(port: number, { id, name, worker, here }: Place, input: NewProjectBot) {
  const made =
    worker === here
      ? await addSpecialist(port, id, input)
      : await createOnWorker(worker, { workerId: here, projectId: id }, name, input);
  if (made && id === NO_PROJECT) mfToast.success(`Created ${made.name}`);
  return made;
}

/** Everything the New bot form holds, and how it becomes a private or a shared bot. */
export function useNewBot(id: string, template: CloudBotTemplate | undefined, startsLoose = false, close: () => void) {
  const port = useDaemonPort();
  const projectName = useProjectsStore((s) => s.projects.find((p) => p.id === id)?.name ?? 'this project');
  const text = useText(template);
  const [projectless, setProjectless] = useState(startsLoose);
  const [forAll, setForAll] = useState(false);
  const provider = useProvider(template?.adapterId);
  const runsOn = useRunsOn(useCreationWorker(close));
  const shared = useSharedCreation(id);
  const everyone = forAll ? shared : undefined;
  const { adapter } = provider;
  const { here } = runsOn;
  // The app can't read what a project worker has, so a shared bot's skills are picked from this project here.
  const worker = everyone ? here : runsOn.worker;
  const canReuse = !everyone && !isWorkspace(worker) && !isWorkspace(here);
  const place = { id: projectless && canReuse ? NO_PROJECT : id, name: projectName, worker, here };
  const skills = useWorkerSkills({ ...place, adapter, first: template?.skills ?? [] });
  const known = provider.adapters.some((a) => a.id === adapter) && skillsReady(skills.selected, skills.available);
  const ready = !!text.name.trim() && known && (!everyone || !!everyone.worker);

  async function create() {
    const model = (template?.adapterId === adapter && template.model) || undefined;
    const bot = {
      name: text.name.trim(),
      instructions: text.instructions.trim(),
      adapterId: adapter,
      skills: skills.selected,
    };
    if (everyone) return everyone.create({ ...bot, purpose: text.purpose.trim() || undefined, model: model ?? null });
    const delegation = template?.delegation;
    return createPrivate(port, place, { ...bot, ...(model && { model }), ...(delegation && { delegation }) });
  }
  const { busy, error, submit } = useSubmit(create, close, (e) => {
    if (!everyone && e instanceof WorkerUnavailable) runsOn.refuse();
    if (skills.selected.length) skills.available.reload();
  });
  const audience = shared && { shared, forAll, change: setForAll };
  const inProject = id !== NO_PROJECT;
  const scope = canReuse ? { projectless: projectless || !inProject, inProject, change: setProjectless } : undefined;
  return { text, provider, runsOn, audience, everyone, scope, skills, busy, error, ready, submit };
}
export type NewBot = ReturnType<typeof useNewBot>;
