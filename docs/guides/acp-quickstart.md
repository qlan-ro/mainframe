# ACP quickstart

Mainframe's daemon is an [Agent Client Protocol](https://agentclientprotocol.com) v2 agent. A client that speaks plain ACP v2 can create a Mainframe chat, prompt it, answer its permission requests, list, rename, close, resume and delete it, with no Mainframe code and no REST chat calls. Below: what to set up, how to connect, and a client you can run that walks the whole flow.

The client lives in [`acp-quickstart/`](./acp-quickstart/): `client.mjs` runs the steps, `connection.mjs` frames JSON-RPC over the WebSocket, and `answers.mjs` reads your answers from the terminal. It needs Node 24 and nothing else. The wire contract in detail, every extension and every error code are in the [facade reference](./acp-facade.md). The protocol is the [v2 schema pinned at `6cfd016a`](https://github.com/agentclientprotocol/agent-client-protocol/tree/6cfd016aa671d049c7ae35a0354f09b68168050c/schema/v2), the December 2.0.0-beta.7 revision.

## Before you start

- **Node 24.** The client uses the global `WebSocket` and `node:util`'s `parseArgs`.
- **A running daemon.** The desktop app starts one. A standalone install runs `mainframe`. It listens on `127.0.0.1` only, on port 31415 unless `DAEMON_PORT` says otherwise.
- **A provider profile.** The URL names a Mainframe adapter id, such as `claude` or `codex`. That provider's CLI must be installed and signed in on the daemon's machine. Mainframe runs the CLI. The client never sees provider credentials.
- **A registered project.** Add the folder as a project in the Mainframe app before you connect. ACP has no call that registers one. `--cwd` must be that project's root, as an absolute path on the daemon's machine. `session/new` answers any other directory with `-32602`.

Against a real daemon, the client starts a real agent turn in that project, which uses your provider quota. Try it on a throwaway project first.

## Connect

ACP defines stdio as its transport and lets implementations add their own. Mainframe's is a WebSocket per connection at `/acp/{profile}`, carrying one JSON-RPC 2.0 message per text frame, with no batches. A client that can only launch an agent over stdio needs a bridge to this socket.

On the daemon's machine, connect to `ws://127.0.0.1:31415/acp/claude` with no token. The daemon trusts loopback callers.

From another machine, you reach the daemon through its Cloudflare tunnel, which you turn on in **Settings → Remote Access** (see [Cloudflare tunnel](./cloudflare-tunnel.md)). A caller that comes through the tunnel needs a paired device token, sent as `?token=` on the upgrade URL. Without a valid token the upgrade gets `401`. An unknown profile gets `404`, checked after the token.

To get a token:

1. On the daemon's machine, open **Settings → Remote Access → Generate Pairing Code** in the app, or run `mainframe pair` with a standalone daemon. The six-character code works for five minutes.
2. On the client machine, exchange the code for a token at `POST /api/auth/confirm`, the one pairing route that needs no token. This writes the token to a file only you can read and prints nothing but an error:

   ```sh
   umask 077
   printf 'Pairing code: '; read -r CODE
   curl -sS -X POST "https://<tunnel-host>/api/auth/confirm" -H 'content-type: application/json' \
     -d "{\"pairingCode\":\"$CODE\",\"clientDeviceId\":\"$(node -p 'crypto.randomUUID()')\",\"deviceName\":\"ACP quickstart\"}" \
     | node -e 'const r = JSON.parse(require("fs").readFileSync(0, "utf8")); if (!r.data?.token) { console.error(r.error ?? "Pairing failed"); process.exit(1); } process.stdout.write(r.data.token)' \
     > ~/.mainframe-acp-token
   ```

3. Pass it in the environment. The client adds it to the URL, refuses a token typed into `--url`, refuses to send one over plain `ws://` to another host, and never prints it.

   ```sh
   MAINFRAME_ACP_TOKEN="$(cat ~/.mainframe-acp-token)" node docs/guides/acp-quickstart/client.mjs \
     --url wss://<tunnel-host>/acp/claude --cwd /home/me/projects/demo
   ```

The token is a credential for the whole daemon, not just ACP. Remove the device under **Settings → Remote Access → Paired Devices** to revoke it.

## Run it

```sh
node docs/guides/acp-quickstart/client.mjs --url ws://127.0.0.1:31415/acp/claude --cwd /home/me/projects/demo
```

| Option             | Meaning                                                                               |
| ------------------ | ------------------------------------------------------------------------------------- |
| `--url`            | Required. `ws://` or `wss://`, path `/acp/<profile>`.                                 |
| `--cwd`            | Required. The registered project's root, absolute.                                    |
| `--prompt`         | The prompt. Default: `Say hello in one short sentence. Do not use any tools.`         |
| `--title`          | The title to give the session. Default: `ACP quickstart`.                             |
| `--delete-session` | Delete the session this run created, at the end. Without it the chat stays in Mainframe. |

A run against the conformance harness's mock agent, with fictional data, prints this. Against a daemon the ids, commands, options and reply differ.

```text
[connect] ws://127.0.0.1:62416/acp/claude
[initialize] acp-conformance-mock-agent 0.0.0
[session] created sess_mock_1
[commands] /fixture-check /fixture-check-all
[config] model (model) = fixture-small
[config] fast (speed) = false
[config] mode (mode) = yolo
[config] mode yolo -> default, so the agent asks before acting
[state] running
[prompt] inserted as msg_user_2
[tool] Read the fixture notes pending
[state] requires_action

[permission] Read the fixture notes
  1. Allow once (allow_once)
  2. Reject (reject_once)
Choose 1-2, or press Enter to decline: 1
[permission] selected: Allow once
[state] running
[tool] Read the fixture notes completed
[state] idle (end_turn)
Agent: Mock agent fixture reply.
[turn] ended: end_turn
[list] found, cwd /home/dev/projects/demo, title null
[title] now "Quickstart demo"
[title] saved as "Quickstart demo"
[close] closed; prompts for it are refused until it is resumed
[state] idle
[resume] replayed 1 user_message, 2 tool_call_update, 1 agent_message; replay_complete came before the reply
[delete] sess_mock_1 deleted (soft); listed afterwards: no
```

## What happens, step by step

1. **`initialize`** with `protocolVersion: 2` and the client's `info`. The client asks for no extensions, so the daemon sends it no `_mainframe.dev/*` notifications. It checks that `capabilities.session` exists, and uses `session/set_title` and `session/delete` only when `capabilities.session.title` and `.delete` are present.
2. **`session/new`** with `cwd`. The reply carries the `sessionId`, the session's `availableCommands` and its `configOptions`. The session is active on this connection from the reply on. Later `available_commands_update` and `config_option_update` updates replace those lists.
3. **Ask first.** This step is Mainframe-specific. A new chat starts with the model and permission mode you set as defaults in Mainframe. Mainframe's `mode` option says how much the agent may do without asking, and its `default` value ("Interactive") makes it ask before it edits files or runs commands. When `mode` holds anything else, the client sends `session/set_config_option` to set `default`, and it stops before prompting if that fails. Even in `default`, a provider may read files without asking.
4. **`session/prompt`** with one text block and a fresh `idempotencyKey`. The reply's `messageId` means the message is in the conversation, not that the turn is over. The turn is over at the next `state_update` with `state: "idle"`, whatever its `stopReason`. While another turn runs, for example one sent from your phone, the daemon holds the prompt and answers when it inserts it, so the client sets no timeout on this call. Every error means the message was not inserted, and the client keeps your text as a draft. The reference lists the [error codes](./acp-facade.md#send-a-prompt). To retry after a lost reply, reconnect, `session/resume`, and send the same prompt with the same key. The daemon inserts it only once.
5. **Requests from the agent.** A `session/request_permission` shows its title and offered options. Only a number you type selects an option. Enter, other input, or the end of input declines with `{ "outcome": { "outcome": "cancelled" } }`, and the agent carries on without the permission. When the daemon withdraws a request with `$/cancel_request`, the client dismisses it and answers `cancelled`, which the daemon ignores. Any other request gets `-32601`. Because the client does not advertise `elicitation.form`, the agent's questions also arrive as permission requests, one option per choice. Picking an `allow_always` option can save a rule that later turns use, so a demo should pick `allow_once`.
6. **Cancel.** Ctrl-C during the turn sends `session/cancel`. The daemon withdraws the open permission requests with `$/cancel_request`, answers prompts it was still holding with `-32800`, and ends the turn with `idle` and `stopReason: "cancelled"`. The walk-through then goes on. If the stop fails, the daemon sends a warning `notice` and the turn's state again, and the turn goes on while the client waits. A second Ctrl-C quits. Quitting closes the connection and does not stop the turn.
7. **`session/list`** with the same `cwd`, page by page through `nextCursor`, until it finds its own session. An entry's `cwd` is the directory `session/resume` needs.
8. **`session/set_title`**. The reply holds the title as stored, trimmed and with runs of whitespace collapsed. Every connection where the session is active gets a `session_info_update`. Mainframe's generated title arrives the same way after the first prompt and never replaces a title you set.
9. **`session/close`**. The session stops being active here. Prompts for it now get `-32002`. The chat stays in Mainframe and in `session/list`.
10. **`session/resume`** with `replayFrom: { "type": "start" }`. The daemon sends the history as `session/update`s, then one `replay_complete`, then the current `state_update`, then the reply. The session is active again from the reply. Without `replayFrom` you get the current state and no history. An error reply with no `replay_complete` before it means the replay was cut short, so drop what it sent.
11. **The end.** Without `--delete-session` the client closes the session and leaves the chat in Mainframe. With it, see below.

## Optional destructive steps

Two steps change things you may want to keep, and the client takes neither on its own.

**`--delete-session`** sends `session/delete` for the session this run created, and nothing else. The client never deletes a session it found in a list. Mainframe's delete is soft. The chat leaves `session/list` and every Mainframe view, and `session/resume`, `session/prompt` and `session/set_title` for it get `-32002`. Deleting it again replies `{}`. The chat's record stays in Mainframe's database, marked deleted, and its worktree, branch, attachments and the provider's own transcript stay on disk. No ACP call brings it back. If the turn would not stop, the reply is `-32603` and nothing is deleted. The app's archive and discard are separate REST actions, described in the [reference](./acp-facade.md#delete).

**Approving a permission request** lets the agent act in your project. That is your choice at the prompt, never the client's.

## Where you still need Mainframe specifics

The standard flow above needs only the protocol, plus these Mainframe facts:

- the WebSocket transport, the profile in the path, and device pairing for remote access;
- registering the project in the app, and using its root as `cwd`. `session/new` and `session/resume` refuse a non-empty `mcpServers` and any `systemPrompt`;
- the `mode` option's values, if you want to make sure the agent asks first;
- child sessions: a subagent's updates arrive under the child's own `sessionId` after a `subagent_update`. This client follows only its root session, though it answers permission requests for children too.

Everything else Mainframe adds is opt-in under `_mainframe.dev` in `initialize`: heartbeats, queue snapshots and queue edits, revision cursors, compressed or windowed replay, rich permission answers. A client that asks for none of them gets the standard flow shown here. The [reference](./acp-facade.md) documents each one, and its [differences from stock ACP](./acp-facade.md#differences-from-stock-acp) lists where Mainframe departs from the protocol.

## Check the client

```sh
node --test tools/acp-conformance/test/quickstart.test.mjs
```

The test runs `client.mjs` itself against the conformance harness's mock agent, with fictional data. It needs no daemon, provider or network. It checks the whole flow with a typed answer, a decline when no answer can be read, Ctrl-C while a request is open, the daemon going away mid-turn, the refusals before connecting, and that the token never reaches the output.
