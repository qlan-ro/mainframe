import { useRequestToastPreferences } from '@/features/request-toasts/request-toast-preferences';
import { RequestSettings } from './RequestSettings';
import { ToggleRow } from '../shared/ToggleRow';
import { SettingGroup } from '../shared/SettingGroup';
import { useNotification } from './use-notification';
function PushNotifications({ port }: { port: number }) {
  return (
    <SettingGroup
      title="Banner or push"
      note="A banner on this computer while another app is in front. A push to your phone while you are away."
    >
      <ToggleRow
        label="Session finished"
        description="A session has a new answer."
        {...useNotification(port, 'chat', 'taskComplete')}
        testId="settings-notify-task-complete-toggle"
      />
      <ToggleRow
        label="Session error"
        description="A session stopped on an error."
        {...useNotification(port, 'chat', 'sessionError')}
        testId="settings-notify-session-error-toggle"
      />
      <ToggleRow
        label="When Claude asks for your attention"
        {...useNotification(port, 'chat', 'attentionRequest')}
        testId="settings-notify-attention-request-toggle"
      />
    </SettingGroup>
  );
}

function AppOnlyNotifications({ port }: { port: number }) {
  const { delegatedChatResults, setDelegatedChatResults, worktreeOffers, setWorktreeOffers } =
    useRequestToastPreferences();
  return (
    <SettingGroup title="Only in Mainframe">
      <ToggleRow
        label="Sub-agent results"
        description="Show a toast when a sub-agent fails or stops. Delivery problems still appear."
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
        {...useNotification(port, 'other', 'plugin')}
        testId="settings-notify-plugin-toggle"
      />
    </SettingGroup>
  );
}

export function NotificationsPane({ port }: { port: number }) {
  return (
    <div data-testid="settings-pane-notifications" className="flex flex-col gap-6">
      <RequestSettings port={port} />
      <PushNotifications port={port} />
      <AppOnlyNotifications port={port} />
    </div>
  );
}
