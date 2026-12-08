import { sessionAttentionId } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import { applyAdapterModelsEvent } from '@qlan-ro/mainframe-client-core/side-band/adapter-models';
import { useAdaptersStore } from '../store/adapters';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { useSandboxStore } from '../store/sandbox';
import { applyProviderQuota } from '../store/quota';
import { applyProviderCliStatus } from '../store/cli-update';
import { isProviderCliStatus } from './cli-update-format';
import { isProviderQuota } from './quota-format';

export function routeEvent(event: DaemonEvent): void {
  if (!applySessionEvent(event)) applySandboxEvent(event);
  const attentionId = sessionAttentionId(event);
  if (attentionId) useChatsStore.getState().markUnread(attentionId);
}

function applySessionEvent(event: DaemonEvent): boolean {
  switch (event.type) {
    case 'adapter.models.updated':
      useAdaptersStore.setState(({ adapters }) => ({
        adapters: adapters.map((adapter) =>
          adapter.id === event.adapterId ? applyAdapterModelsEvent(adapter, event) : adapter,
        ),
      }));
      return true;

    case 'chat.offloaded':
      useChatsStore.getState().removeProcess(event.chatId);
      return true;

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

    default:
      return false;
  }
  return true;
}

function applySandboxEvent(event: DaemonEvent): void {
  switch (event.type) {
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
