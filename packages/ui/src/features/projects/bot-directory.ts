import { useEffect, useMemo } from 'react';
import { NO_PROJECT } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { useDirectory, directBot, type Listing } from './bot-listings';
import type { BotDirectory, NewProjectBot, ProjectBot, ProjectInstructions } from '@qlan-ro/mainframe-types';
import { projectBots } from '@/lib/api/project-bots';
import { openSessionById } from '@/lib/session-nav';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { isWorkspace } from '@/lib/daemon/workspace';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { useProjectsStore } from '@/store/projects';
import { mfToast } from '@/lib/toast';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';
import { endOpening, takeTurn } from '../sessions/navigation-turn';
import { finishArchive } from '../sessions/sidebar/undo-archive';
import { useSwitchToWorker } from '../daemon/use-switch-to-worker';
import { workerInSentence } from '@/lib/daemon/local-target';
import { coordinatorHome, openHome, openRemoteBot } from './placement/open-placed';
import { WorkerUnavailable, workerLabel } from './placement/worker-client';
import type { RemoteBot } from './placement/placement-store';
import { useProjectSettings } from './project-settings-store';

const pending = new Map<string, Promise<BotDirectory>>();
let generation = 0;

export function resetBotDirectories() {
  generation++;
  pending.clear();
  useDirectory.setState({ entries: new Map() });
}

function update(id: string, listing: Listing) {
  useDirectory.setState(({ entries }) => ({ entries: new Map(entries).set(id, listing) }));
}

function directory(port: number, id: string, refresh = false): Promise<BotDirectory> {
  const running = pending.get(id);
  if (running) return running;
  const data = useDirectory.getState().entries.get(id)?.data;
  if (data && !refresh) return Promise.resolve(data);
  const request = projectBots
    .list(port, id)
    .then(
      (result) => {
        if (pending.get(id) === request) update(id, { data: result, loading: false });
        return result;
      },
      (error: unknown) => {
        if (pending.get(id) === request) update(id, { data, error: 'Couldn’t load bots.', loading: false });
        throw error;
      },
    )
    .finally(() => {
      if (pending.get(id) === request) pending.delete(id);
    });
  pending.set(id, request);
  update(id, { data, loading: true });
  return request;
}

export function useBotDirectory(id?: string) {
  const port = useDaemonPort();
  const entry = useDirectory((s) => (id ? s.entries.get(id) : undefined));
  useEffect(() => {
    if (id) void directory(port, id).catch(() => undefined);
  }, [id, port]);
  function reload() {
    if (id) void directory(port, id, true).catch(() => undefined);
  }
  return { ...entry, reload };
}

/** The active worker's bots without a project. A project worker has none. */
export function useProjectlessBots(): ProjectBot[] {
  const { data } = useBotDirectory(isWorkspace(getActiveDaemon().id) ? undefined : NO_PROJECT);
  return useMemo(() => data?.bots.filter((bot) => !bot.coordinator) ?? [], [data]);
}

export function useDirectBot(chatId?: string | null) {
  return useDirectory((s) => directBot(s.entries, chatId));
}

const projectName = (id: string) =>
  useProjectsStore.getState().projects.find((p) => p.id === id)?.name ?? 'this project';

function commitDirectory(id: string, data: BotDirectory) {
  pending.delete(id);
  update(id, { data, loading: false });
}

export async function saveInstructions(port: number, id: string, input: ProjectInstructions) {
  const version = generation;
  const result = await projectBots.save(port, id, input);
  if (version === generation) commitDirectory(id, result);
}

export async function addSpecialist(port: number, id: string, input: NewProjectBot) {
  const version = generation;
  const result = await projectBots.create(port, id, input);
  if (version !== generation) return;
  const data = useDirectory.getState().entries.get(id)?.data;
  if (data) commitDirectory(id, { ...data, bots: [...data.bots.filter((b) => b.id !== result.id), result] });
  void refreshBots(port, id);
  return result;
}

/** Reads the project's bots again after a change. */
export function refreshBots(port: number, id: string) {
  pending.delete(id);
  return directory(port, id, true).catch(() => undefined);
}

/** The bot's conversation on this worker, started when it has none. Undefined once `isCurrent` is false. */
async function conversationOf(port: number, id: string, bot: ProjectBot, adapterId: string, isCurrent: () => boolean) {
  if (bot.chatId) await finishArchive(getActiveDaemon().id, bot.chatId);
  if (!isCurrent()) return;
  const chat = await projectBots.open(port, id, bot.id, { adapterId: bot.adapterId ?? adapterId });
  if (!isCurrent()) return;
  const current = useDirectory.getState().entries.get(id)?.data;
  const reading = pending.has(id);
  if (current)
    commitDirectory(id, {
      ...current,
      bots: current.bots.map((b) => (b.id === bot.id ? { ...b, chatId: chat.id } : b)),
    });
  // The read under way carries a change made before, but may not know this chat yet.
  if (reading) void refreshBots(port, id);
  return chat.id;
}

/** False when something else was picked before it was on screen. */
async function openHere(port: number, id: string, bot: ProjectBot, adapterId: string, isCurrent: () => boolean) {
  const chatId = await conversationOf(port, id, bot, adapterId, isCurrent);
  if (!chatId) return false;
  if (await openSessionById(chatId, isCurrent)) return true;
  if (!isCurrent()) return false;
  throw new Error('Try opening the chat again.');
}

function useDefaultAdapterId() {
  const adapters = useAdapters();
  return resolveDefaultAdapterId(
    useSettingsStore((s) => s.general.defaultAdapterId),
    adapters,
  );
}

/** Opens a project's own page on the active worker, wherever its coordinator's conversation went. */
export function useOpenProjectPage() {
  const port = useDaemonPort();
  const adapterId = useDefaultAdapterId();
  return async (id: string, isCurrent: () => boolean): Promise<boolean> => {
    const version = generation;
    const bot = (await directory(port, id)).bots.find((b) => b.coordinator);
    const isHere = () => isCurrent() && version === generation;
    if (!isHere()) return false;
    if (!bot) throw new Error('This bot is unavailable.');
    return openHere(port, id, bot, adapterId, isHere);
  };
}

/** Finds the conversation of a project's coordinator on this worker, to write to it from elsewhere. */
export function useCoordinatorConversation() {
  const port = useDaemonPort();
  const adapterId = useDefaultAdapterId();
  return async (id: string): Promise<string | undefined> => {
    const version = generation;
    const isHere = () => version === generation;
    // Another device can have replaced it since the list was read.
    const bot = (await directory(port, id, true)).bots.find((b) => b.coordinator);
    if (!bot || !isHere()) return;
    const workerId = getActiveDaemon().id;
    const home = await coordinatorHome({ workerId, projectId: id }, bot.chatId);
    if (home !== workerId)
      throw new WorkerUnavailable(
        `This coordinator works on ${workerInSentence(workerLabel(home))}. Open its chat there to write to it.`,
      );
    return isHere() ? conversationOf(port, id, bot, adapterId, isHere) : undefined;
  };
}

/** Opens a bot where it lives: here, or on the worker its placement names (D57). */
export function useOpenBot() {
  const port = useDaemonPort();
  const adapterId = useDefaultAdapterId();
  const switchToWorker = useSwitchToWorker();
  return async (id: string, selected?: Pick<ProjectBot, 'id'> | RemoteBot) => {
    const isCurrent = takeTurn();
    const version = generation;
    const isHere = () => isCurrent() && version === generation;
    useProjectSettings.getState().close();
    try {
      if (selected && 'workerId' in selected)
        return void (await openRemoteBot(
          selected,
          { workerId: getActiveDaemon().id, projectId: id },
          switchToWorker,
          isCurrent,
        ));
      const list = await directory(port, id);
      if (!isHere()) return;
      const bot = list.bots.find((b) => (selected ? selected.id === b.id : b.coordinator));
      if (!bot) throw new Error('This bot is unavailable.');
      if (!bot.coordinator) return void (await openHere(port, id, bot, adapterId, isHere));
      await openHome({
        projectId: id,
        originName: projectName(id),
        homeChatId: bot.chatId,
        adapterId: bot.adapterId ?? adapterId,
        openHere: async () => void (await openHere(port, id, bot, adapterId, isHere)),
        switchToWorker,
        isCurrent,
      });
    } catch (error) {
      if (!isCurrent()) return;
      endOpening();
      mfToast.error('Couldn’t open the chat', {
        description: error instanceof Error ? error.message : undefined,
      });
    }
  };
}

export function useDirectoryEntries() {
  return useDirectory((s) => s.entries);
}
