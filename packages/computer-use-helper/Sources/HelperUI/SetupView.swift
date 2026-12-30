import AppKit
import HelperCore
import SwiftUI

/// What the control permission is called in System Settings.
enum ControlPermission {
    static func name(on system: OperatingSystemVersion) -> String {
        switch (system.majorVersion, system.minorVersion) {
        case (...26, _): "Accessibility"
        case (27, ...2): "Device Control and Data Access"
        default: "System & App Protection Override"
        }
    }

    /// From 27.3 on the person gives the full override or lists apps, and macOS never offers it itself.
    static func listsApps(on system: OperatingSystemVersion) -> Bool {
        (system.majorVersion, system.minorVersion) >= (27, 3)
    }

    static func hint(on system: OperatingSystemVersion) -> String {
        listsApps(on: system)
            ? "Press +, pick Mainframe Computer Use and choose the full override. macOS warns you several times and asks for your password. Each app still needs your approval in Mainframe. To add single apps instead, pick “Choose Apps”."
            : "Lets it click and type in an app you approve."
    }

    static func waiting(for app: String, on system: OperatingSystemVersion) -> String {
        listsApps(on: system)
            ? "Allow Mainframe Computer Use to control \(app) when macOS asks. If it doesn’t ask, open settings, press the info button next to Mainframe Computer Use and add \(app)."
            : "Allow Mainframe Computer Use to control your Mac in System Settings."
    }
}

struct SetupView: View {
    let missing: [Permission]
    var system = ProcessInfo.processInfo.operatingSystemVersion
    let ask: (Permission) -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("Set up Computer Use").font(.title2.weight(.semibold))
            Text("An agent can use an app on this Mac only after you approve that app. macOS needs to allow two things first.")
                .fixedSize(horizontal: false, vertical: true)
            row(.screenRecording, "Screen recording", "macOS allows this for the whole screen. The helper only takes pictures of an app you approve.")
            Divider()
            row(.accessibility, ControlPermission.name(on: system), ControlPermission.hint(on: system))
        }
        .padding(24)
        .frame(width: 460)
        .background(Color(nsColor: .windowBackgroundColor))
    }

    private func row(_ permission: Permission, _ name: String, _ hint: String) -> some View {
        HStack(alignment: .center, spacing: 16) {
            VStack(alignment: .leading, spacing: 2) {
                Text(name).font(.headline)
                Text(hint).font(.callout).foregroundStyle(.secondary).fixedSize(horizontal: false, vertical: true)
            }
            Spacer(minLength: 0)
            if missing.contains(permission) {
                Button("Open settings") { ask(permission) }
            } else {
                HStack(spacing: 4) {
                    Image(systemName: "checkmark.circle.fill").foregroundStyle(.green).accessibilityHidden(true)
                    Text("Allowed")
                }
            }
        }
    }
}
