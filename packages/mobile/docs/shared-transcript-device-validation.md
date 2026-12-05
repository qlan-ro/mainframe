# Phase 2 shared transcript device validation

Run this section on a physical iPhone and Android phone. Save the mobile SHA,
`assets/transcript-embed.json`, OS, device model, WebView version, daemon build,
endpoint class and Release build provenance with each trial. Keep raw counters
and videos outside the repository. Run the [Phase 0 gallery](iphone-release-validation.md#run-both-benchmarks-on-the-iphone) first as the
native control. The gallery injects its replay socket into the native client.
The shared transcript uses its own socket and needs a paired daemon.

### Prepare the lab

Run from the mobile worktree root in Bash. Install Go and, for the tunnel trial,
cloudflared. Choose two unused ports and use a trusted lab network. If the
default interface is a VPN, set `lan_iface` to the Mac's Wi-Fi or Ethernet interface.
Each seeding attempt requires a fresh lab, including after a partial import.

```bash
set -eu
lab=$(mktemp -d /tmp/mf-582-device-XXXXXX)
port=41982
lan_port=41983
lan_iface=$(route -n get default | awk '/interface:/ {print $2}')
lab_ip=$(ipconfig getifaddr "$lan_iface")
for p in "$port" "$lan_port"; do
  if lsof -nP -iTCP:"$p" -sTCP:LISTEN; then exit 1; fi
done
mkdir "$lab/home" "$lab/data" "$lab/recordings"
python3 scripts/make-transcript-lab-replay.py >"$lab/recordings/inventory.0.ndjson"
cp /Applications/Mainframe.app/Contents/MacOS/mainframe-daemon "$lab/daemon"
trap 'kill ${tunnel_pid:-} ${forward_pid:-} ${lab_pid:-} 2>/dev/null || true' EXIT
env -i PATH="$PATH" HOME="$lab/home" MAINFRAME_DATA_DIR="$lab/data" \
  DAEMON_PORT="$port" E2E_MODE=mock E2E_RECORDINGS_DIR="$lab/recordings" \
  E2E_RECORDING_KEY=inventory "$lab/daemon" >"$lab/daemon.log" 2>&1 &
lab_pid=$!
wait_for_health() {
  for attempt in {1..50}; do
    if curl --noproxy '*' -fs --max-time 1 "$1/health" >/dev/null; then return; fi
    sleep 0.2
  done
  return 1
}
wait_for_health "http://127.0.0.1:$port"
lsof -nP -a -p "$lab_pid" -iTCP -sTCP:LISTEN
python3 scripts/seed-transcript-measure.py "$lab" "$port"
if pgrep -P "$lab_pid" -x cloudflared; then exit 1; fi
go build -o "$lab/proxy" scripts/transcript-lab-proxy.go
"$lab/proxy" -listen "$lab_ip:$lan_port" -daemon-port "$port" &
forward_pid=$!
wait_for_health "http://$lab_ip:$lan_port"
printf 'Pair to http://%s:%s\n' "$lab_ip" "$lan_port"
```

The proxy fronts the loopback daemon for both endpoints. It sets
`X-Forwarded-For` from the TCP peer and replaces any client-supplied value.
From a second LAN host, set `endpoint` to the printed address. Before pairing,
both commands must print 401. Stop the lab if either returns another status.

```sh
curl -sS -o /dev/null -w '%{http_code}\n' "$endpoint/api/projects"
curl -sS -o /dev/null -w '%{http_code}\n' \
  -H 'X-Forwarded-For: 127.0.0.1' "$endpoint/api/projects"
```

For the HTTPS trial the owner starts a Quick Tunnel to the same proxy from the
lab shell. Use a fresh cloudflared home and the URL printed in the private log.
Repeat both unauthenticated checks with that HTTPS URL before pairing.

```bash
mkdir "$lab/tunnel-home"
env -i PATH="$PATH" HOME="$lab/tunnel-home" \
  cloudflared tunnel --no-autoupdate --url "http://$lab_ip:$lan_port" \
  >"$lab/tunnel.log" 2>&1 &
tunnel_pid=$!
```

Generate a fresh pairing code in a second shell for each endpoint. Set
`lab` and `port` to the values from the daemon shell, then run:

```sh
env -i PATH="$PATH" HOME="$lab/home" MAINFRAME_DATA_DIR="$lab/data" \
  DAEMON_PORT="$port" "$lab/daemon" pair
```

Enter the selected HTTP or HTTPS address in the app, then enter the code.
Keep the code and resulting device token out of the measurement record.

The importer uses the tracked Phase 0 inventory text in daemon history order.
It creates a two-message short control, the 241-message inventory and a
3,856-message copy for paging. It omits tool frames and the live stream.
Keep the original gallery's 100-update replay as the native reference.
For the WebView streaming trial, create a **Mock CLI** chat in Inventory lab
and send `Describe the fictional inventory`. The mock replay uses the fixture's
initial text, 97 text chunks and a final snapshot with 33 ms nominal spacing. It exercises
the daemon-to-WebView path with a fresh chat. Record the observed rate and
update count. The native gallery still controls for the exact Phase 0 history
and stream together. For a longer keyboard trial or a second pacing rate,
restart the isolated lab with a fresh scratch directory and generate the replay
with `--delay-ms 100` or `--delay-ms 17` before starting the daemon. If the
installed daemon lacks Mock CLI, skip the transport replay. Record the
fresh-chat replay as a transport diagnostic. The imported inventory has
no tool frames and belongs to a different chat. Mark both loaded-history
streaming gates (frame budget and keyboard anchoring) **needs device/evidence**
until a replay runs with the complete Phase 0 history already rendered.

### Build and install the isolated Release app

Use Bash from the mobile worktree root. Keep the environment set through
prebuild and bundling. Both lab apps use `ro.qlan.mainframe.transcriptlab`.
Pair the lab app only to the fixture daemon.

```bash
set -eu
export TRANSCRIPT_LAB=1 EXPO_PUBLIC_TRANSCRIPT_EMBED=1 EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS=1
unset EXPO_PUBLIC_TRANSCRIPT_BENCH EXPO_PUBLIC_SESSIONS_BENCH TRANSCRIPT_ANDROID_LAB_HTTP
```

On iOS, install CMake and make it available to Xcode. Use an owner-managed
development team and profile that covers the lab identifier and the iPhone.
Expo prebuild adds a development push entitlement through its default plugin.
Remove it from the generated lab target to use a wildcard development profile.
If signing fails, stop the iPhone trial
until the owner can sign the lab identifier.

```bash
npx expo prebuild --clean --platform ios
lab_entitlements=ios/MainframeTranscriptLab/MainframeTranscriptLab.entitlements
if plutil -extract aps-environment raw "$lab_entitlements" >/dev/null 2>&1; then
  plutil -remove aps-environment "$lab_entitlements"
fi
plutil -lint "$lab_entitlements"
open ios/MainframeTranscriptLab.xcworkspace
# Select the owner-managed team and development signing for the lab target.
NODE_ENV=production xcodebuild -workspace ios/MainframeTranscriptLab.xcworkspace \
  -scheme MainframeTranscriptLab -configuration Release -destination "id=$IPHONE_ID" \
  -derivedDataPath ios/build/transcript-lab -jobs 4
lab_app=ios/build/transcript-lab/Build/Products/Release-iphoneos/MainframeTranscriptLab.app
test "$(plutil -extract CFBundleIdentifier raw "$lab_app/Info.plist")" = ro.qlan.mainframe.transcriptlab
codesign --verify --strict "$lab_app"
xcrun devicectl device install app --device "$IPHONE_ID" "$lab_app"
xcrun devicectl device process launch --device "$IPHONE_ID" ro.qlan.mainframe.transcriptlab
```

On Android, export `TRANSCRIPT_ANDROID_LAB_HTTP=1` for direct LAN HTTP.
Unset it before clean prebuild for an HTTPS-only lab build. Set
`ANDROID_SERIAL` from `adb devices` and use `apkanalyzer` from the Android SDK.

```bash
npx expo prebuild --clean --platform android
(cd android && ./gradlew :app:assembleRelease)
apk=android/app/build/outputs/apk/release/app-release.apk
test "$(apkanalyzer manifest application-id "$apk")" = ro.qlan.mainframe.transcriptlab
adb -s "$ANDROID_SERIAL" install -r "$apk"
adb -s "$ANDROID_SERIAL" logcat -s ReactNativeJS
```

Turn on **Settings → Shared transcript** in the lab app and relaunch.
For iPhone, select the connected device in Console on the Mac and collect
shared transcript events. Record only timing, connection outcomes and counts.

### Capture stream and paging counters

With the diagnostics flag, attach Safari Web Inspector (iPhone) or Chrome
DevTools at `chrome://inspect/#devices` (Android) to the lab WebView. Enable
network capture and reopen the paired chat. In the ACP WebSocket messages,
count incoming `session/update` text updates and their elapsed time. Match each
`_mainframe.dev/history_page` request to a successful reply by its JSON-RPC ID.
Capture receipt timestamps and correlate them with the motion trace. Retain
only timestamps, counts and outcomes. Inspector traffic can include credentials,
so keep the capture local and export the counters by hand.

With the viewport at the bottom, run this snippet in the inspector before
sending the replay prompt. Copy only the output for the streaming interval.
Use the platform frame trace for presented frames, whose timing differs from
JavaScript callbacks.

```js
const viewport = document.querySelector('[data-testid="chat-thread-viewport"]');
if (!viewport) throw new Error('Open the shared transcript first');
const samples = [];
let frame;
function measure(now) {
  samples.push([now, Math.round(viewport.scrollHeight - viewport.clientHeight - viewport.scrollTop)]);
  frame = requestAnimationFrame(measure);
}
frame = requestAnimationFrame(measure);
// After the replay, run cancelAnimationFrame(frame) and inspect samples.
```

Use the inspector only for the isolated lab build. Record whether it was
attached for each measurement.

### Run the decision checks

| Criterion | Procedure and threshold |
| --- | --- |
| Warm first rows | Wait for `page ready`. Alternate between the short control and **Phase 0 inventory** ten times, keeping the host mounted. Film the tap and first visible inventory row in one shot. Save each tap-to-row duration and require median ≤600 ms paired to the Mac's LAN HTTP address, then ≤1,500 ms paired to the HTTPS tunnel. Verify the same inventory on both endpoints. Record the short control and `chat ready` log separately. |
| Cold WebView | Force-quit with the preference saved on. Start a device trace at launch and correlate the first WebView creation timestamp with the `page ready` event on the same clock. Repeat five times. Require ≤500 ms and use the trace to confirm ready precedes the first chat tap. Report launch-to-ready separately if WebView creation cannot be resolved. |
| Stream and settled scrolling | With the complete Phase 0 history rendered, start a stream at the bottom. Record line-item ACP delivery timestamps, presented frame timestamps and the bottom gap from the scroll element (`scrollHeight - clientHeight - scrollTop`, rounded to CSS pixels). Require a 0 px gap and maximum frame interval ≤100 ms while streaming. Then flick a settled long transcript for five seconds and require at least 55 presented fps during active motion. Use Instruments Animation Hitches on iOS or a Perfetto FrameTimeline on Android. Record the viewport and refresh rate. |
| Keyboard | At the bottom of the inventory, film opening the native composer keyboard, typing and closing the keyboard. Repeat with the complete Phase 0 history rendered while replaying the stream. Check that the last row remains visible and bottom-anchored through both transitions. |
| Paging during a flick | Open **Paging stress** and have the owner flick toward older messages while a page is in flight. Confirm the page response arrives during motion using the ACP trace. Repeat until five such overlaps occur. The owner checks that the visible content continues moving without a jump. |
| Memory | In **Paging stress**, load five older pages and confirm five successful history responses. With the chat settled, use Instruments to record the app and associated WKWebView content process physical footprints. On Android, record total PSS for the app and its WebView renderer with `adb shell dumpsys meminfo PID`. Save the component counters and require the sum below 350 MB. Record process IDs, units and memory metric. |
| Recovery | Keep the inventory open, background for ten minutes, then film the return and first visible row of the same chat. Separately terminate only the lab WebView renderer with a debugger or lab OS process-control tool while leaving the app alive. Verify the old renderer exited and record time from termination to the same visible chat. Require ≤1,500 ms for each path. Mark the termination trial unverified if the device cannot terminate only that renderer. |
| Socket | Pair first via `http://<Mac LAN address>:<lan_port>`, then via an owner-provisioned HTTPS tunnel forwarding to the same isolated daemon. Verify successful ACP initialization and history delivery at each endpoint. Keep a loopback simulator result separate from the physical LAN and tunnel checks. |

Exit the lab shell to stop the tunnel, proxy and copied daemon. Remove the
scratch directory once the evidence is saved. Record each gate as pass, fail or needs device/evidence.
