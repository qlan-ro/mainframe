import type { CredentialRequest, HostBridge } from '@qlan-ro/mainframe-types';
import AppToaster from '@/app/AppToaster';
import { CredentialRequestToasts } from '@/features/credentials/CredentialRequestToasts';
import { SessionRequests } from '@/features/credentials/SessionRequests';
import { CredentialsPane } from '@/features/settings/panes/credentials/CredentialsPane';
import { setActiveDaemon } from '@/lib/daemon/active-daemon';
import { setHostForTesting } from '@/lib/host';

const at = '2026-11-10T09:00:00Z';
const access = { hosts: ['api.github.com'], access: 'read' } as const;
const credential = { id: 'cred-1', name: 'GitHub releases', purpose: 'agent', ...access } as const;

const request = (): CredentialRequest => ({
  id: 'req-1',
  nonce: '00',
  createdAt: Date.now(),
  expiresAt: Date.now() + 600_000,
  workerId: 'worker-2',
  action: 'grant',
  credential: { ...credential, previousName: null },
  value: 'none',
  valueFrom: null,
  storage: null,
  grant: {
    grantee: { kind: 'project', id: 'ledger' },
    granteeName: 'ledger-api',
    projectId: 'ledger',
    projectName: 'ledger-api',
    access: 'read',
    duration: 'once',
    chatId: 'chat-1',
    send: 'GET https://api.github.com/repos/example/ledger-api/releases',
    delegated: false,
  },
  newPublicKey: null,
});

const ANSWERS: Record<string, unknown> = {
  '/api/credentials/status': {
    workerId: 'worker-2',
    storage: 'keychain',
    plaintextAllowed: false,
    plaintextEntries: 0,
    signingKey: { keyId: 'its-own', registeredAt: at },
  },
  '/api/credentials': [{ ...credential, storedIn: 'keychain', createdAt: at, updatedAt: at, lastUsedAt: null }],
  '/api/credentials/cred-1/grants': [],
  '/api/chats/chat-1': { id: 'chat-1', title: 'Publish the release notes' },
  '/api/projects': [],
};

/** A paired Mac whose own key approves its requests. */
function useStudio() {
  setActiveDaemon({ id: 'studio', kind: 'remote', label: 'Studio', baseUrl: location.origin, token: null });
  const asked = request();
  window.fetch = async (input) => {
    const { pathname } = new URL(input instanceof Request ? input.url : input, location.href);
    return Response.json({ success: true, data: pathname.endsWith('/requests') ? [asked] : ANSWERS[pathname] });
  };
  const credentialApproval: HostBridge['credentialApproval'] = {
    check: () => Promise.reject({ code: 'other_key', message: '' }),
    open: () => Promise.reject({ code: 'other_key', message: '' }),
    onEnded: async () => () => {},
  };
  setHostForTesting({ credentialApproval } as HostBridge);
}

export const SECOND_MAC = ['second-mac-settings', 'second-mac-session'];

export function SecondMac({ variant }: { variant: string }) {
  useStudio();
  if (variant === 'second-mac-settings')
    return (
      <div className="p-8" data-testid="second-mac">
        <CredentialsPane port={1} />
      </div>
    );
  return (
    <>
      <div style={{ padding: '200px 32px 32px' }} data-testid="second-mac">
        <SessionRequests chatId="chat-1" />
      </div>
      <CredentialRequestToasts />
      <AppToaster />
    </>
  );
}
