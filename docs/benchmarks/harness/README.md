# Benchmark harness

The scripts behind the [27 December 2026 measurements](../2026-12-27-design-build/REPORT.md), with machine paths and chat ids turned into environment variables. Unused Chromium, sub-agent and Node-timed branches were cut from `driver.cjs` and `inpage.js`, and this copy has not been run end to end since. Treat the first run as a check of the harness too.

The WKWebView and daemon benchmarks run on macOS only, start their own daemons inside `sandbox-exec` with outbound TCP denied, and never touch the installed app or `~/.mainframe`. Put binaries, bundles, data and results in a working folder outside the repository, named by `BENCH_DIR`. This repository is public, so never commit that folder.

## Desktop history retention

This Node probe needs only the workspace dependencies and a local baseline commit. Run it from the repository root.

```sh
pnpm build:types
BENCH_BASE=364c3c2a663f7a9f4e8d71419e09d8a6d0a5edb1 pnpm exec vitest run --config docs/benchmarks/harness/ui/history-retention.config.mts
```

The [probe](ui/history-retention.test.ts) loads the baseline and working versions of `acp-session-plane.ts` with the same dependencies in one worker. Use a trusted commit with a compatible session plane. It alternates order for 12 pairs per size after two warm-up pairs. Set `BENCH_ROUNDS` to change the number of measured pairs.

Each JSON line gives the window size, round, arm, one-minute load average, change in V8 heap bytes since before opening, and count of messages still reachable after closing. The probe checks for zero surviving messages on the current arm. Forced collection makes this a manual check outside the package suite.

## UI: open, switch, reload, older page

WKWebView, timed inside the page. Needs Xcode's `swiftc`, Node 22 or newer, and a worktree with dependencies installed for each build.

### Fixture

The numbers come from a real long chat, which cannot be shared. Point `BENCH_FIXTURE` at a private folder with:

- `instance/mainframe.db`: a `sqlite3 .backup` of a data directory, cut down to one project and two chats. Never copy `config.json` next to it, or the daemon joins the real tunnel.
- The long chat, a Claude chat with its `claude_session_id` set. Its id goes in `BENCH_CHAT`. The 27 December runs used a 149 MB transcript with 46 sub-agent files.
- An empty chat in the same project with the id `bench-small`, used to switch away and back.
- `home/.claude/projects/<one folder>/`: `<session id>.jsonl` plus the session's sub-agent and tool-result folder.

The long chat needs more than ten turns, or there is no older page to load.

To run without a real chat, `python3 ui/gen.py "$BENCH_FIXTURE"` makes a fixture: `bench-long`, `bench-long2` and `bench-small`. It needs `daemon-main` in place first. Set `BENCH_CHAT=bench-long`.

### Run

```sh
export BENCH_DIR=... BENCH_FIXTURE=... BENCH_CHAT=...
mkdir -p "$BENCH_DIR/bin"
swiftc -O ui/wkbench.swift -o "$BENCH_DIR/bin/wkbench"
# for each arm: a release daemon, then its UI bundle built for that arm's port
cp <worktree>/packages/core-rs/target/release/mainframe-daemon "$BENCH_DIR/bin/daemon-main"
BENCH_WORKTREE=<worktree> ui/ui.sh main 45236
export BENCH_ARMS=main,after
python3 ui/pair.py prepare
python3 ui/pair.py warm 20 f1          # reload, switch away and back, one older page
python3 ui/pair.py first_switch 12 s1  # switch in from the small chat
python3 ui/stats.py f1 message2f main,after
python3 ui/ci.py f1 main,after
```

Build `packages/types` first (`pnpm --filter @qlan-ro/mainframe-types build`). Each arm name has a fixed port, listed in `ui/pair.py`, because the bundle has the port built in: `main` 45236, `build` 45237, `after` 45239, `keep` 45240. The page is served 1000 ports higher, the only address the daemon takes requests from.

A build that keeps other chats in the page marks the open one with `data-kept-chat="open"`, and every arm but `main` counts only that one. An arm without the mark needs its own scope in `browse` (`ui/pair.py`). `reload`, `mem` and `loop` are the other groups. `mem` ends with the small chat open after two long ones, and needs `bench-long2` or another chat named in `BENCH_CHAT2`. `BENCH_PRESS=1` takes focus off the message box before each click, as a mouse press does. `BENCH_SAMPLE=<file>` with `reload` or `loop` records a macOS `sample` of the web process.

To wait for a quiet Mac, set `BENCH_LOAD` (default 5) and `BENCH_GATE_END`, the Unix time after which rounds stop waiting. Without `BENCH_GATE_END` nothing waits.

### Profiling

To name the cause of a slowdown, build an unminified bundle with React's profiler from `<worktree>/packages/ui` with `VITE_DAEMON_PORT=<the arm's port> node .../ui/build_profile.mjs <outDir>`, keep daemons up with `pair.py hold`, and run `ui/profile.cjs <arm> <outDir>` (`PROFILE_LEG=away` for leaving the long chat) with `PW` set to the path of `@playwright/test` and `BENCH_PORT` to the arm's port. It runs in Chromium, so use it to find causes, never for headline numbers.

## Daemon: CPU instructions, wakeups, memory

All data is generated, so no fixture is needed. A made-up CLI streams the turns, with no model and no network.

```sh
export BENCH_DIR=...
mkdir -p "$BENCH_DIR/daemon/bin"
clang -O2 daemon/ru.c -o "$BENCH_DIR/daemon/bin/ru"
cp <worktree>/packages/core-rs/target/release/mainframe-daemon "$BENCH_DIR/daemon/bin/after"
python3 daemon/gen.py "$BENCH_DIR/daemon/run" files   # 6 git projects, 600 transcripts
node daemon/setup.mjs after                           # migrates the database and fills it
node daemon/routes.mjs after                          # launch and switch requests
node daemon/providers.mjs after                       # slow provider CLIs
node daemon/open.mjs after                            # opening chats
node daemon/stream.mjs after 0 0 100 450 1            # chat 0, 0 deltas, 450 tool calls, 1 window
node daemon/idle.mjs after 10 30                      # 10 open sessions, 30 s per sample
```

`stream.mjs` takes `<binary> <chat> <deltas> <perSecond> <tools> <windows> [others] [textEvery] [sampleFile]`. The report does not record the exact arguments of its rows, so compare two binaries from your own run, not against its table. Build with `CARGO_PROFILE_RELEASE_DEBUG=line-tables-only` if you want to sample the daemon.
