import { GeneralPane } from './panes/general/GeneralPane';
import { AccountPane } from './panes/account/AccountPane';
import { ChatPane } from './panes/chat/ChatPane';
import { NotificationsPane } from './panes/notifications/NotificationsPane';
import { HistoryPane } from './panes/general/HistoryPane';
import type { SettingsTab } from '@/store/settings';
import { ProvidersPane } from './panes/providers/ProvidersPane';
import { RemoteAccessPane } from './panes/remote-access/RemoteAccessPane';
import { ComputerUsePane } from './panes/computer-use/ComputerUsePane';
import { KeybindingsPane } from './panes/keybindings/KeybindingsPane';
import { CredentialsPane } from './panes/credentials/CredentialsPane';
import { ExternalClientsPane } from './panes/external-clients/ExternalClientsPane';
import { VoicePane } from './panes/voice/VoicePane';

export function SettingsContent({ port, activeTab }: { port: number; activeTab: SettingsTab }) {
  switch (activeTab) {
    case 'general':
      return <GeneralPane port={port} />;
    case 'account':
      return <AccountPane />;
    case 'chat':
      return <ChatPane />;
    case 'voice':
      return <VoicePane />;
    case 'providers':
      return <ProvidersPane port={port} />;
    case 'keybindings':
      return <KeybindingsPane />;
    case 'notifications':
      return <NotificationsPane port={port} />;
    case 'remote-access':
      return (
        <>
          <RemoteAccessPane port={port} />
          <ExternalClientsPane port={port} />
        </>
      );
    case 'computer-use':
      return <ComputerUsePane key={port} port={port} />;
    case 'credentials':
      return <CredentialsPane port={port} />;
    case 'history':
      return <HistoryPane port={port} />;
  }
}
