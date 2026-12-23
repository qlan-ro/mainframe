import type {
  BotDirectory,
  BotEditUpdate,
  BotSkill,
  BotSettingsUpdate,
  ConsultDraftChoice,
  ConsultRequest,
  CoordinatorReplacement,
  DelegationUpdate,
  HandoffProposal,
  HomeConsult,
  Chat,
  NewProjectBot,
  ProjectBot,
  ProjectInstructions,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

export const MY_WORK = 'mainframe-no-project';

export function createProjectBotsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  function directory(port: number, project: string) {
    if (project === MY_WORK) return `${http.apiBase(port)}/api/my-work`;
    return `${http.apiBase(port)}/api/projects/${encodeURIComponent(project)}/bots`;
  }
  function recipient(port: number, project: string, bot: string) {
    return `${directory(port, project)}/${encodeURIComponent(bot)}`;
  }
  return {
    list: (port: number, project: string) => http.request<BotDirectory>('GET', directory(port, project)),
    create: (port: number, project: string, input: NewProjectBot) =>
      http.request<ProjectBot>('POST', directory(port, project), input),
    skills: (port: number, project: string, adapterId: string) =>
      http.request<BotSkill[]>('GET', `${directory(port, project)}/skills?adapterId=${encodeURIComponent(adapterId)}`),
    save: (port: number, project: string, input: ProjectInstructions) =>
      http.request<BotDirectory>('PUT', `${directory(port, project)}/instructions`, input),
    saveSettings: (port: number, project: string, bot: string, input: BotSettingsUpdate) =>
      http.request<ProjectBot>('PUT', `${recipient(port, project, bot)}/settings`, input),
    edit: (port: number, project: string, bot: string, input: BotEditUpdate) =>
      http.request<ProjectBot>('PUT', recipient(port, project, bot), input),
    remove: (port: number, project: string, bot: string) =>
      http.request<ProjectBot>('DELETE', recipient(port, project, bot)),
    setDelegation: (port: number, project: string, input: DelegationUpdate) =>
      http.request<ProjectBot>('PUT', `${directory(port, project)}/delegation`, input),
    replaceCoordinator: (port: number, project: string, input: CoordinatorReplacement) =>
      http.request<ProjectBot>('POST', `${directory(port, project)}/coordinator`, input),
    open: (port: number, project: string, bot: string, options: { adapterId?: string; model?: string }) =>
      http.request<Chat>('POST', `${recipient(port, project, bot)}/conversation`, options),
    consults: (port: number, project: string, homeChatId: string) =>
      http.request<HomeConsult[]>(
        'GET',
        `${directory(port, project)}/consults?homeChatId=${encodeURIComponent(homeChatId)}`,
      ),
    consultDrafts: (port: number, project: string, homeChatId: string) =>
      http.request<ConsultDraftChoice[]>(
        'GET',
        `${directory(port, project)}/consult-drafts?homeChatId=${encodeURIComponent(homeChatId)}`,
      ),
    consult: (port: number, project: string, bot: string, input: ConsultRequest) =>
      http.request<{ chatId: string }>('POST', `${recipient(port, project, bot)}/consult`, input),
    handoffs: (port: number, project: string, homeChatId: string) =>
      http.request<HandoffProposal[]>(
        'GET',
        `${directory(port, project)}/handoffs?homeChatId=${encodeURIComponent(homeChatId)}`,
      ),
    decideHandoff: (
      port: number,
      project: string,
      id: string,
      decision: 'approve' | 'decline',
      homeChatId: string,
      messageId?: string,
    ) =>
      http.request<HandoffProposal>(
        'POST',
        `${directory(port, project)}/handoffs/${encodeURIComponent(id)}/${decision}`,
        { homeChatId, messageId },
      ),
  };
}
