import type {
  AutomationUpdateInput,
  GeneralConfigPatch,
  LaunchConfiguration,
  SwitchProviderBody,
} from '@qlan-ro/mainframe-types';
import type { UploadAttachmentItem } from '@qlan-ro/mainframe-client-core/api/attachments';
import { createAutomationsApi } from '@qlan-ro/mainframe-client-core/api/automations';
import { createProjectsApi } from '@qlan-ro/mainframe-client-core/api/projects';
import { createCredentialsApi } from '@qlan-ro/mainframe-client-core/api/credentials';
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import { createAdaptersApi } from '@qlan-ro/mainframe-client-core/api/adapters';
import { createSettingsApi } from '@qlan-ro/mainframe-client-core/api/settings';
import { createCommandsApi } from '@qlan-ro/mainframe-client-core/api/commands';
import { createSkillsApi } from '@qlan-ro/mainframe-client-core/api/skills';
import { createAgentsApi } from '@qlan-ro/mainframe-client-core/api/agents';
import { createDeviceAuthApi } from '@qlan-ro/mainframe-client-core/api/device-auth';
import { createLaunchApi } from '@qlan-ro/mainframe-client-core/api/launch';
import { createAttachmentsApi } from '@qlan-ro/mainframe-client-core/api/attachments';
import { createChatQueueApi } from '@qlan-ro/mainframe-client-core/api/chat-queue';
import { createToolImagesApi } from '@qlan-ro/mainframe-client-core/api/tool-images';
import { createFilesApi } from '@qlan-ro/mainframe-client-core/api/files';
import { createBackgroundTasksApi } from '@qlan-ro/mainframe-client-core/api/background-tasks';
import { createComputerApi } from '@qlan-ro/mainframe-client-core/api/computer';
import { createSessionTranscriptsApi } from '@qlan-ro/mainframe-client-core/api/session-transcripts';
import { createMentionsApi } from '@qlan-ro/mainframe-client-core/api/mentions';
import { createQuotaApi } from '@qlan-ro/mainframe-client-core/api/quota';
import { createCliUpdateApi } from '@qlan-ro/mainframe-client-core/api/cli-update';
import { createProjectBotsApi } from '@qlan-ro/mainframe-client-core/api/project-bots';
import { createSessionMovesApi } from '@qlan-ro/mainframe-client-core/api/session-moves';
import { createHandoffArrivalsApi, createHandoffSourceApi } from '@qlan-ro/mainframe-client-core/api/person-handoffs';
import { createChatShareApi } from '@qlan-ro/mainframe-client-core/api/chat-share';
import type { GitScope } from '@qlan-ro/mainframe-client-core/api/git-types';
import { withDaemon } from './daemon-http';
import { isProviderQuota } from './quota-format';
import { isProviderCliStatus } from './cli-update-format';

export { ApiRequestError } from '@qlan-ro/mainframe-client-core/api/http';
export { isToolImageReference } from '@qlan-ro/mainframe-client-core/api/tool-images';
export type { TranscriptResolution } from '@qlan-ro/mainframe-types';

const createQuery = (init?: Record<string, string>) => new URLSearchParams(init);

export const getProjects = () =>
  withDaemon((http, fetchChecked) => createProjectsApi(http, fetchChecked).getProjects(0));

export const getChats = (recent = 100, focused?: string | null) =>
  withDaemon((http) =>
    createChatsApi(http, createQuery, (url) => url).listChats(0, {
      includeTemporary: true,
      recent,
      keep: focused ? [focused] : [],
    }),
  );

export const discardChat = (chatId: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).discardChat(0, chatId));

export const pinChat = (id: string, pinned: boolean) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).pinChat(0, id, pinned));

export const getPendingRequest = (id: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).getPendingRequest(0, id));

export const searchChatText = (ids: string[], query: string, signal: AbortSignal) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).searchChatText(0, ids, query, signal));

export const checkArchive = (chatId: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).checkArchive(0, chatId));
export const archiveChat = (chatId: string, deleteWorktree: boolean, changedCopies: string[]) =>
  withDaemon((http) =>
    createChatsApi(http, createQuery, (url) => url).archiveChat(0, chatId, deleteWorktree, changedCopies),
  );

export const getChat = (chatId: string, assertActiveServer?: () => void) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).getChat(0, chatId), assertActiveServer);

/** Where the chat went on, or null while it is still here. */
export const getMoveLink = (chatId: string) => withDaemon((http) => createSessionMovesApi(http, 0).status(chatId));

export const getOutgoingHandoffs = () =>
  withDaemon((http) => createHandoffArrivalsApi(http, 0).list()).then(({ outgoing }) => outgoing);

export const releaseHandoff = (chatId: string, offerId: string) =>
  withDaemon((http) => createHandoffSourceApi(http, 0).release(chatId, offerId));

export const getChatShare = (projectId: string, chatId: string) =>
  withDaemon((http) => createChatShareApi(http).status(0, projectId, chatId));

export const getProjectBots = (projectId: string) =>
  withDaemon((http) => createProjectBotsApi(http).list(0, projectId));

export const cancelAgentOutboxEntry = (chatId: string, entryId: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).cancelAgentOutboxEntry(0, chatId, entryId));

export const retryAgentOutboxEntry = (chatId: string, entryId: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).retryAgentOutboxEntry(0, chatId, entryId));

export const getChatSegments = (chatId: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).getChatSegments(0, chatId));

export const switchChatProvider = (chatId: string, body: SwitchProviderBody) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).switchChatProvider(0, chatId, body));

export const getEnvKeys = (chatId: string) => withDaemon((http) => createCredentialsApi(http).envKeys(chatId));

export const fillEnvKey = (id: string, value: string) =>
  withDaemon((http) => createCredentialsApi(http).fillEnvKey(id, value));

export const skipEnvKey = (id: string) => withDaemon((http) => createCredentialsApi(http).skipEnvKey(id));

export const continueChat = (chatId: string, adapterId?: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).continueChat(0, chatId, adapterId));

export const waitForMe = (chatId: string, wait: boolean) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).waitForMe(0, chatId, wait));

export const markChatRead = (chatId: string, unreadAt: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).markChatRead(0, chatId, unreadAt));

export const catchUp = (chatId: string) =>
  withDaemon((http) => createChatsApi(http, createQuery, (url) => url).catchUp(0, chatId));

export const getAdapters = () => withDaemon((http) => createAdaptersApi(http, createQuery).getAdapters(0));

export const getCliDefaults = (adapterId: string, projectId?: string, chatId?: string) =>
  withDaemon((http) => createAdaptersApi(http, createQuery).getCliDefaults(0, adapterId, projectId, chatId));

export const getProviderSettings = () => withDaemon((http) => createSettingsApi(http).getProviderSettings(0));

export const getGeneralSettings = () => withDaemon((http) => createSettingsApi(http).getGeneralSettings(0));

export const updateGeneralSettings = (patch: GeneralConfigPatch) =>
  withDaemon((http) => createSettingsApi(http).updateGeneralSettings(0, patch));

export const getCommands = () => withDaemon((http) => createCommandsApi(http).getCommands(0));

export const getSkills = (adapterId: string, projectPath: string) =>
  withDaemon((http) => createSkillsApi(http, createQuery).getSkills(0, adapterId, projectPath));

export const getAgents = (adapterId: string, projectPath: string) =>
  withDaemon((http) => createAgentsApi(http, createQuery).getAgents(0, adapterId, projectPath));

export const getAuthStatus = () => withDaemon((http) => createDeviceAuthApi(http).getAuthStatus());

/** `scope` is a chat, or the folder the launches run in. */
export const getLaunchStatus = (projectId: string, scope?: string | GitScope) =>
  withDaemon((http) => createLaunchApi(http).fetchLaunchStatuses(0, projectId, scope));

export const attachLaunchTerminal = (scope: string, name: string) =>
  withDaemon((http) => createLaunchApi(http).launchTerminal(0, scope, name).attach());

export const writeLaunchTerminal = (scope: string, name: string, run: string, data: string) =>
  withDaemon((http) => createLaunchApi(http).launchTerminal(0, scope, name).write({ run, data }));

export const startLaunch = (projectId: string, name: string, chatId?: string) =>
  withDaemon((http) => createLaunchApi(http).startLaunchConfig(0, projectId, name, chatId));

export const stopLaunch = (projectId: string, name: string, chatId?: string) =>
  withDaemon((http) => createLaunchApi(http).stopLaunchConfig(0, projectId, name, chatId));

export interface LaunchConfigRow {
  name: string;
  command: string;
  preview: boolean;
  source?: LaunchConfiguration['source'];
  /** Runs without a config, which was removed or deleted with its worktree: it can only be stopped. */
  unlisted?: boolean;
}

export const getLaunchConfigs = (projectId: string, chatId?: string): Promise<LaunchConfigRow[]> =>
  withDaemon((http) => createLaunchApi(http).fetchLaunchConfigs(0, projectId, chatId)).then((configs) =>
    (configs ?? []).map((config) => ({
      name: config.name,
      command: `${config.runtimeExecutable} ${config.runtimeArgs.join(' ')}`,
      preview: config.preview === true,
      source: config.source,
    })),
  );

export const uploadAttachments = (
  chatId: string,
  attachments: UploadAttachmentItem[],
  assertActiveServer?: () => void,
) => withDaemon((http) => createAttachmentsApi(http).saveAttachments(0, chatId, attachments), assertActiveServer);

export const removeAttachment = (chatId: string, attachmentId: string, assertActiveServer?: () => void) =>
  withDaemon((http) => createAttachmentsApi(http).removeAttachment(0, chatId, attachmentId), assertActiveServer);

export const getQueuedAttachment = (chatId: string, attachmentId: string) =>
  withDaemon((http) => createAttachmentsApi(http).getAttachment(0, chatId, attachmentId));

export const resumeQueuedMessages = (chatId: string) =>
  withDaemon((http) => createChatQueueApi(http).resumeQueuedMessages(0, chatId));

export const sendHeldQueueNow = (chatId: string, messageId: string) =>
  withDaemon((http) => createChatQueueApi(http).sendHeldQueueNow(0, chatId, messageId));

/** A refused message goes out again when it is saved, changed or not. */
export const retryQueuedMessage = (chatId: string, messageId: string, content: string) =>
  withDaemon((http) => createChatQueueApi(http).editQueuedMessage(0, chatId, messageId, content));

export const confirmQueuedMessage = (chatId: string, messageId: string) =>
  withDaemon((http) => createChatQueueApi(http).confirmQueuedMessage(0, chatId, messageId));

export const getToolImage = (uri: string) =>
  withDaemon((http) => createToolImagesApi(http, () => () => {}).getToolImage(uri));

export const searchFiles = (projectId: string, query: string, limit = 20, chatId?: string) =>
  withDaemon((http) => createFilesApi(http, createQuery).searchFiles(0, projectId, query, chatId, { limit })).then(
    (files) => files.map(({ name, path, type }) => ({ name, path, type })),
  );

export const getAutomationRun = (runId: string) =>
  withDaemon((http) => createAutomationsApi(http).getAutomationRun(runId));
export const getAutomation = (id: string) => withDaemon((http) => createAutomationsApi(http).getAutomation(id));
export const updateAutomation = (id: string, input: AutomationUpdateInput) =>
  withDaemon((http) => createAutomationsApi(http).updateAutomation(id, input));
export const listAutomationActions = () => withDaemon((http) => createAutomationsApi(http).listAutomationActions());
export const startAutomationRun = (id: string) =>
  withDaemon((http) => createAutomationsApi(http).startAutomationRun(id));
export const cancelAutomationRun = (runId: string) =>
  withDaemon((http) => createAutomationsApi(http).cancelAutomationRun(runId));

export const cancelDelegatedTask = (chatId: string, taskId: string) =>
  withDaemon((http, fetchChecked) => createBackgroundTasksApi(http, fetchChecked).cancelDelegatedTask(chatId, taskId));

export const getComputerState = (chatId: string) => withDaemon((http) => createComputerApi(http).state(chatId));

export const stopComputer = (chatId: string) => withDaemon((http) => createComputerApi(http).stop(chatId));

export const resolveSessionTranscripts = (chatIds: string[]) =>
  withDaemon((http) => createSessionTranscriptsApi(http).resolveSessionTranscripts(0, chatIds));

export const addMention = (
  chatId: string,
  kind: 'file' | 'agent',
  name: string,
  path?: string,
  assertActiveServer?: () => void,
) => withDaemon((http) => createMentionsApi(http).addMention(chatId, kind, name, path), assertActiveServer);

export const getProviderQuota = (id: string) =>
  withDaemon((http) => createQuotaApi(http).getQuota(id)).then((quota) => (isProviderQuota(quota) ? quota : null));

export const refreshProviderQuota = (id: string) =>
  withDaemon((http) => createQuotaApi(http).refreshQuota(id)).then((quota) => (isProviderQuota(quota) ? quota : null));

export const getProviderCliStatuses = () =>
  withDaemon((http) => createCliUpdateApi(http).getProviderCliStatuses(0)).then((list) =>
    Array.isArray(list) ? list.filter(isProviderCliStatus) : [],
  );

export const checkProviderCli = (id: string) =>
  withDaemon((http) => createCliUpdateApi(http).checkProviderCliUpdate(id, 0));

export const updateProviderCli = (id: string) =>
  withDaemon((http) => createCliUpdateApi(http).updateProviderCli(id, 0));
