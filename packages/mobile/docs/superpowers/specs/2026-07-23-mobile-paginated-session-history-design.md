# Mobile Paginated Session History Design

## Goal

Open and resume mobile chat sessions without transferring or rendering the complete transcript. Preserve live-event ordering, pending-permission restoration, and compatibility with existing Tauri and older mobile clients.

## Scope

This change has two coordinated parts:

- Mainframe daemon and shared types: add backward-compatible cursor pagination to chat history and prevent the first live event after history loading from rebroadcasting the complete transcript.
- Mainframe Mobile: load the newest history page, page backward on demand, deduplicate resume work, and keep a live subscription only for the mounted chat.

Tauri keeps its current full-history request in this change. It benefits from the daemon's display-cache correction but does not adopt paginated rendering yet.

## Non-goals

- Incremental parsing of Claude or Codex transcript files inside the daemon.
- Persisting mobile transcripts across application launches.
- Changing message rendering or collapsing additional tool output.
- Migrating the Tauri chat controller to pagination.
- Fixing the separate session-index over-fetch of archived chats.

The daemon may still parse a complete transcript on a cold cache miss. This change bounds the HTTP and React Native work responsible for the observed mobile delay.

## API Contract

The existing request remains unchanged:

```http
GET /api/chats/:id/messages
```

With no query parameters, it returns the complete history so existing Tauri and mobile releases continue to work.

The new bounded request is:

```http
GET /api/chats/:id/messages?limit=40
GET /api/chats/:id/messages?limit=40&before=<cursor>
```

`limit` accepts integers from 1 through 100. `before` is an opaque cursor returned by the preceding response. Supplying `before` without `limit`, an invalid limit, or an unknown cursor returns HTTP 400.

The shared payload becomes:

```ts
export interface ChatHistoryPageInfo {
  hasMore: boolean;
  nextCursor: string | null;
}

export interface ChatHistoryPayload {
  messages: DisplayMessage[];
  transcriptMissing: boolean;
  pageInfo?: ChatHistoryPageInfo;
}
```

`pageInfo` is present for bounded requests and absent for the legacy full-history request. Messages remain in chronological order. The first bounded request returns the newest `limit` messages. `nextCursor` identifies the oldest message in the returned page; passing it as `before` returns the preceding page without overlap.

The daemon encodes the anchor message ID into the cursor. Appending live messages does not invalidate an older-page cursor. If compaction or transcript replacement removes the anchor, the daemon returns HTTP 400 and the client retains its current messages.

## Daemon Data Flow

1. Load raw history through the existing message cache.
2. Run the existing display pipeline once to produce chronological `DisplayMessage` values.
3. Seed the event handler's display cache with the complete prepared history only when the cache has no newer entry.
4. For a legacy request, return the complete prepared history without `pageInfo`.
5. For a bounded request, locate the cursor, slice the requested page, and return `pageInfo`.

Seeding the complete display cache is required even though the response contains only a page. Without it, the next adapter event sees an empty display cache and emits `display.messages.set` with the complete transcript, undoing pagination over WebSocket.

The seed operation must not replace an existing display-cache entry. A live event may reach the daemon while an HTTP history request is being prepared; preserving the existing entry prevents an older snapshot from hiding that event.

## Mobile Session Lifecycle

The mobile hook owns one lifecycle for its `chatId`:

1. Register the chat as the active WebSocket subscription.
2. Wait for `subscribe:ack`, with the existing timeout as a fail-open fallback.
3. Fetch the newest 40-message page and the pending permission concurrently.
4. Merge the history page into the store by message ID.
5. Issue one REST resume after the initial page settles. A history failure must not prevent resume.
6. On an actual WebSocket reconnect, resubscribe once, refresh the newest page once, restore permission state, and resume once.
7. On unmount, unsubscribe, remove connection listeners, invalidate outstanding async results, and leave already-loaded messages in the in-memory store.

Foregrounding the application does not tear down a healthy socket. The app calls reconnect only while disconnected or unreachable.

The lifecycle deduplicates concurrent `subscribe`, history, and resume operations per chat. React Strict Mode remounts and duplicate connection callbacks must not create duplicate REST resume calls.

## Mobile Pagination State

The chat store tracks pagination separately from message content:

```ts
interface ChatHistoryState {
  nextCursor: string | null;
  hasMore: boolean;
  loadingOlder: boolean;
}
```

The initial page replaces an empty history or merges into a warm history. Older pages prepend chronologically and deduplicate by message ID. Live `display.message.added` and `display.message.updated` events keep their current behavior.

`display.messages.set` remains an authoritative full replacement and resets pagination to `hasMore: false`. The daemon-side display-cache seed prevents this event on the normal resume path; when another workflow intentionally emits it, preserving replacement semantics is safer than retaining messages the daemon removed.

The inverted `FlatList` requests an older page through `onEndReached`, because its data array is reversed. `loadingOlder` prevents repeated calls. `maintainVisibleContentPosition` preserves the visible message when older entries arrive.

## Compatibility and Release Order

The work spans two repositories and ships daemon-first:

1. Mainframe adds the shared optional type, bounded route behavior, display-cache seeding, tests, and a changeset.
2. Publish a Mainframe types release containing the optional `pageInfo` contract.
3. Mainframe Mobile updates its types dependency and adopts bounded requests.

Older clients remain compatible because the unparameterized endpoint still returns full history. The updated mobile client also tolerates an older daemon: if `pageInfo` is absent, it treats the response as a complete history with `hasMore: false`.

## Error Handling

- Invalid limits and cursors return HTTP 400 with the existing error envelope.
- Initial history failure shows the existing empty/error behavior but does not block subscription or resume.
- Older-page failure leaves current messages and cursor unchanged so the user can retry by scrolling again.
- Results from an unmounted chat, a changed `chatId`, or a switched server are discarded.
- A missed subscribe acknowledgment uses the existing timeout fallback and proceeds once; it does not create a second resume operation.

## Testing

Mainframe tests cover:

- Legacy requests returning complete history without `pageInfo`.
- Newest-page and preceding-page slices in chronological order.
- Limits at 1 and 100, plus rejected zero, oversized, fractional, and malformed limits.
- Rejected unknown cursors.
- Display-cache seeding preventing the next append from emitting a full `display.messages.set`.
- Existing display-cache entries surviving a stale history seed.

Mobile tests cover:

- One initial subscribe, history request, permission request, and resume.
- Strict Mode and duplicate acknowledgment deduplication.
- Cleanup sending unsubscribe and ignoring late responses.
- Reconnect performing one refresh and one resume.
- Healthy foreground transitions avoiding reconnect.
- Initial page replacement, older-page prepend, and ID deduplication.
- Missing `pageInfo` fallback for older daemons.
- `FlatList` requesting older history once while a request is active.

## Success Criteria

- Opening a large chat transfers at most 40 display messages before live events.
- Scrolling backward loads older messages without moving the visible content unexpectedly.
- Opening and closing chats does not grow the daemon client's active subscription set.
- A foreground transition with a healthy socket performs no reconnect and no history request.
- Tauri behavior remains unchanged.
