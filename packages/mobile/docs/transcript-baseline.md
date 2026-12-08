# Mobile performance baselines

Use the [shared transcript device runbook](shared-transcript-device-validation.md)
for Release frame timing, scrolling, keyboard anchoring and memory. The
historical native transcript runner and instructions are available at
[the pre-cut-over revision](https://github.com/qlan-ro/mainframe/blob/2f7a59a0e/packages/mobile/docs/transcript-baseline.md).

## Composer and settled-row renders

Use the isolated daemon and paced mock stream from the device runbook. In a
development build, record commits in React DevTools for the native composer
and the embedded transcript separately. Connect to React Native for the
composer. For a browser transcript capture, run
`NODE_ENV=development pnpm exec vite build --mode transcript-embed` from
`packages/ui`, serve `dist/transcript-embed` on localhost and attach browser
React DevTools to `transcript.html`. In the page's console, call `window.mainframeTranscriptReceive` with an init command
(`type: 'init', version: 1, requestId: 'profile'`). Include a `config` with
`version: 1`, the isolated daemon's origin as `endpoint`, a lab pairing
`token`, the fictional `chatId`, `theme: 'light'` and `fontScale: 1`. Select a
mounted, settled history row above the active response before recording.
Record each component's render count during the stream and publication drain,
along with delivered updates and rate. Exclude the initial mount. Repeat at
30 and 60 updates/s and record the runtime and fixture with the results.
These development captures measure React commits. Release presentation
timing comes from the device runbook. If a browser capture or fresh-chat
fixture was used, record that qualification alongside the historical result.

## Sessions baseline

From `packages/mobile`, set `EXPO_PUBLIC_SESSIONS_BENCH=1`, run
`pnpm prepare:embed` and generate a clean iOS project in an isolated
checkout. Use the generated `MainframeSessionsBenchmark` workspace and
scheme to build a Release app. Keep the flag set through bundling and use
fresh derived data. On iPhone, assign the development signing team in Xcode.
Install the resulting app with bundle ID `ro.qlan.mainframe.transcriptbench`.

```sh
bash scripts/sessions-baseline.sh SIMULATOR_UDID
bash scripts/sessions-baseline.sh --device IPHONE_ID
```

The reporter opens the production Sessions route with 300 fictional chats
and publishes 20 `chat.updated` events. Require each `handlerMs` below 4 ms and
`firstRowFrameMs` below 400 ms. The latter is a paint proxy taken two animation
callbacks after the first native row layout. `commitMs` ends at the Sessions
layout effect. `actualDurationMs` requires a profiling React renderer.
