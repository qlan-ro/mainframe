# Shared transcript spike

The shared transcript is bundled in every build.
The build links a native asset server and uses the shared transcript by default.
Switch **Settings → Shared transcript** off to use the native transcript.
Install CMake and make sure Xcode can find it on PATH before building for
iOS. Use a fresh generated native project when changing the flag. For an
iOS simulator build:

```sh
npx expo prebuild --platform ios
npx expo run:ios --configuration Release --no-bundler --device '<simulator name>'
```

Pair with an isolated daemon on a port other than 31415. Use a fictional
project and session. Open Sessions, then open an existing chat. Verify
history, send a plain-text prompt, stop a running prompt, return to Sessions
and reopen the chat. Repeat in light and dark appearance. Foreground the
app after suspension and try a tool row that loads a lazy chunk.

With the setting on, the root layout prewarms one WebView before a chat
opens. The active chat route hosts that same native view so the transcript
moves with the header and composer during push and back gestures.
The host initializes it on the first chat and sends `open-chat` on
switches. The WebView parks below navigation at window size when its route unmounts.
A covered chat keeps its attachment but ignores touches while unfocused.
When chat A opens chat B, B takes the single WebView and loads its transcript.
A's slot stays empty until A regains focus and reloads its transcript after
the back gesture completes.
Changing or re-pairing the daemon reloads the document and initializes the
current chat again. Theme and font scale update in the mounted document.
The first message of a new session uses the native draft flow.

To measure locally, build with `EXPO_PUBLIC_TRANSCRIPT_DIAGNOSTICS=1` and
retain the isolated daemon's output. The native log records command names,
outcomes, elapsed milliseconds and state transitions. It distinguishes a
command unavailable in the native host, a page reset, a timeout and a
negative bridge acknowledgement. Bridge v1 returns only `ok: false` for
both an unavailable embed command and a provider rejection. Inspect the
transcript and isolated daemon output for the reason. A 35-second
command timeout keeps the transcript and draft available. Reload restarts
the asset server on loopback port 39827 and reopens the current chat.

The regular Android spike build allows HTTP to the asset server at
`127.0.0.1` and uses HTTPS for remote daemons. For isolated Android LAN
testing, set `TRANSCRIPT_ANDROID_LAB_HTTP=1` during prebuild. Android's
network security policy applies cleartext permission app-wide in that build.
Use a fictional paired daemon and keep that build on the lab network.

## Refreshing the bundle

Check out the desired Mainframe revision in a separate directory and follow
`packages/ui/docs/transcript-embed.md`. From this repository run:

```sh
python3 scripts/pin-transcript-embed.py \
  /path/to/mainframe/packages/ui/dist/transcript-embed <full-commit-sha>
```

Commit the archive and its pin together. The native file-system peer stays
at 2.40.4 because 2.41.0 uses ArrayBuffer in its TurboModule schema, which
React Native 0.83's iOS codegen rejects.
