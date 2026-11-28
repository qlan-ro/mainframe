# Free idle chats' display memory after a configurable time

Todo #522. It builds on the two-hour idle offload (todo #178, `2026-09-25-todo-178-idle-whole-chat-offload.md`) and on #1018, which holds each image once and keeps one display copy in the projector.

## Problem

Every chat the daemon opens keeps three structures in memory until the two-hour idle offload:

- the raw message list;
- the projector's display state;
- the facade hub's revision log, which holds every item encoded.

The offload also left the revision log behind, because the hub had no handler for an offload.

On current main, measured in an isolated daemon on six large chats, the raw lists held 278 MiB, the projections about 146 MiB and the revision logs about 87 MiB. The derived structures are about 46% of a chat's resident memory.

## Design: release only what is derived

An earlier design (#1019) also dropped the raw list and read it back from the transcripts on return. Every review round found another way that lost data: a transcript read that failed silently, a missing segment, and daemon-only rows (the withheld-permission notice, worktree errors) that no transcript holds. This design keeps the raw list in memory. Both released structures rebuild from it, so nothing is ever read back from disk and nothing can be lost.

### The idle display release

Every minute, the idle scanner looks for chats that hold a projection and that nobody has viewed or used for the user's idle time. The default is 10 minutes. For each one it drops:

- the projection slot;
- the facade hub's revision log.

The history generation does not change, because the raw history did not. Persisted tails and validations stay current.

**Rebuild on demand.**

- The next projection call rebuilds the slot from the raw list and emits a `Full` delta. That covers a viewer's resume, a history page and a live append.
- The next opted-in resume creates a revision log under a new epoch, so a cursor from before the release replays in full.
- Appends go to the raw list as usual while the display is released.

**What counts as use.** A chat is used when it loads, sends, or reads its history (from memory too). It is viewed while any of these holds:

- a facade connection has a session on it;
- an event socket subscribes to it;
- an orchestration wait is watching it.

Viewing counts as use, so a chat the user just left waits the whole idle time. Subscribing, unsubscribing, `session_detach`, a closing connection, and an orchestration wait starting or ending (cancellation included) each restart the idle clock.

**Chats that keep their display.** A chat is never released while it:

- is working, or has a prompt or turn in flight;
- has a pending permission;
- has a queued prompt, a held maintenance prompt or an agent outbox entry;
- has a delegated task, an active child chat or a live background task;
- is viewed by a client.

A chat whose CLI is alive but idle is released: its raw history stays, so later output only rebuilds the projection.

**The idle race.** Every use advances an activity generation under the message cache lock. The release reads it before its checks and drops nothing if it moved, so a view that starts and ends while the checks run keeps the display.

### The revision log and reconnects

The hub drops a chat's log on `DisplayReleased` only when no connection has a session on it, deciding under the registry lock that a resume takes its log through:

- A reconnect that attached first keeps the log, and its cursor stays valid.
- A reconnect after the drop gets a new log under a new epoch, so an old cursor replays in full.

### The idle offload

The two-hour offload now also sends `DisplayReleased`, while it still holds the offload claim, so the hub drops the revision log it used to leave behind.

## Setting

`general` setting `historyRelease.idleMinutes`:

- on the wire, `historyRelease: { idleMinutes: number | null }` in `GET` and `PUT /api/settings/general`;
- whole minutes from 1 to 1440, or `null` for never;
- stored as the minutes or `never`; the default (10) deletes the row;
- a missing or invalid row reads as the default;
- the daemon reads it on every scan, so a change applies within a minute.

Settings › General › Chats offers 5, 10 and 30 minutes, 1 hour, and Never. The UI shows a stored value it does not offer as an extra choice.

**Never** turns off this release only. The two-hour offload still frees the chat.
