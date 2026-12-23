import Foundation
import HelperCore
import HelperFakes

/// The real session with a fake engine and fake panels, driven by one-word commands.
@MainActor final class FakeHelper {
    let session: Session
    private let engine = FakeEngine()
    private let apps = FakeApps()
    private let panels = FakePanels()
    private let sign = FakeSign()
    private let permissions = FakePermissions()
    /// `nil` leaves panels open.
    private var answersYes: Bool? = true
    private var isAlways = false

    init() {
        session = Session(
            Session.Parts(
                engine: engine, apps: apps, panels: panels, sign: sign, permissions: permissions, clock: SystemClock(),
                vault: FakeVault()))
        panels.onShow = { [weak self] panel in
            guard let self else { return }
            // That one was answered before the test began.
            if panel == .switchOn { return panels.press(.seeAndControl) }
            guard let answersYes else { return }
            let (panels, isAlways) = (panels, isAlways)
            DispatchQueue.main.async { panels.press(answersYes ? .seeAndControl : nil, always: isAlways) }
        }
    }

    func run(_ command: String) {
        switch command {
        case "yes": answersYes = true
        case "always": isAlways = true
        case "no": answersYes = false
        case "silent": answersYes = nil
        case "stop": sign.pressStop()
        case "take-over": session.personActed(in: session.approvedProcess ?? 0, isHolding: false)
        case "quit-app": apps.end(.quit)
        case "lock": session.screenLocked()
        case "lose-permission":
            permissions.isMissing = [.screenRecording]
            session.checkPermissions()
        case "hang": engine.plan(.hang(posted: true))
        case "report": break
        default: fatalError("unknown command")
        }
    }

    /// What the client can't see. Times are milliseconds since 1970.
    var report: String {
        let stoppedAt = engine.stoppedAt.map { String(Int($0.timeIntervalSince1970 * 1000)) } ?? "never"
        return "sign=\(sign.isShown) panel=\(panels.shown != nil) posted=\(engine.posted.count) stopped=\(stoppedAt)"
    }
}
