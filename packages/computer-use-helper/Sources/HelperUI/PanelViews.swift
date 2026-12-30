import AppKit
import HelperCore
import SwiftUI

/// The look all panels share, like macOS's own dialogs. The buttons come below, in `AnswerPanel`.
struct PanelLayout<Details: View>: View {
    let icon: NSImage
    let title: String
    @ViewBuilder let details: Details

    var body: some View {
        VStack(spacing: 14) {
            Image(nsImage: icon).resizable().frame(width: 60, height: 60).accessibilityHidden(true)
            Text(title).font(.headline).multilineTextAlignment(.center).fixedSize(horizontal: false, vertical: true)
            details.font(.callout).fixedSize(horizontal: false, vertical: true)
                .frame(maxWidth: .infinity, alignment: .leading)
        }
        .frame(width: 320)
    }
}

/// What the person allows, before they say yes.
@Observable final class Allowance {
    var mode: Mode

    init(_ mode: Mode) { self.mode = mode }
}

struct ApprovalView: View {
    let question: Question
    let icon: NSImage
    let allowance: Allowance

    var body: some View {
        PanelLayout(icon: icon, title: "Let an agent use \(question.app.name.quoted(40))?") {
            VStack(alignment: .leading, spacing: 12) {
                Text("The session \(question.chatTitle.quoted(120)) is asking.")
                abilities
                if question.app.isBrowser { Text(browserRisk) }
                if question.app.process == nil { Text("The app isn’t open yet. Allowing this opens it.") }
                Divider()
                facts
                Text(receivers).foregroundStyle(.secondary)
                if question.canBeAlways { Text(always).foregroundStyle(.secondary) }
            }
        }
    }

    var receivers: String {
        let provider = question.provider?.plain(40) ?? ""
        let seen = "What it sees is sent to \(provider.isEmpty ? "the session’s AI provider" : provider)"
        let other = question.reportsTo?.plain(40) ?? ""
        return other.isEmpty ? "\(seen)." : "\(seen), and its report to \(other)."
    }

    private var browserRisk: String {
        allowance.mode == .seeAndControl
            ? "The agent can act on sites where you’re signed in." : "The agent can see sites where you’re signed in."
    }

    private var always: String {
        let isBoundToBuild = question.app.identity?.hasPrefix("code:") == true
        return "“Always” covers every session until you take it back in Mainframe’s settings."
            + (isBoundToBuild ? " No known developer signed this app, so each new build asks again." : "")
    }

    private var abilities: some View {
        VStack(alignment: .leading, spacing: 4) {
            ability("See the app’s window", "eye")
            if allowance.mode == .seeAndControl {
                ability("Click, type and use menu commands", "cursorarrow")
            } else {
                ability("It can’t click or type", "cursorarrow.slash")
            }
        }
    }

    private func ability(_ text: String, _ symbol: String) -> some View {
        HStack(spacing: 6) {
            Image(systemName: symbol).frame(width: 20).accessibilityHidden(true)
            Text(text)
        }
    }

    private var facts: some View {
        Grid(alignment: .leadingFirstTextBaseline, horizontalSpacing: 8, verticalSpacing: 4) {
            fact("Signed by", question.app.signer?.plain(60) ?? "Nobody macOS can verify")
            fact("Bundle ID", question.app.bundleId.plain(120))
            fact("Location", question.app.path.plain(400))
        }
        .font(.caption)
    }

    private func fact(_ name: String, _ value: String) -> some View {
        GridRow {
            Text(name).foregroundStyle(.secondary)
            Text(value).lineLimit(3).truncationMode(.middle)
        }
    }
}

struct ConfirmationView: View {
    let subject: Subject
    let question: Question
    let icon: NSImage

    var body: some View {
        let app = question.app.name.quoted(40)
        PanelLayout(icon: icon, title: "Let the agent press \(subject.label.quoted(80)) in \(app)?") {
            VStack(alignment: .leading, spacing: 8) {
                Text("This may send, delete, publish or buy something.")
                Text("The session \(question.chatTitle.quoted(120)) is asking.")
                if !subject.window.plain(80).isEmpty {
                    Text("Window: \(subject.window.quoted(80))").foregroundStyle(.secondary)
                }
            }
        }
    }
}

struct SwitchView: View {
    let icon: NSImage

    var body: some View {
        PanelLayout(icon: icon, title: "Turn on Computer Use?") {
            VStack(alignment: .leading, spacing: 8) {
                Text("Agents in Mainframe can then ask to see and use apps on this Mac. You approve each app before an agent can use it.")
                Text("If you didn’t switch this on in Mainframe’s settings, leave it off.")
            }
        }
    }
}

struct WaitingView: View {
    let question: Question
    let icon: NSImage
    var system = ProcessInfo.processInfo.operatingSystemVersion

    var body: some View {
        PanelLayout(icon: icon, title: "macOS needs your permission too") {
            Text(ControlPermission.waiting(for: question.app.name.quoted(40), on: system))
        }
    }
}

struct SignView: View {
    let question: Question
    let icon: NSImage
    let stop: () -> Void

    var body: some View {
        HStack(spacing: 10) {
            Image(nsImage: icon).resizable().frame(width: 22, height: 22).accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 1) {
                Text(doing).font(.callout.weight(.medium))
                Text(question.chatTitle.quoted(40)).font(.caption).foregroundStyle(.secondary)
            }
            .lineLimit(1)
            Button("Stop", action: stop).controlSize(.regular)
        }
        .padding(.horizontal, 12).padding(.vertical, 8)
        .background(Color(nsColor: .windowBackgroundColor), in: .rect(cornerRadius: 12))
        .overlay { RoundedRectangle(cornerRadius: 12).strokeBorder(.separator) }
        .fixedSize()
    }

    private var doing: String { "Agent \(question.mode == .seeOnly ? "can see" : "is using") \(question.app.name.plain(40))" }
}
