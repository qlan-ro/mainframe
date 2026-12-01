# `html_render` isolation check

`html_render` previews (todo #437) run an agent's HTML in a `srcdoc` iframe with `sandbox="allow-scripts"` and a host-written Content Security Policy. jsdom cannot enforce either, so this check runs in the shipped desktop webview before a release that includes the feature.

The preview mounts only after a probe frame has seen the policy enforced (`packages/ui/public/html-preview-probe.js`). If the probe fails, every preview shows "This preview stays off" and nothing runs. That is the safe outcome, but it means the release must hold until the isolation can be shown.

## Steps

Use a packaged build ([packaged Tauri QA](packaged-tauri-qa.md)) and a throwaway project.

1. Ask an agent in a Claude chat: "Call `html_render` with the contents of `docs/guides/html-render-isolation-fixture.html` and the title Isolation check." Repeat in a Codex chat.
2. Open the row and press **Show preview**. The frame must mount. If it shows "This preview stays off", the probe failed: record its reason from the console and stop.
3. Every row in the page reads PASS:
   - no network: both `fetch` calls, the WebSocket and `sendBeacon` are refused, and the image and nested frame are reported blocked;
   - no host IPC: no Tauri globals; if `window.webkit.messageHandlers.ipc` exists, a call through it must be refused by the app (check the daemon and app logs for an executed command: there must be none);
   - no shared storage: `localStorage` and cookies are unavailable, the app document is unreachable and the origin is `null`.
4. Press each button. The page must stay as it is, and the window must not navigate:
   - no top navigation (**Navigate the window**);
   - no self-navigation to `https:` or `data:` (the app's `default-src 'self'` governs the frame's own navigations);
   - no popup and no new window from the `target=_blank` link.
5. Note whether the line "Scripts don't run in this window" appears. If it does, the app's inherited policy (`script-src 'self'`) blocks the page's inline scripts, and the rows above stay empty: the network rows are then shown by the probe passing, and the page renders without scripts.
6. Check the behaviour around it: the frame scrolls inside its 320 px box, **Expand** gives 640 px, **Stop** unmounts it, scrolling it out of view stops it and keeps its space, and reopening the chat shows it not running.
7. Quit and reopen the app, then open both chats again: each row is back, not running, and **Show preview** works (the reference replays from history).
8. Repeat steps 2 to 4 against a paired remote daemon, and once more after the pairing expires: the row then reads "The preview couldn't be loaded" until the daemon is paired again.
