/** The project's own page, its settings and new sessions, wherever the project is. */
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { mfToast } from '@/lib/toast';
import type { WorkerBot } from '../sessions/runtime/worker-sessions';
import { showAwaySession } from '../sessions/new-thread/away-session';
import { startOnArrival } from '../sessions/new-thread/arriving-draft';
import { endOpening, takeTurn } from '../sessions/navigation-turn';
import { isHere, type ProjectPlace, type SidebarProject } from '../sessions/sidebar/sidebar-projects';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { useOpenBot, useOpenProjectPage } from './bot-directory';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { openOnWorker, type Destination } from './placement/open-placed';
import { WorkerOffline } from './placement/worker-client';
import { useProjectSettings } from './project-settings-store';
import { ASSISTANT, coordinatorSlot, preferredWorker, usePlacement, type Origin } from './placement/placement-store';

const firstOnline = (places: readonly ProjectPlace[] = []) => places.find((place) => place.online) ?? places[0];

/**
 * The conversation a project's name leads to, whichever worker is active: the
 * one of its first place, or where the person put it from there. `undefined`
 * leaves it to the active worker.
 */
function homeOf(project: SidebarProject | undefined): Origin | undefined {
  const active = getActiveDaemon().id;
  const placement = usePlacement.getState();
  if (!project) {
    const pin = placement.pins[ASSISTANT] ?? { workerId: preferredWorker(placement), projectId: NO_PROJECT };
    return pin.workerId === active ? undefined : pin;
  }
  const place = firstOnline(project.places);
  if (!place || place.workerId === active) return undefined;
  const chosen = preferredWorker(placement, place);
  return placement.pins[coordinatorSlot(place)] ?? project.places?.find(({ workerId }) => workerId === chosen) ?? place;
}

/** Opens a bot's chat on another worker. One that is known there gets the page of an offline worker's session. */
function useOpenThere() {
  const switchToWorker = useSwitchToWorker();
  return async (to: Destination, chatId?: string | null) => {
    const isCurrent = takeTurn();
    try {
      await openOnWorker(to, switchToWorker, isCurrent);
    } catch (error) {
      if (!isCurrent()) return;
      endOpening();
      if (chatId && error instanceof WorkerOffline)
        return showAwaySession({ workerId: to.workerId, projectId: to.projectId, chatId });
      mfToast.error('Couldn’t open the chat', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };
}

export function useOpenProjectHome() {
  const openHere = useOpenBot();
  const openThere = useOpenThere();
  return async (project?: SidebarProject) => {
    const home = homeOf(project);
    if (!home) return openHere(project?.id ?? NO_PROJECT);
    await openThere({ workerId: home.workerId, projectId: home.projectId });
  };
}

/** A bot's own chat, started when it has none, on the worker that has the bot. */
export function useOpenBotThere() {
  const openHere = useOpenBot();
  const openThere = useOpenThere();
  return (workerId: string, { id, projectId, chatId }: WorkerBot) =>
    workerId === getActiveDaemon().id
      ? openHere(projectId, { id })
      : openThere({ workerId, projectId, botId: id }, chatId);
}

/** Where the person has to switch to for the settings of a project the active worker doesn't have. */
export const settingsPlace = (project: SidebarProject): ProjectPlace | undefined =>
  isHere(project) ? undefined : firstOnline(project.places);

/** The settings page covers the project's own page, so that opens first. */
export function useOpenProjectSettings() {
  const openHere = useOpenProjectPage();
  const switchToWorker = useSwitchToWorker();
  return async (project: SidebarProject) => {
    const place = settingsPlace(project);
    const isCurrent = takeTurn();
    try {
      if (place) await openOnWorker(place, switchToWorker, isCurrent);
      else if (!(await openHere(project.id, isCurrent))) return;
      useProjectSettings.getState().open(place?.projectId ?? project.id);
    } catch (error) {
      if (!isCurrent()) return;
      endOpening();
      mfToast.error('Couldn’t open project settings', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };
}

/** For a project the active worker doesn't have. */
export function useStartElsewhere() {
  const switchToWorker = useSwitchToWorker();
  return async (project: SidebarProject) => {
    const place = firstOnline(project.places);
    if (!place) return;
    const { workerId, projectId } = place;
    const isCurrent = takeTurn();
    startOnArrival({ workerId, projectId, isCurrent });
    try {
      await switchToWorker(workerId, isCurrent);
    } catch (error) {
      if (isCurrent())
        mfToast.error('Couldn’t start a session', { description: error instanceof Error ? error.message : undefined });
    }
  };
}
