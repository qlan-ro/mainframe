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
  /** Exact host names, with `:port` for any other than 443. Empty for an automation credential. */
  hosts: string[];
  access: CredentialAccess;
  storedIn: 'keychain' | 'plaintext';
  createdAt: string;
  updatedAt: string;
  lastUsedAt: string | null;
}

export interface CredentialGrantee {
  kind: 'project' | 'bot' | 'every_session';
  id: string;
}

/** `once` and `chat` name one chat. `always` covers one bot or every session. */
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

/** A key an agent's program reads from `.env.local`. The person types it; no answer ever holds one. */
export interface EnvKeyRequest {
  id: string;
  chatId: string;
  name: string;
  /** The session's folder belongs to a Git repository, which will ignore the file. */
  git: boolean;
}

export interface CredentialStatus {
  /** The stable id of this worker, as `CredentialRequest.workerId` names it. */
  workerId: string;
  /** `plaintext`: there is no keychain here and the user accepted the file. */
  storage: 'keychain' | 'locked' | 'unavailable' | 'plaintext';
  /** Whether `unavailable` can be solved by accepting the plaintext file. False on a Mac. */
  plaintextAllowed: boolean;
  /** Credentials whose value sits in the plaintext file. */
  plaintextEntries: number;
  /**
   * Null until the Mac app registered; every change is refused before that. The app registers at
   * its first start, compares `keyId` with its own key and stops if they differ.
   */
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
  | { action: 'rename'; credentialId: string; name: string }
  | { action: 'replace_value'; credentialId: string }
  | { action: 'change_rules'; credentialId: string; hosts: string[]; access: CredentialAccess }
  | {
      action: 'grant';
      credentialId: string;
      grantee: { kind: 'project' | 'bot'; id: string };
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
  /** The worker the change is for. */
  workerId: string;
  action: CredentialChange['action'];
  /** As the change leaves it. `previousName` is set for `rename` only. */
  credential:
    (Pick<Credential, 'id' | 'name' | 'purpose' | 'hosts' | 'access'> & { previousName: string | null }) | null;
  /** `held`: the daemon already has the value. `with_approval`: the approval brings it. */
  value: 'none' | 'held' | 'with_approval';
  /** The paired device a `held` value came from, otherwise null. */
  valueFrom: { deviceId: string; deviceName: string } | null;
  /** Where the value goes. Null for a change without one. */
  storage: Credential['storedIn'] | null;
  /** `projectId` and `projectName` are the grantee itself or the project its bot belongs to. */
  grant:
    | (Omit<CredentialGrant, 'id' | 'credentialId' | 'createdAt'> & {
        granteeName: string;
        projectId: string;
        projectName: string;
        /** The chat works on a task another chat delegated to it. */
        delegated: boolean;
        send?: string | null;
        sessionName?: string;
      })
    | null;
  newPublicKey: string | null;
}

/**
 * What native code sends to approve a request. The daemon refuses an approval and a key registration
 * from a web view, so the shared client has no call for either.
 */
export interface CredentialApproval {
  keyId: string;
  signature: string;
  everySession?: boolean;
  /** Only for a request whose `value` is `with_approval`. */
  value?: string;
}

export interface CredentialApplied {
  credential: Credential | null;
  grant: CredentialGrant | null;
}

/** Why a value could not be saved, read or deleted. Automation credentials, GitHub sign-in and webhooks use these too. */
export type CredentialStorageErrorCode =
  'plaintext_not_accepted' | 'keychain_locked' | 'keychain_unavailable' | 'keychain_delete_failed' | 'storage_failed';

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
  | 'app_token_required'
  | 'device_token_required'
  | 'origin_not_allowed'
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
  | 'voice_not_offered'
  | 'automation_managed'
  | 'keychain_present'
  | 'plaintext_unsupported'
  | 'credentials_unavailable'
  | CredentialStorageErrorCode;
