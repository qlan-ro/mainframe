# Mainframe Mobile

Install from the monorepo root with `pnpm install --frozen-lockfile` and run `pnpm build:types`. Run the app and release commands below from `packages/mobile`. The app uses workspace versions of the wire types and client core. The pre-import history is in the private mobile repository at snapshot `815bdd1a2315d1896930c7a6aa748ffb1bb1e53b`.

Expo-based companion mobile app for Mainframe.

The snapshot includes formatting and workspace integration edits. Mobile uses the shared transcript bridge and URL handling, and loads the bundled transcript asset lazily.

## Migrate an existing submodule checkout

Fresh clones can skip this step. If your checkout still has the mobile submodule, migrate from that checkout before pulling the snapshot commit. Stop any builds or tools writing to the submodule. Check the parent checkout for unrelated changes and preserve those separately before updating it.

1. Run `git -C packages/mobile status --short --untracked-files=all --ignored` and `git -C packages/mobile rev-parse --absolute-git-dir`. Note the Git directory. Keep it for recovering local commits, the index, or stashes.
2. Choose a new private backup directory outside the repository, on the same filesystem. Move the entire mobile directory into it. This preserves staged work through the retained Git directory, and preserves working files, including untracked and ignored files such as `credentials/`, `credentials.json`, and any IPA.

   ```sh
   # Set MOBILE_BACKUP to your new absolute backup path before running this.
   (umask 077 && mkdir "${MOBILE_BACKUP:?Set an external backup path}" &&
     mv packages/mobile "$MOBILE_BACKUP/mobile")
   ```

3. Confirm `packages/mobile` is absent and inspect the backup for every local file you need, including hidden files and signing material. Confirm the Git directory from step 1 still exists. With an embedded `.git` directory, look for it inside the moved backup instead. Stop if anything is missing.
4. From the parent repository, run `mkdir packages/mobile` to recreate the empty mount path, then run `git submodule deinit -- packages/mobile`, then `git pull --ff-only`. Keep the backup and any old Git metadata. Reapply source edits selectively after updating. Keep signing material in private storage and never stage it.

Local iOS development and TestFlight builds run on your Mac. The optional manual Mobile release workflow uses the EAS cloud build queue for iOS and Android and submits iOS to App Store Connect. Android submission awaits verification.

## Prerequisites

- Xcode and CocoaPods
- [EAS CLI](https://docs.expo.dev/eas/) (`npm install -g eas-cli`) — drives local release builds; logged in via `eas login`
- Apple Developer account with the device registered (for USB installs)
- Signing files for release builds (all gitignored):
  - `credentials.json` — points to the cert and profile below, holds the p12 password
  - `credentials/ios/dist-cert.p12` — Apple Distribution certificate
  - `credentials/ios/profile.mobileprovision` — App Store provisioning profile

## Install on iPhone

### Standalone install via USB

Build a release binary and install it on a connected iPhone:

```bash
pnpm ios:release                # or: pnpm ios:release "My iPhone"
```

No dev server needed — the JS bundle is embedded. Use this to verify
release-mode behavior (push registration, the local-network prompt,
App Transport Security) before cutting a store build. It signs with
your development certificate, so it cannot be submitted to the App
Store — see [Release](#release-to-testflight--app-store) for that.

### Development build via USB

For a debug build with hot reload:

```bash
pnpm ios:device                 # or: pnpm ios:device "My iPhone"
```

Then start the dev server: `pnpm start --dev-client`.

## Run on iOS Simulator

Put CMake on the build
shell's `PATH` before running Expo or Xcode. The static-server pod requires
CMake 3.22.1 or later and excludes 3.30.0 and 3.30.1.

```bash
pnpm ios                        # development build on the Simulator
```

- **What you get**: Full native compilation on your machine. All native modules work, including anything that requires linking — Keychain access (`expo-secure-store`), push notifications (`expo-notifications`), native-thread animations (`react-native-reanimated`), gesture recognition (`react-native-gesture-handler`). Hot reload via dev server. Debug build with dev tools (shake menu, inspector).
- **What you miss**: First build takes several minutes (Xcode compilation + CocoaPods install).
- **When to use**: Day-to-day development. After adding a native dependency. When debugging native-layer issues. The default choice for most work on this project.

### Why not Expo Go?

Expo Go is Expo's own prebuilt app from the App Store. It loads your JS
bundle but runs it inside _their_ binary, so `app.json`'s native config
never applies — this project's `aps-environment` entitlement and its
local-network `Info.plist` keys are simply absent, and `expo-notifications`
has not supported remote push in Expo Go since SDK 53.

`expo-dev-client` is a dependency here, so `expo start` already targets the
development build. Reaching Expo Go takes an explicit `pnpm ios:go`, and it
is only worth it for a quick "does this screen render" check.

## Build modes comparison

Each mode has a script — see `./scripts/run-ios.sh --help`.

| Mode                   | Command                                               | Target                 | Dev server | JS bundle    | Signing      | Build speed           |
| ---------------------- | ----------------------------------------------------- | ---------------------- | ---------- | ------------ | ------------ | --------------------- |
| Expo Go                | `pnpm ios:go`                                         | Simulator              | Yes        | Over network | —            | Instant               |
| Local Debug (sim)      | `pnpm ios`                                            | Simulator              | Yes        | Over network | —            | Minutes (incremental) |
| Local Debug (device)   | `pnpm ios:device`                                     | USB device             | Yes        | Over network | Development  | Minutes (incremental) |
| Local Release (device) | `pnpm ios:release`                                    | USB device             | No         | Embedded     | Development  | Minutes (incremental) |
| Store build            | `eas build --local -p ios --profile production-local` | TestFlight / App Store | No         | Embedded     | Distribution | Slow (clean)          |

For Todo #582, see [iPhone Release validation](docs/iphone-release-validation.md).

## Release to TestFlight / App Store

### One-time setup

1. In the [Apple Developer portal](https://developer.apple.com/account),
   enable the **Push Notifications** capability on the
   `ro.qlan.mainframe.app` App ID, then regenerate the App Store
   provisioning profile and replace `credentials/ios/profile.mobileprovision`.
2. Upload the APNs key (`.p8`) to the Expo project so its push service
   can deliver notifications: [expo.dev](https://expo.dev) → project →
   Credentials, or `eas credentials`.

### Every release

For local builds, run
`cmake --version` in the shell that will launch EAS. You can install CMake
in a Python virtual environment and prepend its `bin` directory to `PATH`.

Start from a checkout containing current `origin/main`; build 1.0.0 (4)
crashed because its older source omitted the merged iOS 27 scene fix:

```bash
git fetch origin
git merge-base --is-ancestor origin/main HEAD
```

For a simulator smoke test of the store configuration, run these two commands
from `packages/mobile` before prebuild:

```bash
pnpm run eas-build-post-install
```

Before uploading, build Release for a booted iOS 27 simulator and check
that it survives startup, then inspect the screen for rendered content:

```bash
NODE_ENV= npx expo prebuild --platform ios
xcodebuild -workspace ios/Mainframe.xcworkspace -scheme Mainframe \
  -configuration Release -destination 'id=<simulator UDID>' \
  -derivedDataPath /tmp/mainframe-release-smoke ONLY_ACTIVE_ARCH=YES \
  CODE_SIGN_IDENTITY=- DEVELOPMENT_TEAM='<Apple team ID>' build
bash scripts/check-ios-launch.sh \
  /tmp/mainframe-release-smoke/Build/Products/Release-iphonesimulator/Mainframe.app \
  '<simulator UDID>'
```

Keep simulator signing enabled: startup reads Keychain, and an unsigned
build lacks the entitlements it needs. Process survival alone is not enough;
the welcome screen must render before uploading.

1. Build the `.ipa` locally (no queue). The production-local profile
   auto-increments `ios.buildNumber` in `app.json` — commit the bump:

   ```bash
   npx eas build --local -p ios --profile production-local
   ```

2. Upload it and ready it for internal TestFlight:

   ```bash
   eas whoami   # the upload key comes from the qlan-ro EAS credentials
   node scripts/upload-testflight.mjs build-<timestamp>.ipa --notes "What to test in this build"
   ```

   The script fetches the App Store Connect API key from EAS into a temp dir
   (removed afterwards), uploads with `xcrun altool`, waits for processing to
   reach `VALID`, sets the en-US "What to Test" notes, and adds the build to
   internal beta groups. `--check` verifies the key and API access only.
   Transporter still works as a manual fallback.

3. In [App Store Connect](https://appstoreconnect.apple.com) → **TestFlight**:
   - **Internal testers** get the build as soon as the script finishes.
   - **External testers**: create a group, add emails, and submit for
     Beta App Review (first build only).

Testers receive an email invite to install via the TestFlight app.

## Daemon contract

The app talks to a Mainframe daemon over two channels:

- The native shell uses REST for projects, chat creation, settings, attachments and launch configuration. Its daemon socket carries session-list updates, notifications and process events.
- Session search (`lib/session-search.ts`, `components/sessions/useSessionSearch.ts`) loads the whole list, archived sessions included, and asks the worker for words in the chats in batches of 24. The project and filters of the list only decide which matches stand first.
- A message that came back unsent stays in its draft with `sentAs`. `lib/unsent-message.ts` reads both for the list and for the card in the message box.
- The main list of each tab passes its scroll events through `useTabPage` (`store/tab-scroll.ts`), which makes the title small and folds the tabs.
- The WebView runs the desktop transcript, including history, search and permission gates. The native composer sends through the bridge in existing chats, where it uploads each picture itself as soon as it is added and tells the page how far the ones of a sent message are. It uses the shared ACP client for a draft's first prompt. Find in chat has a native bar in the composer's place; the WebView searches the daemon's history, highlights matches and reports the count back through the bridge.

## Phone layout and worker integration

Sessions puts requests and unseen failures above pinned sessions. A short request opens the shared transcript in a sheet. The sheet follows the next waiting session when the worker clears the first one. Write a message reveals the draft without answering. Tap a project for its full list or to start a new session. Open a connected worker in Settings to use it for Sessions. Its page has a Use on this phone switch, which stops using the worker without unpairing it, and one line each for Push to phone, Usage and Updates, and each opens a page of its own.

The worker can supply these optional fields on each chat snapshot. Omit a field to clear it.

- `waitingReason` takes `permission`, `question` or `plan`. Plans and requests with `requiresFullReview: true` open in the full session.
- `failedAt` identifies the latest failed turn with an ISO timestamp. Clear it on the next turn. Opening the session marks that failure as seen on this phone, even after switching workers or restarting.

To pair, tap Scan the code and point the camera at the QR code from the computer’s Remote access or from `mainframe pair`. The link format is `mainframe://pair?address=<encoded HTTPS origin>&code=<six letters or digits>`. The phone keeps the code in memory and shows the address for confirmation before contacting the worker. Manual entry remains available. The in-app scanner uses expo-camera and requires a new native build.

### Request notifications

The worker uses the paired device identity from the authenticated connection. Each notice carries a fresh request ID so an answer cannot apply to a later request that reuses a provider ID.

- `GET` and `PUT /api/device/request-previews` return `{ enabled: boolean }` in the usual data envelope. PUT takes the same object. Default to off. The phone shows the switch only when the worker returns a saved value.
- The body says in plain words what the agent wants: `Wants to run: <command>`, `Wants to run outside the sandbox: <command>`, `Wants to change <file name>`, `Asks: <question>`, `Has a plan for you to review` or `Wants to use a tool`. It never carries a tool's code name. An edit leaves out the folder, but commands and questions can contain full paths. With previews off, the body leaves out the command, file and question. Other notices can still name delegated sessions or quote an agent's last message.
- Every Codex command says `outside the sandbox`, because Codex may ask to leave it without saying so. The phone allows a command only when the body is exactly one of the two `Wants to run` texts.
- With previews on, the title is the session's name. iOS and Android 12 or later show buttons only for the requests below.
  - `mfCommand` (Allow once, Reject) needs the whole command in at most 80 printable ASCII characters. Send `workerId`, `chatId`, optional `taskChatId`, `requestId`, `kind: "command"` and the exact `command` in the data.
  - `mfReview` (Reject) is for a longer command and for edits.
  - A request with any other input has no buttons. Harmless inputs are `description` and `timeout` for Claude's Bash, and for Codex's command `reason`, a `cwd` equal to the session's own folder and the `environmentId` `local`. The Codex adapter forwards every field it doesn't know to be harmless. Running in the background, Claude leaving the sandbox, extra permissions, another computer, network access and typing into a running command all open the session, as do questions, plans and other tools.
  - For Codex, Allow once answers `accept` and Reject answers `decline`. A notice never answers for the whole session.
- `POST /api/device/request-answer` takes `workerId`, the target `chatId`, `requestId`, `action` (`allow-once` or `reject`) and the exact `command` for approval. Verify device consent, worker identity, current request, action eligibility and command before consuming the request once. Reply with `{ success: true }` or refuse stale or mismatched answers. While one answer is on its way, a second one from any device is refused, and that device is told that its answer wasn't used. The phone opens the session on failure. Android 11 and earlier open the session for all decisions because Expo delivers a broadcast first. On Android 12 and later, Expo sends foreground actions to an activity, so [Android requires an unlock before delivery](https://developer.android.com/develop/ui/compose/notifications).

## Mainframe Cloud

Projects lists Cloud projects and their shared bots next to those of paired workers. Set `EXPO_PUBLIC_MAINFRAME_CLOUD_URL` to the Cloud's HTTPS address at build time, and `EXPO_PUBLIC_MAINFRAME_WORKER_DOMAIN` to the domain that serves shared bots. Without a valid Cloud address, Settings hides the Cloud row. Without the worker domain, shared bots can't be opened. The Mobile release workflow refuses both until [Cloud is released](../../docs/projects/CLOUD.md#addresses-in-public-releases).

The refresh token is kept in the device keychain. Access tokens and bot access tickets stay in memory. An invitation link opens the app through the `mainframe://` scheme and can be pasted under Settings → Mainframe Cloud → Open an invitation, or from the welcome screen. The phone shows and declines invitations. Joining needs Mainframe on a computer, whose worker proves the link with its own key and accepts that request only from the computer itself. The part of the link after the dot never goes to Cloud.

## Projects, bots and hand-offs

The phone follows these and answers what waits. It has no management screens.

- A lost connection leaves the session list and the chats on screen, also a chat opened from Projects. `hooks/useLostWorker.ts` gives the words above the message box and on the worker's card: nothing for a second, then "Reconnecting…", after ten seconds "Can’t reach" with the page about it a tap away. The count starts again when the app comes back to the front. That page lists the other workers that answer.
- The phone asks about notifications in the first chat whose agent works, never on connecting. "Not now" is kept in the settings store, and Settings offers it again.
- `lib/fresh-provider-info.ts` gets usage older than 12 minutes and program versions older than an hour while Settings is open.
- Tapping a notice about a request shows it at once, from the notice's own words (`lib/pushed-request.ts`). Only what the notice itself could answer has buttons before the chat has loaded: Reject, and Allow once for a short command. The chat's own card then takes its place.
- **Projects** lists what was used last first. Pinned and hidden projects are kept on their workers, so the phone and the desktop show the same. Pinning or hiding one on the phone tells every worker that has it.
- **Projects** and **Sessions** mark a bot or session that waits for the person, also when a coordinator's proposal or an agent's suggested hand-off waits. The worker sends a push for both, under the setting for permission requests. A chat someone hands over appears in Needs you and under its project. It can be declined there and taken over in Mainframe on a computer.
- A bot's chat shows questions and answers only, with its steps behind a held answer. A request stands in the chat, also for a shared bot, whose answer the page hands back as `bot-answer`. Model, permissions and find are in the menu behind the bot's name. Its memory and instructions are changed on a computer.
- A chat that moved to another worker or person, or belongs to a removed bot, stays readable. `lib/chat-standing.ts` asks the chat's worker, and the reason replaces the composer. A chat shared live says who reads it.
- The transcript shows what was asked of the project's bots, their answers and the coordinator's proposals. An agent's suggestion to hand the chat off can be declined. Accepting it needs a computer. An agent's private draft opens read-only, without its scripts.
- The phone can't ask a bot from another chat. The composer says so when a bot's name is mentioned.
- A session that ends or fails sends its name with one sentence on what came out, or why it failed. While someone is at a computer these wait. When the last computer has been idle for five minutes, those of that time that are still unread go out as one notice, failed ones first. A tap on it opens Sessions, where a failed row says why.
- A push names its worker by the id move links use, which the phone reads from each worker it connects to. `lib/open-push.ts` opens the chat there. When an older worker leaves the name out, it asks the worker in use first, then the other connected ones, and switches to the one that has the chat.
- A `mainframe://projects/…/artifacts/…` link leads to a screen that says to open it on a computer.
- In a shared project, everything sent from the phone carries the team's current instructions and knowledge, as on the desktop: `lib/project-rules.ts` reads them from Cloud just before each send, for the transcript page too. When it can't, the message is held back and says why. [Instructions and knowledge](../../docs/projects/CLOUD.md#instructions-and-knowledge) lists what the phone leaves out.

## Voice

The voice button in a chat talks to that agent through OpenAI, on the person's own key. The key stays on a paired worker: the phone asks the chat's worker first, then the others, and uses the first one that has a key. The key is added in Mainframe on the computer.

- **Live** streams audio between the phone and OpenAI over WebRTC. **Exact** records one message at a time and reads the reply in the phone's own voice. "Read aloud" on a reply needs no key.
- `lib/voice/platform` holds the audio code behind the ports of `client-core/src/voice`. `modules/voice-audio` is a local Expo module for what no library reports to JavaScript: calls, lost headsets and the speaker.
- Calls, a lost headset and the background turn the microphone off until the person taps. A Live session ends after 20 seconds in the background.
- Voice needs a new native build. An app built before it was added cannot start voice, even with newer JavaScript. Expo Go has none of these modules.
- `/gallery/voice?show=` shows voice without a session: `live`, `exact`, `shared`, `offline`, `bar` or `setup`.

## Shared transcript

From `packages/mobile`, `pnpm start`, `pnpm android` and the `pnpm ios` launch
scripts rebuild and pin the transcript archive before invoking Expo. Run
`pnpm prepare:embed` before invoking Expo or Xcode directly. EAS runs the same
preparation after dependency installation.

Android debug builds permit HTTP for Metro and LAN development. Regenerate
an existing Android project with Expo prebuild to pick up the debug resource.
Standard Android release builds permit cleartext to `127.0.0.1` for the
embedded transcript and require HTTPS for a LAN daemon. The isolated transcript
lab app supports an explicit LAN HTTP opt-in for device measurements.

The manual Mobile release workflow uses the repository's Expo token. The local TestFlight upload script is `scripts/upload-testflight.mjs`.

## Theme palette

The mobile shell draws its light and dark palette from the desktop CSS in
`packages/ui/src/styles`. Metro regenerates the React Native and Uniwind
palettes when it starts. After editing a mapped desktop token, run
`pnpm --filter @qlan-ro/mainframe-mobile generate:theme` and commit both generated
files. The mobile token test checks that they match the desktop source.
