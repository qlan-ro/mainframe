# Projects live run

Two people, Olivia and James, on one Mac: a real Mainframe Cloud, a daemon per worker, the desktop UI for each person and a headless browser holding each window. Every part is the real program. Only the agents, GitHub and the operator's proxy are stand-ins.

## Build once

```sh
pnpm install && pnpm build:types
cd packages/core-rs
CARGO_BUILD_JOBS=4 cargo build -p mainframe-cloud --features stub-sign-in
CARGO_BUILD_JOBS=4 cargo build -p mainframe-daemon
```

`stub-sign-in` lets Cloud take its identities from a loopback server. A build without debug assertions refuses to compile with it. Any later `cargo build` of `mainframe-cloud` without the feature replaces the binary. Cloud then starts, but sign-in asks the real GitHub with a client ID that doesn't exist and fails.

## Run

```sh
node .agents/projects-live/run.mjs up      # start everything, under a minute
node .agents/projects-live/run.mjs status
node .agents/projects-live/run.mjs stop james-studio    # take one worker offline
node .agents/projects-live/run.mjs start james-studio
node .agents/projects-live/run.mjs sync    # after registering a project worker, granting access or adding a shared bot
node .agents/projects-live/run.mjs play turns.json    # script the agents; without a file, back to the usual answers
node .agents/projects-live/run.mjs down    # stop, keep the data
node .agents/projects-live/run.mjs clean   # stop and delete the run directory
```

`MF_LIVE_DIR` sets the run directory (default `/tmp/mainframe-projects-live`) and `MF_LIVE_PORT` the first of about 100 ports (default 33400). Keep the run directory's path short: a workspace's socket is in it, and macOS allows 103 bytes for the whole path. On Linux, set `MF_LIVE_CHROMIUM` to a headless Chromium. Logs are in `<run>/logs`, daemon logs in `<run>/<worker>/data/logs`.

| Name | What it is |
| --- | --- |
| `cloud` | `mainframe-cloud` with its own database. Everyone reaches it at its loopback address, not through `front`, so it has no trusted proxies |
| `front` | Stub GitHub, and a TLS proxy for `*.workers.test` and `github.com` |
| `olivia-mac`, `james-mac` | Each person's own daemon, the one their window opens on |
| `james-studio` | James's second personal worker. Pair it from his window with `mainframe-daemon pair` |
| `workspace-…`, `bot-…` | Project workspaces with a gateway, and shared bots. A workspace's gateway key and socket are in `<run>/<workspace>/run`. `sync` starts them from Cloud's records, which is the operator's job in production |
| `ui-…`, `browser-…` | Vite and headless Chromium for each person |

## Drive it

Attach Playwright to a window with `chromium.connectOverCDP` and the DevTools address `status` prints. Disconnect when you finish, and the window stays as it was. The browser keeps paired workers and the Cloud session, so reloading the page is a restart of the app.

To sign in, open `https://github.com/login/device` in that browser, enter the code from the app and choose a person. `POST http://127.0.0.1:<port + 2>/login/device` with `user_code` and `person=olivia` does the same.

Two mock providers answer every message. **Mock CLI** replies with text. **Mock CLI B** uses the daemon's tools: the first message renders a page, the second saves an artifact draft, the third proposes a question for a bot named Reviewer. A mock keeps no history: after its daemon restarts, a chat shows the whole recording without the person's messages, and a live share of it ends because its history changed.

To see an agent do something else, write its turns as JSON and `play` the file. Every session opened afterwards follows it, with either provider. This one sets a timer, edits a file, keeps the turn running for 20 seconds and then suggests a move:

```json
[
  [
    { "say": "I will check the build." },
    { "cron": "Check the build every morning" },
    { "write": { "src/cart.ts": "export const total = 0;\n" } },
    { "wait": 20 },
    { "tool": "chat_move_propose", "args": { "to": { "kind": "worker", "name": "Studio" }, "reason": "It has more memory." } }
  ]
]
```

`{ "ask": "npm publish" }` stops the turn until the person answers a permission request on screen. The script goes on whatever they answer.

### Voice

The page gets the local voice token from its daemon's `config.json`, as the desktop app would hand it over. The browser is muted and has a fake microphone, so nothing is recorded or played on the Mac. It plays `<run>/microphone-<person>.wav` once, from the moment the microphone opens. The file must be there before `up`. Without it the fake microphone beeps. For more than one sentence, replace `getUserMedia` in the page. Keep that track from going quiet altogether: OpenAI's clock stops while it gets no audio.

Voice calls the real OpenAI service and costs money. Its key is saved only with an approval that the Mac app signs, which a browser window can’t do, so voice here stops at the missing key until the harness has a signer of its own.

Voice settings refuse Studio's key too. Its window reaches it over plain loopback, and a daemon takes such a call for a stranger on its own computer. A worker behind a tunnel, on the network or over SSH is not affected.

Each person's checkout has the `origin` remote `https://localhost:<port + 3>/git/storefront.git`, which `front` serves, so a clone or a hand-off can use it.

## What keeps it apart from the installed app

- Every daemon has its own HOME, data directory and port. No `config.json` is copied.
- `PATH` starts with scripts named `claude`, `codex`, `cloudflared` and so on. They refuse to run and write a line to `<run>/blocked.log`.
- `up` refuses port 31415 and any port already in use. `down` stops only the recorded process IDs, after checking that each still belongs to the process it started.
- The browser resolves nothing but this machine.
