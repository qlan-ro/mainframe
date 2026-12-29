# Transcript embed

From a clean checkout, run:

```sh
pnpm install --frozen-lockfile
pnpm --filter @qlan-ro/mainframe-types build
pnpm --filter @qlan-ro/mainframe-ui build:embed
```

The build caps eager JavaScript at 850,000 gzip bytes. CodeMirror and Lexical are in lazy chunks. The embed omits xterm. Bundle the entire `packages/ui/dist/transcript-embed/` directory, preserving relative paths.

Serve `transcript.html` and its assets from a dedicated HTTP origin bound to loopback, with JavaScript and CSS MIME types. The daemon accepts HTTP(S) origins on `localhost` and `127.0.0.1`, including explicit ports. A `file://` document with an opaque `null` origin fails REST CORS. Expo needs a native asset server for the current bundle. On iOS, suspension can make that server unavailable when the WebView requests a lazy chunk after resume. Verify that the server is accepting requests before resuming the WebView, and recreate the document and reopen the same chat if asset loading failed.

A single HTML document with inline assets and an HTTP loopback base URL is a candidate for removing the server. Confirm the actual REST Origin and WebSocket behavior on both WKWebView and Android WebView before using that approach. Confirm LAN HTTP transport and HTTPS tunnel access on each platform.

## Bridge

The contract lives in `@qlan-ro/mainframe-client-core/embed/bridge`. The embed sends versioned JSON through `window.ReactNativeWebView.postMessage`.

- Start the WebView without config to prewarm it. Wait for `ready`, then send `{version: 1, requestId, type: 'init', config}` when the user opens a chat. Config is `{version: 1, endpoint, token, chatId, theme?, fontScale?, showRunningSteps?, showMentionedFiles?}`, with a bare HTTP(S) daemon origin. `showRunningSteps` defaults to `false`, which groups a running turn's calls into one row. `showMentionedFiles` also defaults to `false`; when true, the HTML pages and images a finished reply mentions appear under it. The host's values replace any the page stored earlier.
- A host can also inject the config before load as `window.mainframeTranscriptConfig`. The embed consumes and deletes that global. Wait for both `ready` and the matching `chat-state` before using the initialized transcript.
- Send `{version: 1, requestId, type: 'open-chat', chatId}` to switch chat on the same connection. Reload to change the endpoint or token. The native host updates the root theme and font size for the current document when those preferences change. Send `{version: 1, requestId, type: 'preferences', showRunningSteps, showMentionedFiles}` when the viewer changes either setting. The open page applies it without reloading or opening the chat again, and keeps it for the session even when it cannot store it. Like Stop, the phone writes it past any send still waiting for its result. It counts the value applied only after an `ok` result, and writes it again on the page's next `chat-state` until the page takes it.
- For a shared bot's conversation, load a page of its own and send `{version: 1, requestId, type: 'show-bot-chat', chat, display}` instead of `init`, again after each change. `chat` is `{id, name, running, rows}`, with the rows the host read through Cloud. `display` is `{theme, fontScale, showRunningSteps}`. The page gets no worker and no token, and its policy blocks every connection. Its events name the chat `shared-bot`. Files and local servers the bot names are plain text, because they are on the bot's worker.
- Send `{version: 1, requestId, type: 'send', key, text}` when the matching state reports `canSend`. `key` is the message's idempotency key and names it from then on. Use a new key for each message, and the same one to send that message again. Send `{version: 1, requestId, type: 'stop'}` while `runState` is `running`, including when a gate is pending.
- Before a send or an approval in a project, the page posts `{type: 'project-rules', id, projectId}`, because it isn't signed in to Cloud. Answer with `{version: 1, requestId, type: 'project-rules', id, rules}`, where `rules` is `{projectInstructions?, projectKnowledge?}` and empty for a private project, or with `error`, a sentence the page shows while it holds the message back. Write the answer past the send that waits for it. Without one the page gives up after 30 seconds.
- The `result` of a send carries `unsettled: {id, key, state}` while its message is not settled, for a success as well as a failure. Keep a copy of the message from then on. `{type: 'sends', chatId, sends}` lists every unsettled send of a chat, also of one left behind another, each time the list changes. A send it no longer lists is settled, so drop the copy. `key` can change when a refused steer is queued instead. [When a sent message is settled](../../../docs/guides/acp-first-party-clients.md#when-a-sent-message-is-settled-on-the-phone) has the states and what to do when the page goes.
- Name the messages an earlier page left `queued` in `sends: [{id, key}]` on `init` or `open-chat`. The page reports on them like on its own, and as `unknown` when the daemon shows them nowhere, also not in history the page has not loaded. Add `returned: true` for a message that is back in the host's composer. The page lists it only once the daemon shows it: as `queued`, or as `delivered` when it is in the transcript.
- Use unique request IDs. `result.ok` reports whether a command resolved successfully. Refused or malformed commands with a valid request ID return `ok: false`. Use the transcript and state events for delivery and run status.

Serialize each chat's commands through the native injection API. `open-chat` need not wait for a `send` the page already has: the page finishes that send with another chat open, and still posts its `result`. End the injected JavaScript with `true;` so the Promise from the receive function is discarded. Keep credentials out of page URLs, generated HTML, disk caches and logs. ACP uses WebSocket query authentication, so redact socket URLs in diagnostics. Use HTTPS for remote connections.

The native composer owns draft text, image attachments and quoted replies. The shared transcript handles find. After a `query` it lists the matches at the bottom of the page and reports `listing: true` in `find-state`. The list goes when the person chooses a match there, or the host sends `next`, `prev` or `close`. A versioned `open-session` event carries the source chat, destination chat and a kind of `fork` or `task`. Task destinations open read-only, including archived tasks and tasks missing from the mobile session list. The host checks that the source is still active before pushing a native chat screen. File references display as text. External HTTP(S) links open in the system browser.

Images bundled with the page, embedded as data, or fetched as bytes from the paired daemon can render in the transcript. Third-party image URLs show the unavailable fallback.

The host must restrict top-level navigation to its exact bundled document, reject new windows and validate every `open-link` event before passing an HTTP(S) URL to the system browser. Disable web debugging in shipped builds. The bundle blocks remote scripts, frames and images, and narrows network connections to the paired daemon before opening sockets.
