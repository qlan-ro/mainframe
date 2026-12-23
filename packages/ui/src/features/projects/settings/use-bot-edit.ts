import { useEffect, useState } from 'react';
import type { BotEdit, ProjectBot } from '@qlan-ro/mainframe-types';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { resolveDefaultAdapterId } from '../../sessions/new-thread/default-adapter';
import { useDaemonPort } from '../../sessions/runtime/daemon-port-context';
import { skillsReady, useAvailableSkills } from '../bot-skills/use-bot-skills';
import { workerProject } from '../placement/open-placed';
import type { Origin } from '../placement/placement-store';
import { workerApi, workerLabel } from '../placement/worker-client';
import { moveBot } from './bot-actions';
import type { BotRow } from './bot-rows';

const reasonOf = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;

/** The bot's settings as its worker has them now, so a save is checked against what the person saw. */
function useCurrentBot(row: BotRow) {
  const { workerId, projectId } = row.place!;
  const [bot, setBot] = useState<ProjectBot>();
  const [draft, setDraft] = useState<BotEdit>();
  const [error, setError] = useState('');
  const [reads, reread] = useState(0);
  useEffect(() => {
    let live = true;
    workerApi(workerId)
      .then((api) => api.directory(projectId))
      .then(({ bots }) => {
        const found = bots.find((b) => b.id === row.id && !b.removedAt);
        if (!live) return;
        if (!found) return setError(`${row.name} is no longer on ${row.worker}.`);
        setBot(found);
        setDraft({ instructions: found.instructions, skills: found.skills, memory: found.memory });
      })
      .catch((e: unknown) => live && setError(reasonOf(e, `Couldn’t load ${row.name}.`)));
    return () => {
      live = false;
    };
  }, [workerId, projectId, row.id, row.name, row.worker, reads]);
  function reload() {
    setBot(undefined);
    setDraft(undefined);
    setError('');
    reread((n) => n + 1);
  }
  return { bot, draft, setDraft, error, setError, reload };
}

function useSkillsOn(
  args: { row: BotRow; origin: Origin; projectName: string; worker: string; adapterId: string },
  needed: boolean,
) {
  const { row, origin, projectName, worker, adapterId } = args;
  const place = row.place!;
  return useAvailableSkills(
    `${worker}|${place.projectId}|${adapterId}`,
    async () => {
      const there = worker === place.workerId ? place.projectId : await workerProject(worker, origin, projectName);
      if (!there) throw new Error(`Choose a project on ${workerLabel(worker)} to list its skills.`);
      return (await workerApi(worker)).skills(there, adapterId);
    },
    needed,
  );
}

export function useBotEdit(row: BotRow, origin: Origin, projectName: string, done: () => void) {
  const port = useDaemonPort();
  const adapters = useAdapters();
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const { bot, draft, setDraft, error, setError, reload } = useCurrentBot(row);
  const [worker, setWorker] = useState(row.place!.workerId);
  const [busy, setBusy] = useState(false);
  const adapterId = bot?.adapterId ?? resolveDefaultAdapterId(preferred, adapters);
  const available = useSkillsOn({ row, origin, projectName, worker, adapterId }, !!draft?.skills.length);
  const moved = worker !== row.place!.workerId;
  const sameSkills = !!bot && !!draft && JSON.stringify(bot.skills) === JSON.stringify(draft.skills);
  const changed = moved || !sameSkills || draft?.instructions !== bot?.instructions || draft?.memory !== bot?.memory;
  const ready = !!draft && changed && ((sameSkills && !moved) || skillsReady(draft.skills, available));
  async function save() {
    if (!bot || !draft || !ready || busy) return;
    setBusy(true);
    setError('');
    try {
      const { workerId, projectId } = row.place!;
      if (moved) {
        const move = { port, origin, projectName, row, bot, adapterId, next: draft, target: worker };
        if (!(await moveBot(move))) return setBusy(false);
      } else {
        const previous = { instructions: bot.instructions, skills: bot.skills, memory: bot.memory };
        await (await workerApi(workerId)).changes.edit(projectId, bot.id, { previous, next: draft });
      }
      done();
    } catch (e) {
      setError(reasonOf(e, `Couldn’t save ${row.name}.`));
      setBusy(false);
    }
  }
  return {
    bot,
    draft,
    setDraft,
    worker,
    setWorker,
    available,
    busy,
    changed: !!draft && changed,
    ready,
    error,
    reload,
    save,
  };
}
