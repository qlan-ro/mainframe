import { chatUpdatedNeedsAttention } from '@qlan-ro/mainframe-client-core/sessions/view-model/session-unread';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { useSandboxStore } from '../store/sandbox';
import { applyProviderQuota } from '../store/quota';
import { applyProviderCliStatus } from '../store/cli-update';
import { isProviderCliStatus } from './cli-update-format';
import { isProviderQuota } from './quota-format';

export function routeEvent(event: DaemonEvent): void {
  switch (event.type) {
    case 'delegated_task.updated':
      useChatsStore.getState().applyDelegatedTask(event.task);
      break;

    case 'provider.cli.updated':
      if (isProviderCliStatus(event.status)) applyProviderCliStatus(event.status);
      break;

    case 'chat.created':
      useChatsStore.getState().addChat(event.chat);
      break;

    case 'chat.updated':
      useChatsStore.getState().applyChatSnapshot(event.chat);
      if (chatUpdatedNeedsAttention(event)) useChatsStore.getState().markUnread(event.chat.id);
      break;

    case 'chat.notification':
      useChatsStore.getState().markUnread(event.chatId);
      break;

    case 'chat.ended':
      useChatsStore.getState().updateChat({ id: event.chatId, status: 'archived' });
      break;

    case 'provider.quota.updated':
      if (isProviderQuota(event.quota)) applyProviderQuota(event.adapterId, event.quota);
      break;

    case 'process.started':
      useChatsStore.getState().setProcess(event.chatId, event.process);
      break;

    case 'process.ready':
      useChatsStore.getState().updateProcessStatus(event.processId, 'ready');
      break;

    case 'process.stopped':
      useChatsStore.getState().updateProcessStatus(event.processId, 'stopped');
      break;

    case 'launch.output':
      useSandboxStore.getState().appendLog(event.projectId, event.name, {
        timestamp: Date.now(),
        level: event.stream === 'stderr' ? 'error' : 'info',
        text: event.data,
      });
      break;

    case 'launch.status':
      useSandboxStore.getState().setProcessStatus(event.projectId, event.name, event.status);
      // Clear tunnel URL when process stops or fails
      if (event.status === 'stopped' || event.status === 'failed') {
        useSandboxStore.getState().clearTunnelUrl(event.projectId, event.name);
      }
      break;

    case 'launch.tunnel':
      console.log('[event-router] launch.tunnel received:', event.projectId, event.name, event.url);
      useSandboxStore.getState().setTunnelUrl(event.projectId, event.name, event.url);
      break;

    case 'launch.tunnel.failed':
      console.warn('[event-router] launch.tunnel.failed:', event.projectId, event.name, event.error);
      break;

    case 'launch.port.timeout':
      console.warn('[event-router] launch.port.timeout:', event.projectId, event.name, event.port);
      break;

    case 'error':
      console.warn('[event-router] daemon error:', event.error);
      break;

    default:
      break;
  }
}
