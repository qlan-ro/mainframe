import { browserQuery } from './browser-query';
import { createChatQueueApi } from '@qlan-ro/mainframe-client-core/api/chat-queue';
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import * as http from './http';
export type { ChatConfigPatch, CreateChatBody } from '@qlan-ro/mainframe-client-core/api/chats';

export const {
  setChatConfig,
  getChatTurnHealth,
  getChatWorkflowRuns,
  getWorkflowAgentFiles,
  continueChatHere,
  recreateChatWorktree,
  continueChatInProjectRoot,
  getChat,
  chatExists,
  setChatTuning,
  resumeChat,
  trustWorkspace,
  getToolResultContent,
  listChats,
  createChat,
  renameChat,
  pinChat,
  archiveChat,
  unarchiveChat,
  unarchiveNativeSession,
  discardChat,
  cancelAgentOutboxEntry,
  retryAgentOutboxEntry,
  forkChat,
  openSideChat,
  switchChatProvider,
  getChatSegments,
} = createChatsApi(http, browserQuery, (url) => new URL(url).toString());

export type { InterruptOutcome, QueueCancelOutcome } from '@qlan-ro/mainframe-client-core/api/chat-queue';
export const {
  resumeQueuedMessages,
  sendHeldQueueNow,
  confirmQueuedMessage,
  interruptChat,
  interruptCodex,
  editQueuedMessage,
  cancelQueuedMessage,
} = createChatQueueApi(http);
