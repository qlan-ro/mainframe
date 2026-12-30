import { workerInSentence } from '@/lib/daemon/local-target';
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
import { editOf, moveBot, saveBot } from './bot-actions';
import { botDrafts } from './bot-drafts';
import type { BotRow } from './bot-rows';

const usePrivateDraft = botDrafts<ProjectBot, BotEdit>();

const reasonOf = (e: unknown, fallback: string) => (e instanceof Error && e.message) || fallback;

/** The bot's settings as its worker has them now, so a save is checked against what the person saw. */
function useCurrentBot(row: BotRow) {
  const { workerId, projectId } = row.place!;
  const [bot, setBot] = useState<ProjectBot>();

  const [error, setError] = useState('');
  const [reads, reread] = useState(0);
  useEffect(() => {
    let live = true;
    workerApi(workerId)
      .then((api) => api.directory(projectId))
      .then(({ bots }) => {
        const found = bots.find((b) => b.id === row.id && !b.removedAt);
        if (!live) return;
        if (!found) return setError(`${row.name} is no longer on ${workerInSentence(row.worker)}.`);
        setBot(found);
      })
      .catch((e: unknown) => live && setError(reasonOf(e, `Couldn’t load ${row.name}.`)));
    return () => {
      live = false;
    };
  }, [workerId, projectId, row.id, row.name, row.worker, reads]);
  function reload() {
    setBot(undefined);

    setError('');
    reread((n) => n + 1);
  }
  return { bot, error, setError, reload };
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
      if (!there) throw new Error(`Choose a project on ${workerInSentence(workerLabel(worker))} to list its skills.`);
      return (await workerApi(worker)).skills(there, adapterId);
    },
    needed,
  );
}

function usePrivateEdit(row: BotRow) {
  const { workerId, projectId } = row.place!;
  const current = useCurrentBot(row);
  const { edit, remember, clear, putAway } = usePrivateDraft(JSON.stringify([workerId, projectId, row.id]), workerId);
  const bot = edit?.base ?? current.bot;
  const draft = edit?.draft ?? (bot && editOf(bot));
  const worker = edit?.worker ?? workerId;
  function change(next: BotEdit, target: string) {
    if (!bot) return;
    if (target === workerId && JSON.stringify(editOf(bot)) === JSON.stringify(next)) clear();
    else remember(bot, next, target);
  }
  return {
    ...current,
    bot,
    draft,
    worker,
    clear,
    putAway,
    setWorker: (target: string) => draft && change(draft, target),
    setDraft: (next: BotEdit) => change(next, worker),
    reload: () => {
      clear();
      current.reload();
    },
  };
}

export function useBotEdit(row: BotRow, origin: Origin, projectName: string, done: () => void) {
  const port = useDaemonPort();
  const adapters = useAdapters();
  const preferred = useSettingsStore((s) => s.general.defaultAdapterId);
  const { bot, draft, setDraft, worker, setWorker, clear, putAway, error, setError, reload } = usePrivateEdit(row);
  const [busy, setBusy] = useState(false);
  const adapterId = bot?.adapterId ?? resolveDefaultAdapterId(preferred, adapters);
  const available = useSkillsOn({ row, origin, projectName, worker, adapterId }, !!draft?.skills.length);
  const moved = worker !== row.place!.workerId;
  const sameSkills = !!bot && !!draft && JSON.stringify(bot.skills) === JSON.stringify(draft.skills);
  const changed = moved || (!!bot && !!draft && JSON.stringify(editOf(bot)) !== JSON.stringify(draft));
  const ready = !!draft?.name.trim() && changed && ((sameSkills && !moved) || skillsReady(draft.skills, available));
  async function save() {
    if (!bot || !draft || !ready || busy) return;
    setBusy(true);
    setError('');
    try {
      const next = { ...draft, name: draft.name.trim() };
      if (moved) {
        const move = { port, origin, projectName, row, bot, adapterId, next, target: worker };
        if (!(await moveBot(move))) return setBusy(false);
      } else {
        await saveBot(row, origin, bot, next);
      }
      clear();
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
    missing: !draft?.name.trim()
      ? 'The bot needs a name'
      : changed
        ? 'Wait for the skills, or remove the missing ones'
        : undefined,
    error,
    reload,
    putAway,
    save,
  };
}
