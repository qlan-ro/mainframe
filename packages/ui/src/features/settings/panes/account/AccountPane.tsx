import { CloudAccount } from './CloudAccount';
import { PersonalWorkers } from './PersonalWorkers';
import { PrivateBots } from './PrivateBots';
import { TrustedDevices } from './TrustedDevices';

export function AccountPane() {
  return (
    <div data-testid="settings-pane-account" className="flex flex-col">
      <CloudAccount />
      <PersonalWorkers />
      <TrustedDevices />
      <PrivateBots />
    </div>
  );
}
