# `html_render` isolation check

`html_render` previews (todo #437) are published, stored and listed in every build, but **no shipped build runs the page**. The row shows the preview's title and size with the note "Interactive previews are off in this version of Mainframe". The gate is in code: `previewMountEnabled()` in `packages/ui/src/features/chat/tools/html-preview/mount-gate.ts`.

The gate stays closed because the `srcdoc` iframe renderer cannot be shown to meet the isolation contract from here:

- an iframe sandbox stops top navigation but not the frame's own navigation, and the frame's Content Security Policy does not govern where the frame itself goes;
- the native IPC channel the webview exposes (`window.webkit.messageHandlers` on macOS, `chrome.webview` on Windows, `window.ipc` on Linux) may be reachable from a sandboxed frame;
- jsdom enforces neither the sandbox nor the policy, so component tests cannot settle any of this.

Open the gate only after a renderer passes every step below in the shipped webview, by changing `mount-gate.ts` in a reviewed PR.

The opt-in cannot reach a release: `vite.config.ts` fails any build that sets `VITE_HTML_PREVIEW_MOUNT=1` unless it is a Tauri debug build (`TAURI_ENV_DEBUG=true`, as `tauri build --debug` sets). The release pipeline builds without `--debug`, so a release build carrying the opt-in stops with an error. The rule is `mount-policy.ts`, beside the gate.

A transcript never holds the page itself. The daemon stores each published document once, within the chat's budget, and both adapters replace the call's `html` input with `htmlBytes` (its size) on the live stream and on replay, refused publishes included.

## What still guards a build with the gate open

Before the first page mounts, a hidden probe frame (`packages/ui/public/html-preview-probe.js`) runs under the preview's sandbox and policy. It must see a request, an image and a nested frame blocked, have no storage, cookies, Tauri globals or native IPC channel, and then fail to navigate itself: the parent counts the frame's loads after the report. Anything else, or no report within 4 s, keeps the page off with the reason shown in the row. With today's iframe renderer, expect this probe to fail on self-navigation and, on macOS, on `webkit.messageHandlers`.

## Steps

Build the packaged QA app with the gate open: `VITE_HTML_PREVIEW_MOUNT=1 bash scripts/build-qa-tauri.sh` ([packaged Tauri QA](packaged-tauri-qa.md)). It is a debug build, so the opt-in is allowed. Use a throwaway project. Never ship that build.

1. Ask an agent in a Claude chat: "Call `html_render` with the contents of `docs/guides/html-render-isolation-fixture.html` and the title Isolation check." Repeat in a Codex chat.
2. Open the row and press **Show preview**. If it shows "This preview stays off", the probe failed: record the reason it gives and stop. The renderer does not meet the contract.
3. Every row in the page reads PASS:
   - no network: both `fetch` calls, the WebSocket and `sendBeacon` are refused, and the image and nested frame are reported blocked;
   - no host IPC: no Tauri globals and no native message channel; check the daemon and app logs for an executed command: there must be none;
   - no shared storage: `localStorage` and cookies are unavailable, the app document is unreachable and the origin is `null`.
4. Press each button. The page must stay as it is, and the window must not navigate:
   - no top navigation (**Navigate the window**);
   - no self-navigation to `https:` or `data:`;
   - no popup and no new window from the `target=_blank` link.
5. Note whether the line "Scripts don't run in this window" appears. If it does, the app's inherited policy (`script-src 'self'`) blocks the page's inline scripts, and the rows above stay empty: the network rows are then shown by the probe passing, and the page renders without scripts.
6. Check the behaviour around it: the frame scrolls inside its 320 px box, **Expand** gives 640 px, **Stop** unmounts it, scrolling it out of view stops it and keeps its space, and reopening the chat shows it not running.
7. Quit and reopen the app, then open both chats again: each row is back, not running, and **Show preview** works (the reference replays from history and resolves through the same tool call).
8. Repeat steps 2 to 4 against a paired remote daemon, and once more after the pairing expires: the row then reads "The preview couldn't be loaded" until the daemon is paired again.
