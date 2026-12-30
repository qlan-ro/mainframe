import type {
  Credential,
  CredentialChange,
  CredentialGrant,
  CredentialRequest,
  CredentialStatus,
  EnvKeyRequest,
} from '@qlan-ro/mainframe-types';
import type { createHttpClient } from './http';

/**
 * Credentials on the active worker. No answer holds a value. A refusal's `code` is a `CredentialErrorCode`.
 * Registering the signing key and approving are native only: the worker refuses both from a web view.
 */
export function createCredentialsApi(
  http: Pick<ReturnType<typeof createHttpClient>, 'apiBase' | 'request' | 'requestEmpty'>,
) {
  const root = () => `${http.apiBase()}/api/credentials`;
  const one = (id: string) => `${root()}/${encodeURIComponent(id)}`;
  const requestUrl = (id: string) => `${root()}/requests/${encodeURIComponent(id)}`;
  const envKeys = () => `${http.apiBase()}/api/env-keys`;
  return {
    envKeys: (chatId: string) =>
      http.request<EnvKeyRequest[]>('GET', `${envKeys()}?chatId=${encodeURIComponent(chatId)}`),
    /** Writes the key into the session's `.env.local`, and the agent goes on. */
    fillEnvKey: (id: string, value: string) =>
      http.requestEmpty('POST', `${envKeys()}/${encodeURIComponent(id)}`, { value }),
    skipEnvKey: (id: string) => http.requestEmpty('DELETE', `${envKeys()}/${encodeURIComponent(id)}`),
    list: () => http.request<Credential[]>('GET', root()),
    status: () => http.request<CredentialStatus>('GET', `${root()}/status`),
    acceptPlaintext: (accepted: boolean) => http.request<CredentialStatus>('PUT', `${root()}/plaintext`, { accepted }),
    requests: () => http.request<CredentialRequest[]>('GET', `${root()}/requests`),
    request: (id: string) => http.request<CredentialRequest>('GET', requestUrl(id)),
    /**
     * Pass `value` only from a paired device over HTTPS; the worker refuses it otherwise. On the Mac, leave it
     * out: the native approval window asks for it.
     */
    ask: (change: CredentialChange, value?: string) =>
      http.request<CredentialRequest>('POST', `${root()}/requests`, { change, value }),
    decline: (id: string) => http.requestEmpty('DELETE', requestUrl(id)),
    remove: (id: string) => http.requestEmpty('DELETE', one(id)),
    /** The chat's agent makes the request again that the old value was refused for. */
    retry: (id: string, chatId: string) => http.requestEmpty('POST', `${one(id)}/retry/${encodeURIComponent(chatId)}`),
    grants: (id: string) => http.request<CredentialGrant[]>('GET', `${one(id)}/grants`),
    removeGrant: (id: string, grant: string) =>
      http.requestEmpty('DELETE', `${one(id)}/grants/${encodeURIComponent(grant)}`),
  };
}
