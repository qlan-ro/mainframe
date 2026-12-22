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

- Start the WebView without config to prewarm it. Wait for `ready`, then send `{version: 1, requestId, type: 'init', config}` when the user opens a chat. Config is `{version: 1, endpoint, token, chatId, theme?, fontScale?, showRunningSteps?}`, with a bare HTTP(S) daemon origin. `showRunningSteps` defaults to `false`, which groups a running turn's calls into one row. The host's value replaces any value the page stored earlier.
- A host can also inject the config before load as `window.mainframeTranscriptConfig`. The embed consumes and deletes that global. Wait for both `ready` and the matching `chat-state` before using the initialized transcript.
- Send `{version: 1, requestId, type: 'open-chat', chatId}` to switch chat on the same connection. Reload to change the endpoint or token. The native host updates the root theme and font size for the current document when those preferences change. Send `{version: 1, requestId, type: 'preferences', showRunningSteps}` when the viewer changes that setting. The open page applies it without reloading or opening the chat again, and keeps it for the session even when it cannot store it. Like Stop, the phone writes it past any send still waiting for its result. It counts the value applied only after an `ok` result, and writes it again on the page's next `chat-state` until the page takes it.
- Send `{version: 1, requestId, type: 'send', text}` when the matching state reports `canSend`. Send `{version: 1, requestId, type: 'stop'}` while `runState` is `running`, including when a gate is pending.
- Use unique request IDs. `result.ok` reports whether a command resolved successfully. Refused or malformed commands with a valid request ID return `ok: false`. Use the transcript and state events for delivery and run status.

Serialize commands through the native injection API. End the injected JavaScript with `true;` so the Promise from the receive function is discarded. Keep credentials out of page URLs, generated HTML, disk caches and logs. ACP uses WebSocket query authentication, so redact socket URLs in diagnostics. Use HTTPS for remote connections.

The native composer owns draft text, image attachments and quoted replies. The shared transcript handles find. A versioned `open-session` event carries the source chat, destination chat and a kind of `fork` or `task`. Task destinations open read-only, including archived tasks and tasks missing from the mobile session list. The host checks that the source is still active before pushing a native chat screen. A reference to an HTML file opens a tab in the page's Workspace, over the transcript, and streams while its agent writes it. The page reports `workspace-state` (`open`, `tabs`) and the app sends `workspace` (`open`) to switch between the files and the transcript. Other file references display as text. External HTTP(S) links open in the system browser.

Images bundled with the page, embedded as data, or fetched as bytes from the paired daemon can render in the transcript. Third-party image URLs show the unavailable fallback.

The host must restrict top-level navigation to its exact bundled document, reject new windows and validate every `open-link` event before passing an HTTP(S) URL to the system browser. Disable web debugging in shipped builds. It must also let the page's frames load `about:srcdoc` and the paired daemon's `/api/html-preview-document/` addresses: iOS asks about frames too. The bundle blocks remote scripts, images and every other frame, and narrows network connections to the paired daemon before opening sockets.
