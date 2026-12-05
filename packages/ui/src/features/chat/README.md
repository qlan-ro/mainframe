# `features/chat/` — charter

The chat surface, built on **assistant-ui** (`useExternalStoreRuntime`) over a
**per-chat controller** that adapts the daemon's ACP facade. The wire contract
lives in `lib/daemon` (facade: `acp-client.ts`; side-band: `ws-client.ts`) +
`lib/api`; everything here is the _adapter_ over it. Spec:
`docs/specs/2026-08-28-todo-350-wire-protocol-payload-grammar.md`.

## Data flow

```
/acp/{profile} WS  →  controller (state)   →  view-model (projection)  →  runtime (aui adapter)
side-band / WS        per-chat reducer        AcpItem→ThreadMessage        useExternalStoreRuntime
lib/api (REST)                                                                     │
                                                                                   ▼
                                            messages · parts · tools · gates · composer (render + input)
```

## Subdirectories

| Dir               | What                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Key files                                                                                                                                                                                                               |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **`controller/`** | The stateful seam: a per-chat `AcpChatController` + a **pure reducer** split by plane. `AcpSessionPlane` speaks the facade (transcript items, run frames, gates, `session/resume` on heartbeat gaps); `ChatWsSubscription` + `chat-event-router` handle the side-band (config, background tasks, worktree offers, workflow runs); `chat-environment-state` reduces that slice; `chat-reconcile` owns the optimistic-send pending slice + multiset matcher; `chat-actions` the send/retry/worktree flows; `ChatPlaneLoader` the deduped REST-seed + facade-attach. | `acp-chat-controller.ts`, `acp-session-plane.ts`, `chat-thread-state.ts`, `chat-environment-state.ts`, `chat-reconcile.ts`, `chat-actions.ts`, `chat-plane-loader.ts`, `project-messages.ts`, `transcript-projector.ts` |
| **`runtime/`**    | The assistant-ui adapter: the `useExternalStoreRuntime` wiring in `use-chat-thread-runtime.ts`, and the `extras` contract + consumer hooks (`useChatExtras`, …) in `chat-extras.ts`.                                                                                                                                                                                                                                                                                                                                                          | `use-chat-thread-runtime.ts`, `chat-extras.ts`                                                                                                                                                                          |
| **`view-model/`** | **Pure projection** — facade `session/update`s accumulate into stable-id items (`acp-item-accumulator`), converted to native `ThreadMessage`s (`convert-acp-item`/`convert-acp-user`). No React. `view-model/turn/` groups messages into turns, splits each into steps, markers and the answer, and words every row and pill.                                                                                                                                                                                                                                     | `acp-item-accumulator.ts`, `convert-acp-item.ts`, `convert-acp-container.ts`, `convert-acp-user.ts`, `content.ts`, `message-meta.ts`, `turn/`                                                                           |
| **`messages/`**   | Per-role message components + their chrome.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | `turn/` (the turn's rows), `AssistantMessage`, `UserMessage`, `SystemMessage`, `MessageActionBar`, `MessageFooter`, `ReadMoreBubble`, `user-directives`                                                                 |
| **`parts/`**      | Content-part renderers (the inside of a message).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 | `markdown-text`, `CodeHeader`, `syntax-highlight`, `markdown-url-transform`, `extract-text`                                                                                                                             |
| **`thread/`**     | The thread shell — scroll viewport, the virtualized message list, composer + gate mounts.                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | `ChatThread.tsx`, `ChatThreadViewport.tsx`, `VirtualMessages.tsx`                                                                                                                                                       |
| **`tools/`**      | What a step's row or an event's pill opens on (read-only). `view-model/turn/tool-kind.ts` says which row or pill a tool gets.                                                                                                                                                                                                                                                                                                                                                                                                                                     | `bodies/`, `markers/`, `chat-tool-context`, `ToolResultExpand`, `shared/`                                                                                                                                               |
| **`gates/`**      | **Interactive blocking cards** — Permission / AskUserQuestion / Plan — dispatched by `ControlRequest.toolName`, replying out-of-band via `extras`. One at a time, oldest first, sub-agents and delegated tasks included (`use-gate-queue`). The permission gate renders the daemon's option list verbatim (spec decision 12); answers ride the rich `_mainframe.dev` `ControlResponse` plus the clicked `optionId`. _(Distinct from `tools/`, which are read-only tool displays.)_                                                                                | `ChatGateMount`, `PermissionGate`, `AskUserQuestionGate`, `PlanGate`, `build-control-response`, `build-acp-permission-response`, `gate-types`, `use-gate-queue`, `answers`                                              |
| **`composer/`**   | Input area. Shell + attachments at the root; `config-toolbar/` = the model/effort/features/plan/permission controls (server-authoritative, PATCH-only); `queue/` = queued rows; `send/` = Stop / Send / Queue-Steer; `strips/` = the strips above and below the card; `edit/` = queued-message edit mode.                                                                                                                                                                                                                                                         | `Composer.tsx`, `attachment-adapter`, `config-toolbar/`, `queue/`, `send/`, `strips/`, `edit/`                                                                                                                          |

## Load-bearing rules

- **Daemon is the single source of truth.** No app-side message cache; drift is
  handled by the facade's **heartbeat gap → `session/resume` replay** (unknown
  cursor → full replay), never a REST history refetch.
- **Stable item ids are contract** (spec decision 3) — the same id keys an item
  live, in resume replay, and in history reconstruction; `convert-acp-item`
  projects them as the aui message keys. Never re-key.
- **A lost gate answer self-heals** — resume redelivers the still-open
  `session/request_permission` under the same `gate-{requestId}` correlation id;
  there is no delivery-verify re-read.
- **Config is server-authoritative** (no optimistic edits) — the composer reads
  `state.chatConfig` and PATCHes; the side-band `chat.updated` broadcast updates
  the toolbar.
- **Identity is load-bearing across frames.** `TranscriptConverter` and
  `TranscriptProjector` keep every unchanged message — and every unchanged
  tool-call part — referentially stable, and `useChatExtrasState` holds
  `extras` across transcript-only updates. assistant-ui memoizes on object
  identity, so a streamed chunk re-renders only what it touched; the transcript
  mounts the visible rows through `VirtualMessages`.
- **Pure logic stays in `view-model/`**, not in components.
- See `packages/ui/CLAUDE.md` for the assistant-ui boundary and
  `packages/ui/docs/chat-area-notes.md` for how each chat area is built.
