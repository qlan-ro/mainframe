# iPhone Release validation for Todo #582

The native transcript benchmark instructions below apply to pre-cut-over checkouts. For current builds, use the [shared transcript device validation](shared-transcript-device-validation.md).

## Identify the daily build

Record the phone model, iOS version, installed version and build number, and
installation source before changing the daily app. TestFlight's Mainframe
entry lists the installed TestFlight build. A build installed with
`pnpm ios:device` uses Debug and loads JS from Metro. The Expo development
launcher, dev menu or a Metro connection prompt are signs of that build.
`pnpm ios:release` embeds JS in a Release binary and uses development
signing. A TestFlight build uses distribution signing and also embeds JS.
Use the install or build record to distinguish the two Release sources. The
icon and version alone are insufficient. Record unknown if provenance is missing.

## Get the merged code

From the Mainframe monorepo, after Todo #582 Phase 0 and Phase 1 have landed:

```sh
git fetch origin main
git worktree add --detach ../mobile-582-iphone origin/main
cd ../mobile-582-iphone
git rev-parse HEAD
git log --oneline
pnpm install --frozen-lockfile
pnpm build:types
cd packages/mobile
pnpm list @qlan-ro/mainframe-types
pnpm typecheck
pnpm test gallery/transcript-bench/replay.test.tsx \
  lib/__tests__/daemon-client-resume.test.ts \
  lib/acp/__tests__/facade-wake-recovery.test.ts \
  lib/acp/__tests__/rpc-connection-lifecycle.test.ts
```

Record the SHA. Check that mobile links to the workspace copy of
`@qlan-ro/mainframe-types` and that `git log` includes the five Phase 1 fixes.

- #71 Throttle mobile live transcript refreshes
- #72 Reuse settled mobile transcript rows during streaming
- #73 Isolate mobile chat chrome from transcript streaming
- #74 Virtualize the mobile Sessions list
- #75 Keep healthy mobile sockets on foreground

Use the same SHA for the benchmark and daily build.

## Prepare signing

Use a Mac with Xcode that supports the phone's iOS, CocoaPods, and an Apple
Development identity with its private key. Sign in to Xcode with access to
the app's team. Connect, unlock and trust the iPhone, enable Developer Mode,
and register it with the team. The development profile must cover the phone,
bundle identifier and target capabilities, including push for the daily app.
Use Xcode's Signing & Capabilities to set the team and automatic signing.
Keep signing material outside the checkout. Determine the phone's identifier
with Xcode's Devices and Simulators window. Set `IPHONE_ID` to the phone's
hardware UDID in the shell that will run the commands below.

## Run both benchmarks on the iPhone

Clean prebuild generates the benchmark project from scratch. Set the signing
team in the new workspace. The benchmark installs alongside the daily app as
`ro.qlan.mainframe.transcriptbench`.

```sh
export EXPO_PUBLIC_TRANSCRIPT_BENCH=1
unset EXPO_PUBLIC_SESSIONS_BENCH
pnpm exec expo prebuild --clean --platform ios
open ios/MainframeTranscriptBench.xcworkspace
# Set the team and automatic signing for MainframeTranscriptBench.
xcodebuild -workspace ios/MainframeTranscriptBench.xcworkspace \
  -scheme MainframeTranscriptBench -configuration Release \
  -destination "id=$IPHONE_ID" -derivedDataPath ios/build/bench-device \
  -jobs 4 -allowProvisioningUpdates
xcrun devicectl device install app --device "$IPHONE_ID" \
  ios/build/bench-device/Build/Products/Release-iphoneos/MainframeTranscriptBench.app
bash scripts/transcript-baseline.sh --device "$IPHONE_ID"
xcrun devicectl device copy from --device "$IPHONE_ID" \
  --domain-type appDataContainer --domain-identifier ro.qlan.mainframe.transcriptbench \
  --source Documents/transcript-baseline.json --destination ./transcript-iphone.json
```

### Measure input echo

Use a separate streaming trial on the iPhone before installing the Sessions
build below. In the
transcript benchmark, tap **Run 30 and 60 updates/s** after the automatic
report and type while a replay is streaming. For a longer trial, use an
isolated daemon and a fictional chat that streams long enough to type.
Keep the keyboard open and film the finger and display in the same frame
with a high-frame-rate external camera. Count frames from the key touch to
the first visible character in the composer, and divide by the recording
frame rate. At 240 fps, 12 frames is 50 ms. Sample several keystrokes while
the response is visibly streaming and require every measured echo below
50 ms. Report frame resolution and treat results within measurement
uncertainty of the threshold as inconclusive. The benchmark's JS frame gaps
do not time keystrokes. If using a live stream, record its observed update
rate or mark it unknown. Only claim the target load when it was measured.

### Run the Sessions benchmark

The Sessions flag changes the launch route. Build and install again with
both flags using fresh derived data so the embedded bundle reflects the
new flag. Keep the same signed native project.

```sh
export EXPO_PUBLIC_SESSIONS_BENCH=1
xcodebuild -workspace ios/MainframeTranscriptBench.xcworkspace \
  -scheme MainframeTranscriptBench -configuration Release \
  -destination "id=$IPHONE_ID" -derivedDataPath ios/build/sessions-device \
  -jobs 4 -allowProvisioningUpdates
xcrun devicectl device install app --device "$IPHONE_ID" \
  ios/build/sessions-device/Build/Products/Release-iphoneos/MainframeTranscriptBench.app
bash scripts/sessions-baseline.sh --device "$IPHONE_ID"
xcrun devicectl device copy from --device "$IPHONE_ID" \
  --domain-type appDataContainer --domain-identifier ro.qlan.mainframe.transcriptbench \
  --source Documents/sessions-baseline.json --destination ./sessions-iphone.json
```

Keep the phone unlocked, app foregrounded and keyboard closed. Run the
reporters in sequence. Keep both outputs and raw reports outside version control. Record the cold
first-row time, warm medians and achieved rates at 30 and 60 updates/s.
Read the individual runs as well as the medians.

- Require zero composer and settled-row renders in each 100-update run.
- Require every frame gap sample to stay at or below 100 ms in the 30 Hz
  runs. If delivery falls below the reporter's 95% threshold, record that
  run as saturated and leave the 30 Hz frame gate unverified.
- With 300 chats, require all 20 `chat.updated` handler samples below 4 ms
  and `firstRowFrameMs` below 400 ms. The latter is the rig's paint proxy.
- Compare simulator runs only against the same fixture, runtime, device
  model and Release configuration. Keep those results distinct from iPhone
  measurements.

## Install the daily Release build

- **Daily development build.** After benchmarking, replace it in place with
  the signed local Release below. Both use `ro.qlan.mainframe.app`. Keep the
  existing app installed through signing and installation. If Xcode reports
  an identity or provisioning mismatch, stop before removing the existing app.
- **Daily TestFlight or local Release build.** Keep it as the daily install.
  Use the isolated benchmark above to validate the merged SHA. If the daily
  install predates that SHA, its behavior cannot count as native validation
  of Phase 1. Use an owner-approved signed local install of the merged SHA
  for that check. Reuse an existing TestFlight build only when its build
  record confirms the tested SHA. This runbook needs no upload.

For the owner-run daily install, run from `packages/mobile`. Clean prebuild
replaces the generated benchmark project. Select the signing team again.

```sh
unset EXPO_PUBLIC_TRANSCRIPT_BENCH EXPO_PUBLIC_SESSIONS_BENCH
unset TRANSCRIPT_LAB EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS TRANSCRIPT_ANDROID_LAB_HTTP
pnpm exec expo prebuild --clean --platform ios
open ios/Mainframe.xcworkspace
# Set the team and automatic signing in Xcode before proceeding.
pnpm ios:release "$IPHONE_ID"
```

If Expo reports it cannot determine the Simulator app ID, use the direct
Xcode path below. Use a fresh derived data directory.

```sh
NODE_ENV=production xcodebuild -workspace ios/Mainframe.xcworkspace \
  -scheme Mainframe -configuration Release -destination "id=$IPHONE_ID" \
  -derivedDataPath ios/build/daily-release -jobs 4 -allowProvisioningUpdates
xcrun devicectl device install app --device "$IPHONE_ID" \
  ios/build/daily-release/Build/Products/Release-iphoneos/Mainframe.app
xcrun devicectl device process launch --device "$IPHONE_ID" ro.qlan.mainframe.app
```

Launch with Metro unavailable and confirm the app opens normally. Record the
build provenance and check that pairing and chat opening still work.

## Check native foreground

Use the regular Release build from the merged SHA, pointed at
an isolated daemon with fictional data. Open a chat and wait for initial
REST and ACP attach traffic to settle. Observe HTTP methods and paths,
socket connection IDs, heartbeat status and ACP resume or history request
counts at the isolated server or a transport trace. Omit headers, tokens
and payloads. Press Home briefly, then return through the app switcher
before the heartbeat goes stale. For each trial, verify the existing
side-band and ACP sockets stay healthy, and count zero REST calls and zero
chat replays from foreground through the next healthy heartbeat. Repeat
with a deliberately disconnected isolated connection while backgrounded.
On return, confirm that it reconnects and restores the chat once. Record
socket health and counts for both cases. A healthy socket unit test or the
gallery's replay cannot observe a native iOS AppState transition. If the
native trace or a verified healthy transition is unavailable, record that
gate as unverified.

Save device, OS, mobile SHA, daemon build, install source and measurements
together. Mark missing measurements separately from thresholds that fail.

## Phase 2 shared transcript decision

Follow the [shared transcript device runbook](shared-transcript-device-validation.md).
