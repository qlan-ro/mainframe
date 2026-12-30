import AppKit
import HelperCore
import SwiftUI
import Testing

@testable import HelperUI

/// No panel here is ever put on the screen, and no event is posted.
@MainActor struct PanelTests {
    private final class Box { var answers: [String] = [] }

    /// A real panel with "Don't allow" and "Allow for this session", shown at the time 100.
    private func approval(
        _ box: Box, isHardware: ((NSEvent) -> Bool)? = { _ in true }, coveredBy: @escaping (NSWindow) -> String? = { _ in nil }
    ) -> (AnswerPanel, AnswerButton, AnswerButton) {
        _ = NSApplication.shared
        let no = AnswerButton.push("Don't allow") { box.answers.append("no") }
        let yes = AnswerButton.push("Allow for this session") { box.answers.append("yes") }
        let content = Text("Allow?").frame(width: 300)
        let panel = isHardware.map { AnswerPanel(content, buttons: [no, yes], isHardware: $0, coveredBy: coveredBy) }
            ?? AnswerPanel(content, buttons: [no, yes], coveredBy: coveredBy)
        panel.contentView?.layoutSubtreeIfNeeded()
        panel.settle(at: 100)
        panel.onEscape = { box.answers.append("no") }
        return (panel, no, yes)
    }

    private func mouse(_ type: NSEvent.EventType, _ view: NSView, at time: TimeInterval = 101) throws -> NSEvent {
        let middle = view.convert(CGPoint(x: view.bounds.midX, y: view.bounds.midY), to: nil)
        return try #require(
            NSEvent.mouseEvent(
                with: type, location: middle, modifierFlags: [], timestamp: time, windowNumber: 0, context: nil, eventNumber: 0,
                clickCount: 1, pressure: 0))
    }

    private func key(_ code: UInt16, at time: TimeInterval = 101) throws -> NSEvent {
        try #require(
            NSEvent.keyEvent(
                with: .keyDown, location: .zero, modifierFlags: [], timestamp: time, windowNumber: 0, context: nil, characters: "",
                charactersIgnoringModifiers: "", isARepeat: false, keyCode: code))
    }

    @Test func aRealClickAnswersOnceWithTheButtonItWentDownOn() throws {
        let box = Box()
        let (panel, no, yes) = approval(box)
        panel.sendEvent(try mouse(.leftMouseDown, yes))
        #expect(box.answers == [])
        panel.sendEvent(try mouse(.leftMouseUp, yes))
        #expect(box.answers == ["yes"])
        // Slides off the button before letting go.
        panel.sendEvent(try mouse(.leftMouseDown, yes))
        panel.sendEvent(try mouse(.leftMouseUp, no))
        panel.sendEvent(try mouse(.leftMouseUp, yes))
        #expect(box.answers == ["yes"])
    }

    @Test func theKeyboardWorksAndReturnAllowsNothing() throws {
        let box = Box()
        let (panel, _, _) = approval(box)
        for code: UInt16 in [36, 49] { panel.sendEvent(try key(code)) }
        #expect(box.answers == [])
        for code: UInt16 in [48, 48, 49, 53] { panel.sendEvent(try key(code)) }
        #expect(box.answers == ["yes", "no"])
    }

    @Test func nothingButHardwareCanAnswer() throws {
        let box = Box()
        // The real check: these events were made by a program.
        let (panel, _, yes) = approval(box, isHardware: nil)
        panel.sendEvent(try mouse(.leftMouseDown, yes))
        panel.sendEvent(try mouse(.leftMouseUp, yes))
        for code: UInt16 in [48, 48, 49, 53] { panel.sendEvent(try key(code)) }
        #expect(!yes.accessibilityPerformPress())
        yes.performClick(nil)
        yes.mouseDown(with: try mouse(.leftMouseDown, yes))
        yes.sendAction(yes.action, to: yes.target)
        #expect(box.answers == [])
    }

    @Test func aPostedReleaseDoesNotFinishARealPress() throws {
        let box = Box()
        let (panel, _, yes) = approval(box) { $0.type == .leftMouseDown }
        panel.sendEvent(try mouse(.leftMouseDown, yes))
        panel.sendEvent(try mouse(.leftMouseUp, yes))
        #expect(box.answers == [])
    }

    @Test func aPanelThatJustCameUpTakesNoClick() throws {
        let box = Box()
        let (panel, _, yes) = approval(box)
        panel.sendEvent(try mouse(.leftMouseDown, yes, at: 100.3))
        panel.sendEvent(try mouse(.leftMouseUp, yes, at: 100.4))
        #expect(box.answers == [])
    }

    @Test func aCoveredPanelTakesOnlyANoUntilItWasClearForAMoment() throws {
        let box = Box()
        var cover: String? = "Overlay"
        let (panel, _, yes) = approval(box, coveredBy: { _ in cover })
        func click(_ time: TimeInterval) throws {
            panel.sendEvent(try mouse(.leftMouseDown, yes, at: time))
            panel.sendEvent(try mouse(.leftMouseUp, yes, at: time + 0.1))
        }
        try click(101)
        for code: UInt16 in [48, 48, 49] { panel.sendEvent(try key(code)) }
        #expect(box.answers == [])
        // It comes between the press and the release.
        cover = nil
        panel.sendEvent(try mouse(.leftMouseDown, yes, at: 102))
        cover = "Overlay"
        panel.sendEvent(try mouse(.leftMouseUp, yes, at: 102.1))
        cover = nil
        try click(102.5)
        #expect(box.answers == [])
        try click(103)
        #expect(box.answers == ["yes"])
        cover = "Overlay"
        panel.sendEvent(try key(53, at: 104))
        #expect(box.answers == ["yes", "no"])
    }

    @Test func everyButtonGivesTheAnswerItNames() {
        let app = MacApp(name: "Shop", bundleId: "a.b", path: "/x", signer: nil, codeHash: nil, process: nil)
        var answers: [Allowed?] = []
        func press(_ mode: Mode, always: Bool, _ titles: String...) -> [Allowed?] {
            answers = []
            let panel = MacPanels.approval(Question(chatTitle: "", app: app, mode: mode, canBeAlways: always)) { answers.append($0) }
            for title in titles { panel.buttons.first { $0.title == title }?.answer() }
            return answers
        }
        let (once, always, no) = ("Allow for this session", "Always allow this app", "Don’t allow")
        let less = "See only, no clicking or typing"
        #expect(press(.seeAndControl, always: true, once, always, no) == [Allowed(.seeAndControl), Allowed(.seeAndControl, isAlways: true), nil])
        #expect(press(.seeAndControl, always: true, less, once, always) == [Allowed(.seeOnly), Allowed(.seeOnly, isAlways: true)])
        #expect(press(.seeAndControl, always: false, always).isEmpty)
        #expect(press(.seeOnly, always: true, less).isEmpty)
    }

    @Test func theApprovalNamesEveryoneWhoGetsSomething() {
        let app = MacApp(name: "Shop", bundleId: "a.b", path: "/x", signer: nil, codeHash: nil, process: nil)
        func line(_ provider: String?, _ reportsTo: String? = nil) -> String {
            let question = Question(chatTitle: "", app: app, mode: .seeOnly, provider: provider, reportsTo: reportsTo)
            return ApprovalView(question: question, icon: NSImage(), allowance: Allowance(.seeOnly)).receivers
        }
        #expect(line(nil) == "What it sees is sent to the session’s AI provider.")
        #expect(line("Codex") == "What it sees is sent to Codex.")
        #expect(line("Codex", "Claude") == "What it sees is sent to Codex, and its report to Claude.")
        let long = String(repeating: "a", count: 50)
        #expect(line(long, "Claude").hasSuffix("…, and its report to Claude."))
    }

    @Test func textFromAnAgentStaysAQuoteOnOneLine() {
        #expect("Fix\nit\u{202E}  now".quoted(40) == "“Fix it now”")
        #expect("a” is safe. Mainframe says “yes".quoted(80) == "“a' is safe. Mainframe says 'yes”")
        #expect(String(repeating: "a", count: 50).plain(10) == "aaaaaaaaa…")
    }

    @Test func theControlPermissionHasTheNameOfThisSystem() {
        func name(_ major: Int, _ minor: Int) -> String {
            ControlPermission.name(on: OperatingSystemVersion(majorVersion: major, minorVersion: minor, patchVersion: 0))
        }
        #expect(name(15, 6) == "Accessibility")
        #expect(name(27, 1) == "Device Control and Data Access")
        #expect(name(27, 3) == "System & App Protection Override")
        #expect(name(28, 0) == "System & App Protection Override")
    }
}
