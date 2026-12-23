# Computer Use helper

The small macOS app that lets an agent see and control one app the person approved. It holds the macOS permissions, asks the person in its own panel, shows the Stop sign and does the work. Mainframe's daemon only asks it, over a local socket: see the [protocol](../../docs/guides/computer-use-protocol.md).

| Folder | Holds |
|---|---|
| `Sources/HelperCore` | The protocol, the server and `Session`, which makes every decision. No macOS UI, so it is tested with fakes. |
| `Sources/HelperMac` | `MacEngine`, which looks and acts through accessibility, and finding, watching and verifying apps. `Engine` in `HelperCore` is its whole interface. |
| `Sources/HelperUI` | The panels, the Stop sign and the setup window |
| `Sources/ComputerHelper` | The app itself |
| `Sources/MeasureSpeed` | A tool that times looks and actions of a running development helper |

## Build and test

It needs Xcode's Swift 6 and macOS 15. None of these commands shows a window, opens the helper or asks for a permission.

```sh
swift test
scripts/test-with-daemon.sh            # the daemon's real client against this server, with a fake engine
swift run RenderPanels <folder>        # the panels as PNG files
scripts/build-app.sh --development     # build/development/Mainframe Computer Use Dev.app
scripts/build-app.sh --release         # build/release/Mainframe Computer Use.app
```

`build-app.sh` explains its variables. A development build accepts a daemon nobody signed. For the other direction, build the daemon with `--features development-accepts-any-helper`. Neither may be released.

## Keeping it fast

An agent's time goes into its turns, so each one has to carry as much as possible: one `act` holds every action the agent knows already, and its reply shows what came of them. A look asks the app and takes a picture only when that isn't enough. `Signals` hears from the app when something changes, so nothing waits for a fixed time where the app tells.

Chrome doesn't say which boxes are ticked until a screen reader announces itself. While a grant lasts the engine sets `AXEnhancedUserInterface` for it, the switch screen readers use, and takes it back afterwards.

`MeasureSpeed` prints the median and the 95th percentile of each kind of request and how large the replies are. Run it before and after a change to the engine, in a virtual machine:

```sh
swift build -c release --product MeasureSpeed
MeasureSpeed <data folder> com.apple.TextEdit --press bold --text "" --key x
```

It takes the daemon's place, so stop the daemon first. The first time, the helper asks whether to turn Computer Use on. As a guide, on a virtual Mac with four cores: a look 20 ms, a press with its check and the new view 160 to 230 ms, each further press of the same request about 80 ms in a page and 190 ms in AppKit, whose own press takes 100 ms of it.

## Shipping it inside Mainframe

- **Place:** `Mainframe.app/Contents/Helpers/Mainframe Computer Use.app`, bundle ID `ro.qlan.mainframe.computer-helper`. macOS ties the permissions to the bundle ID and the team, so neither may change later.
- **Build:** `SIGN_IDENTITY="Developer ID Application: …" PROFILE=<file> VERSION=<version> ARCHS="arm64 x86_64" scripts/build-app.sh --release`, which prints the app's path. Copy it in and sign the outer app afterwards, without `--deep`, which would replace the helper's signature. The helper is notarized as part of the outer app.
- **Signature:** Developer ID, hardened runtime, no sandbox. The daemon must be signed by the same team, with the identifier `mainframe-daemon`, the hardened runtime and library validation, or the helper refuses it.
- **Profile:** "Always allow this app" needs a Developer ID provisioning profile for the bundle ID, for its keychain access group. The script adds the entitlements from the profile. Without one the panel doesn't offer that answer, and the person confirms at each start of the helper that Computer Use is on.

## Starting and stopping it

The desktop app does this while `computerUse.enabled` is on and the daemon runs on this Mac.

- **Start** through Launch Services (`NSWorkspace.openApplication` or `open -g <app> --args …`), never as a child process, with `--data-dir <the daemon's data folder> --app-pid <the desktop app's process ID>`. Without both it quits at once.
- **Start it again** when it ends while the setting is on. After Screen Recording is allowed, macOS's "Quit & Reopen" opens it without arguments, so it quits.
- **Stop** with a normal quit (`NSRunningApplication.terminate`) when the setting goes off. It quits by itself when the process `--app-pid` ends. A second one for the same data folder quits at once.
- **Setup:** opening the running helper again shows its setup window. The two pages of System Settings are `x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture` and `x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility`.

## Trying it live

Only in a virtual machine you can throw away: it takes over the screen and changes macOS permissions.

1. Build with `--development` and a `SIGN_IDENTITY`. A self-signed one is enough, but signed ad hoc the app loses its permissions with every build. Build the daemon with `development-accepts-any-helper`.
2. Copy both into the VM. Start the daemon there with its own data folder and switch on Computer Use, then start the helper with `open <app> --args --data-dir <folder> --app-pid <the daemon's process ID>`. Its panel asks whether to turn Computer Use on.
3. Allow Screen Recording for it and start it again after macOS's "Quit & Reopen".
4. On macOS 27.3 or later, open Privacy & Security, then System & App Protection Override. Press +, pick the helper under "Recently Requested", choose the full override, or "Choose Apps" and add each app to try. On older versions switch it on under Accessibility.
5. Let a chat ask for an app and answer in the panel with the VM's real mouse. The panel ignores posted clicks, also those of remote control tools that post them.
6. Try at least: a native app, an Electron app and a browser; Stop while it types; typing in the same app yourself; a window of another app over the panel; a keyboard layout other than US; "Always allow", then a restart of the helper; a blocked app such as Terminal.
