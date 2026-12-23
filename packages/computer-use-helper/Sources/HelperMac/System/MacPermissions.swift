import AppKit
import ApplicationServices
import HelperCore

/// What macOS says about the two permissions. It can say yes while it is still asking the person,
/// so the session also tries the approved app itself.
public final class MacPermissions: Permissions {
    private let personWatch: PersonWatch

    public init(personWatch: PersonWatch) { self.personWatch = personWatch }

    public func missing() -> [Permission] {
        var missing: [Permission] = []
        if !CGPreflightScreenCaptureAccess() { missing.append(.screenRecording) }
        // A helper that can't notice the person taking over must not act.
        if !personWatch.start() { missing.append(.accessibility) }
        return missing
    }

    /// Lets macOS ask. Only for a button the person pressed.
    public static func ask(for permission: Permission) {
        switch permission {
        case .screenRecording:
            CGRequestScreenCaptureAccess()
        case .accessibility:
            // The constant itself is a global variable, which Swift 6 doesn't let us read.
            _ = AXIsProcessTrustedWithOptions(["AXTrustedCheckOptionPrompt": true] as CFDictionary)
        }
        openSettings(for: permission)
    }

    public static func openSettings(for permission: Permission) {
        let pane = permission == .screenRecording ? "Privacy_ScreenCapture" : "Privacy_Accessibility"
        let address = "x-apple.systempreferences:com.apple.preference.security?\(pane)"
        if let url = URL(string: address) { NSWorkspace.shared.open(url) }
    }
}
