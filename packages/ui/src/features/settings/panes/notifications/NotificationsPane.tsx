import { useRequestToastPreferences } from '@/features/request-toasts/request-toast-preferences';
import { RequestSettings } from './RequestSettings';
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

function PushNotifications({ port }: { port: number }) {
  const chat = useSettingsStore((s) => s.general.notifications.chat);
  function patchChat(key: keyof NotificationConfig['chat'], value: boolean) {
    void applyPatch(port, { chat: { [key]: value } });
  }

  return (
    <SettingGroup title="Push to phone">
      <ToggleRow
        label="Task complete"
        description="A task finished."
        checked={chat.taskComplete}
        onChange={(v) => patchChat('taskComplete', v)}
        testId="settings-notify-task-complete-toggle"
      />
      <ToggleRow
        label="Session error"
        description="A session stopped on an error."
        checked={chat.sessionError}
        onChange={(v) => patchChat('sessionError', v)}
        testId="settings-notify-session-error-toggle"
      />
      <ToggleRow
        label="When Claude asks for your attention"
        description="Also shows a notification on this computer."
        checked={chat.attentionRequest}
        onChange={(v) => patchChat('attentionRequest', v)}
        testId="settings-notify-attention-request-toggle"
      />
    </SettingGroup>
  );
}

function AppOnlyNotifications({ port }: { port: number }) {
  const { delegatedChatResults, setDelegatedChatResults, worktreeOffers, setWorktreeOffers } =
    useRequestToastPreferences();
  const plugin = useSettingsStore((s) => s.general.notifications.other.plugin);
  return (
    <SettingGroup title="Only in Mainframe">
      <ToggleRow
        label="Delegated chat results"
        description="Show a toast when a delegated chat finishes, fails or stops. Delivery problems still appear."
        checked={delegatedChatResults}
        onChange={setDelegatedChatResults}
        testId="settings-notify-delegated-chat-results-toggle"
      />
      <ToggleRow
        label="Worktree offers"
        description="Show a toast when you can switch a session to a new worktree."
        checked={worktreeOffers}
        onChange={setWorktreeOffers}
        testId="settings-notify-worktree-offers-toggle"
      />
      <ToggleRow
        label="Plugin"
        description="Notify for plugin events."
        checked={plugin}
        onChange={(value) => void applyPatch(port, { other: { plugin: value } })}
        testId="settings-notify-plugin-toggle"
      />
    </SettingGroup>
  );
}

export function NotificationsPane({ port }: { port: number }) {
  return (
    <div data-testid="settings-pane-notifications" className="flex flex-col gap-6">
      <RequestSettings onPushChange={(key, value) => void applyPatch(port, { permission: { [key]: value } })} />
      <PushNotifications port={port} />
      <AppOnlyNotifications port={port} />
    </div>
  );
}
