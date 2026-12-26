import { useId } from 'react';
import type { NotificationConfig } from '@qlan-ro/mainframe-types';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { gateKinds, type GateKind } from '@/features/request-toasts/request-model';
import { useRequestToastPreferences } from '@/features/request-toasts/request-toast-preferences';
import { useNotification } from './use-notification';
import { SettingGroup } from '../shared/SettingGroup';
import { SettingRow } from '../shared/SettingRow';

type PushKey = keyof NotificationConfig['permission'];

const REQUESTS: { kind: GateKind; push: PushKey; testId: string; description: string }[] = [
  { kind: 'tool', push: 'toolRequest', testId: 'tool-request', description: 'The agent asks to use a tool.' },
  { kind: 'question', push: 'userQuestion', testId: 'user-question', description: 'The agent asks you something.' },
  { kind: 'plan', push: 'planApproval', testId: 'plan-approval', description: 'A plan waits for your approval.' },
];

/** The first row's labels head the columns below it. */
const columnLabel = (first: boolean) => (first ? 'text-xs text-muted-foreground' : 'sr-only');

function InMainframe({ kind, first }: { kind: GateKind; first: boolean }) {
  const id = useId();
  const toast = useRequestToastPreferences((s) => s.enabled[kind] === true);
  const setEnabled = useRequestToastPreferences((s) => s.setEnabled);
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className={columnLabel(first)}>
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

function PushToPhone({
  first,
  ...props
}: {
  first: boolean;
  disabled: boolean;
  checked: boolean;
  onChange: (on: boolean) => void;
  testId: string;
}) {
  const id = useId();
  return (
    <div className="grid w-20 justify-items-end gap-1.5">
      <Label htmlFor={id} className={columnLabel(first)}>
        Push to phone
      </Label>
      <div className="flex h-8 items-center">
        <Switch
          disabled={props.disabled}
          id={id}
          checked={props.checked}
          onCheckedChange={props.onChange}
          data-testid={props.testId}
        />
      </div>
    </div>
  );
}

function Request({ port, item, first }: { port: number; item: (typeof REQUESTS)[number]; first: boolean }) {
  const { kind, push, description, testId } = item;
  const { error, ...control } = useNotification(port, 'permission', push);
  return (
    <SettingRow label={gateKinds[kind]} description={description} error={error}>
      <div role="group" aria-label={gateKinds[kind]} className="flex flex-wrap gap-4">
        <InMainframe kind={kind} first={first} />
        <PushToPhone first={first} {...control} testId={'settings-notify-' + testId + '-toggle'} />
      </div>
    </SettingRow>
  );
}
export function RequestSettings({ port }: { port: number }) {
  return (
    <SettingGroup title="Requests">
      {REQUESTS.map((item, i) => (
        <Request key={item.kind} port={port} item={item} first={i === 0} />
      ))}
    </SettingGroup>
  );
}
