# What does one streamed piece cost in a turn with thousands of tool calls?

In a real Codex turn of about 3,500 tool calls, the chat showed the end of the turn about six minutes after Codex sent it, and the daemon used a full core. This run measures the cost of one piece of streamed text before and after pacing the display updates.

## Results

Milliseconds per piece of text, `1c547a799` against this branch.

| Tool calls in the turn | Before | After, 100 pieces a second | After, back to back |
|---:|---:|---:|---:|
| 10 | 0.16 | 0.39 | 0.17 |
| 1,000 | 21.54 | 1.90 | 0.002 |
| 3,500 | 94.11 | 1.75 | 0.002 |

The back-to-back pieces all arrived during one rest at the two larger sizes, so that column is the cost of a piece that waits. The other column includes the updates. Before, every piece was an update.

A tool call added to the 1,000-call turn went from 39.43 to at most 0.22 ms. In the 3,500-call turn it went from 200.77 to at most 0.25 ms.

After the last piece, the client had the whole answer within 272 ms at 1,000 calls and 513 ms at 3,500. The longest wait is a rest that had just begun. The turn stays open here. When a turn ends, the daemon sends what is held at once.

Where the 94.11 ms went before:

| Step | ms |
|---|---:|
| Fold the turn into display messages | 44.87 |
| Encode it | 23.41 |
| Compare it in the revision log | 8.58 |
| Compare it for one viewer | 8.54 |
| Free the old copies | 8.70 |

## Cause

Every update folds, encodes and compares the whole open turn, at about 27 µs per tool call. The adapters limit streamed text to one update per 50 ms, counted from the start of the last one. Once an update takes longer than 50 ms, that limit never holds anything back, and the reader of the provider's output falls behind. Tool calls had no limit.

## Verdict

Pacing is enough. After an update that took 5 ms or more, the chat rests for four times as long, one second at most, and whatever arrives meanwhile goes out in the next update. A 3,500-call turn refreshes about twice a second and a 1,000-call turn about eight times. A piece that arrives during a rest costs the same at any turn size.

The update itself still grows with the turn. Making it incremental would touch all five steps above, for turns that already refresh twice a second, so it was not built.

## Setup

`time_per_delta` in `packages/core-rs/crates/mainframe-server/tests/long_turn_streaming.rs` sends generated Codex notifications through the real adapter, chat and hub code to one socket client. "Before" used a stand-in for the hub that ran the same encode and compare steps, without a socket. Each tool result is 4,800 bytes. The adapter's own 50 ms limit is off, so "before" is the cost of every update it lets through.

```sh
cargo test --release -p mainframe-server --test integration long_turn_streaming::time -- --ignored --nocapture
```

One pass per version on an M3 Pro, not interleaved, with no quiet-machine gate. Load was about 20 in both. "Before" averages 500 pieces at 10 calls and 60 at the larger sizes, and 10 tool calls. "After" averages 500 pieces and 100 tool calls. The differences at 1,000 and 3,500 calls are far larger than the load can explain. The differences at 10 calls are not a finding: every piece still makes an update there.

Not measured: a live provider, the desktop's own rendering, more than one viewer, and real chat histories.
