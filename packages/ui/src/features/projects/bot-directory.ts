import { useEffect } from 'react';
import { useDirectory, directBot, type Listing } from './bot-listings';
import type { BotDirectory, NewProjectBot, ProjectBot, ProjectInstructions } from '@qlan-ro/mainframe-types';
import { projectBots } from '@/lib/api/project-bots';
import { openSessionById } from '@/lib/session-nav';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { useProjectsStore } from '@/store/projects';
import { mfToast } from '@/lib/toast';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';
import { useDaemonSwitch } from '../daemon/active-daemon-context';
import { daemonTarget } from '../daemon/use-daemon-registry';
import { openHome, openRemoteBot } from './placement/open-placed';
import type { RemoteBot } from './placement/placement-store';
import { WorkerUnavailable } from './placement/worker-client';
import { useProjectSettings } from './project-settings-store';

const pending = new Map<string, Promise<BotDirectory>>();
let generation = 0;
let navigation = 0;

export function resetBotDirectories() {
  generation++;
  navigation++;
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
  void refreshBots(port, id, result.personal);
  return result;
}

/** Reads the project's bots again after a change, and every open project's after a change to a personal bot. */
export function refreshBots(port: number, id: string, personal?: boolean) {
  const projects = personal ? [...new Set([id, ...useDirectory.getState().entries.keys()])] : [id];
  return Promise.all(
    projects.map((project) => {
      pending.delete(project);
      return directory(port, project, true).catch(() => undefined);
    }),
  );
}

async function openHere(port: number, id: string, bot: ProjectBot, adapterId: string, turn: number) {
  const chat = await projectBots.open(port, id, bot.id, { adapterId: bot.adapterId ?? adapterId });
  if (turn !== navigation) return;
  const current = useDirectory.getState().entries.get(id)?.data;
  if (current)
    commitDirectory(id, {
      ...current,
      bots: current.bots.map((b) => (b.id === bot.id ? { ...b, chatId: chat.id } : b)),
    });
  if (!openSessionById(chat.id)) throw new Error('Try opening the conversation again.');
}

export function useSwitchToWorker() {
  const switchTo = useDaemonSwitch();
  return async (workerId: string) => {
    const target = await daemonTarget(workerId);
    if (!switchTo || !target) throw new WorkerUnavailable('That worker is no longer paired with this Mac.');
    await switchTo(target);
  };
}

/** Opens a bot where it lives: here, or on the worker its placement names (D57). */
export function useOpenBot() {
  const port = useDaemonPort();
  const adapters = useAdapters();
  const defaultId = useSettingsStore((s) => s.general.defaultAdapterId);
  const switchToWorker = useSwitchToWorker();
  return async (id: string, selected?: ProjectBot | RemoteBot) => {
    const turn = ++navigation;
    useProjectSettings.getState().close();
    const from = getActiveDaemon().id;
    const adapterId = resolveDefaultAdapterId(defaultId, adapters);
    try {
      if (selected && 'workerId' in selected)
        return void (await openRemoteBot(selected, { workerId: from, projectId: id }, switchToWorker));
      const list = await directory(port, id);
      if (turn !== navigation) return;
      const bot = list.bots.find((b) => (selected ? selected.id === b.id : b.coordinator));
      if (!bot) throw new Error('This bot is unavailable.');
      if (!bot.coordinator) return await openHere(port, id, bot, adapterId, turn);
      await openHome({
        projectId: id,
        originName: projectName(id),
        homeChatId: bot.chatId,
        adapterId: bot.adapterId ?? adapterId,
        openHere: () => openHere(port, id, bot, adapterId, turn),
        switchToWorker,
      });
    } catch (error) {
      // A switch to another worker resets the directories; its failures still need saying.
      if (turn === navigation || getActiveDaemon().id !== from || error instanceof WorkerUnavailable)
        mfToast.error('Couldn’t open conversation', {
          description: error instanceof Error ? error.message : undefined,
        });
    }
  };
}

export function useDirectoryEntries() {
  return useDirectory((s) => s.entries);
}
