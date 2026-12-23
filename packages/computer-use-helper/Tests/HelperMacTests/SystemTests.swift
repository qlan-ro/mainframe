import AppKit
import Testing

@testable import HelperCore
@testable import HelperMac

struct SystemTests {
    private let textEdit = URL(filePath: "/System/Applications/TextEdit.app")

    @Test func onlyAnEventFromHardwareCounts() throws {
        let source = CGEventSource(stateID: .hidSystemState)
        let event = try #require(
            CGEvent(mouseEventSource: source, mouseType: .leftMouseUp, mouseCursorPosition: .zero, mouseButton: .left))
        // Made here and not posted, so it carries this process.
        #expect(!Hardware.made(event))
        event.setIntegerValueField(.eventSourceUnixProcessID, value: 0)
        #expect(Hardware.made(event))
        event.setIntegerValueField(.eventSourceUserData, value: Hardware.ownMark)
        #expect(!Hardware.made(event))
        let private_ = try #require(CGEvent(keyboardEventSource: CGEventSource(stateID: .privateState), virtualKey: 0, keyDown: true))
        private_.setIntegerValueField(.eventSourceUnixProcessID, value: 0)
        #expect(!Hardware.made(private_))
        #expect(!Hardware.made(nil))
    }

    @Test func aWindowOverAPanelCoversItWhateverItsLevel() {
        let panel = ScreenWindow(id: 1, pid: 7, frame: CGRect(x: 100, y: 100, width: 300, height: 300), layer: 8)
        let over = ScreenWindow(id: 2, pid: 8, frame: CGRect(x: 0, y: 0, width: 101, height: 101), layer: .max)
        let beside = ScreenWindow(id: 3, pid: 8, frame: CGRect(x: 400, y: 0, width: 50, height: 900), layer: 25)
        func cover(_ windows: [ScreenWindow], macOS: pid_t = 0) -> ScreenWindow.Cover {
            ScreenWindow.cover(of: 1, in: windows) { $0 == macOS }
        }
        #expect(cover([beside, over, panel]) == .window(over))
        #expect(cover([over, panel], macOS: 8) == .none)
        #expect(cover([beside, panel, over]) == .none)
        #expect(cover([beside]) == .unseen)
    }

    @Test func anAppIsDescribedByItsOwnSignature() throws {
        guard case .app(let app) = MacApps.describe(textEdit, process: nil, webApps: []) else {
            Issue.record("TextEdit wasn't described")
            return
        }
        #expect(app.bundleId == "com.apple.TextEdit" && app.signer == "Apple" && app.codeHash != nil && app.identity == "apple" && app.process == nil)
        #expect(MacApps.describe(URL(filePath: "/System/Applications/Utilities/Terminal.app"), process: nil, webApps: []) == .blocked)
        #expect(MacApps.describe(URL(filePath: "/System/Applications"), process: nil, webApps: []) == .notFound)
    }

    @Test func whatActsForMacOSIsBlockedAndFinderIsNot() {
        let folder = "/System/Library/CoreServices/"
        for name in ["Installer.app", "Spotlight.app", "Applications/Directory Utility.app", "Finder.app/Contents/Helper.app"] {
            #expect(MacApps.isPartOfMacOS(folder + name), "\(name)")
        }
        #expect(!MacApps.isPartOfMacOS(folder + "Finder.app") && !MacApps.isPartOfMacOS("/Applications/Shop.app"))
        #expect(MacApps.describe(URL(filePath: folder + "Dock.app"), process: nil, webApps: []) == .blocked)
        guard case .app = MacApps.describe(URL(filePath: folder + "Finder.app"), process: nil, webApps: []) else {
            Issue.record("Finder can be asked for")
            return
        }
    }

    @Test func aRenamedOrNestedBlockedAppIsStillBlocked() throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        func app(_ path: String, _ id: String) throws -> URL {
            let app = folder.appending(path: path)
            try FileManager.default.createDirectory(at: app.appending(path: "Contents"), withIntermediateDirectories: true)
            let plist = try PropertyListSerialization.data(fromPropertyList: ["CFBundleIdentifier": id], format: .xml, options: 0)
            try plist.write(to: app.appending(path: "Contents/Info.plist"))
            return app
        }
        _ = try app("Outer.app", "com.apple.Terminal")
        #expect(MacApps.describe(try app("Outer.app/Contents/Helper.app", "com.example.helper"), process: nil, webApps: []) == .blocked)
        _ = try app("Xcode.app", "com.apple.dt.Xcode")
        for id in ["com.apple.iphonesimulator", "com.apple.dt.Devices"] {
            #expect(MacApps.describe(try app("Xcode.app/Contents/\(id).app", id), process: nil, webApps: []) != .blocked)
        }
        #expect(MacApps.describe(try app("Xcode.app/Contents/Tool.app", "com.example.tool"), process: nil, webApps: []) == .blocked)
        #expect(MacApps.describe(try app("Notes.app", "com.googlecode.iterm2"), process: nil, webApps: []) == .blocked)
        guard case .app(let unsigned) = MacApps.describe(try app("Shop.app", "com.example.Shop"), process: nil, webApps: []) else {
            Issue.record("an unsigned app can still be asked for")
            return
        }
        #expect(unsigned.signer == nil && unsigned.codeHash == nil)
    }

    @Test func terminalsPasswordManagersAndBrowsersGiveThemselvesAway() {
        let passwords = "com.apple.authentication-services-credential-provider-ui"
        func kind(_ schemes: [String] = [], role: String = "Editor", types: [String] = [], points: Set<String> = [], web: Bool = false) -> AppKind {
            let plist: [String: Any] = [
                "CFBundleURLTypes": [["CFBundleURLSchemes": schemes]],
                "CFBundleDocumentTypes": [["CFBundleTypeRole": role, "LSItemContentTypes": types]],
            ]
            return AppKind(plist: plist, extensionPoints: points, isListedForWeb: web)
        }
        for browser in [kind(["HTTPS"]), kind(web: true), kind(["http", "otpauth"], points: [passwords])] {
            #expect(browser.isBrowser && !browser.isBlocked)
        }
        #expect(kind(["ssh"]).isBlocked && kind(role: "Shell", types: ["public.unix-executable"]).isBlocked)
        #expect(kind(["otpauth"]).isBlocked && kind(points: [passwords]).isBlocked)
        #expect(!kind(["shop"], types: ["public.unix-executable"], points: ["com.apple.widgetkit-extension"]).isBlocked)
        #expect(!kind(role: "Shell", types: ["com.example.token"]).isBlocked)
    }

    @Test func withoutATeamOnlyTheSameCodeIsTheSameApp() throws {
        let folder = FileManager.default.temporaryDirectory.appending(path: UUID().uuidString)
        defer { try? FileManager.default.removeItem(at: folder) }
        /// The same app, signed ad hoc, as a build of version `version`.
        func identity(_ version: String) throws -> String? {
            let app = folder.appending(path: version + "/Shop.app")
            try FileManager.default.createDirectory(at: app.appending(path: "Contents/MacOS"), withIntermediateDirectories: true)
            try FileManager.default.copyItem(at: URL(filePath: "/usr/bin/true"), to: app.appending(path: "Contents/MacOS/Shop"))
            let info = ["CFBundleIdentifier": "com.example.Shop", "CFBundleExecutable": "Shop", "CFBundleVersion": version]
            try PropertyListSerialization.data(fromPropertyList: info, format: .xml, options: 0)
                .write(to: app.appending(path: "Contents/Info.plist"))
            let sign = try Process.run(URL(filePath: "/usr/bin/codesign"), arguments: ["--force", "--sign", "-", app.path])
            sign.waitUntilExit()
            guard case .app(let found) = MacApps.describe(app, process: nil, webApps: []) else { return nil }
            return found.identity
        }
        let first = try #require(try identity("1"))
        #expect(first.hasPrefix("code:"))
        #expect(try identity("2") != first)
    }

    @Test func aRunningAppIsTheOneInItsFileWhicheverSliceRuns() throws {
        let finder = try #require(NSRunningApplication.runningApplications(withBundleIdentifier: "com.apple.finder").first)
        let url = try #require(finder.bundleURL)
        let process = ProcessName(pid: finder.processIdentifier, startedAt: 0)
        guard case .app(let closed) = MacApps.describe(url, process: nil, webApps: []),
            case .app(let running) = MacApps.describe(url, process: process, webApps: [])
        else {
            Issue.record("Finder can be asked for")
            return
        }
        #expect(running.isSameCode(as: closed))
    }

    @Test func aProcessIsNamedByItsStartToo() throws {
        let own = try #require(getpid().startedAt)
        #expect(own == getpid().startedAt)
        #expect(pid_t(999_999).startedAt == nil)
        #expect(CodeIdentity.hash(of: getpid()) != nil)
    }
}
