# iPhone Release validation for Todo #582

Use the [shared transcript device runbook](shared-transcript-device-validation.md) for transcript checks and the [Sessions benchmark](transcript-baseline.md) for list measurements.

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

## Prepare the checkout

From the checkout under test, record `git rev-parse HEAD`, install with
`pnpm install --frozen-lockfile`, and run `pnpm prepare:embed` from
`packages/mobile`. Use the same SHA for each build in the run.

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

## Install the daily Release build

- **Daily development build.** After benchmarking, replace it in place with
  the signed local Release below. Both use `ro.qlan.mainframe.app`. Keep the
  existing app installed through signing and installation. If Xcode reports
  an identity or provisioning mismatch, stop before removing the existing app.
- **Daily TestFlight or local Release build.** Keep it as the daily install.
  Use the isolated benchmarks linked above to validate the merged SHA. If the daily
  install predates that SHA, its behavior cannot count as native validation
  of Phase 1. Use an owner-approved signed local install of the merged SHA
  for that check. Reuse an existing TestFlight build only when its build
  record confirms the tested SHA. This runbook needs no upload.

For the owner-run daily install, run from `packages/mobile`. Clean prebuild
replaces the generated benchmark project. Select the signing team again.

```sh
unset EXPO_PUBLIC_SESSIONS_BENCH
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
fixture replay cannot observe a native iOS AppState transition. If the
native trace or a verified healthy transition is unavailable, record that
gate as unverified.

Save device, OS, mobile SHA, daemon build, install source and measurements
together. Mark missing measurements separately from thresholds that fail.

## Phase 2 shared transcript decision

Follow the [shared transcript device runbook](shared-transcript-device-validation.md).
