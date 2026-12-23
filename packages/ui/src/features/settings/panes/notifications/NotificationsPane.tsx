import { useRequestToastPreferences } from '@/features/request-toasts/request-toast-preferences';
import { RequestToastSettings } from './RequestToastSettings';
import type { NotificationConfig } from '@qlan-ro/mainframe-types';
import { useSettingsStore } from '../../../../store/settings';
import { updateGeneralSettings, getGeneralSettings } from '../../../../lib/api/settings';
import { ToggleRow } from '../shared/ToggleRow';
import { SettingGroup } from '../shared/SettingGroup';

/** Deep-partial patch shape — mirrors the daemon's NotificationPatch. */
type NotificationPatch = {
  chat?: Partial<NotificationConfig['chat']>;
  permission?: Partial<NotificationConfig['permission']>;
  other?: Partial<NotificationConfig['other']>;
};

// Send just the changed leaf so concurrent writes can't overwrite another choice.
async function applyPatch(port: number, patch: NotificationPatch): Promise<void> {
  const current = useSettingsStore.getState().general.notifications;
  const merged: NotificationConfig = {
    chat: { ...current.chat, ...patch.chat },
    permission: { ...current.permission, ...patch.permission },
    other: { ...current.other, ...patch.other },
  };
  useSettingsStore.getState().setNotifications(merged);
  try {
    await updateGeneralSettings(port, { notifications: patch });
  } catch (err) {
    console.warn('[settings/NotificationsPane]', err);
    try {
      const fresh = await getGeneralSettings(port);
      useSettingsStore.getState().loadGeneral(fresh);
    } catch (refetchErr) {
      console.warn('[settings/NotificationsPane] resync failed', refetchErr);
    }
  }
}

function ChatNotifications({ port }: { port: number }) {
  const { delegatedChatResults, setDelegatedChatResults } = useRequestToastPreferences();
  const chat = useSettingsStore((s) => s.general.notifications.chat);
  function patchChat(key: keyof NotificationConfig['chat'], value: boolean) {
    void applyPatch(port, { chat: { [key]: value } });
  }

  return (
    <SettingGroup title="Chat">
      <ToggleRow
        label="Task complete"
        description="Notify when a task finishes"
        checked={chat.taskComplete}
        onChange={(v) => patchChat('taskComplete', v)}
        testId="settings-notify-task-complete-toggle"
      />
      <ToggleRow
        label="Delegated chat results"
        description="Show a toast when a delegated chat finishes, fails or stops. Delivery problems still appear."
        checked={delegatedChatResults}
        onChange={setDelegatedChatResults}
        testId="settings-notify-delegated-chat-results-toggle"
      />
      <ToggleRow
        label="Session error"
        description="Notify when a session encounters an error"
        checked={chat.sessionError}
        onChange={(v) => patchChat('sessionError', v)}
        testId="settings-notify-session-error-toggle"
      />
      <ToggleRow
        label="When Claude asks for your attention"
        description="Notify when Claude interrupts to reach you"
        checked={chat.attentionRequest}
        onChange={(v) => patchChat('attentionRequest', v)}
        testId="settings-notify-attention-request-toggle"
      />
    </SettingGroup>
  );
}

function PermissionNotifications({ port }: { port: number }) {
  const permission = useSettingsStore((s) => s.general.notifications.permission);
  function patchPermission(key: keyof NotificationConfig['permission'], value: boolean) {
    void applyPatch(port, { permission: { [key]: value } });
  }

  return (
    <SettingGroup title="Permissions">
      <RequestToastSettings />
      <ToggleRow
        label="Tool request"
        description="Notify when the agent requests a tool permission"
        checked={permission.toolRequest}
        onChange={(v) => patchPermission('toolRequest', v)}
        testId="settings-notify-tool-request-toggle"
      />
      <ToggleRow
        label="User question"
        description="Notify when the agent asks a question"
        checked={permission.userQuestion}
        onChange={(v) => patchPermission('userQuestion', v)}
        testId="settings-notify-user-question-toggle"
      />
      <ToggleRow
        label="Plan approval"
        description="Notify when a plan requires approval"
        checked={permission.planApproval}
        onChange={(v) => patchPermission('planApproval', v)}
        testId="settings-notify-plan-approval-toggle"
      />
    </SettingGroup>
  );
}

export function NotificationsPane({ port }: { port: number }) {
  const plugin = useSettingsStore((s) => s.general.notifications.other.plugin);
  return (
    <div data-testid="settings-pane-notifications" className="flex flex-col gap-6">
      <ChatNotifications port={port} />
      <PermissionNotifications port={port} />
      <SettingGroup title="Other">
        <ToggleRow
          label="Plugin"
          description="Notify for plugin events"
          checked={plugin}
          onChange={(value) => void applyPatch(port, { other: { plugin: value } })}
          testId="settings-notify-plugin-toggle"
        />
      </SettingGroup>
    </div>
  );
}
