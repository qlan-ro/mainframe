import { SearchItem } from '../shared/SearchItem';
import { CloudAccount } from './CloudAccount';
import { PersonalWorkers } from './PersonalWorkers';
import { PrivateBots } from './PrivateBots';
import { TrustedDevices } from './TrustedDevices';

export function AccountPane() {
  return (
    <div data-testid="settings-pane-account" className="flex flex-col">
      <SearchItem words="Mainframe Cloud sign in sign out everywhere">
        <CloudAccount />
      </SearchItem>
      <SearchItem words="Personal workers server add worker SSH">
        <PersonalWorkers />
      </SearchItem>
      <SearchItem words="Trusted devices">
        <TrustedDevices />
      </SearchItem>
      <PrivateBots />
    </div>
  );
}
