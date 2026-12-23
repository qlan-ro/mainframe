import CoreGraphics
import Foundation
import HelperCore
import Testing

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

    @Test func anAppIsDescribedByItsOwnSignature() throws {
        guard case .app(let app) = MacApps.describe(textEdit, process: nil, webApps: []) else {
            Issue.record("TextEdit wasn't described")
            return
        }
        #expect(app.bundleId == "com.apple.TextEdit" && app.signer == "Apple" && app.codeHash != nil && app.process == nil)
        #expect(MacApps.describe(URL(filePath: "/System/Applications/Utilities/Terminal.app"), process: nil, webApps: []) == .blocked)
        #expect(MacApps.describe(URL(filePath: "/System/Applications"), process: nil, webApps: []) == .notFound)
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
        _ = try app("Outer.app", "com.google.Chrome")
        #expect(MacApps.describe(try app("Outer.app/Contents/Helper.app", "com.example.helper"), process: nil, webApps: []) == .blocked)
        #expect(MacApps.describe(try app("Notes.app", "com.googlecode.iterm2"), process: nil, webApps: []) == .blocked)
        guard case .app(let unsigned) = MacApps.describe(try app("Shop.app", "com.example.Shop"), process: nil, webApps: []) else {
            Issue.record("an unsigned app can still be asked for")
            return
        }
        #expect(unsigned.signer == nil && unsigned.codeHash == nil)
    }

    @Test func browsersTerminalsAndPasswordManagersGiveThemselvesAway() {
        func isBlocked(_ schemes: [String] = [], role: String = "Editor", types: [String] = [], points: Set<String> = [], web: Bool = false) -> Bool {
            let plist: [String: Any] = [
                "CFBundleURLTypes": [["CFBundleURLSchemes": schemes]],
                "CFBundleDocumentTypes": [["CFBundleTypeRole": role, "LSItemContentTypes": types]],
            ]
            return AppKind(plist: plist, extensionPoints: points, isListedForWeb: web).isBlocked
        }
        #expect(isBlocked(["HTTPS"]) && isBlocked(web: true))
        #expect(isBlocked(["ssh"]) && isBlocked(role: "Shell", types: ["public.unix-executable"]))
        #expect(isBlocked(["otpauth"]) && isBlocked(points: ["com.apple.authentication-services-credential-provider-ui"]))
        #expect(!isBlocked(["shop"], types: ["public.unix-executable"], points: ["com.apple.widgetkit-extension"]))
        #expect(!isBlocked(role: "Shell", types: ["com.example.token"]))
        #expect(MacApps.describe(textEdit, process: nil, webApps: [textEdit.path]) == .blocked)
    }

    @Test func aProcessIsNamedByItsStartToo() throws {
        let own = try #require(getpid().startedAt)
        #expect(own == getpid().startedAt)
        #expect(pid_t(999_999).startedAt == nil)
        #expect(CodeIdentity.hash(of: getpid()) != nil)
    }
}
