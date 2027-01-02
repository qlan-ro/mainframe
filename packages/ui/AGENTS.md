# `@qlan-ro/mainframe-ui`

The React renderer for the desktop app, consumed by `packages/app-tauri` and `packages/app-electron`. Read the root `AGENTS.md` first. This file holds the rules for this package. How each part is built, and why, is in the [implementation notes](docs/implementation-notes.md) and the [chat area notes](docs/chat-area-notes.md).

## assistant-ui boundary

Do not look for an assistant-ui answer to transcript code.

- **assistant-ui owns** the composer field's behaviour (drafts, IME, paste, key handling), attachments, quoting and selection, the action bar, and the session list. It stays the runtime bridge through `useExternalStoreRuntime`.
- **Mainframe owns the transcript:** the data path, turns, rows, the list, scrolling, paging, sub-agents, gates and the queue. Do not adopt `onLoadEarlier`, `createThreadRowsSelector` or `ThreadPrimitive.Row` (#948).
- **The transcript reads Mainframe's own message model** (`TranscriptMessageLike`, `TranscriptMessage`, #466). Two modules are the whole boundary:
  - `features/chat/view-model/aui-bridge.ts` is the only transcript module that imports assistant-ui's message types. Replacing assistant-ui's normalizer is a change to this file.
  - `features/chat/view-model/message-data.ts` is the only module components read message data through. A transcript component never writes `useAuiState((s) => s.message…)` or reads `s.thread.messages`. Thread state that is not message data (`s.thread.isRunning`, `s.threadListItem`) still comes from the store.
  - The composer and the session list keep assistant-ui's types.
  - The check, which must list only `aui-bridge.ts`: `grep -rnE "\b(ThreadMessage|ThreadMessageLike|MessagePartState|ToolCallMessagePart|ExportedMessageRepository|ToolCallTiming)\b|core/internal" src --include='*.ts*' | grep -vE '__tests__|\.test\.|features/chat/composer/'`.
- **shadcn owns presentation** for rows, gates, code, the composer's card, tiles and buttons. "shadcn" means its core components and its AI Elements at ui.shadcn.com, never the deprecated `vercel/ai-elements`. Adopt shadcn's component unless it lacks something we need, and say what that is.
- **One writer per scroller.** All of assistant-ui's viewport scrolling stays off: `autoScroll`, `scrollToBottomOnThreadSwitch`, `scrollToBottomOnRunStart`, `scrollToBottomOnInitialize` and `unstable_focusOnThreadSwitched`. `features/chat/thread/use-scroll-owner.ts` is the one writer of the scroll position on the plain list, which is the default. `features/chat/thread/use-thread-bottom-pin.ts` is the one follower on the old list. Do not add another.
- Bump assistant-ui only for a fix we need. Pin every `@assistant-ui/*` package to an exact version and move them together. Never use `^` ranges. The `INTERNAL` import (the composer's input-plugin registry) breaks first on a bump.

## Runtime and data

- The chat runtime is `useExternalStoreRuntime` fed by a per-chat controller. Not AssistantTransport.
- No app-side message cache. The daemon is the single source of truth, and the controller holds only the per-chat projection. Drift is handled by the facade's resume replay, never by a client cache, a daemon `seq` or a REST refetch.
- Only the window that owns an outbox record may show or change it. After its window dies, `features/chat/outbox/` takes ownership while holding the old window’s lock. Capture `scope(chat, port)` before waiting. Use `add(scope, fields)` and `outboxMetadata(id)` before clearing a composer. Use `change` for synchronous actions and `reserve` before an asynchronous action. Only its token can finish it. Never write records directly.
- Read a thread with `readDraft` in `chat/runtime/take-drafts.ts` or a whole chat with `boxOf` in `sessions/new-thread/unsent-in-chat.ts`. Use `isEmptyDraft` for occupancy. The snapshot includes unfinished comments, pending edits and the linked task. Keep the distinction between an occupied draft and a message ready to send.
- Call `moveDraft` for picker changes and automatic folder fallback. Capture `watchPlace` before waiting, then check it before writing. Send also compares the content and the active visit. Keep account and worker checks through session creation. Use `forgetChat` after confirmed deletion. Archive and Undo retain every part.
- A queue row stays hidden in the outbox until the daemon confirms delivery or withdrawal. Keep the key and comments through Edit. `submitBox` changes the key only when the content changes. `keepUnsent(chatId)` snapshots a box for a move. `saveRestartDrafts()` saves each draft under its own identity and returns an undo for a refused restart. It refuses to restart during a reservation or when privacy is unknown. Temporary drafts stay in memory and switching to Temporary erases the stored box. The same writer tracks placed records through edits and flushes on page hide. `KeepBox` saves the box a moment after every change, or at once when a quit hides the window, so an unsent message outlives a plain quit. It has no 90-day limit. Missing files block sending until replaced or explicitly removed.
- An optimistic send reconciles by the `messageId` in its `session/prompt` answer, never by text, count or time.

## Architecture

- **Feature-first** under `features/`. `layout/` only composes features into the two surfaces. No feature imports `layout/`.
- **Surface intent, not reach-through.** A feature that needs to open a file, diff or surface emits an intent. Never `someStore.getState().openX()`.
- **`lib/host/` is the only door to the desktop shell.** Ask `useHost()` or `getHost()` for an ability, never for the shell's name. The approval window has its own door, `lib/host/approval-window.ts`. The linter enforces both. The boot scripts in `public/` run before any module and only read the port the shell leaves in `window.__MAINFRAME_BOOT_PORT__`.
- **A web page is shown with `PageView`** (`lib/host/PageView.tsx`). The Electron app can't show one yet. On Tauri the page is a native view above the DOM. Hiding it under overlays, measuring it and its stand-in picture stay in `lib/host/tauri/page-view/`. A new element that lies over a page is added to the list in `use-preview-occlusion.ts` there.
- **Pure logic** (item conversion, diff math, file types) stays in bundleable TypeScript, not in the daemon.

## Surfaces

- There are two surfaces, `chat` and `workspace` (`SurfaceId`). Files and Run are not surfaces. Their tabs live in the workspace's one pane model (`store/run-pane.ts`, `store/run-pane-file-tabs.ts`). Read a file tab with `activeFileTab(run)`, never by reaching into panes at a call site.
- Every tab is stamped with the active scope when it is created, and the surface renders only the tabs of the active scope. `chat` and `agent` tabs are the exception (`isConversationTab`): they belong to the session and show in every scope.
- Chat tabs never lose an unsent message. Closing a tab, hiding the workspace or switching session only takes the composer off screen. Exactly one composer owns a chat at a time.
- Hiding is not closing. `toggleSurface('workspace')` keeps the panes and kills nothing. Kill-before-remove (`store/terminal-cleanup.ts`) and tunnel release belong to the real close paths: `closeRunTab` and `releaseRunScope`.
- The floor is whichever surface is the last one showing, not chat. Either surface can be hidden until it is the last.
- One chat surface. Its header names the open conversation, and the name opens search to switch. There is no row of session tabs. ⌘W and ⌃⇥ go back through the chats opened in this run (`features/recent-chats/`) and never close one. While the focus is in the workspace, ⌘W closes its open tab instead (`store/workspace-tab-actions.ts`), and a terminal asks first. A second chat column was rejected: a session opens beside the conversation as a workspace tab. Surfaces never exchange tabs.
- One right column holds Session and Files, one at a time (`layout/RightColumn.tsx`, `store/right-column.ts`). It has its own place while every pane beside it keeps 480 px. Otherwise it floats over the window's edge and leaves on Escape, a press outside or an opened file. Files is offered only while the workspace is open, and a coordinator's page never docks it.
- Home and a project's page are one split: Overview and chat (`features/projects/page/PageFrame.tsx`, `store/page-split.ts`). Where both don't fit, the Overview slides over the chat.
- Tasks, Automations, the advisor and Settings have one bar, drawn by the shell. A view adds to it through `InViewHeader` (`lib/view-header.tsx`), never with a second bar.

## Components and theme

Before writing markup or classes, load the [Mainframe design skill](../../.agents/skills/mainframe-design-system/SKILL.md) for shadcn, token mappings and verification.

## Conventions

- No file over 300 lines, no function over 50.
- Every interactive element needs a stable `data-testid` (`<surface>-<element>`). `ui/` primitives stay passthrough.
- `convert-acp-item` invariants are load-bearing. Stable item ids are the message keys, the same live, in resume replay and in history. An untouched container returns the same `TranscriptMessageLike` on every conversion. At least one content part and the error fallbacks stay. The rows, `TurnCache` and assistant-ui's store memoize on that identity, and the render cost of every streamed chunk depends on it.

## Daemon contract

Chat rides the ACP facade: the `/acp/{adapter-profile}` WebSocket, pinned protocol v2 plus the `_mainframe.dev` extension namespace (`lib/daemon/acp-client.ts`, spec `docs/specs/2026-08-28-todo-350-wire-protocol-payload-grammar.md`). It is the only chat wire protocol. The side-band `/` WebSocket keeps the non-chat domains: sessions list, config, launch, background tasks, worktree offers, workflows and notifications. The spec's decision log governs contract changes.
