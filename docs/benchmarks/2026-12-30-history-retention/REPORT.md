# What stays in memory after a jump back to the latest messages?

The desktop keeps a controller for each visited chat. When a reader left a history window, the store and reducer dropped that window, but its converter still held the items and messages. That kept one closed window per controller alive, including any extra pages the reader had loaded.

Replacing that converter on close released every detached message in this test. The live transcript kept its own converter. Paging within the same window also kept its converter, so unchanged messages kept their identity.

## Results

Additional V8 heap after closing, in MiB. The baseline was `364c3c2a6`. The candidate used the session plane from `2c01b7b91`.

| Messages | Baseline median / p95 | Candidate median / p95 | Paired median saving, 95% interval |
|---:|---:|---:|---:|
| 101 | 1.012 / 1.049 | 0.006 / 0.903 | 1.006 [0.992, 1.014] |
| 501 | 5.017 / 5.044 | 0.029 / 0.046 | 4.985 [4.976, 4.998] |

Weak references still resolved for every baseline message and zero candidate messages in every trial. This includes the 0.903 MiB candidate outlier. Heap readings also include test bookkeeping and unrelated allocations in the worker.

## Reproduction

Run the [desktop history probe](../harness/README.md#desktop-history-retention). The two arms share the same production history, store, conversion and reducer code. A fake client serves synthetic completed Read calls, each with a distinct 8 KiB ASCII result. Both arms start with two live turns. The reader opens 101 items and either returns immediately or loads four more pages. Each page repeats its anchor and adds 100 new items.

One Node 24.13.1 arm64 worker ran two warm-up pairs then 12 measured pairs per size, alternating order. Load ranged from 18.6 to 18.9 without a quiet-machine gate. The worker measured `heapUsed` before opening and after returning to the live tail, with two forced collections on separate event-loop turns at each point. It checked the weak references while the session was still attached.

The p95 is the largest of 12 observations by nearest rank. The interval uses the 2.5th and 97.5th percentiles of 5,000 bootstrap medians of paired differences, resampling pairs with replacement.

The result supports releasing the converter on close. The saving depends on payload size and other references. These measurements cover the session plane in Node. They do not measure React, WKWebView, process memory, speed or real accounts.
