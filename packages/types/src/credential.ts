/**
 * Named credentials agents may use without seeing the value, their grants,
 * and the requests the Mac app signs. Contract: `docs/projects/CREDENTIALS.md`.
 */

export type CredentialPurpose = 'agent' | 'automation' | 'voice';

/** `read` covers GET and HEAD. */
export type CredentialAccess = 'read' | 'read_write';

export interface Credential {
  id: string;
  name: string;
  purpose: CredentialPurpose;
  /** Exact host names. Empty for an automation credential. */
  hosts: string[];
  access: CredentialAccess;
  storedIn: 'keychain' | 'plaintext';
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

export interface CredentialGrantee {
  kind: 'project' | 'bot';
  id: string;
}

/** `once` and `chat` name one chat. `always` is for a bot only. */
export type CredentialGrantDuration = 'once' | 'chat' | 'always';

export interface CredentialGrant {
  id: string;
  credentialId: string;
  grantee: CredentialGrantee;
  access: CredentialAccess;
  duration: CredentialGrantDuration;
  chatId: string | null;
  createdAt: string;
}

export interface CredentialStatus {
  /** `plaintext`: there is no keychain here and the user accepted the file. */
  storage: 'keychain' | 'locked' | 'unavailable' | 'plaintext';
  /** Credentials whose value sits in the plaintext file. */
  plaintextEntries: number;
  /** Null until the Mac app registered; every change is refused before that. */
  signingKey: { keyId: string; registeredAt: string } | null;
}

export type CredentialChange =
  | {
      action: 'create';
      name: string;
      purpose: Exclude<CredentialPurpose, 'automation'>;
      hosts: string[];
      access: CredentialAccess;
    }
  | { action: 'replace_value'; credentialId: string }
  | { action: 'change_rules'; credentialId: string; hosts: string[]; access: CredentialAccess }
  | {
      action: 'grant';
      credentialId: string;
      grantee: CredentialGrantee;
      access: CredentialAccess;
      duration: CredentialGrantDuration;
      chatId?: string;
    }
  | { action: 'replace_key'; publicKey: string };

/** A change waiting for the Mac app. The signature covers all of it except `createdAt`. */
export interface CredentialRequest {
  id: string;
  nonce: string;
  /** Epoch milliseconds, like `expiresAt`. */
  createdAt: number;
  expiresAt: number;
  action: CredentialChange['action'];
  /** For `change_rules`, with the hosts and the access it would get. */
  credential: Pick<Credential, 'id' | 'name' | 'purpose' | 'hosts' | 'access'> | null;
  /** `held`: the daemon already has the value. `with_approval`: the approval brings it. */
  value: 'none' | 'held' | 'with_approval';
  grant: (Omit<CredentialGrant, 'id' | 'credentialId' | 'createdAt'> & { granteeName: string }) | null;
  newPublicKey: string | null;
}

export interface CredentialApproval {
  keyId: string;
  signature: string;
  /** Only for a request whose `value` is `with_approval`. */
  value?: string;
}

export interface CredentialApplied {
  credential: Credential | null;
  grant: CredentialGrant | null;
}

/** The `code` of a refused credential request. */
export type CredentialErrorCode =
  | 'invalid_body'
  | 'invalid_name'
  | 'invalid_hosts'
  | 'invalid_value'
  | 'invalid_grant'
  | 'invalid_key'
  | 'value_missing'
  | 'value_unexpected'
  | 'insecure_transport'
  | 'signature_missing'
  | 'signature_invalid'
  | 'signing_key_unknown'
  | 'signing_key_missing'
  | 'signing_key_registered'
  | 'credential_not_found'
  | 'grant_not_found'
  | 'request_not_found'
  | 'request_used'
  | 'request_stale'
  | 'request_expired'
  | 'too_many_requests'
  | 'name_taken'
  | 'voice_key_exists'
  | 'automation_managed'
  | 'plaintext_not_accepted'
  | 'keychain_present'
  | 'keychain_locked'
  | 'keychain_unavailable'
  | 'credentials_unavailable';
