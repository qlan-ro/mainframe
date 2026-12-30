import { browserQuery } from './browser-query';
import { createChatQueueApi } from '@qlan-ro/mainframe-client-core/api/chat-queue';
import { createChatsApi } from '@qlan-ro/mainframe-client-core/api/chats';
import * as http from './http';
export type { ChatConfigPatch } from '@qlan-ro/mainframe-client-core/api/chats';

export const {
  setChatConfig,
  getChatTurnHealth,
  getChatWorkflowRuns,
  getWorkflowAgentFiles,
  continueChatHere,
  recreateChatWorktree,
  continueChatInProjectRoot,
  continueChat,
  waitForMe,
  markChatRead,
  catchUp,
  waitForAnswer,
  changeDecision,
  getChat,
  chatExists,
  resumeChat,
  trustWorkspace,
  getToolResultContent,
  listChats,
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

export type { QueueCancelOutcome, QueueTakeBack } from '@qlan-ro/mainframe-client-core/api/chat-queue';
export const {
  resumeQueuedMessages,
  sendHeldQueueNow,
  confirmQueuedMessage,
  editQueuedMessage,
  cancelQueuedMessage,
  takeBackQueuedMessage,
  queuedMessageStatus,
} = createChatQueueApi(http);
