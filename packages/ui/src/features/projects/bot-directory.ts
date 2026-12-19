import { useEffect } from 'react';
import { create } from 'zustand';
import type { BotDirectory, NewProjectBot, ProjectBot, ProjectInstructions } from '@qlan-ro/mainframe-types';
import { projectBots } from '@/lib/api/project-bots';
import { openSessionById } from '@/lib/session-nav';
import { useAdapters } from '@/store/adapters';
import { useSettingsStore } from '@/store/settings';
import { mfToast } from '@/lib/toast';
import { useDaemonPort } from '../sessions/runtime/daemon-port-context';
import { resolveDefaultAdapterId } from '../sessions/new-thread/default-adapter';

type Listing = { data?: BotDirectory; error?: string; loading: boolean };
const useDirectory = create<{ entries: Map<string, Listing> }>(() => ({ entries: new Map() }));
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
  return useDirectory((s) => {
    if (!chatId) return;
    for (const entry of s.entries.values()) {
      const match = entry.data?.bots.find((bot) => bot.chatId === chatId);
      if (match) return match;
    }
  });
}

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
  void directory(port, id, true).catch(() => undefined);
  return result;
}

export function useOpenBot() {
  const port = useDaemonPort();
  const adapters = useAdapters();
  const defaultId = useSettingsStore((s) => s.general.defaultAdapterId);
  return async (id: string, selected?: ProjectBot) => {
    const turn = ++navigation;
    try {
      const list = await directory(port, id);
      if (turn !== navigation) return;
      const bot = list.bots.find((b) => (selected ? selected.id === b.id : b.coordinator));
      if (!bot) throw new Error('This bot is unavailable.');
      const adapterId = bot.adapterId ?? resolveDefaultAdapterId(defaultId, adapters);
      const chat = await projectBots.open(port, id, bot.id, { adapterId });
      if (turn !== navigation) return;
      const current = useDirectory.getState().entries.get(id)?.data ?? list;
      commitDirectory(id, {
        ...current,
        bots: current.bots.map((b) => (b.id === bot.id ? { ...b, chatId: chat.id } : b)),
      });
      if (!openSessionById(chat.id)) throw new Error('Try opening the conversation again.');
    } catch (error) {
      if (turn === navigation)
        mfToast.error('Couldn’t open conversation', {
          description: error instanceof Error ? error.message : undefined,
        });
    }
  };
}

export function useDirectoryEntries() {
  return useDirectory((s) => s.entries);
}
