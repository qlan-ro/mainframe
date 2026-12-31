import { workerInSentence } from '@/lib/daemon/local-target';
import type { BotEdit, BotFace, NewProjectBot, ProjectBot } from '@qlan-ro/mainframe-types';
import { addSpecialist } from '../bot-directory';
import { createOnWorker } from '../placement/open-placed';
import { removeRemoteBot, renameRemoteBot, type Origin } from '../placement/placement-store';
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
export async function saveBot(row: BotRow, origin: Origin, bot: ProjectBot, next: BotEdit): Promise<void> {
  const { workerId, projectId } = row.place!;
  const saved = await (await workerApi(workerId)).changes.edit(projectId, bot.id, { previous: editOf(bot), next });
  if (row.remote && saved.name !== bot.name) renameRemoteBot(origin, workerId, bot.id, saved.name);
}

/** Kept at once, apart from the edits that wait for Save. */
export async function pickFace(row: BotRow, face: BotFace): Promise<void> {
  const { workerId, projectId } = row.place!;
  await (await workerApi(workerId)).changes.setFace(projectId, row.id, face);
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

function createThere({ port, origin, projectName, bot, adapterId, next, target }: Move) {
  const input: NewProjectBot = {
    name: next.name,
    instructions: next.instructions,
    adapterId,
    skills: next.skills,
    delegation: bot.delegation,
    ...(bot.model ? { model: bot.model } : {}),
  };
  if (target === origin.workerId) return addSpecialist(port, origin.projectId, input);
  return createOnWorker(target, origin, projectName, input);
}

/** A bot with no conversation moves by starting over on `target`. False when no project was chosen there. */
export async function moveBot(move: Move): Promise<boolean> {
  const { origin, row, bot, next, target } = move;
  const made = await createThere(move);
  if (!made) return false;
  try {
    const { changes } = await workerApi(target);
    await changes.setFace(made.projectId, made.id, bot.face);
    if (next.memory) {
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
