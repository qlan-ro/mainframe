import AppKit
import HelperCore
import HelperMac
import SwiftUI

public final class MacPanels: Panels {
    private var panel: AnswerPanel?

    public init() {}

    public func ask(_ question: Question, answered: @escaping @MainActor (Allowed?) -> Void) {
        show(Self.approval(question, answered)) { answered(nil) }
    }

    public func confirm(_ subject: Subject, _ question: Question, answered: @escaping @MainActor (Bool) -> Void) {
        show(Self.confirmation(subject, question, answered)) { answered(false) }
    }

    public func waitForMacOS(_ question: Question, gaveUp: @escaping @MainActor () -> Void) {
        // Out of the way of macOS's own question and of System Settings.
        show(Self.waiting(question, gaveUp), at: .corner, onEscape: gaveUp)
    }

    public func switchOn(answered: @escaping @MainActor (Bool) -> Void) {
        show(Self.switching(answered)) { answered(false) }
    }

    static func switching(_ answered: @escaping (Bool) -> Void) -> AnswerPanel {
        AnswerPanel(
            SwitchView(icon: NSApplication.shared.applicationIconImage),
            buttons: [.push("Turn on") { answered(true) }, .push("Leave off") { answered(false) }])
    }

    static func approval(_ question: Question, _ answered: @escaping (Allowed?) -> Void) -> AnswerPanel {
        let allowance = Allowance(question.mode)
        let less = AnswerButton.checkbox("See only, no clicking or typing") { allowance.mode = $0 ? .seeOnly : question.mode }
        let always = AnswerButton.push("Always allow this app") { answered(Allowed(allowance.mode, isAlways: true)) }
        return AnswerPanel(
            ApprovalView(question: question, icon: question.app.icon, allowance: allowance),
            options: question.mode == .seeAndControl ? [less] : [],
            buttons: [.push("Allow for this session") { answered(Allowed(allowance.mode)) }]
                + (question.canBeAlways ? [always] : []) + [.push("Don’t allow") { answered(nil) }])
    }

    static func confirmation(
        _ subject: Subject, _ question: Question, _ answered: @escaping (Bool) -> Void
    ) -> AnswerPanel {
        AnswerPanel(
            ConfirmationView(subject: subject, question: question, icon: question.app.icon),
            buttons: [
                .push("Allow once") { answered(true) }, .push("Don’t allow") { answered(false) },
            ])
    }

    static func waiting(_ question: Question, _ gaveUp: @escaping () -> Void) -> AnswerPanel {
        AnswerPanel(
            WaitingView(question: question, icon: question.app.icon),
            buttons: [
                .push("Open settings") { MacPermissions.openSettings(for: .accessibility) }, .push("Cancel", answer: gaveUp),
            ])
    }

    public func takeDown() {
        panel?.orderOut(nil)
        panel = nil
    }

    private func show(_ panel: AnswerPanel, at place: AnswerPanel.Place = .center, onEscape: @escaping () -> Void) {
        takeDown()
        self.panel = panel
        panel.onEscape = onEscape
        panel.show(at: place)
    }
}

extension MacApp {
    var icon: NSImage { NSWorkspace.shared.icon(forFile: path) }
}
