# Mainframe session-open rerun at c7815b4a

> Copied from the run folder. Raw data, built files and local paths are not in the repository. A comparison with other products was removed. The [corrected run](../2026-11-26-session-open-corrected/REPORT.md) measured the same commit with a fixed method, so use its timings. This report adds the daemon read and history numbers for #969.

The rerun uses the same frozen Claude session and minimized database as the deade407 baseline. All 60 native trials succeeded.

Fetched and checked out c7815b4a. The six rejected hunks were replaced by chunk-reader counters and updated metadata scan spans. The runner now takes its fixture from the baseline private directory through BENCH_FROZEN. SQLite opens the original in read-only immutable mode.

The rerun's fixture manifest matches the baseline byte for byte. The minimized database is backed up into the new private directory and its scratch paths are remapped there. Release compilation uses four Cargo jobs and niceness 10.

The original patch applied to ACP replay, cache, SQL, Git, HTTP and UI hooks, the adapter example and PR scan timing. The rejected adapter hunks were ported to the synchronous chunk reader. The counters measure bytes returned by buffer fills, including newlines, and the timed visitor combines JSON parsing, metadata collection and message conversion. Separate parse timing from the old reader has no counterpart. Parent history and on-demand child/metadata scans have separate stage names. The plan-and-skill span wraps consumption of the metadata carried by the parent read or the fallback scan. Daemon spans and standalone counters require their benchmark flags. The native series retains the baseline's isolated child-tab invocation hook.

The copied harness keeps port 45236, outbound TCP denial for the daemon, the owner-state read restrictions and the SecurityAgent guard. The baseline harness does not sample peak RSS for either Mainframe revision.

The first build stopped at the example because the current adapter returns a Result. The port now exits with status 1 on a reader error without printing its contents. The retry starts with a fresh private directory.

The corrected adapter example and release daemon built with the pinned lockfiles in offline mode. The scratch child selection matches the baseline.

## Results

Across the five matched instrumented cold trials, daemon history fell from 710.1 / 728.6 ms to 241.6 / 283.5 ms, median / p95. The adapter portion fell from 684.1 / 705.8 ms to 224.1 / 260.8 ms. The plan-and-skill stage fell from 667.7 / 689.5 ms to 1.0 / 2.3 ms. Those stages can overlap other work.

The cold trace went from 141 logical read events across three passes, about 890 MB, to one 149,334,619-byte read. The largest child triggered two reads totaling 174,318,268 bytes, the parent and the 24,983,649-byte child. The two observed read intervals totaled 98.2 and 109.8 ms. The baseline had loaded the child eagerly on cold open. Its child action recorded zero new transcript reads.

The standalone example returned 7,296 rows on both revisions. Its 10 flag-off runs had a 178.1 ms median on current main, down from 563.2 ms. Flag-on medians were 177.5 and 561.5 ms respectively. The identical row counts do not establish identical embedded child data.

Native cold-open median moved by 32.6 ms, with a 430.2 ms lower observed p95. Warm reload and first switch improved by 59.0 and 33.6 ms at the median. Older paging took 7.0 ms longer at the median. This is one set of short runs on a shared machine. The one-minute load rose during this rerun, with the largest-child median load at 14.9 versus 5.5 at baseline. Nearest-rank p95 is the slowest sample for groups of five or ten trials.

The generated [harness tables](HARNESS.md) are saved alongside this report. The daemon read table pools all completed profiled observations, including named CPU and resource runs. The five matched cold trials above isolate the same series on both revisions.

## Measurements

Mainframe headline timings use the native series. Values are median / p95 / min / max in milliseconds, with one-minute load in the same order.

| Case | Trials / successful | First visible message + two animation frames | Verified composer edit | One-minute load |
|---|---:|---:|---:|---:|
| Cold open | 5 / 5 | 1,146.9 / 1,214.8 / 661.4 / 1,214.8 | 1,203.2 / 1,270.7 / 714.8 / 1,270.7 | 6.3 / 6.4 / 5.9 / 6.4 |
| Warm reload | 10 / 10 | 260.3 / 345.4 / 234.4 / 345.4 | 314.7 / 401.8 / 281.4 / 401.8 | 8.3 / 9.0 / 6.5 / 9.0 |
| Switch from small | 10 / 10 | 150.0 / 150.3 / 149.4 / 150.3 | 197.0 / 219.0 / 194.7 / 219.0 | 11.3 / 13.5 / 7.3 / 13.5 |
| Away and back | 10 / 10 | 141.6 / 149.8 / 133.1 / 149.8 | 184.7 / 194.5 / 174.6 / 194.5 | 8.3 / 9.0 / 6.5 / 9.0 |
| Older page | 10 / 10 | 115.1 / 140.7 / 98.7 / 140.7 | — | 8.3 / 9.0 / 6.5 / 9.0 |
| Largest child | 5 / 5 | 547.6 / 696.3 / 515.4 / 696.3 | — | 14.9 / 14.9 / 13.2 / 14.9 |
| Supplementary switch | 10 / 10 | 149.4 / 152.5 / 133.6 / 152.5 | 192.3 / 214.5 / 174.5 / 214.5 | 8.3 / 9.0 / 6.5 / 9.0 |

### Daemon history and transcript reads

Median / p95 across the profiled Mainframe actions. Span sums cover work that completed inside the observation window. Read counts include repeat reads and bytes are logical bytes, not physical storage traffic. Baseline byte estimates use the standalone reader’s per-file counts, which omit newline delimiters. An adapter span counts one complete fixture pass. A dash means the action or counters have no sample.

| Case | Revision | Trials | Daemon history ms | Transcript read events | Logical bytes |
|---|---|---:|---:|---:|---:|
| Cold open | deade407 | 8 | 711.4 / 786.8 | 141.0 / 141.0 | 889,950,597.0 / 889,950,597.0 |
| Cold open | c7815b4a | 8 | 239.4 / 283.5 | 1.0 / 1.0 | 149,334,619.0 / 149,334,619.0 |
| Warm reload | deade407 | 12 | 0.0 / 0.0 | 0.0 / 94.0 | 0.0 / 593,300,398.0 |
| Warm reload | c7815b4a | 12 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Switch from small | deade407 | 1 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Switch from small | c7815b4a | 1 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Away and back | deade407 | 12 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Away and back | c7815b4a | 12 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Older page | deade407 | 12 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Older page | c7815b4a | 12 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Largest child | deade407 | 2 | 0.0 / 0.0 | 0.0 / 0.0 | 0.0 / 0.0 |
| Largest child | c7815b4a | 2 | 0.0 / 0.0 | 2.0 / 2.0 | 174,318,268.0 / 174,318,268.0 |

## Cleanup

Port 45236 was closed. The Cargo target, detached worktree and rerun private directory were removed after saving the aggregate figures. The original fixture and database were opened read-only. The runner reported no SecurityAgent stop.
