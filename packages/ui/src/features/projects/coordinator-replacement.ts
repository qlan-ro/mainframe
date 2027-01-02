import { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
import type { CoordinatorReplacement } from '@qlan-ro/mainframe-types';
import { workerProject } from './placement/open-placed';
import { coordinatorSlot, originKey, preferredWorker, usePlacement, type Origin } from './placement/placement-store';
import { workerApi, type WorkerApi } from './placement/worker-client';

export async function coordinatorBusy(api: WorkerApi, chatId: string | null) {
  if (!chatId) return false;
  try {
    const chat = await api.chat(chatId);
    return chat.isRunning || chat.displayStatus === 'waiting';
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 404) return false;
    throw error;
  }
}

async function replacementPlaces(origin: Origin, projectName: string) {
  const placement = usePlacement.getState();
  const slot = coordinatorSlot(origin);
  const places = new Map<string, Origin>();
  for (const place of [placement.pins[slot], placement.opened[slot]]) {
    if (place) places.set(originKey(place), place);
  }
  const workerId = preferredWorker(placement, origin);
  if (workerId !== origin.workerId) {
    const projectId = await workerProject(workerId, origin, projectName, true);
    if (projectId) {
      const place = { workerId, projectId };
      places.set(originKey(place), place);
    } else if (preferredWorker(usePlacement.getState(), origin) !== origin.workerId) {
      throw new Error('Choose a project on the other worker to replace its coordinator.');
    }
  }
  places.delete(originKey(origin));
  return [...places.values(), origin];
}

export type ReplacementProgress = Map<string, { previousId: string; appliedName?: string }>;

export async function prepareReplacement(
  origin: Origin,
  projectName: string,
  previousId: string,
  progress: ReplacementProgress,
) {
  const places = await replacementPlaces(origin, projectName);
  const targets = await Promise.all(
    places.map(async (place) => {
      const api = await workerApi(place.workerId);
      const { bots, coordinatorRevision } = await api.directory(place.projectId);
      const bot = bots.find((item) => item.coordinator && !item.removedAt);
      if (!bot) throw new Error('This project has no coordinator.');
      if (await coordinatorBusy(api, bot.chatId)) throw new Error('Wait for the coordinator to finish first.');
      const key = originKey(place);
      const last = progress.get(key) ?? { previousId: place === origin ? previousId : bot.id };
      return { key, api, projectId: place.projectId, last, bot, coordinatorRevision };
    }),
  );
  return async (input: Omit<CoordinatorReplacement, 'previousId'>) => {
    for (const { key, api, projectId, last, bot, coordinatorRevision } of targets) {
      const applied = input.cloudRevision === undefined || input.cloudRevision === coordinatorRevision;
      if (applied && last.appliedName === input.name && last.previousId === bot.id) continue;
      // A lost response must retry the same previousId until the worker confirms its replacement.
      progress.set(key, last);
      const saved = await api.changes.replaceCoordinator(projectId, { ...input, previousId: last.previousId });
      progress.set(key, { previousId: saved.id, appliedName: saved.name });
    }
  };
}
