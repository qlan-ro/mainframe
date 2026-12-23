import type {
  Credential,
  CredentialApplied,
  CredentialApproval,
  CredentialChange,
  CredentialGrant,
  CredentialRequest,
  CredentialStatus,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

/** Credentials on the active worker. No answer holds a value. A refusal's `code` is a `CredentialErrorCode`. */
export function createCredentialsApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  const root = () => `${http.apiBase()}/api/credentials`;
  const one = (id: string) => `${root()}/${encodeURIComponent(id)}`;
  const requestUrl = (id: string) => `${root()}/requests/${encodeURIComponent(id)}`;
  return {
    list: () => http.request<Credential[]>('GET', root()),
    status: () => http.request<CredentialStatus>('GET', `${root()}/status`),
    acceptPlaintext: (accepted: boolean) => http.request<CredentialStatus>('PUT', `${root()}/plaintext`, { accepted }),
    registerKey: (publicKey: string) => http.request<CredentialStatus>('POST', `${root()}/key`, { publicKey }),
    requests: () => http.request<CredentialRequest[]>('GET', `${root()}/requests`),
    request: (id: string) => http.request<CredentialRequest>('GET', requestUrl(id)),
    /** Pass `value` only over HTTPS or to this computer; the worker refuses it otherwise. */
    ask: (change: CredentialChange, value?: string) =>
      http.request<CredentialRequest>('POST', `${root()}/requests`, { change, value }),
    approve: (id: string, approval: CredentialApproval) =>
      http.request<CredentialApplied>('POST', `${requestUrl(id)}/approve`, approval),
    decline: (id: string) => http.requestEmpty('DELETE', requestUrl(id)),
    rename: (id: string, name: string) => http.request<Credential>('PATCH', one(id), { name }),
    remove: (id: string) => http.requestEmpty('DELETE', one(id)),
    grants: (id: string) => http.request<CredentialGrant[]>('GET', `${one(id)}/grants`),
    removeGrant: (id: string, grant: string) =>
      http.requestEmpty('DELETE', `${one(id)}/grants/${encodeURIComponent(grant)}`),
  };
}
