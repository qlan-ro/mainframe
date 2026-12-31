import type {
  BotDirectory,
  BotEditUpdate,
  BotFace,
  BotSkill,
  ConsultDraftChoice,
  ConsultRequest,
  CoordinatorReplacement,
  DelegationUpdate,
  HandoffDecision,
  HandoffProposal,
  HomeConsult,
  Chat,
  NewProjectBot,
  ProjectBot,
  ProjectInstructions,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

/** In place of a project: the personal assistant and the person's bots without a project. */
export const NO_PROJECT = 'mainframe-no-project';

/** Undecided, or approved without the bot having started. */
export const isOpenHandoff = ({ status, chatId }: HandoffProposal) =>
  status === 'pending' || (status === 'approved' && !chatId);

export function createProjectBotsApi(http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request'>) {
  function directory(port: number, project: string) {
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
    edit: (port: number, project: string, bot: string, input: BotEditUpdate) =>
      http.request<ProjectBot>('PUT', recipient(port, project, bot), input),
    remove: (port: number, project: string, bot: string) =>
      http.request<ProjectBot>('DELETE', recipient(port, project, bot)),
    setFace: (port: number, project: string, bot: string, face: BotFace) =>
      http.request<ProjectBot>('PUT', `${recipient(port, project, bot)}/face`, { face }),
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
      input: HandoffDecision,
    ) =>
      http.request<HandoffProposal>(
        'POST',
        `${directory(port, project)}/handoffs/${encodeURIComponent(id)}/${decision}`,
        input,
      ),
    /** The chat an approved proposal runs in on another worker. A later report keeps the first one's chat. */
    handoffStarted: (port: number, project: string, id: string, input: { homeChatId: string; chatId: string }) =>
      http.request<HandoffProposal>(
        'POST',
        `${directory(port, project)}/handoffs/${encodeURIComponent(id)}/started`,
        input,
      ),
  };
}
