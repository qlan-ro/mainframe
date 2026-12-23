import type { BotEdit, NewProjectBot, ProjectBot } from '@qlan-ro/mainframe-types';
import { addSpecialist } from '../bot-directory';
import { boundProject } from '../placement/choose-project';
import { createOnWorker } from '../placement/open-placed';
import { removeRemoteBot, type Origin } from '../placement/placement-store';
import { workerApi, workerLabel } from '../placement/worker-client';
import type { BotRow } from './bot-rows';

/** Removes a private bot where it lives and forgets where it was. Its conversations stay on that worker. */
export async function removeBot(row: BotRow, origin: Origin): Promise<void> {
  if (!row.place) return;
  const { workerId, projectId } = row.place;
  if (row.state !== 'missing') await (await workerApi(workerId)).changes.remove(projectId, row.id);
  if (row.remote) removeRemoteBot(origin, workerId, row.id);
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
    name: bot.name,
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
    const projectId = target === origin.workerId ? origin.projectId : boundProject(target, origin);
    if (next.memory && projectId) {
      const previous = { instructions: made.instructions, skills: made.skills, memory: made.memory };
      await (await workerApi(target)).changes.edit(projectId, made.id, { previous, next });
    }
    await removeBot(row, origin);
  } catch (error) {
    const reason = error instanceof Error ? error.message : '';
    throw new Error(
      `${bot.name} is now on ${workerLabel(target)}, but the first copy is still on ${row.worker}. ${reason}`.trim(),
    );
  }
  return true;
}
