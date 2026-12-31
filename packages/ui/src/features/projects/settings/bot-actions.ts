import { workerInSentence } from '@/lib/daemon/local-target';
import type { BotEdit, BotFace, NewProjectBot, ProjectBot } from '@qlan-ro/mainframe-types';
import { addSpecialist } from '../bot-directory';
import { createOnWorker } from '../placement/open-placed';
import { removeRemoteBot, updateRemoteBots, type Origin } from '../placement/placement-store';
import { workerApi, workerLabel } from '../placement/worker-client';
import type { BotRow } from './bot-rows';

/** Removes a private bot where it lives and forgets where it was. Its conversations stay on that worker. */
export async function removeBot(row: BotRow, origin: Origin): Promise<void> {
  if (!row.place) return;
  const { workerId, projectId } = row.place;
  if (row.state !== 'missing') await (await workerApi(workerId)).changes.remove(projectId, row.id);
  if (row.remote) removeRemoteBot(origin, workerId, row.id);
}

export const editOf = ({ name, instructions, skills, memory }: ProjectBot): BotEdit => ({
  name,
  instructions,
  skills,
  memory,
});

/** Saves a private bot where it lives, over the values it was read with. */
export async function saveBot(row: BotRow, bot: ProjectBot, next: BotEdit): Promise<void> {
  const { workerId, projectId } = row.place!;
  const saved = await (await workerApi(workerId)).changes.edit(projectId, bot.id, { previous: editOf(bot), next });
  if (row.remote && saved.name !== bot.name) updateRemoteBots(workerId, [saved]);
}

/** The last face sent for each bot, by row. */
const picks = new Map<string, Promise<unknown>>();

/** Kept at once, apart from the edits that wait for Save. Picks for one bot go out in turn, so the last one stays. */
export async function pickFace(row: BotRow, face: BotFace): Promise<ProjectBot> {
  const { workerId, projectId } = row.place!;
  const before = picks.get(row.key);
  const sent = (async () => {
    await before;
    return (await workerApi(workerId)).changes.setFace(projectId, row.id, face);
  })();
  picks.set(
    row.key,
    sent.catch(() => undefined),
  );
  const saved = await sent;
  if (row.remote) updateRemoteBots(workerId, [saved]);
  return saved;
}

/** The face its worker has now. A form can have read the bot before the last pick. */
async function faceNow(row: BotRow): Promise<BotFace | undefined> {
  const { workerId, projectId } = row.place!;
  await picks.get(row.key);
  const { bots } = await (await workerApi(workerId)).directory(projectId);
  return bots.find(({ id }) => id === row.id)?.face;
}

interface Move {
  port: number;
  origin: Origin;
  projectName: string;
  row: BotRow;
  bot: ProjectBot;
  adapterId: string;
  next: BotEdit;
  target: string;
}

async function createThere({ port, origin, projectName, row, bot, adapterId, next, target }: Move) {
  const input: NewProjectBot = {
    name: next.name,
    instructions: next.instructions,
    adapterId,
    skills: next.skills,
    delegation: bot.delegation,
    face: await faceNow(row),
    ...(bot.model ? { model: bot.model } : {}),
  };
  if (target === origin.workerId) return addSpecialist(port, origin.projectId, input);
  return createOnWorker(target, origin, projectName, input);
}

/** A bot with no conversation moves by starting over on `target`. False when no project was chosen there. */
export async function moveBot(move: Move): Promise<boolean> {
  const { origin, row, next, target } = move;
  const made = await createThere(move);
  if (!made) return false;
  try {
    if (next.memory) {
      const { changes } = await workerApi(target);
      await changes.edit(made.projectId, made.id, { previous: editOf(made), next });
    }
    await removeBot(row, origin);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    throw new Error(
      `${next.name} is now on ${workerInSentence(workerLabel(target))}, but the first copy is still on ${workerInSentence(row.worker)}. ${reason}`.trim(),
    );
  }
  return true;
}
