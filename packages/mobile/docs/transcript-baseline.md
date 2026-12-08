# Mobile transcript baseline

The native transcript benchmark instructions below apply to pre-cut-over checkouts. For current builds, use the [shared transcript device validation](shared-transcript-device-validation.md).

In a fresh monorepo worktree, run `pnpm install --frozen-lockfile` and
`pnpm build:types` from the root, then switch to `packages/mobile`.
The benchmark build flag selects its own app ID and opens the transcript
benchmark gallery. Keep it set through prebuild and the Release build.

## Replay

The gallery opens the production chat route and times the interval from the open handler to the first row layout. The chat loader attaches the normal ACP session and publishes into the chat store. In the benchmark app, that chat uses a replay socket and skips the HTTP warm-up.

The inventory fixture was captured from the bundled daemon on a separate loopback port with a fresh data directory. Its mock adapter received 120 fictional inventory prompts and one streamed response. The recording includes a completed Read call, a response split across multiple items, and 100 live session updates. The capture kept the daemon's frame order and replaced the generated chat ID with the benchmark ID.

The benchmark selects a mounted history row before releasing the first live frame and fails if that row unmounts during streaming or the drain.

## Simulator

With a booted simulator you own, from the mobile worktree:

```sh
export EXPO_PUBLIC_TRANSCRIPT_BENCH=1
npx expo prebuild --platform ios
xcodebuild -workspace ios/MainframeTranscriptBench.xcworkspace \
  -scheme MainframeTranscriptBench -configuration Release \
  -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath ios/build/bench -jobs 4 CODE_SIGNING_ALLOWED=NO
xcrun simctl install SIMULATOR_UDID ios/build/bench/Build/Products/Release-iphonesimulator/MainframeTranscriptBench.app
bash scripts/transcript-baseline.sh SIMULATOR_UDID
```

The last command relaunches the installed benchmark and prints the first-open time and the three-run median at each rate. Save the table with the commit, OS version and simulator model.

## Owner iPhone

For the combined Phase 0/1 checks, use the [iPhone Release runbook](iphone-release-validation.md).

Run the iOS prebuild above with the flag set. Open the generated workspace in Xcode, assign your development team to the benchmark target with automatic signing, and close Xcode. From the same shell, build a signed Release app and install it on your iPhone.

```sh
xcodebuild -workspace ios/MainframeTranscriptBench.xcworkspace \
  -scheme MainframeTranscriptBench -configuration Release \
  -allowProvisioningUpdates -destination 'generic/platform=iOS' -derivedDataPath ios/build/bench-device -jobs 4
xcrun devicectl device install app --device IPHONE_ID \
  ios/build/bench-device/Build/Products/Release-iphoneos/MainframeTranscriptBench.app
```

Launch the benchmark and print the table with the same reporter used by the simulator.

```sh
bash scripts/transcript-baseline.sh --device IPHONE_ID
```

To keep the individual runs, copy `Documents/transcript-baseline.json` from the app data container with `xcrun devicectl device copy from`.

Keep the app in the foreground and leave the keyboard closed for the baseline. Record the phone model, iOS version, commit, and whether your daily Mainframe install came from TestFlight, a local development build, or another Release build.

## Reading the numbers

Each rate starts a new ACP connection with 240 synthetic history rows, then sends 100 updates for one assistant message through the same injected socket. The production facade, session projection, message list and composer run in the gallery. The fixture contains text and markdown. The gallery skips network transit, the app's chat navigation and store subscriptions.

`coldFirstRowMs` measures the first gallery run after process launch. Each rate gets one warm-up and three measured runs. Warm `firstRowMs` measures from replay start to the first native row layout callback. The table shows medians per metric. The report retains individual runs.

`achievedRate` divides live updates by delivery time. A median below 95% of the target is flagged as saturated. The producer waits between updates without trying to recover missed time by delivering a backlog. JS frame gaps measure animation callbacks. Render counts include the publication drain. A run fails if the settled row never rendered. The gallery adds a layout wrapper to measured rows, so compare builds with this same instrumentation.

## Sessions baseline

For a separate Sessions build, also set `EXPO_PUBLIC_SESSIONS_BENCH=1` and keep both flags set through the Release build above. Use fresh derived data for the Sessions build. Both flags together launch Sessions, so run the transcript reporter before installing the Sessions build. The same isolated app now opens the production Sessions route with 300 fictional chats and sends 20 `chat.updated` events through the production event router.

```sh
bash scripts/sessions-baseline.sh SIMULATOR_UDID
bash scripts/sessions-baseline.sh --device IPHONE_ID
```

The reporter prints `sessions-baseline.json`. `firstRowFrameMs` is a paint proxy taken two animation callbacks after the first native row layout. `handlerMs` measures synchronous event dispatch and store notification. `commitMs` includes React scheduling and ends at the Sessions layout effect. `actualDurationMs` is available when the React renderer supports profiling. In a stock Release build it is null.
