/** What an assistant's chat shows of its automations: what it proposed, and the runs that found nothing new. */
import type { AssistantAutomations, AutomationProposal } from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export type ProposalDecision = 'accept' | 'decline';

export function createAssistantAutomationsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  const at = (chatId: string) => `${http.apiBase()}/api/chats/${encodeURIComponent(chatId)}/automation-proposals`;
  return {
    list: (chatId: string) => http.request<AssistantAutomations>('GET', at(chatId)),
    decide: (chatId: string, id: string, decision: ProposalDecision) =>
      http.request<AutomationProposal>('POST', `${at(chatId)}/${encodeURIComponent(id)}/${decision}`),
  };
}
