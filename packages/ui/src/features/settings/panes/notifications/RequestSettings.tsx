import { useId } from 'react';
import type { NotificationConfig } from '@qlan-ro/mainframe-types';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { gateKinds, type GateKind } from '@/features/request-toasts/request-model';
import { useRequestToastPreferences } from '@/features/request-toasts/request-toast-preferences';
import { useSettingsStore } from '@/store/settings';
import { SettingGroup } from '../shared/SettingGroup';
import { SettingRow } from '../shared/SettingRow';

type PushKey = keyof NotificationConfig['permission'];

const REQUESTS: { kind: GateKind; push: PushKey; testId: string; description: string }[] = [
  { kind: 'tool', push: 'toolRequest', testId: 'tool-request', description: 'The agent asks to use a tool.' },
  { kind: 'question', push: 'userQuestion', testId: 'user-question', description: 'The agent asks you something.' },
  { kind: 'plan', push: 'planApproval', testId: 'plan-approval', description: 'A plan waits for your approval.' },
];

function InMainframe({ kind }: { kind: GateKind }) {
  const id = useId();
  const toast = useRequestToastPreferences((s) => s.enabled[kind] === true);
  const setEnabled = useRequestToastPreferences((s) => s.setEnabled);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        In Mainframe
      </Label>
      <Select value={toast ? 'toast' : 'session'} onValueChange={(value) => setEnabled(kind, value === 'toast')}>
        <SelectTrigger id={id} size="sm" className="w-44" data-testid={`settings-request-toast-${kind}`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="session">In the session only</SelectItem>
          <SelectItem value="toast">Also as a toast</SelectItem>
        </SelectContent>
      </Select>
    </div>
  );
}

function PushToPhone(props: { checked: boolean; onChange: (on: boolean) => void; testId: string }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs text-muted-foreground">
        Push to phone
      </Label>
      <div className="flex h-8 items-center">
        <Switch id={id} checked={props.checked} onCheckedChange={props.onChange} data-testid={props.testId} />
      </div>
    </div>
  );
}

/** Each request once, with where it shows: in the app on this computer, and on the paired phones. */
export function RequestSettings({ onPushChange }: { onPushChange: (key: PushKey, on: boolean) => void }) {
  const permission = useSettingsStore((s) => s.general.notifications.permission);
  return (
    <SettingGroup title="Requests">
      {REQUESTS.map(({ kind, push, testId, description }) => (
        <SettingRow key={kind} label={gateKinds[kind]} description={description}>
          <div role="group" aria-label={gateKinds[kind]} className="flex gap-4">
            <InMainframe kind={kind} />
            <PushToPhone
              checked={permission[push]}
              onChange={(on) => onPushChange(push, on)}
              testId={`settings-notify-${testId}-toggle`}
            />
          </div>
        </SettingRow>
      ))}
    </SettingGroup>
  );
}
