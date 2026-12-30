import { isSideChat, sessionAttentionId } from '@qlan-ro/mainframe-client-core/side-band/session-events';
import { applyAdapterModelsEvent } from '@qlan-ro/mainframe-client-core/side-band/adapter-models';
import { useAdaptersStore } from '../store/adapters';
import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import { useChatsStore } from '../store/chats';
import { outputEntry } from '../store/launch-log';
import { launchScope, useSandboxStore } from '../store/sandbox';
import { applyProviderQuota } from '../store/quota';
import { applyProviderCliStatus } from '../store/cli-update';
import { isProviderCliStatus } from './cli-update-format';
import { isProviderQuota } from './quota-format';

const eventDisposition = {
  'connection.ready': 'none',
  'chat.created': 'native',
  'chat.updated': 'native',
  'chat.bookmarks_changed': 'embed',
  'project.changed': 'none',
  'computer.updated': 'native',
  'chat.ended': 'native',
  'chat.offloaded': 'native',
  'delegated_task.updated': 'native',
  'process.started': 'native',
  'process.ready': 'native',
  'process.stopped': 'native',
  'context.updated': 'embed',
  error: 'native',
  'plugin.panel.registered': 'none',
  'plugin.panel.unregistered': 'none',
  'plugin.action.registered': 'none',
  'plugin.action.unregistered': 'none',
  'plugin.notification': 'none',
  'launch.output': 'native',
  'launch.status': 'native',
  'launch.tunnel': 'native',
  'launch.tunnel.failed': 'native',
  'launch.port.timeout': 'native',
  'launch.page': 'none',
  'launch.scopeReleased': 'none',
  'sessions.external.count': 'none',
  'chat.notification': 'native',
  'adapter.models.updated': 'native',
  'provider.quota.updated': 'native',
  'artifact.published': 'none',
  'provider.cli.updated': 'native',
  'provider.setup.updated': 'none',
  'chat.prDetected': 'native',
  'worktree.setup': 'embed',
  'worktree.offer.raised': 'embed',
  'worktree.offer.resolved': 'embed',
  'worktree.offer.snapshot': 'embed',
  'chat.trustRequired': 'embed',
  'tunnel:status': 'none',
  'file:changed': 'none',
  'subscribe:file:ack': 'none',
  'subscribe:ack': 'embed',
  'background_task.started': 'native',
  'background_task.updated': 'native',
  'background_task.ended': 'native',
  'claude_workflow.run.updated': 'embed',
  'automation.run.updated': 'none',
  'automation.interaction.created': 'none',
  'automation.interaction.resolved': 'none',
  'automation.completed': 'none',
  'automation.notification': 'none',
  'notification.created': 'none',
} satisfies Record<DaemonEvent['type'], 'native' | 'embed' | 'none'>;

export function routeEvent(event: DaemonEvent): void {
  if (eventDisposition[event.type] !== 'native') return;
  if (!applySessionEvent(event) && !applyProcessEvent(event)) applySandboxEvent(event);
  const { chats, markUnread } = useChatsStore.getState();
  const attentionId = sessionAttentionId(event, (id) =>
    chats.some((chat) => chat.sideChatId === id || (chat.id === id && isSideChat(chat))),
  );
  if (attentionId) markUnread(attentionId);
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

    default:
      return false;
  }
  return true;
}

function applyProcessEvent(event: DaemonEvent): boolean {
  switch (event.type) {
    case 'chat.offloaded':
      useChatsStore.getState().removeProcess(event.chatId);
      return true;

    case 'delegated_task.updated':
      useChatsStore.getState().applyDelegatedTask(event.task);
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

function applyLaunchStatus(event: Extract<DaemonEvent, { type: 'launch.status' }>): void {
  const { setProcessStatus, clearTunnelUrl } = useSandboxStore.getState();
  const scope = launchScope(event.projectId, event.effectivePath);
  if (event.status === 'starting') useSandboxStore.getState().beginRun(scope, event.name);
  setProcessStatus(scope, event.name, event.status);
  if (event.status === 'stopped' || event.status === 'failed') clearTunnelUrl(scope, event.name);
}

function applySandboxEvent(event: DaemonEvent): void {
  switch (event.type) {
    case 'launch.output':
      useSandboxStore
        .getState()
        .appendLog(launchScope(event.projectId, event.effectivePath), event.name, outputEntry(event));
      break;

    case 'launch.status':
      applyLaunchStatus(event);
      break;

    case 'launch.tunnel':
      useSandboxStore.getState().setTunnelUrl(launchScope(event.projectId, event.effectivePath), event.name, event.url);
      break;

    case 'launch.tunnel.failed':
      console.warn('[event-router] launch.tunnel.failed:', event.projectId, event.name, event.error);
      useSandboxStore
        .getState()
        .setTunnelError(launchScope(event.projectId, event.effectivePath), event.name, event.error);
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
