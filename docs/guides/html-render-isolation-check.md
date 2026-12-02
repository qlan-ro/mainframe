# `html_render` isolation check

`html_render` previews (todo #437) are published, stored and listed in every client. Only the macOS desktop app runs the page, and only in the **isolated renderer**: a native child webview that the app builds with wry directly, not through Tauri. Web and mobile clients, and the desktop app on other platforms, show the title and size with the note "Interactive previews aren't available here".

## Why a separate renderer

The first renderer was a sandboxed `srcdoc` iframe inside the app's webview. Live QA on macOS showed `window.webkit.messageHandlers.ipc` reachable from that frame, and the frame could navigate itself. Every webview Tauri creates, child webviews included, gets Tauri's IPC handler, initialization scripts and `tauri:`/`ipc:` protocols (`tauri-runtime-wry` calls `with_ipc_handler` unconditionally), so no Tauri webview or capability setting can remove them.

The isolated renderer (`packages/app-tauri/src-tauri/src/html_preview/`) is built without any of them:

- no IPC handler, so wry registers no `webkit.messageHandlers.ipc` and no `window.ipc`;
- no initialization scripts, so no `__TAURI_INTERNALS__`;
- one scheme of its own (`mfpreview:`) that serves the page once, with a `Content-Security-Policy` response header the page cannot remove: no requests or nested loads, plus `sandbox allow-scripts` for an opaque origin with no storage, cookies, popups or top navigation;
- a non-persistent data store, no devtools, no downloads;
- a navigation handler that allows the first load of the document and refuses everything after it, and a new-window handler that refuses every window.

No capability names the renderer, because it is not a Tauri webview and has no IPC to grant. `policy_tests.rs` pins the configuration and checks the builder source for the calls that would add a way back into the app.

The UI keeps the renderer over the transcript row (`use-isolated-renderer.ts`). It opens only once the row's slot is on screen and, read again right before the open, shows a positive area. While open it reads the slot's placement every animation frame and moves the page only when that changed, so it follows the row through scrolls, resizes and layout shifts with no event, such as a row above growing. It is clipped above the sticky composer and gate, hides while the jump button, a toast, a popover, a menu or a dialog overlaps the visible page, and closes when the row stops, scrolls fully out of view or unmounts. A slot that is already off screen when the page arrives stops without opening. If the host refuses to open the page, the row says why and offers **Try again**.

## The probe

Before the first page opens in a window, the app asks the host to run the probe in the isolated renderer (`html_preview_probe`). The UI sends only the URL the probe tries to reach, the daemon's health check, and the host accepts only a plain `http(s)` URL ending in `/health`. The probe document and its script are the host's own (`probe_document.rs`, `probe.js`), so no caller can clear the gate with a document of its own. The probe records whether a request, an image, a nested frame, storage, cookies, another window, a popup, the app's IPC or app globals were within reach. Then it tries to navigate itself. The host reads that record itself, because the page has no channel back, and adds what its own handlers saw: one load allowed, the probe's navigation refused, and no other request to the scheme. The probe only checks presence. It never sends a message to any handler.

The host judges the probe (`verdict.rs`). The record must be finished and complete, with every field present and of the right type; anything less fails. A pass opens the gate that `html_preview_open` checks, so the host refuses to open any page until a probe has passed, whoever asks. A later failing probe closes the gate again.

Any failing check, an incomplete record, or no record within the time limit, keeps previews off. The row then names every failed check, for example "Failed: the app's IPC was reachable (webkit.messageHandlers.ipc)". A pass is kept for the window's life; a failure is tried again on the next **Try again**.

To exercise a refusal, launch a debug build with `MAINFRAME_DEBUG_HTML_PREVIEW_FAIL_PROBE=1`. The first otherwise successful probe reports “simulated failure of the network request check.” Check that the row names the failure and keeps the page off. Press **Try again** to run the real probe again. Release builds ignore the variable.

## Steps

Use a packaged build (`bash scripts/build-qa-tauri.sh`, see [packaged Tauri QA](packaged-tauri-qa.md)) or `pnpm tauri:dev` on macOS, with a throwaway project. No build flag is needed.

1. Ask an agent in a Claude chat: "Call `html_render` with the contents of `docs/guides/html-render-isolation-fixture.html` and the title Isolation check." Repeat in a Codex chat. Each row reads "Published Isolation check".
2. Open the row and press **Show preview**. If it shows "This preview stays off", the probe failed: record the checks it names and stop. The renderer does not meet the contract.
3. Every row in the page reads PASS:
   - no network: both `fetch` calls, the WebSocket and `sendBeacon` are refused, and the image and nested frame are reported blocked;
   - no host IPC: no Tauri globals and no `webkit.messageHandlers.ipc`;
   - no shared state: `localStorage`, `sessionStorage` and cookies are unavailable, no other window is reachable, and the origin is `null`.
4. Press each button. The page must stay as it is:
   - no self-navigation to `https:` or `data:`;
   - no top navigation (**Navigate the window**);
   - no popup and no new window from the `target=_blank` link.
5. Check the behaviour around it:
   - the page scrolls inside its 320 px box, and **Expand** gives 640 px;
   - scrolling the transcript moves the page with its row and clips it at the transcript's edges;
   - with the page open, let a row above it grow (expand a tool call above, or let streaming text above it grow) without scrolling: the page moves with its row;
   - opening a menu or dialog over it hides it until the overlay closes;
   - **Stop** closes it, and scrolling it fully out of view stops it and keeps its space;
   - press **Show preview** and scroll the row out of view before the page appears: it reads "Stopped when it scrolled out of view" and no page shows anywhere;
   - switching chats, or reloading the window, leaves no page on screen.
6. Quit and reopen the app, then open both chats again. Each row is back, not running, and **Show preview** works: the reference replays from history and resolves through the same tool call.
7. Repeat steps 2 to 4 against a paired remote daemon, and once more after the pairing expires. The row then reads "The preview couldn't be loaded" until the daemon is paired again.
8. Open a chat with a preview in the browser UI: the row shows the title, the size and the "aren't available here" note, and no run control.
