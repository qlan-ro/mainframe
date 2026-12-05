# Mobile facade replay and segment status

Todo #380. Approved brief adopted on 2026-10-02. This is a separate mobile-repository change.

## Problem

Mobile can build a partial tool card from a patch whose creation was missed. During a full history replay it replaces the visible transcript before delivery has finished, and a queue snapshot currently signals completion. Reconnection can therefore show incomplete history or accept work from an obsolete attachment. Projection also loses the distinction between replayed content and an actively streaming segment.

The inspected mobile baseline is `6df8bc59ba70016cf07fdf2390d34e86c440d0dc`. The daemon contract is pinned to `8145d3051b656a7fe5df7bc3fcb02ba3052376f9`, read from committed `origin/main` rather than the dirty root checkout. PR #735 is merged as `54a31fbbcdfdf26c78a377f1830affdf6cb416da`; the brief's description of it as open is stale. Its parent `f60b797c0130dde91c15b673089e219120c137c3` provides the pre-#735 contract comparison. The plan selects and verifies the older supported runtime used for compatibility testing.

## Behavior

### Compatibility

The capabilities advertised by each newly initialized connection select behavior. Version strings do not. Only an explicitly valid `true` enables a capability; absent or false flags retain the corresponding legacy behavior. Invalid optional flags do not enable behavior or discard a different valid capability. A reconnect renegotiates capabilities and cannot inherit a previous connection's replay rules.

| Item creation markers | Replay completion | Item creation                | Full replay completion           |
| --------------------- | ----------------- | ---------------------------- | -------------------------------- |
| Absent or false       | Absent or false   | Existing permissive behavior | Existing queue-snapshot boundary |
| True                  | Absent or false   | Marked creation only         | Existing queue-snapshot boundary |
| Absent or false       | True              | Existing permissive behavior | Explicit successful completion   |
| True                  | True              | Marked creation only         | Explicit successful completion   |

### Item integrity and recovery

With strict creation enabled, an unknown message, thought, or tool call becomes part of the transcript only through its complete marked creation frame. An unmarked patch or content chunk for an unknown item leaves transcript content and order unchanged and requests bounded recovery. Known-item patches preserve the existing absent, null, and replacement semantics. Repeated complete creation frames update the same item without duplicating or moving it.

An explicit removal of an unknown item is harmless and does not request recovery. Empty content alone remains valid for metadata-only items. Removing an item also removes its activity state; a later marked creation can restore it as a new item.

Repeated missing-item signals coalesce into one recovery request. Only one automatic full recovery runs at a time. After a successful missing-item recovery, repeated signals wait through a cooldown starting at two seconds and doubling to a maximum of 30 seconds. Each cooldown admits at most one follow-up recovery. A quiet cooldown resets the next interval to two seconds. Successful delivery is not proof that every missing item was restored, so repeated missing-item signals cannot permanently disable future recovery.

Rejected or daemon-aborted recovery attempts retain the existing failure backoff of 1, 2, 4, 8, 16, and 30 seconds. A further failure stops that automatic streak until a fresh attach, connection recovery, or explicit clear permits another attempt. A successful resume reply alone does not reset failure backoff when explicit replay completion is required. A daemon resync outranks a missing-item cooldown; an explicit clear supersedes pending work and cannot be dropped. Detaching or disposing the chat cancels its scheduled retries.

### Replay publication

With explicit replay completion enabled, a full replay builds a replacement off-screen. The published transcript stays readable until that replay completes successfully. Neither the resume reply, the expected item count, a queue snapshot, nor an elapsed refresh timer publishes partial history. Successful completion publishes the replacement exactly once, then subsequent live updates continue normally.

A full replay includes its transcript content, queue snapshot, and replay-derived turn state. These become visible together on successful publication. An aborted, rejected, superseded, or disconnected replay discards its unpublished replacement and keeps the previously accepted content, queue, and settled resume cursor. A first attach with no accepted content remains in its existing loading/error flow until recovery succeeds. It must not report history loaded from an aborted replay.

Cursor replays retain existing content and may apply valid additional items incrementally. They still require their own completion boundary before reporting replay success or committing a new settled cursor. If the daemon reports a full replay fallback for an unknown cursor, the same off-screen replacement rules apply. An aborted cursor replay cannot advance the last accepted cursor and requests full recovery.

Preserve the existing protection against an unexpected empty full refresh replacing a populated chat. First attachment to a genuinely empty chat is allowed. A server-confirmed transcript clear takes effect immediately, resets the cursor and queued transcript rows, and permits an empty replacement. Clear invalidates any older replacement so a delayed reply or completion cannot restore deleted content.

An accepted cursor refers only to settled content in the currently accepted transcript. A running segment, queued prompt, or unpublished replay item cannot become the settled cursor. Idle state received during a staged replay cannot move the cursor before publication. Replacing a transcript also invalidates a cursor whose item no longer exists.

### Ownership and independent controls

Only the active chat attachment on the current connection may publish or report replay completion. Replies, items, markers, refresh callbacks, and retry callbacks from an older attachment or connection cannot affect the current chat. This includes leaving and returning to the same chat, changing servers, replacing the shared connection before this chat receives its gap callback, and overlapping attach or resume attempts.

An obsolete replay's delayed completion cannot complete a newer replay. Frames belonging to discarded work cannot fall through into the published transcript. A completion for another session or with no eligible replay is ignored. Repeated attach/detach cycles leave no listeners or timers that can mutate a detached chat.

Pending permissions remain independent from transcript staging. A valid permission request can appear and be answered while history is replaying; completion or abortion cannot restore an answered gate or erase a newer gate. Queued prompts retain their edit/cancel actions and stable identities. Outside a staged full replay, queue snapshots continue to update queued prompts immediately, but never stand in for explicit replay completion on a capable daemon. The existing daemon resync notification remains supported.

### Segment activity

Keep segment identity, replay origin, and explicit streaming state through projection, including nested subagent content. Replayed text and thought segments are settled unless explicitly marked streaming. Explicit streaming takes precedence for an open segment included in a replay. When streaming clears or the segment is removed, it stops being active. Publishing a replay does not mark subsequently created live segments as replayed.

Only a segment explicitly marked streaming is active on the new contract. A running turn does not make earlier text, sibling segments, or the last historical segment active. Independent nested streams may each have their own open segment. Missing or malformed streaming metadata does not invent activity; old daemons retain mobile's existing presentation.

Rendered text exposes its own activity through native accessibility busy state. Replayed settled text is not busy. The existing turn-level Working row continues to follow the authoritative turn state. Keep the current text rendering, copy actions, tool cards, and thinking visibility; this work adds no typewriter effect, animation system, or thinking card.

## Not Included

- [platform] Changes to the mounted `packages/mobile` checkout, the parent repository's gitlink, desktop rendering, or daemon implementation.
- [declined] Version-based capability checks, desktop assistant-ui dependencies, and invented replay request tokens.
- [declined] Mobile visual redesign, new text animations, or new thinking UI.
- [deferred] Daemon cursor or transport redesign and durable local transcript storage.
- [deferred] A new replay timeout policy beyond existing RPC deadlines, heartbeat-gap recovery, and reconnect behavior.
- [platform] App Store or TestFlight publication and production daemon operation.

## Edge cases

- The wire completion marker contains a session identifier and optional aborted flag, with no resume request token. Same-session ordering and connection ownership must distinguish pending completions. An absent or false aborted flag means normal completion; malformed markers cannot trigger publication or a queue-boundary fallback.
- The daemon orders a successful resume reply, replay updates and state, any redelivered gate, queue snapshot, completion marker, then buffered catch-up. Reply handling must establish the correct replay destination before the next frame arrives, even when callbacks run close together.
- A session detached during daemon delivery can receive a successful reply followed by completion without replay frames. It does not regain ownership or become an authoritative empty replacement.
- A failed RPC reply owes no successful replay completion. An aborted marker after a successful reply is a delivery failure, not a successful refresh. A missing marker never grants permission to publish; later gap/reconnect handling can recover without showing staged content.
- Advertised item count describes the entire daemon snapshot, including for a cursor replay. It is diagnostic information, not a frame counter or completion signal.
- A same-connection gap and a replaced socket are different ownership cases. Delayed old frames must be consumed or rejected without stealing a later replay's completion or leaving a newer replay permanently pending.
- A malformed creation frame followed by unknown patches cannot produce partial cards or a request storm. A later valid creation is still accepted. Unknown-item removal is a no-op, not evidence that more history is needed.
- Metadata replacement that removes streaming also settles the segment; omission of the entire patch field still means leave unchanged. One invalid optional metadata field must not discard valid parent, container, or streaming information.
- Nested content retains its own segment status and parent relation. Neither parent activity nor a running sibling makes settled children busy.

## Acceptance criteria

1. Tests exercise all four capability combinations, explicit false, absent and malformed optional flags, and reconnect to a daemon with different capabilities. Version strings do not select behavior. Legacy fixtures retain their current transcript, gate, and queue behavior.
2. In strict mode, unknown message/thought upserts without a creation marker, message/thought chunks, tool patches, and tool-content chunks leave items and order unchanged and signal recovery. Complete marked creations render once; subsequent absent/null/value patches preserve the contract. Unknown removals request no recovery.
3. With published transcript A, start a full replay B and deliver its reply, partial items, idle state, queue snapshot, and scheduled refresh ticks. A stays visible and history-loaded does not fire. Successful completion publishes B once with its queue/state; aborted completion preserves A and its accepted cursor and queue.
4. Test initial empty attachment, unexpected empty refresh of a populated chat, cursor replay, unknown-cursor full fallback, and explicit clear. Clear immediately removes old content and prevents delayed pre-clear frames or markers from restoring it. A staged idle update never advances the published cursor.
5. Interleave a delayed old replay with a newer resume on the same connection. Only its eligible completion can publish each replacement. Repeat across socket replacement that occurs before the chat's gap callback, detach/reattach to the same chat, client rebind, server switch, and disposal. No stale continuation publishes, completes a newer replay, or wedges its recovery.
6. Reply, replay frames, queue snapshot, completion, and catch-up delivered consecutively produce the same final items as the daemon snapshot plus catch-up. The marker closes the replay before new live items are classified. Repeated creations and resumed items neither duplicate nor reorder content.
7. Fake-clock tests prove one automatic full recovery at a time, one coalesced request per missing-item cooldown, the 2-to-30-second growth and quiet reset, and no permanent give-up after successful missing-item recoveries. Rejected and aborted attempts follow the failure backoff; successful replies without completion do not reset it. Daemon resync and clear override the appropriate pending recovery; detach cancels timers.
8. Permission requests remain answerable before completion. Answering during a replay, remote gate resolution, replay abortion, and a delayed resolution for an older gate cannot resurrect an answered gate or erase a newer one. Successful queue snapshots remove stale queued rows and preserve edit/cancel actions without completing a capable replay early.
9. Projection and component tests cover replayed settled text/thought, an explicitly streaming replay segment, streaming removal, a new live segment after publication, two nested streams, and malformed metadata. Only the open rendered text segments expose native busy state. The turn-level Working row still follows turn state; no new animation or thinking UI appears.
10. Malformed or unrelated completion markers and item-count mismatches never publish partial content. Listeners and timers return to their baseline count after repeated attach/detach/dispose cycles, and detached sessions make no recovery requests.
11. Run mobile tests and typecheck against types built from the pinned merged daemon contract. Run the applicable lint/format checks that exist in the mobile repository; report absent tooling accurately. Include a mobile changeset with implementation and keep new/changed code within the 300-line file and 50-line function limits.
12. Record isolated runtime validation with both the merged-contract daemon and an older supported daemon whose advertised capabilities omit the new flags. Exercise mobile attach, prompt, reconnect/background return, pending permission, queued prompt, and clear; use controlled fault fixtures for abort and delayed ordering where needed. Record daemon revision, advertised capabilities, build/runtime used, scenarios passed, and any native-device or provider coverage not exercised. Distinguish a real mobile-client transport smoke from native simulator/device validation. Do not describe a skipped runtime or physical-device check as verified.

## Decisions

- [reversible] Treat creation markers and replay completion as independent capabilities, renegotiated per connection. The daemon advertises separate flags, so requiring both would break partial adoption.
- [reversible] Keep legacy queue-boundary behavior only where explicit replay completion is absent. This preserves supported older daemons without weakening the new path.
- [reversible] Publish full replay content, queue, and replay-derived turn state together; keep permissions independent. Users retain coherent history while permission replies remain usable.
- [reversible] Preserve accepted content on replay failure, but apply an explicit clear immediately. A failed refresh and an intentional deletion have different meanings.
- [reversible] Allow incremental cursor replay while withholding its success and cursor commit until completion. Atomic replacement is required for full replay; cursor failure recovers through a full replay.
- [reversible] Use the established two-second missing-item cooldown and existing failure backoff as separate policies. Successful incomplete recovery must not create either a request storm or permanent suppression.
- [reversible] Adopt native segment status through accessible busy state without new visuals. Current mobile text is static and thinking is not rendered, so animation changes are unnecessary.
- [reversible] Preserve origin per segment and honor explicit streaming before replay-settled status. A resumed open segment can be active while its historical neighbors remain settled.
- [reversible] Keep the existing empty-refresh protection and use item count only diagnostically. The daemon reports whole-snapshot counts, not the number of cursor replay frames.
- [reversible] Use committed daemon types and recorded runtime capability evidence for compatibility validation. Current mobile CI can build types from a chosen `mainframe_ref`, but this spec makes no runtime or physical-device claim.

No hard-to-reverse product decision or new daemon contract is required. The implementation plan owns the mobile data structures and replay ownership mechanism.
