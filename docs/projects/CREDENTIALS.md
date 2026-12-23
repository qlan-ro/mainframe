# Credentials

A user adds a named credential. An agent can later make requests with it and never sees the value. This page is the contract between the daemon, the clients and the Mac app that signs decisions.

## What this protects, and what it does not

The value stays in the system keychain. No API answer, log line, error or database row holds it. The daemon puts it into a request itself, only for the hosts, methods, chats and bots a person approved.

An agent with full shell access runs as the same user on the same computer. It does not see the value, but it may still find a way to use it: it can read and change what that user can, including the daemon's database, and it can call the local API as the app does. The signature guards the API, not the files. Four consequences:

- A decision that widens access needs a signature from the Mac app. The daemon cannot tell the app and an agent apart in any other way.
- Metadata is visible to every local caller. `GET /api/credentials` lists names, hosts and purposes, including the voice key's.
- A local caller can rename or delete a credential, remove a grant, decline a request, or accept the plaintext file. None of these hands out a value. A rename makes requests already waiting for that credential invalid.
- The first key wins. Whoever registers the first public key decides from then on, so the app registers its key when it first meets a daemon, before it offers credentials.

## Records

| Field | Meaning |
|---|---|
| `id`, `name` | The name is unique among agent credentials, in any letter case. |
| `purpose` | `agent`, `automation` or `voice`. It never changes. |
| `hosts` | Exact HTTPS host names. No scheme, port, path or wildcard. Empty for automations. |
| `access` | `read` allows GET and HEAD. `read_write` allows every method. |
| `storedIn` | `keychain` or `plaintext`. |
| `createdAt`, `updatedAt`, `lastUsedAt` | ISO 8601. |

A purpose is a wall. A voice credential does not exist for agents or automations, and there is one at most. Automations see only their own labels. Webhook signing secrets stay internal and are not listed.

Automation credentials keep `/api/automation-credentials`, without signatures. `/api/credentials` lists and deletes them and refuses every other change with `automation_managed`.

## Storage

`GET /api/credentials/status` answers `storage`:

| Value | Meaning |
|---|---|
| `keychain` | The keychain works. |
| `locked` | The keychain is there and has to be unlocked. Nothing is saved elsewhere meanwhile. |
| `unavailable` | This computer has no usable keychain. A save is refused with `plaintext_not_accepted`. |
| `plaintext` | No usable keychain, and the user accepted the file. New values go to a JSON file with mode 0600. |

`PUT /api/credentials/plaintext` with `{"accepted": true}` records the choice, and is refused with `keychain_present` or while the keychain is locked. Values already in the file keep working without it, and `plaintextEntries` counts them. The daemon moves them into the keychain at the next start with a working one.

The rule also covers `/api/automation-credentials`. Without a keychain it refuses a new value until the file is accepted. A token GitHub rotated is still written back where the old one was.

## Grants

A grant names a project or a bot, an access level and a duration.

| Duration | Grantee | Holds for |
|---|---|---|
| `once` | project or bot, with `chatId` | one handed-out value in that chat |
| `chat` | project or bot, with `chatId` | that chat |
| `always` | bot | every chat of that bot in its project |

A new credential has no grants. The daemon works out from its own records which bot a chat belongs to, and a caller that claims another one gets nothing. A delegated child chat belongs to no bot, so it never inherits a grant. The coordinator is a bot like any other and cannot use a specialist's grant. A grant to a removed bot has no effect. A shared bot on a project worker cannot receive one yet. Every use reads the records again, so a removal counts from the next request. Replacing a value keeps the grants.

## Requests and approvals

Adding or replacing a value, changing the hosts or the access, creating a grant and replacing the signing key each take two steps.

1. Anyone may ask: `POST /api/credentials/requests` with `{"change": …, "value"?: …}`. The daemon checks the change and answers with a pending request: `id`, `nonce`, `createdAt`, `expiresAt` (epoch milliseconds) and the checked fields.
2. The Mac app shows those fields and signs them: `POST /api/credentials/requests/{id}/approve` with `{"keyId", "signature", "value"?}`.

`change.action` is one of:

| Action | Fields |
|---|---|
| `create` | `name`, `purpose`, `hosts`, `access` |
| `replace_value` | `credentialId` |
| `change_rules` | `credentialId`, `hosts`, `access` |
| `grant` | `credentialId`, `grantee: {kind, id}`, `access`, `duration`, `chatId?` |
| `replace_key` | `publicKey` |

The checked fields are `action`, `credential: {id, name, purpose, hosts, access}`, `value`, `grant: {grantee, granteeName, access, duration, chatId}` and `newPublicKey`. For `change_rules`, `hosts` and `access` are the new ones. `value` says where the secret comes from:

- `none`: the change has no value.
- `with_approval`: the app's window asks for it and sends it with the approval.
- `held`: it came with the request, for example from the phone. The daemon keeps it in memory and cannot be made to swap it. An approval that brings another one is refused.

A request lasts ten minutes, lives in memory only and is approved once. If the credential, its rules, the grantee or the chat changed in between, the approval is refused with `request_stale` or the reason the change is no longer possible. `DELETE /api/credentials/requests/{id}` declines. Declining and removing need no signature.

A value, and a public key, may arrive only from this computer or over HTTPS. Plain HTTP from the network is refused with `insecure_transport`. Behind a proxy on this computer, such as the tunnel, `X-Forwarded-Proto` has to be `https`. The daemon refuses the message after it arrived, so a client must not send a value over plain HTTP in the first place.

## Signing key

The key is Ed25519. `publicKey` is the raw 32 bytes in standard base64 with padding, not SPKI or PEM. `keyId` is the lowercase hex SHA-256 of those 32 bytes.

`POST /api/credentials/key` with `{"publicKey"}` registers the first one. Sending the same key again succeeds, and another key gets `signing_key_registered`. After that, a new key needs a `replace_key` request signed by the current one. If the private key is lost there is no way back through the API. Without a registered key every request is refused with `signing_key_missing`.

## Canonical bytes

The signature is Ed25519 over the bytes below, in standard base64 with padding. Build them from the fields on screen.

Write 18 fields in this order. Each is its length in bytes as an unsigned 32-bit big-endian number, followed by its UTF-8 bytes. There is no separator and nothing after the last field. A field that does not apply is empty: length 0, no bytes. Do not normalize or trim any text.

| # | Field | Content |
|---|---|---|
| 1 | domain | `mainframe.credential.approval.v1` |
| 2 | request | `id` |
| 3 | nonce | `nonce`, as the 64 characters received |
| 4 | expiry | `expiresAt`, in decimal digits |
| 5 | action | `action` |
| 6 | credential id | `credential.id` |
| 7 | name | `credential.name` |
| 8 | purpose | `credential.purpose` |
| 9 | hosts | `credential.hosts` in the order received, joined with one line feed (0x0A) |
| 10 | access | `credential.access` |
| 11 | value | empty for `none`, `held` for `held`, or `sha256:` and the lowercase hex SHA-256 of the value's UTF-8 bytes for `with_approval` |
| 12 | grantee kind | `grant.grantee.kind` |
| 13 | grantee id | `grant.grantee.id` |
| 14 | grantee name | `grant.granteeName` |
| 15 | granted access | `grant.access` |
| 16 | duration | `grant.duration` |
| 17 | chat | `grant.chatId` |
| 18 | new key | `newPublicKey` |

The digest in field 11 is never sent. The daemon computes it from the value it received.

### Test vector

The private key seed is the 32 bytes `00 01 02 … 1f`. It is public, so never use it.

- `publicKey`: `A6EHv/POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg=`
- `keyId`: `56475aa75463474c0285df5dbf2bcab73da651358839e9b77481b2eab107708c`

An approval that creates a credential with the value `example-value`:

```json
{
  "id": "req-1",
  "nonce": "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  "expiresAt": 1766000600000,
  "action": "create",
  "credential": {
    "id": "cred-1",
    "name": "Büro API",
    "purpose": "agent",
    "hosts": ["api.example.com", "files.example.com"],
    "access": "read_write"
  },
  "value": "with_approval",
  "grant": null,
  "newPublicKey": null
}
```

Field 11 is `sha256:818e58a60e89a101edc08fc72f666d4e10706c74fb208c60b95c25b927aa16bc`. The canonical bytes in hex, 326 of them:

```text
000000206d61696e6672616d652e63726564656e7469616c2e617070726f76616c2e7631000000057265712d3100000040303031313232333334343535363637373838393961616262636364646565666630303131323233333434353536363737383839396161626263636464656566660000000d313736363030303630303030300000000663726561746500000006637265642d310000000942c3bc726f20415049000000056167656e74000000216170692e6578616d706c652e636f6d0a66696c65732e6578616d706c652e636f6d0000000a726561645f7772697465000000477368613235363a3831386535386136306538396131303165646330386663373266363636643465313037303663373466623230386336306239356332356239323761613136626300000000000000000000000000000000000000000000000000000000
```

The signature:

```text
6ZZyTMKlo1gHcen/o/AzfBfdb9UbuDh7aH9bvxRpjlqeEPR63BFN4pbXhZQVIRVWdPZkx2nuLFotNWYOU8oyCg==
```

A second vector covers the grant fields. It has the same request id, nonce, expiry and credential, with `"action": "grant"`, `"value": "none"` and this grant:

```json
{
  "grantee": { "kind": "bot", "id": "bot-1" },
  "granteeName": "Finch",
  "access": "read",
  "duration": "chat",
  "chatId": "chat-1"
}
```

```text
000000206d61696e6672616d652e63726564656e7469616c2e617070726f76616c2e7631000000057265712d3100000040303031313232333334343535363637373838393961616262636364646565666630303131323233333434353536363737383839396161626263636464656566660000000d31373636303030363030303030000000056772616e7400000006637265642d310000000942c3bc726f20415049000000056167656e74000000216170692e6578616d706c652e636f6d0a66696c65732e6578616d706c652e636f6d0000000a726561645f77726974650000000000000003626f7400000005626f742d310000000546696e63680000000472656164000000046368617400000006636861742d3100000000
```

```text
sa8fJizhcljqy/vbSLCmfxUnZRrdwGouUcI4E7O6Vj6cxPEeD38kv1jCRi7HYvcnFRMo4RV3iSWAakpPm91nDg==
```

## Using a value inside the daemon

`CredentialService::resolve(Lookup)` in `packages/core-rs/crates/mainframe-server/src/credentials/` is the only way to an agent value. The caller passes the credential's id or name, the chat, its bot, its project, the host and the method. It gets a `SecretValue`, which prints as `[redacted]` and is wiped on drop, or a `Refusal`:

| Refusal | Meaning |
|---|---|
| `Missing` | There is no agent credential of that name, or its value is gone. |
| `WrongHost` | The host is not on the list. |
| `ReadOnly` | The credential or the grant does not cover the method. |
| `NoGrant` | This caller cannot be granted anything: an unknown chat, a chat that is not the claimed bot's or project's, or no registered key. |
| `NeedsApproval` | A person has to approve a grant. Ask for one with `ask`. |
| `Locked` | The keychain is locked. |
| `Unavailable` | The keychain or the database failed. |

Rules for callers:

- Take the bot and the project from the running session, never from the agent's arguments.
- Resolve right before each request. Do not store the value.
- Send it over HTTPS to that host only. Do not follow a redirect to another host with it, and resolve again for each hop.
- A `once` grant is used up when the value is handed out, even if the request then fails.
- Remove the value from response bodies and errors before an agent sees them.

`voice_key(host)` returns the voice key under the same host rule. `list_for_agents()` lists only what agents may know about.

## Routes

All answers use the usual envelope. A refusal adds a stable `code`.

| Route | Does |
|---|---|
| `GET /api/credentials` | Lists credentials. |
| `GET /api/credentials/status` | Storage state, plaintext entries and the signing key's id. |
| `PUT /api/credentials/plaintext` | Accepts or withdraws the plaintext file. |
| `POST /api/credentials/key` | Registers the first key. |
| `GET`, `POST /api/credentials/requests` | Lists waiting requests, or asks for a change. |
| `GET`, `DELETE /api/credentials/requests/{id}` | Reads or declines one. |
| `POST /api/credentials/requests/{id}/approve` | Applies a signed approval. Answers `{credential, grant}`. |
| `PATCH`, `DELETE /api/credentials/{id}` | Renames or deletes. |
| `GET /api/credentials/{id}/grants` | Lists grants. |
| `DELETE /api/credentials/{id}/grants/{grant}` | Removes one. |

| Code | Status |
|---|---|
| `invalid_body`, `invalid_name`, `invalid_hosts`, `invalid_value`, `invalid_grant`, `invalid_key`, `value_missing`, `value_unexpected` | 400 |
| `insecure_transport`, `signature_missing`, `signature_invalid`, `signing_key_unknown` | 403 |
| `credential_not_found`, `grant_not_found`, `request_not_found` | 404 |
| `signing_key_missing`, `signing_key_registered`, `plaintext_not_accepted`, `keychain_present`, `name_taken`, `voice_key_exists`, `automation_managed`, `request_used`, `request_stale` | 409 |
| `request_expired` | 410 |
| `too_many_requests` | 429 |
| `keychain_locked`, `keychain_unavailable`, `credentials_unavailable` | 503 |

A failure inside the store is a 500 without a code. Its detail goes to the log.
