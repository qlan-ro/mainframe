# Transcript embed

From a clean checkout, run:

```sh
pnpm install --frozen-lockfile
pnpm --filter @qlan-ro/mainframe-types build
pnpm --filter @qlan-ro/mainframe-ui build:embed
```

Bundle the entire `packages/ui/dist/transcript-embed/` directory, preserving relative paths. Serve `transcript.html` and its assets from a dedicated local HTTP origin with JavaScript and CSS MIME types. Bind a local server to loopback only. ES modules need an origin with module loading support. The daemon must allow the WebView origin for REST and WebSocket traffic. Validate this on both mobile platforms, including HTTP LAN access and platform transport settings.

Before loading the page's script, inject `window.mainframeTranscriptConfig` with `{ version: 1, endpoint, token, chatId, theme?, fontScale? }`. Use a bare HTTP(S) daemon origin. Serialize the object into the native injection API and keep credentials out of page URLs, generated HTML, disk caches and logs. The embed consumes and deletes the bootstrap global. Reload the local document to change the chat, endpoint, token or theme in v1.

The shared contract lives in `@qlan-ro/mainframe-client-core/embed/bridge`. The embed sends JSON through `window.ReactNativeWebView.postMessage`. Wait for `ready` and a matching `chat-state` with `canSend` before sending. Call `window.mainframeTranscriptReceive(command)` via native injection with `{version: 1, requestId, type: 'send', text}` or `{version: 1, requestId, type: 'stop'}`. Use a unique request ID. `result.ok` reports whether the controller call resolved. Use the transcript and state updates for delivery and run status. A command with an invalid schema is ignored. The native composer owns draft text. V1 supports plain text sends.

The host must allow top-level navigation only to its exact bundled document. Reject new windows and validate every `open-link` event before passing an HTTP(S) URL to the system browser. Disable web debugging in shipped builds. ACP uses the daemon's existing WebSocket query authentication, so redact socket URLs in diagnostics. Use HTTPS for remote connections. The bundle blocks remote scripts, frames and images, and narrows network connections to the paired daemon before opening sockets.
