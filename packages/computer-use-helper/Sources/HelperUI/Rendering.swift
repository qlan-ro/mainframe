import AppKit
import HelperCore
import SwiftUI

/// Every view with made-up content, for pictures of them. Nothing of it reaches the screen.
@MainActor public enum Rendering {
    public static func views() -> [(name: String, view: NSView)] {
        let open = app("TextEdit", at: "/System/Applications/TextEdit.app", running: true)
        let title = "Fix the login window"
        let approval = Question(chatTitle: title, app: open, mode: .seeAndControl, canBeAlways: true, provider: "Codex", reportsTo: "Claude")
        let browser = Question(
            chatTitle: title, app: app("Safari", at: "/Applications/Safari.app", running: true, isBrowser: true),
            mode: .seeAndControl, canBeAlways: true)
        let seeing = Question(chatTitle: title, app: app("Shop", at: "/Users/ada/Projects/shop/build/Debug/Shop.app", running: false), mode: .seeOnly, canBeAlways: true)
        let subject = Subject(label: "Delete account", window: "Account settings")
        let system = OperatingSystemVersion(majorVersion: 27, minorVersion: 3, patchVersion: 0)
        let covered = MacPanels.confirmation(subject, approval) { _ in }
        covered.say("“Overlay” has a window over this panel. Close it to answer here.")
        return [
            ("switch-on", MacPanels.switching { _ in }),
            ("approval-see-and-control", MacPanels.approval(approval) { _ in }),
            ("approval-browser", MacPanels.approval(browser) { _ in }),
            ("approval-see-only-not-running", MacPanels.approval(seeing) { _ in }),
            ("confirm-risky-action", MacPanels.confirmation(subject, approval) { _ in }),
            ("confirm-covered", covered),
            ("waiting-for-macos", MacPanels.waiting(approval) {}),
        ].map { ($0.0, $0.1.contentView ?? NSView()) } + [
            ("sign", NSHostingView(rootView: SignView(question: approval, icon: open.icon) {})),
            ("setup-missing", NSHostingView(rootView: SetupView(missing: [.accessibility], system: system) { _ in })),
        ]
    }

    private static func app(_ name: String, at path: String, running: Bool, isBrowser: Bool = false) -> MacApp {
        MacApp(
            name: name, bundleId: "com.example.\(name.lowercased())", path: path,
            signer: running ? "Example Ltd (ABCDE12345)" : nil, codeHash: nil,
            identity: running ? "team:ABCDE12345" : "code:00", isBrowser: isBrowser,
            process: running ? ProcessName(pid: 1, startedAt: 1) : nil)
    }
}
