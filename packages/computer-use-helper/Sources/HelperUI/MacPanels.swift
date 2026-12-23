import AppKit
import HelperCore
import SwiftUI

public final class MacPanels: Panels {
    private var panel: AnswerPanel?

    public init() {}

    public func ask(_ question: Question, answered: @escaping @MainActor (Mode?) -> Void) {
        show(Self.approval(question, answered)) { answered(nil) }
    }

    public func confirm(_ subject: Subject, _ question: Question, answered: @escaping @MainActor (Bool) -> Void) {
        show(Self.confirmation(subject, question, answered)) { answered(false) }
    }

    public func waitForMacOS(_ question: Question, gaveUp: @escaping @MainActor () -> Void) {
        show(Self.waiting(question, gaveUp), onEscape: gaveUp)
    }

    static func approval(_ question: Question, _ answered: @escaping (Mode?) -> Void) -> AnswerPanel {
        let allowance = Allowance(question.mode)
        let less = AnswerButton.checkbox("See only, no clicking or typing") { allowance.mode = $0 ? .seeOnly : question.mode }
        return AnswerPanel(
            ApprovalView(question: question, icon: question.app.icon, allowance: allowance),
            options: question.mode == .seeAndControl ? [less] : [],
            buttons: [
                .push("Don’t allow") { answered(nil) },
                .push("Allow for this chat") { answered(allowance.mode) },
            ])
    }

    static func confirmation(
        _ subject: Subject, _ question: Question, _ answered: @escaping (Bool) -> Void
    ) -> AnswerPanel {
        AnswerPanel(
            ConfirmationView(subject: subject, question: question, icon: question.app.icon),
            buttons: [
                .push("Don’t allow") { answered(false) }, .push("Allow once") { answered(true) },
            ])
    }

    static func waiting(_ question: Question, _ gaveUp: @escaping () -> Void) -> AnswerPanel {
        AnswerPanel(WaitingView(question: question, icon: question.app.icon), buttons: [.push("Cancel", answer: gaveUp)])
    }

    public func takeDown() {
        panel?.orderOut(nil)
        panel = nil
    }

    private func show(_ panel: AnswerPanel, onEscape: @escaping () -> Void) {
        takeDown()
        self.panel = panel
        panel.onEscape = onEscape
        panel.show()
    }
}

extension MacApp {
    var icon: NSImage { NSWorkspace.shared.icon(forFile: path) }
}
