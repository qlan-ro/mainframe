/** What each assistant's chat has of its automations, as the active worker last listed it. */
import { useCallback, useEffect, useMemo } from 'react';
import { create } from 'zustand';
import {
  createAssistantAutomationsApi,
  type ProposalDecision,
} from '@qlan-ro/mainframe-client-core/api/assistant-automations';
import type { AssistantAutomations, AutomationProposal, AutomationQuietRun } from '@qlan-ro/mainframe-types';
import { apiBase, request } from '@/lib/api/http';
import { getActiveDaemon } from '@/lib/daemon/active-daemon';
import { useReread } from '@/features/projects/consults/use-reread';
import { useAutomationsStore } from '@/features/automations/data/use-automations-store';
import { useAutomationsNav } from '@/features/automations/data/use-automations-nav';
import { isRunningFromState, useChatExtrasSelector } from '@/features/chat/runtime/chat-extras';

const api = createAssistantAutomationsApi({ apiBase, request });
const useLists = create<Record<string, AssistantAutomations>>(() => ({}));
const NONE: AutomationQuietRun[] = [];
const keyOf = (chatId: string) => JSON.stringify([getActiveDaemon().id, chatId]);

/** A list that is asked for later wins over one that answers later. */
const asked = new Map<string, number>();

export async function readAutomations(chatId: string): Promise<void> {
  const key = keyOf(chatId);
  const turn = (asked.get(key) ?? 0) + 1;
  asked.set(key, turn);
  try {
    const list = await api.list(chatId);
    if (asked.get(key) === turn) useLists.setState({ [key]: list });
  } catch (error) {
    console.warn('[assistant-automations] could not read what the assistant proposed', error);
  }
}

/** Keeps an assistant's chat up to date: another device decides, and a run ends, without a turn here. */
export function useAssistantAutomations(chatId: string, on: boolean): readonly AutomationQuietRun[] {
  const running = useChatExtrasSelector((extras) => extras !== undefined && isRunningFromState(extras.state));
  const matters = useCallback((chat: { id: string }) => on && !running && chat.id === chatId, [on, running, chatId]);
  const [changes] = useReread(matters);
  useEffect(() => {
    if (on && !running) void readAutomations(chatId);
  }, [on, chatId, running, changes]);
  return useLists((lists) => (on ? lists[keyOf(chatId)]?.quietRuns : undefined)) ?? NONE;
}

/** The proposal as the worker has it. One made in the running turn is read at once. */
export function useProposal(chatId: string | undefined, id: string | undefined): AutomationProposal | undefined {
  const found = useLists((lists) => (chatId ? lists[keyOf(chatId)]?.proposals.find((p) => p.id === id) : undefined));
  const unknown = !found;
  useEffect(() => {
    if (chatId && id && unknown) void readAutomations(chatId);
  }, [chatId, id, unknown]);
  const known = useAutomationsStore((s) =>
    s.libraries.all?.definitions.find((definition) => definition.id === found?.automationId),
  );
  return useMemo(() => {
    if (!found?.automation || !known || known.updatedAt <= found.automation.updatedAt) return found;
    return { ...found, automation: known };
  }, [found, known]);
}

/** Decides on the worker, and shows the result here and in Automations. */
export async function decideProposal(chatId: string, id: string, decision: ProposalDecision): Promise<void> {
  const worker = getActiveDaemon().id;
  try {
    const { action, status, automation, automationId } = await api.decide(chatId, id, decision);
    if (getActiveDaemon().id !== worker || status !== 'accepted') return;
    if (automation) useAutomationsStore.getState().patchDefinition(automation);
    if (action !== 'delete') return;
    useAutomationsStore.getState().removeDefinition(automationId);
    useAutomationsNav.getState().forget(automationId);
  } finally {
    if (getActiveDaemon().id === worker) await readAutomations(chatId);
  }
}
