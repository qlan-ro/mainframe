import type { DaemonEvent } from '@qlan-ro/mainframe-types';
import {
  routeDaemonEvent as routeEvent,
  type DaemonEventRouterHost,
} from '@qlan-ro/mainframe-client-core/controller/chat-event-router';
import { mfToast } from '@/lib/toast';
import { trustWorkspace } from '@/lib/api/chats';

export type { DaemonEventRouterHost };

export function routeDaemonEvent(event: DaemonEvent, host: DaemonEventRouterHost): void {
  routeEvent(event, host, {
    reportError(description) {
      mfToast.error('Agent run failed', description !== undefined ? { description } : undefined);
    },
    requestWorkspaceTrust(chatId, projectPath) {
      mfToast.permission('Workspace not trusted', {
        description:
          `Claude ignored the permission rules in ${projectPath} because the workspace ` +
          `isn't trusted yet. Trust it to apply them and silence this notice.`,
        action: { label: 'Trust', onClick: () => void trustWorkspace(0, chatId) },
      });
    },
  });
}
