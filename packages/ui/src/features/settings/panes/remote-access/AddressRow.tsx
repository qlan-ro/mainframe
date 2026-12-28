import type { ReactNode } from 'react';
import { SettingRow } from '../shared/SettingRow';

export function AddressRow({ own, children }: { own: boolean; children: ReactNode }) {
  return (
    <SettingRow
      label="Address"
      description={
        own
          ? 'Your own. It stays the same, so your devices keep working.'
          : 'Temporary. It changes when Mainframe restarts, and your devices have to pair again.'
      }
    >
      {children}
    </SettingRow>
  );
}
